"""
The service that turns uploaded images into a stored PDF: staging of uploads, the job type
`files.from-images`, and storing the PDF as the first file of a new document.

The route `POST /api/v1/files/from-images` (`routers/files_from_images.py`) stages the uploads and
submits the job; plugins can do the same from their own routes (`stage_uploads()`,
`submit_from_images_job()`), or call `build_pdf()` and `store_new_pdf()` directly.
"""

from __future__ import annotations

import asyncio
import shutil
import time
import uuid
from dataclasses import dataclass
from collections.abc import Sequence
from pathlib import Path
from typing import Any, Literal

from fastapi_jobqueue import Job, JobContext, JobManager
from fastapi_jobqueue.errors import JobCancelled, JobQueueError
from pydantic import BaseModel, Field, JsonValue

from fastapi_app.config import get_settings
from fastapi_app.lib.core.dependencies import get_db, get_file_storage
from fastapi_app.lib.extraction.job_types import ExtractJobError, extract_in_job
from fastapi_app.lib.i18n.messages import UserMessage
from fastapi_app.lib.jobs import job_type, job_user
from fastapi_app.lib.metadata import FieldValue, MetadataField, normalize_values, to_doc_metadata
from fastapi_app.lib.models import FileCreate
from fastapi_app.lib.models.models import FileMetadata
from fastapi_app.lib.repository.file_repository import FileRepository
from fastapi_app.lib.storage.file_storage import FileStorage
from fastapi_app.lib.utils.config_utils import get_config
from fastapi_app.lib.utils.logging_utils import get_logger

from .archive import ArchiveError, Expanded, Limits, SourceImage, expand_zip, is_zip
from .metadata import MetadataError, apply_metadata, check_values
from .builder import DEFAULT_DPI, LABEL_SCHEMES, BuildResult, ImageError, ImagePage, build_pdf, is_image_name, natural_key, scheme_labels

logger = get_logger(__name__)

FROM_IMAGES_JOB_TYPE = "files.from-images"
STORED_STEP = "stored"
STAGING_MAX_AGE = 24 * 3600
"""Staging directories older than this (of jobs that never ran or ended without cleanup) are removed."""
INBOX_COLLECTION = "_inbox"

CONFIG_MAX_FILES = "files.from-images.max-files"
CONFIG_MAX_SIZE_MB = "files.from-images.max-size-mb"
CONFIG_DEFAULT_DPI = "files.from-images.default-dpi"


class FromImagesError(Exception):
    """A failure of the service, with the HTTP status the route or the job reports."""

    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.status_code = status_code


def limits() -> Limits:
    """The limits of an upload, from the configuration."""
    config = get_config()
    return Limits(
        max_files=int(config.get(CONFIG_MAX_FILES, default=Limits.max_files)),
        max_total_bytes=int(config.get(CONFIG_MAX_SIZE_MB, default=Limits.max_total_bytes // (1024 * 1024))) * 1024 * 1024,
    )


def default_dpi() -> int:
    """The resolution of images without one, from the configuration."""
    return int(get_config().get(CONFIG_DEFAULT_DPI, default=DEFAULT_DPI))


# --- Staging -----------------------------------------------------------------------------------


class StagedFile(BaseModel):
    """An uploaded file in the staging directory."""

    stored: str
    """Generated file name in the staging directory."""
    name: str
    """File name of the upload."""


def staging_root() -> Path:
    """Directory of the staging directories: `data/jobs/staging`."""
    return get_settings().data_root / "jobs" / "staging"


def new_staging_dir() -> Path:
    """Create a staging directory for the files of one job, and remove stale ones."""
    root = staging_root()
    root.mkdir(parents=True, exist_ok=True)
    now = time.time()
    for path in root.iterdir():
        try:
            if path.is_dir() and now - path.stat().st_mtime > STAGING_MAX_AGE:
                shutil.rmtree(path, ignore_errors=True)
        except OSError:
            pass
    path = root / uuid.uuid4().hex
    path.mkdir()
    return path


def staging_dir(name: str) -> Path:
    """The staging directory of a job.

    Raises:
        FromImagesError: for a name that is not a staging directory name
    """
    if not name or not name.isalnum():
        raise FromImagesError("Invalid staging directory", 400)
    return staging_root() / name


def check_upload_name(name: str) -> None:
    """
    Check that an uploaded file is an image or a ZIP archive, by its name.

    Raises:
        FromImagesError: 400 otherwise
    """
    if not (is_image_name(name) or name.lower().endswith(".zip")):
        raise FromImagesError(f"{name}: only images and ZIP archives can be uploaded", 400)


# --- Checks ------------------------------------------------------------------------------------


def check_new_doc_id(repo: FileRepository, doc_id: str) -> str:
    """
    The document ID, stripped, if no document has it yet.

    Raises:
        FromImagesError: 400 if it is empty, 409 if a document with it exists
    """
    doc_id = doc_id.strip()
    if not doc_id:
        raise FromImagesError("A document ID is required", 400)
    if len(doc_id) > 200:
        raise FromImagesError("The document ID is too long", 400)
    if repo.get_files_by_doc_id(doc_id, include_deleted=True, include_all_pdfs=True):
        raise FromImagesError(f"A document with the ID '{doc_id}' exists already; choose a new ID", 409)
    return doc_id


# --- The job -----------------------------------------------------------------------------------


class ExtractAfter(BaseModel):
    """An extraction from the new PDF, as the last step of the job."""

    extractor: str
    options: dict[str, Any] = Field(default_factory=dict)
    """Extractor options; `collection` and `variant_id` default to those of the job."""


class FromImagesParams(BaseModel):
    """Parameters of a `files.from-images` job."""

    staging: str
    """Name of the staging directory with the uploaded files."""
    files: list[StagedFile]
    """The uploaded files, in the order of the upload."""
    doc_id: str
    collection: str | None = None
    """Collection of the new document; the inbox if None."""
    order: Literal["name", "given"] = "name"
    """Order of the pages: natural order of the file names (paths in a ZIP), or the order of the upload
    (images in a ZIP in natural order of their paths)."""
    labels: list[str] | None = None
    """A label per page; overrides `label_scheme`."""
    label_scheme: str | None = None
    """One of `LABEL_SCHEMES`; without labels and scheme, viewers show page numbers."""
    rotations: list[int] | None = None
    """Clockwise rotation per image, in the order of the pages."""
    title: str | None = None
    variant: str | None = None
    """Variant whose metadata fields `metadata` is written with (see `fastapi_app.lib.metadata`)."""
    metadata: dict[str, FieldValue] = Field(default_factory=dict)
    """Values by metadata field id, written into the XMP (and title/authors/subject into the Info dictionary)."""
    extract: ExtractAfter | None = None
    """Extract from the new PDF after storing it."""
    base_url: str = ""
    """Base URL of the server, for extractors that put URLs into the result."""


class FromImagesResult(BaseModel):
    """Result of a `files.from-images` job."""

    stable_id: str
    doc_id: str
    pages: int
    labels: list[str] = Field(default_factory=list)
    skipped: list[dict[str, str]] = Field(default_factory=list)
    """Entries of ZIP archives that were not used: `{name, reason}`."""
    xml: str | None = None
    """stable_id of the extracted TEI document, if an extraction was requested and succeeded."""
    extraction_error: str | None = None
    """Why the requested extraction failed; the PDF is stored nevertheless."""
    extraction_error_detail: UserMessage | None = None
    """``extraction_error`` as a message the browser translates, if the error has a message code."""


@dataclass
class _Ordered:
    images: list[SourceImage]
    skipped: list[dict[str, str]]


def collect_images(params: FromImagesParams, directory: Path, upload_limits: Limits) -> _Ordered:
    """
    The images of the uploaded files in page order, ZIP archives unpacked.

    Raises:
        FromImagesError: 400 if an archive cannot be read, the limits are exceeded or there are no images
    """
    images: list[SourceImage] = []
    skipped: list[dict[str, str]] = []
    used_bytes = 0
    for index, staged in enumerate(params.files):
        path = directory / staged.stored
        if is_zip(path):
            try:
                expanded: Expanded = expand_zip(path, directory / f"zip-{index}", upload_limits, used_bytes, len(images))
            except ArchiveError as e:
                raise FromImagesError(str(e), 400) from e
            entries = sorted(expanded.images, key=lambda image: natural_key(image.name))
            images.extend(SourceImage(image.path, f"{staged.name}/{image.name}") for image in entries)
            skipped.extend({"name": f"{staged.name}/{s.name}", "reason": s.reason} for s in expanded.skipped)
            used_bytes += sum(image.path.stat().st_size for image in entries)
        else:
            images.append(SourceImage(path, staged.name))
            used_bytes += path.stat().st_size
        if len(images) > upload_limits.max_files:
            raise FromImagesError(f"More than {upload_limits.max_files} images", 400)
        if used_bytes > upload_limits.max_total_bytes:
            raise FromImagesError(f"The images are larger than {upload_limits.max_total_bytes // (1024 * 1024)} MB", 400)
    if not images:
        raise FromImagesError("The upload contains no images", 400)
    if params.order == "name":
        images.sort(key=lambda image: natural_key(image.name))
    return _Ordered(images, skipped)


def metadata_values(values: dict[str, FieldValue], fields: Sequence[MetadataField]) -> dict[str, FieldValue]:
    """
    The metadata values to store: if the variant has derived fields (whose values follow from
    other fields, see `MetadataField.derived`), the values normalized through the TEI mappings,
    which fills in the derived fields; else the values as given.
    """
    if values and any(f.derived for f in fields):
        return normalize_values(values, fields)
    return values


def _text_value(value: FieldValue | None) -> str | None:
    if isinstance(value, str):
        return value.strip() or None
    return None


def page_labels(params: FromImagesParams, pages: int) -> list[str] | None:
    """The labels of the pages: the given ones, those of the scheme, or None.

    Raises:
        ValueError: for an unknown scheme
    """
    if params.labels:
        return params.labels
    if params.label_scheme:
        return scheme_labels(params.label_scheme, pages)
    return None


def store_new_pdf(
    repo: FileRepository,
    storage: FileStorage,
    pdf: bytes,
    doc_id: str,
    collection: str | None,
    user: dict[str, Any],
    file_metadata: dict[str, JsonValue] | None = None,
    doc_metadata: dict[str, FieldValue] | None = None,
) -> FileMetadata:
    """
    Store a PDF as the first file of a new document.

    Args:
        file_metadata: Added to the file's `file_metadata` (after `original_filename`, `upload_source`)
        doc_metadata: The document's metadata by role (see `to_doc_metadata()`)

    Raises:
        FromImagesError: 409 if a document with the ID exists already
    """
    check_new_doc_id(repo, doc_id)
    file_hash, _ = storage.save_file(pdf, "pdf")
    return repo.insert_file(FileCreate(
        id=file_hash,
        filename=f"{file_hash}.pdf",
        doc_id=doc_id,
        file_type="pdf",
        file_size=len(pdf),
        label=doc_id,
        doc_collections=[collection or INBOX_COLLECTION],
        doc_metadata=dict(doc_metadata or {}),
        file_metadata={"original_filename": f"{doc_id}.pdf", "upload_source": "from_images", **(file_metadata or {})},
        created_by=user.get("username"),
    ))


def _file_repository() -> FileRepository:
    return FileRepository(get_db())


def _file_storage() -> FileStorage:
    return get_file_storage()


@job_type(FROM_IMAGES_JOB_TYPE, title="PDF from images", roles=None, params_model=FromImagesParams, resumable=True)
async def run_from_images(ctx: JobContext, params: FromImagesParams) -> dict[str, JsonValue]:
    """Build the PDF from the staged images and store it as a new document; the result is a `FromImagesResult`."""
    directory = staging_dir(params.staging)
    try:
        if ctx.has_step(STORED_STEP):
            stored_result = FromImagesResult.model_validate(ctx.step(STORED_STEP))
            return (await _extract(ctx, params, stored_result)).model_dump(mode="json")
        user = job_user(ctx.job)
        repo, storage = _file_repository(), _file_storage()
        await ctx.report(phase_code="pdf_from_images.phases.reading_images")
        ordered = await asyncio.to_thread(collect_images, params, directory, limits())
        if params.rotations is not None and len(params.rotations) != len(ordered.images):
            raise FromImagesError(f"{len(params.rotations)} rotations were given for {len(ordered.images)} images", 400)
        pages = [
            ImagePage(image.path, image.name, params.rotations[i] if params.rotations else 0)
            for i, image in enumerate(ordered.images)
        ]
        await ctx.report(done=0, total=len(pages), unit="images", phase_code="pdf_from_images.phases.building_pdf")

        def progress(done: int, total: int) -> None:
            ctx.check_cancelled()
            ctx.report_threadsafe(done=done, total=total, unit="images", phase_code="pdf_from_images.phases.building_pdf")

        def build() -> tuple[BuildResult, dict[str, FieldValue]]:
            fields = check_values(params.metadata, params.variant)
            values = metadata_values(params.metadata, fields)
            title = params.title or _text_value(values.get("core.title"))
            result = build_pdf(pages, params.doc_id, lambda count: page_labels(params, count), title, default_dpi(), progress=progress)
            result.pdf = apply_metadata(result.pdf, values, fields)
            return result, to_doc_metadata(values, fields)

        try:
            built, doc_metadata = await asyncio.to_thread(build)
        except (ImageError, MetadataError, ValueError) as e:
            raise FromImagesError(str(e), 400) from e
        ctx.check_cancelled()
        stored = store_new_pdf(repo, storage, built.pdf, params.doc_id, params.collection, user, {
            "images": [image.name for image in ordered.images],
            "page_labels": list(built.labels),
        }, doc_metadata=doc_metadata)
        logger.info(f"Created PDF {stored.stable_id} of document {params.doc_id} from {len(pages)} images")
        result = FromImagesResult(stable_id=stored.stable_id, doc_id=params.doc_id, pages=built.pages, labels=built.labels, skipped=ordered.skipped)
        try:
            await ctx.save_step(STORED_STEP, result.model_dump(mode="json"))
        except JobCancelled:
            pass  # the PDF is stored: a cancel no longer applies
        shutil.rmtree(directory, ignore_errors=True)
        return (await _extract(ctx, params, result)).model_dump(mode="json")
    except (FromImagesError, JobCancelled):
        shutil.rmtree(directory, ignore_errors=True)
        raise


async def _extract(ctx: JobContext, params: FromImagesParams, result: FromImagesResult) -> FromImagesResult:
    """Run the requested extraction from the stored PDF; a failure is reported in the result, since the PDF is kept."""
    if params.extract is None:
        return result
    options: dict[str, Any] = {"collection": params.collection or INBOX_COLLECTION}
    if params.variant:
        options["variant_id"] = params.variant
    options.update(params.extract.options)
    try:
        response = await extract_in_job(ctx, params.extract.extractor, result.stable_id, options, job_user(ctx.job), base_url=params.base_url)
    except ExtractJobError as e:
        logger.warning(f"Extraction from the new PDF {result.stable_id} failed: {e}")
        return result.model_copy(update={"extraction_error": str(e), "extraction_error_detail": e.user_message})
    return result.model_copy(update={"xml": response.xml})


async def submit_from_images_job(manager: JobManager, params: FromImagesParams, user: dict[str, Any]) -> Job:
    """
    Submit a `files.from-images` job of the user.

    Raises:
        FromImagesError: with the status of a refused submit
    """
    try:
        return await manager.submit(FROM_IMAGES_JOB_TYPE, params, owner=user["username"])
    except JobQueueError as e:
        raise FromImagesError(e.message, e.status_code) from e


__all__ = [
    "FROM_IMAGES_JOB_TYPE",
    "LABEL_SCHEMES",
    "FromImagesError",
    "ExtractAfter",
    "FromImagesParams",
    "FromImagesResult",
    "StagedFile",
    "check_new_doc_id",
    "check_upload_name",
    "collect_images",
    "limits",
    "new_staging_dir",
    "staging_dir",
    "store_new_pdf",
    "submit_from_images_job",
]
