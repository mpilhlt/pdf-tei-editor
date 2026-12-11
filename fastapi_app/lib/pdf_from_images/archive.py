"""
Images from uploads: unpacks ZIP archives into a directory, with generated file names, and checks
the limits of the configuration (`files.from-images.*`).

Entries that are no images (by extension), hidden files and the `__MACOSX` folder are skipped and
reported, nested archives and entries with `..` or absolute paths too. Names inside the archive
are only used for ordering and messages, never as paths of the unpacked files.
"""

from __future__ import annotations

import zipfile
from dataclasses import dataclass, field
from pathlib import Path, PurePosixPath

from .builder import is_image_name

_CHUNK = 1024 * 1024


class ArchiveError(ValueError):
    """An archive that cannot be read or exceeds the limits."""


@dataclass(frozen=True)
class Limits:
    """Limits of an upload."""

    max_files: int = 500
    """Images per document."""
    max_total_bytes: int = 2000 * 1024 * 1024
    """Total (unpacked) size of the images."""


@dataclass
class SourceImage:
    """An image to be added: where it is stored, and its name in the upload."""

    path: Path
    name: str


@dataclass
class Skipped:
    """An entry of an upload that is not used."""

    name: str
    reason: str


@dataclass
class Expanded:
    """The images of an upload and the entries that were skipped."""

    images: list[SourceImage] = field(default_factory=list)
    skipped: list[Skipped] = field(default_factory=list)


def is_zip(path: Path) -> bool:
    """Whether a file is a ZIP archive (by content)."""
    return zipfile.is_zipfile(path)


def _skip_reason(name: str) -> str | None:
    parts = PurePosixPath(name).parts
    if ".." in parts or name.startswith("/"):
        return "invalid path"
    if any(part == "__MACOSX" or part.startswith(".") for part in parts):
        return "hidden or system file"
    if name.lower().endswith(".zip"):
        return "nested archives are not unpacked"
    if not is_image_name(name):
        return "not an image"
    return None


def expand_zip(archive: Path, dest: Path, limits: Limits, used_bytes: int = 0, used_files: int = 0) -> Expanded:
    """
    Unpack the images of a ZIP archive into `dest`, in the order of the archive.

    Args:
        archive: The ZIP file
        dest: Directory for the images (created)
        limits: Limits of the whole upload
        used_bytes: Bytes of images of the upload so far
        used_files: Images of the upload so far

    Raises:
        ArchiveError: if the archive cannot be read or the images exceed the limits
    """
    result = Expanded()
    dest.mkdir(parents=True, exist_ok=True)
    try:
        with zipfile.ZipFile(archive) as zf:
            for index, info in enumerate(zf.infolist()):
                if info.is_dir():
                    continue
                reason = _skip_reason(info.filename)
                if reason:
                    result.skipped.append(Skipped(info.filename, reason))
                    continue
                if info.flag_bits & 0x1:
                    raise ArchiveError(f"{archive.name}: encrypted entries are not supported")
                used_files += 1
                if used_files > limits.max_files:
                    raise ArchiveError(f"More than {limits.max_files} images")
                target = dest / f"{index:05d}{PurePosixPath(info.filename).suffix.lower()}"
                with zf.open(info) as source, target.open("wb") as out:
                    # count what is read, not the declared size, which an archive can fake
                    while chunk := source.read(_CHUNK):
                        used_bytes += len(chunk)
                        if used_bytes > limits.max_total_bytes:
                            raise ArchiveError(f"The images are larger than {limits.max_total_bytes // (1024 * 1024)} MB")
                        out.write(chunk)
                result.images.append(SourceImage(target, info.filename))
    except zipfile.BadZipFile as e:
        raise ArchiveError(f"{archive.name}: not a readable ZIP archive ({e})") from e
    return result
