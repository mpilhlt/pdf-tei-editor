"""
Margin stamp for printed copies: every page gets a strip below its content (as the page is
displayed, i.e. after `/Rotate`) with the document ID and the page label, e.g.
"EXAMPLE-1906-001 · 1v-2r". The page is enlarged by the strip, so the stamp never covers the
facsimile. Only copies are stamped; the stored PDF stays unchanged.
"""

from __future__ import annotations

import io

import pikepdf

STAMP_HEIGHT = 16.0
"""Height of the strip in points."""
FONT_SIZE = 8.0
SEPARATOR = " · "

# Advance widths of Helvetica (AFM, 1/1000 em) for the printable ASCII characters 32..126
_HELVETICA_WIDTHS = [
    278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
    556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
    1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
    667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
    333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
    556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
]


def _encode(text: str) -> bytes:
    """The text in WinAnsiEncoding, characters it lacks as '?'."""
    return text.encode("cp1252", errors="replace")


def text_width(text: str, size: float = FONT_SIZE) -> float:
    """Width of the text in Helvetica at the size, in points."""
    total = 0
    for byte in _encode(text):
        total += _HELVETICA_WIDTHS[byte - 32] if 32 <= byte <= 126 else (278 if byte == 0xB7 else 556)
    return total * size / 1000


def _escape(data: bytes) -> bytes:
    return data.replace(b"\\", b"\\\\").replace(b"(", b"\\(").replace(b")", b"\\)")


def stamp_text(doc_id: str, label: str) -> str:
    """The text of the stamp of a page."""
    return f"{doc_id}{SEPARATOR}{label}"


def _stamp_page(pdf: pikepdf.Pdf, page: pikepdf.Page, text: str, font: pikepdf.Object) -> None:
    x0, y0, x1, y1 = (float(v) for v in page.mediabox)
    if "/CropBox" in page.obj:
        cx0, cy0, cx1, cy1 = (float(v) for v in page.obj.CropBox)
        x0, y0, x1, y1 = max(x0, cx0), max(y0, cy0), min(x1, cx1), min(y1, cy1)
    rotate = int(page.obj.get("/Rotate", 0)) % 360
    h = STAMP_HEIGHT
    width = text_width(text)
    baseline = (h - FONT_SIZE * 0.7) / 2
    # The strip is added at the edge that is the bottom of the displayed page; the text runs
    # along it from the displayed left to right.
    if rotate == 0:
        box = [x0, y0 - h, x1, y1]
        tx, ty, matrix = (x0 + x1 - width) / 2, y0 - h + baseline, (1, 0, 0, 1)
    elif rotate == 90:
        box = [x0, y0, x1 + h, y1]
        tx, ty, matrix = x1 + h - baseline, (y0 + y1 - width) / 2, (0, 1, -1, 0)
    elif rotate == 180:
        box = [x0, y0, x1, y1 + h]
        tx, ty, matrix = (x0 + x1 + width) / 2, y1 + h - baseline, (-1, 0, 0, -1)
    else:
        box = [x0 - h, y0, x1, y1]
        tx, ty, matrix = x0 - h + baseline, (y0 + y1 + width) / 2, (0, -1, 1, 0)
    page.obj.MediaBox = pikepdf.Array(box)
    for key in ("/CropBox", "/TrimBox", "/BleedBox", "/ArtBox"):
        if key in page.obj:
            del page.obj[key]
    name = page.add_resource(font, pikepdf.Name.Font, prefix="PteStamp")
    a, b, c, d = matrix
    ops = (
        b"Q q 0.25 g BT " + str(name).encode("ascii") + f" {FONT_SIZE} Tf {a} {b} {c} {d} {tx:.3f} {ty:.3f} Tm (".encode("ascii")
        + _escape(_encode(text)) + b") Tj ET Q\n"
    )
    page.contents_add(pikepdf.Stream(pdf, b"q\n"), prepend=True)
    page.contents_add(pikepdf.Stream(pdf, ops))


def stamp_pdf(data: bytes, doc_id: str) -> bytes:
    """
    A copy of the PDF with the margin stamp on every page.

    Args:
        data: The PDF
        doc_id: The document ID to print

    Returns:
        The stamped PDF
    """
    with pikepdf.open(io.BytesIO(data)) as pdf:
        font = pdf.make_indirect(pikepdf.Dictionary(
            Type=pikepdf.Name.Font,
            Subtype=pikepdf.Name.Type1,
            BaseFont=pikepdf.Name.Helvetica,
            Encoding=pikepdf.Name.WinAnsiEncoding,
        ))
        for page in pdf.pages:
            _stamp_page(pdf, page, stamp_text(doc_id, page.label), font)
        out = io.BytesIO()
        pdf.save(out)
        return out.getvalue()
