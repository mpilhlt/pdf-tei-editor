"""
Builds a PDF from images, one page per image (per frame of a multi-frame TIFF), in the given order.

- Lossless: JPEG data is embedded unchanged (`DCTDecode`); every other format (PNG, TIFF, WebP,
  BMP, GIF, HEIC/HEIF through pillow-heif) is embedded as its decoded pixels with `FlateDecode`.
  An alpha channel becomes a soft mask, an embedded ICC profile an `ICCBased` colour space.
- Orientation: the EXIF orientation of a JPEG becomes the page's `/Rotate` (its data stays
  unchanged); mirrored orientations and other formats are transposed in the pixels. A rotation
  requested per image (clockwise, multiples of 90) is added to `/Rotate`.
- Page size: from the resolution of the image, or `default_dpi` if it has none or one below
  `MIN_DPI` (phone cameras write 72 dpi, which would give pages of more than a metre).
- Page labels (`1r`, `1v-2r`) become the PDF's `/PageLabels`, which viewers show instead of page
  numbers, and the property `pte:pageLabels` of the XMP.
- Source images: the file name of the image of each page is written to `pte:pageImages` of the XMP.
- Identifiable: the document ID is written to the XMP (`dc:identifier`) and the Info dictionary
  (`/Identifier`); a title to `dc:title` and `/Title`. Further XMP properties are written by the
  `xmp` callback.
"""

from __future__ import annotations

import io
import re
import zlib
from collections.abc import Callable, Iterator, Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path

import pikepdf
from PIL import Image, ImageOps, ImageSequence
from pikepdf.models.metadata import PdfMetadata

try:
    import pillow_heif

    pillow_heif.register_heif_opener()
    HEIF_SUPPORTED = True
except ImportError:  # pragma: no cover - pillow-heif is a dependency
    HEIF_SUPPORTED = False

PTE_XMP_NAMESPACE = "https://github.com/mpilhlt/pdf-tei-editor/ns/pdf/1.0/"
"""XMP namespace of the properties that the editor writes into PDFs it creates."""
PTE_XMP_PREFIX = "pte"

MIN_DPI = 100
"""Resolutions below this are taken as unknown and replaced by the default resolution."""
DEFAULT_DPI = 300
MAX_PAGE_POINTS = 14400
"""The largest page side a PDF viewer must support (200 inches)."""

IMAGE_EXTENSIONS = frozenset({".jpg", ".jpeg", ".jpe", ".jfif", ".png", ".tif", ".tiff", ".webp", ".heic", ".heif", ".bmp", ".gif"})
"""File name extensions of the images that are accepted."""

LABEL_SCHEMES = ("numbers", "recto-verso")
"""Schemes for page labels: `numbers` (1, 2, 3), `recto-verso` (1r, 1v, 2r, 2v)."""

_ROTATION_OF_ORIENTATION = {1: 0, 3: 180, 6: 90, 8: 270}
"""Page rotation (clockwise) for the EXIF orientations that need no mirroring."""


class ImageError(ValueError):
    """An image that cannot be read or embedded."""


@dataclass
class ImagePage:
    """An image to be added as a page (or as several pages, for a multi-frame image)."""

    path: Path
    name: str
    """Name to show in messages (e.g. the original file name or the path in a ZIP)."""
    rotation: int = 0
    """Additional clockwise rotation in degrees (multiple of 90)."""


@dataclass
class BuildResult:
    """The PDF and what was put into it."""

    pdf: bytes
    pages: int
    labels: list[str] = field(default_factory=list)
    images: list[str] = field(default_factory=list)
    """File name of the image of each page (without the path in a ZIP archive)"""


def natural_key(name: str) -> list[int | str]:
    """Sort key for natural order of names: `page2` before `page10`, case-insensitive."""
    return [int(part) if part.isdigit() else part.casefold() for part in re.split(r"(\d+)", name)]


def scheme_labels(scheme: str, count: int, start: int = 1) -> list[str]:
    """
    Page labels of a scheme for `count` pages.

    Raises:
        ValueError: for an unknown scheme
    """
    if scheme == "numbers":
        return [str(start + i) for i in range(count)]
    if scheme == "recto-verso":
        return [f"{start + i // 2}{'r' if i % 2 == 0 else 'v'}" for i in range(count)]
    raise ValueError(f"Unknown page label scheme '{scheme}', expected one of: {', '.join(LABEL_SCHEMES)}")


def is_image_name(name: str) -> bool:
    """Whether a file name has the extension of an accepted image format."""
    return Path(name).suffix.lower() in IMAGE_EXTENSIONS


# --- Images -> XObjects ------------------------------------------------------------------------


@dataclass
class _PreparedImage:
    """An image XObject with the size of its page and the rotation of the page."""

    xobject: pikepdf.Stream
    width_pt: float
    height_pt: float
    rotate: int


def _page_size(width_px: int, height_px: int, info: Mapping[str | tuple[int, int], object], default_dpi: int) -> tuple[float, float]:
    """The page size in points, from the resolution of the image or the default resolution."""
    dpi = info.get("dpi")
    xdpi = ydpi = float(default_dpi)
    if isinstance(dpi, tuple) and len(dpi) == 2:
        try:
            x, y = float(dpi[0]), float(dpi[1])
        except (TypeError, ValueError):
            x = y = 0.0
        if x >= MIN_DPI and y >= MIN_DPI:
            xdpi, ydpi = x, y
    width, height = width_px * 72.0 / xdpi, height_px * 72.0 / ydpi
    scale = min(1.0, MAX_PAGE_POINTS / max(width, height))
    return width * scale, height * scale


def _colour_space(pdf: pikepdf.Pdf, mode: str, icc_profile: bytes | None) -> pikepdf.Object:
    """The colour space of an image of a PIL mode, `ICCBased` if it has a profile that fits."""
    components = {"1": 1, "L": 1, "RGB": 3, "CMYK": 4}[mode]
    device = {1: pikepdf.Name.DeviceGray, 3: pikepdf.Name.DeviceRGB, 4: pikepdf.Name.DeviceCMYK}[components]
    if icc_profile:
        stream = pikepdf.Stream(pdf, icc_profile)
        stream.N = components
        stream.Alternate = device
        return pikepdf.Array([pikepdf.Name.ICCBased, pdf.make_indirect(stream)])
    return device


def _jpeg_xobject(pdf: pikepdf.Pdf, data: bytes, image: Image.Image) -> pikepdf.Stream:
    """An XObject with the JPEG data unchanged."""
    mode = {"L": "L", "RGB": "RGB", "CMYK": "CMYK"}.get(image.mode)
    if mode is None:
        raise ImageError(f"JPEG images in mode {image.mode} are not supported")
    xobject = pikepdf.Stream(pdf, data)
    xobject.Type = pikepdf.Name.XObject
    xobject.Subtype = pikepdf.Name.Image
    xobject.Width, xobject.Height = image.size
    xobject.BitsPerComponent = 8
    xobject.ColorSpace = _colour_space(pdf, mode, image.info.get("icc_profile"))
    xobject.Filter = pikepdf.Name.DCTDecode
    if mode == "CMYK" and "adobe" in image.info:
        # Adobe writes CMYK JPEGs inverted
        xobject.Decode = pikepdf.Array([1, 0] * 4)
    return xobject


def _flate_xobject(pdf: pikepdf.Pdf, image: Image.Image) -> pikepdf.Stream:
    """An XObject with the pixels of the image compressed with Flate, the alpha channel as soft mask."""
    icc_profile = image.info.get("icc_profile")
    alpha: Image.Image | None = None
    if image.mode == "P":
        image = image.convert("RGBA" if "transparency" in image.info else "RGB")
    if image.mode in ("LA", "La", "PA"):
        alpha = image.getchannel("A")
        image = image.convert("L")
    elif image.mode in ("RGBA", "RGBa"):
        alpha = image.getchannel("A")
        image = image.convert("RGB")
    bits = 8
    if image.mode in ("I;16", "I;16L", "I;16B"):
        data = image.tobytes("raw", "I;16B")
        bits, mode = 16, "L"
    elif image.mode in ("1", "L", "RGB", "CMYK"):
        mode = image.mode
        data = image.tobytes()
        bits = 1 if mode == "1" else 8
    else:
        image = image.convert("RGB")
        mode, data = "RGB", image.tobytes()
        icc_profile = None
    if alpha is not None and alpha.getextrema() == (255, 255):
        alpha = None
    xobject = pikepdf.Stream(pdf, zlib.compress(data, 6))
    xobject.Type = pikepdf.Name.XObject
    xobject.Subtype = pikepdf.Name.Image
    xobject.Width, xobject.Height = image.size
    xobject.BitsPerComponent = bits
    xobject.ColorSpace = _colour_space(pdf, mode, icc_profile if isinstance(icc_profile, bytes) else None)
    xobject.Filter = pikepdf.Name.FlateDecode
    if alpha is not None:
        mask = pikepdf.Stream(pdf, zlib.compress(alpha.tobytes(), 6))
        mask.Type = pikepdf.Name.XObject
        mask.Subtype = pikepdf.Name.Image
        mask.Width, mask.Height = alpha.size
        mask.BitsPerComponent = 8
        mask.ColorSpace = pikepdf.Name.DeviceGray
        mask.Filter = pikepdf.Name.FlateDecode
        xobject.SMask = pdf.make_indirect(mask)
    return xobject


def _prepare(pdf: pikepdf.Pdf, page: ImagePage, default_dpi: int) -> Iterator[_PreparedImage]:
    """The XObjects of an image file: one, or one per frame of a multi-frame image."""
    if page.rotation % 90 != 0:
        raise ImageError(f"{page.name}: the rotation must be a multiple of 90 degrees")
    try:
        data = page.path.read_bytes()
        image = Image.open(io.BytesIO(data))
        image.load()
    except (OSError, ValueError, Image.DecompressionBombError) as e:
        raise ImageError(f"{page.name}: not a readable image ({e})") from e

    if image.format == "JPEG":
        orientation = image.getexif().get(0x0112, 1)
        if orientation in _ROTATION_OF_ORIENTATION and image.mode in ("L", "RGB", "CMYK"):
            xobject = _jpeg_xobject(pdf, data, image)
            width, height = _page_size(*image.size, image.info, default_dpi)
            yield _PreparedImage(xobject, width, height, (_ROTATION_OF_ORIENTATION[orientation] + page.rotation) % 360)
            return

    for frame in ImageSequence.Iterator(image):
        info = dict(image.info)
        frame = ImageOps.exif_transpose(frame) or frame
        if "icc_profile" in info and "icc_profile" not in frame.info:
            frame.info["icc_profile"] = info["icc_profile"]
        xobject = _flate_xobject(pdf, frame)
        width, height = _page_size(*frame.size, info, default_dpi)
        yield _PreparedImage(xobject, width, height, page.rotation % 360)


# --- The PDF -----------------------------------------------------------------------------------


def _add_page(pdf: pikepdf.Pdf, prepared: _PreparedImage) -> None:
    width, height = prepared.width_pt, prepared.height_pt
    content = f"q {width:.4f} 0 0 {height:.4f} 0 0 cm /Im0 Do Q\n".encode("ascii")
    page = pikepdf.Dictionary(
        Type=pikepdf.Name.Page,
        MediaBox=pikepdf.Array([0, 0, round(width, 4), round(height, 4)]),
        Resources=pikepdf.Dictionary(XObject=pikepdf.Dictionary(Im0=pdf.make_indirect(prepared.xobject))),
        Contents=pdf.make_indirect(pikepdf.Stream(pdf, content)),
    )
    if prepared.rotate:
        page.Rotate = prepared.rotate
    pdf.pages.append(pikepdf.Page(page))


def set_page_labels(pdf: pikepdf.Pdf, labels: Sequence[str]) -> None:
    """Write the labels of the pages as `/PageLabels`, one range per page with the label as prefix."""
    nums = pikepdf.Array()
    for index, label in enumerate(labels):
        nums.append(index)
        nums.append(pikepdf.Dictionary(P=pikepdf.String(label)))
    pdf.Root.PageLabels = pikepdf.Dictionary(Nums=nums)


def build_pdf(
    images: Sequence[ImagePage],
    doc_id: str,
    labels: Sequence[str] | Callable[[int], Sequence[str] | None] | None = None,
    title: str | None = None,
    default_dpi: int = DEFAULT_DPI,
    xmp: Callable[[PdfMetadata], None] | None = None,
    progress: Callable[[int, int], None] | None = None,
) -> BuildResult:
    """
    Build a PDF with a page for each image, in the given order.

    Args:
        images: The images, in the order of the pages
        doc_id: The document ID, written to the XMP and the Info dictionary
        labels: A label for each page, or None for none (viewers then show page numbers). Must
            have one entry per resulting page; since a multi-frame image gives several pages, it
            can be a function that gets the number of pages
        title: Title for the XMP and the Info dictionary
        default_dpi: Resolution of images without one
        xmp: Called with the open XMP metadata to write further properties
        progress: Called with (images done, total) after each image

    Raises:
        ImageError: if an image cannot be read or embedded, or the number of labels does not fit
    """
    if not images:
        raise ImageError("No images")
    pdf = pikepdf.new()
    page_images: list[str] = []
    for index, image in enumerate(images, 1):
        for prepared in _prepare(pdf, image, default_dpi):
            _add_page(pdf, prepared)
            page_images.append(Path(image.name).name)
        if progress is not None:
            progress(index, len(images))
    pages = len(pdf.pages)
    resolved = labels(pages) if callable(labels) else labels
    page_labels = list(resolved) if resolved else []
    if page_labels and len(page_labels) != pages:
        raise ImageError(f"{len(page_labels)} page labels were given for {pages} pages")
    if page_labels:
        set_page_labels(pdf, page_labels)

    pdf.docinfo[pikepdf.Name.Identifier] = doc_id
    pdf.docinfo[pikepdf.Name.Producer] = "PDF-TEI Editor"
    if title:
        pdf.docinfo[pikepdf.Name.Title] = title
    PdfMetadata.register_xml_namespace(PTE_XMP_NAMESPACE, PTE_XMP_PREFIX)
    with pdf.open_metadata(set_pikepdf_as_editor=False, update_docinfo=False) as meta:
        meta["dc:identifier"] = doc_id
        meta["pdf:Producer"] = "PDF-TEI Editor"
        if title:
            meta["dc:title"] = title
        if page_labels:
            meta[f"{{{PTE_XMP_NAMESPACE}}}pageLabels"] = list(page_labels)
        meta[f"{{{PTE_XMP_NAMESPACE}}}pageImages"] = page_images
        if xmp is not None:
            xmp(meta)
    out = io.BytesIO()
    pdf.save(out, deterministic_id=True)
    return BuildResult(out.getvalue(), pages, page_labels, page_images)


@dataclass
class PageImage:
    """The image a page of a PDF was built from, as recorded in its XMP."""

    image: str
    label: str = ""


def read_page_images(pdf: Path | bytes) -> list[PageImage]:
    """
    The image file name and label of each page of a PDF built by :func:`build_pdf`, from
    `pte:pageImages` and `pte:pageLabels` of its XMP; empty for other PDFs.
    """
    PdfMetadata.register_xml_namespace(PTE_XMP_NAMESPACE, PTE_XMP_PREFIX)
    source = io.BytesIO(pdf) if isinstance(pdf, bytes) else pdf
    with pikepdf.open(source) as doc:
        meta = doc.open_metadata()
        images = meta.get(f"{{{PTE_XMP_NAMESPACE}}}pageImages") or []
        labels = meta.get(f"{{{PTE_XMP_NAMESPACE}}}pageLabels") or []
    return [PageImage(str(name), str(labels[i]) if i < len(labels) else "") for i, name in enumerate(images)]
