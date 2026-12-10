"""
PDFs from images: a lossless facsimile PDF with page labels and the document ID (`builder`), ZIP
uploads (`archive`), the job type `files.from-images` and storing as a new document (`service`),
and the margin stamp of printed copies (`stamp`). See docs/code-assistant/pdf-from-images.md.
"""

from .archive import ArchiveError, Limits
from .builder import (
    HEIF_SUPPORTED,
    IMAGE_EXTENSIONS,
    LABEL_SCHEMES,
    PTE_XMP_NAMESPACE,
    BuildResult,
    ImageError,
    ImagePage,
    PageImage,
    build_pdf,
    read_page_images,
    natural_key,
    scheme_labels,
)
from .service import (
    FROM_IMAGES_JOB_TYPE,
    FromImagesError,
    FromImagesParams,
    FromImagesResult,
    StagedFile,
    check_new_doc_id,
    check_upload_name,
    new_staging_dir,
    store_new_pdf,
    submit_from_images_job,
)
from .stamp import stamp_pdf

__all__ = [
    "FROM_IMAGES_JOB_TYPE",
    "HEIF_SUPPORTED",
    "IMAGE_EXTENSIONS",
    "LABEL_SCHEMES",
    "PTE_XMP_NAMESPACE",
    "ArchiveError",
    "BuildResult",
    "FromImagesError",
    "FromImagesParams",
    "FromImagesResult",
    "ImageError",
    "PageImage",
    "read_page_images",
    "ImagePage",
    "Limits",
    "StagedFile",
    "build_pdf",
    "check_new_doc_id",
    "check_upload_name",
    "natural_key",
    "new_staging_dir",
    "scheme_labels",
    "stamp_pdf",
    "store_new_pdf",
    "submit_from_images_job",
]
