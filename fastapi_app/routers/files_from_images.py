"""
PDFs from images and printed copies.

- `POST /api/v1/files/from-images`: stage uploaded images (or ZIP archives) and submit a
  `files.from-images` job that builds a PDF from them and stores it as a new document.
- `GET /api/v1/files/{document_id}/print`: a copy of a PDF with a margin stamp (document ID and
  page label) on every page, for printing. The stored PDF stays unchanged.
"""

import json
import re
import shutil
from pathlib import Path
from typing import Any, Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import Response
from fastapi_jobqueue import Job, JobManager

from ..config import get_settings
from ..lib.core.dependencies import get_file_repository, get_file_storage, require_authenticated_user
from ..lib.jobs import get_job_manager
from ..lib.pdf_from_images import (
    LABEL_SCHEMES,
    FromImagesError,
    FromImagesParams,
    StagedFile,
    check_new_doc_id,
    check_upload_name,
    new_staging_dir,
    stamp_pdf,
    submit_from_images_job,
)
from ..lib.metadata import FieldValue
from ..lib.pdf_from_images.metadata import MetadataError, check_values
from ..lib.pdf_from_images.service import ExtractAfter, limits
from ..lib.permissions.access_control import check_file_access
from ..lib.permissions.user_utils import user_has_collection_access
from ..lib.repository.file_repository import FileRepository
from ..lib.storage.file_storage import FileStorage
from ..lib.utils.collection_utils import validate_collection
from ..lib.utils.logging_utils import get_logger

logger = get_logger(__name__)
router = APIRouter(prefix="/files", tags=["files"])

_CHUNK = 1024 * 1024


def _http_error(error: FromImagesError) -> HTTPException:
    return HTTPException(status_code=error.status_code, detail=str(error))


def _json_list(value: str | None, name: str, item_type: type) -> list[Any] | None:
    """A JSON array form field, None if empty.

    Raises:
        HTTPException: 400 if it is not an array of `item_type`
    """
    if value is None or not value.strip():
        return None
    try:
        parsed = json.loads(value)
    except json.JSONDecodeError as e:
        raise HTTPException(status_code=400, detail=f"{name} must be a JSON array") from e
    if not isinstance(parsed, list) or not all(isinstance(item, item_type) and not isinstance(item, bool) for item in parsed):
        raise HTTPException(status_code=400, detail=f"{name} must be a JSON array of {item_type.__name__}")
    return parsed


def _json_object(value: str | None, name: str) -> dict[str, FieldValue]:
    """A JSON object form field, empty if not given.

    Raises:
        HTTPException: 400 if it is not a JSON object
    """
    if value is None or not value.strip():
        return {}
    try:
        parsed = json.loads(value)
    except json.JSONDecodeError as e:
        raise HTTPException(status_code=400, detail=f"{name} must be a JSON object") from e
    if not isinstance(parsed, dict):
        raise HTTPException(status_code=400, detail=f"{name} must be a JSON object")
    return parsed


@router.post("/from-images", response_model=Job, status_code=202)
async def create_pdf_from_images(
    http_request: Request,
    files: list[UploadFile] = File(..., description="Images (JPEG, PNG, TIFF, WebP, HEIC, BMP, GIF) or ZIP archives of images"),
    doc_id: str = Form(..., description="ID of the new document; must not exist yet"),
    collection: str | None = Form(None, description="Collection of the new document (default: the inbox)"),
    order: Literal["name", "given"] = Form("name", description="Page order: natural order of the file names, or the order of the upload"),
    labels: str | None = Form(None, description="JSON array with a label per page, e.g. [\"1r\", \"1v\"]"),
    label_scheme: str | None = Form(None, description="Page label scheme if no labels are given: numbers or recto-verso"),
    rotations: str | None = Form(None, description="JSON array with a clockwise rotation (0, 90, 180, 270) per image, in page order"),
    title: str | None = Form(None, description="Title for the PDF metadata (a `core.title` value in `metadata` takes precedence)"),
    variant: str | None = Form(None, description="Variant whose metadata fields `metadata` refers to"),
    metadata: str | None = Form(None, description="JSON object with values by metadata field id, written into the PDF's XMP"),
    extractor: str | None = Form(None, description="Extractor to run on the new PDF (its TEI document is the result's `xml`)"),
    extractor_options: str | None = Form(None, description="JSON object with the extractor's options; collection and variant_id default to those of the upload"),
    repo: FileRepository = Depends(get_file_repository),
    manager: JobManager = Depends(get_job_manager),
    user: dict[str, Any] = Depends(require_authenticated_user),
) -> Job:
    """
    Build a PDF from images and store it as the first file of a new document, as a job (type
    `files.from-images`) whose result is `{stable_id, doc_id, pages, labels, skipped, xml,
    extraction_error}`. With `extractor`, the job extracts from the new PDF as its last step; if
    that fails, the PDF is kept and `extraction_error` says why.

    JPEG data is embedded unchanged, other formats losslessly; page labels become the PDF's page
    labels; the document ID and the `metadata` values (by id of the metadata fields of `variant`)
    are written to the PDF's metadata. Entries of ZIP archives that are no images are skipped and listed in `skipped`. Rejected at once: an existing document ID (409), a
    collection the user cannot access (403), invalid parameters, unknown metadata fields or files
    other than images and ZIP archives (400), uploads over the limits of the configuration (413).
    """
    try:
        doc_id = check_new_doc_id(repo, doc_id)
    except FromImagesError as e:
        raise _http_error(e) from e
    settings = get_settings()
    if collection:
        if not validate_collection(collection, settings.db_dir):
            raise HTTPException(status_code=400, detail=f"Unknown collection: {collection}")
        if not user_has_collection_access(user, collection, settings.db_dir):
            raise HTTPException(status_code=403, detail=f"No access to collection: {collection}")
    if label_scheme and label_scheme not in LABEL_SCHEMES:
        raise HTTPException(status_code=400, detail=f"Unknown label scheme '{label_scheme}', expected one of: {', '.join(LABEL_SCHEMES)}")
    label_list = _json_list(labels, "labels", str)
    rotation_list = _json_list(rotations, "rotations", int)
    if rotation_list and any(r % 90 for r in rotation_list):
        raise HTTPException(status_code=400, detail="Rotations must be multiples of 90 degrees")
    metadata_values = _json_object(metadata, "metadata")
    extract_options = _json_object(extractor_options, "extractor_options")
    try:
        check_values(metadata_values, variant or None)
    except MetadataError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    if not files:
        raise HTTPException(status_code=400, detail="No files")
    for upload in files:
        try:
            check_upload_name(upload.filename or "")
        except FromImagesError as e:
            raise _http_error(e) from e

    upload_limits = limits()
    directory = new_staging_dir()
    staged: list[StagedFile] = []
    total = 0
    try:
        for index, upload in enumerate(files):
            name = upload.filename or f"file-{index}"
            suffix = re.sub(r"[^a-z0-9.]", "", ("." + name.rsplit(".", 1)[-1].lower()) if "." in name else "")
            stored = f"{index:05d}{suffix}"
            with (directory / stored).open("wb") as out:
                while chunk := await upload.read(_CHUNK):
                    total += len(chunk)
                    if total > upload_limits.max_total_bytes:
                        raise HTTPException(status_code=413, detail=f"The upload is larger than {upload_limits.max_total_bytes // (1024 * 1024)} MB")
                    out.write(chunk)
            staged.append(StagedFile(stored=stored, name=name))
        params = FromImagesParams(
            staging=directory.name,
            files=staged,
            doc_id=doc_id,
            collection=collection or None,
            order=order,
            labels=label_list,
            label_scheme=label_scheme or None,
            rotations=rotation_list,
            title=title or None,
            variant=variant or None,
            metadata=metadata_values,
            extract=ExtractAfter(extractor=extractor, options=extract_options) if extractor else None,
            base_url=str(http_request.base_url).rstrip("/"),
        )
        job = await submit_from_images_job(manager, params, user)
    except FromImagesError as e:
        _remove(directory)
        raise _http_error(e) from e
    except BaseException:
        _remove(directory)
        raise
    logger.info(f"Submitted job {job.id}: PDF of document {doc_id} from {len(staged)} uploaded files")
    return job


def _remove(directory: Path) -> None:
    shutil.rmtree(directory, ignore_errors=True)


@router.get("/{document_id}/print", response_class=Response)
def print_copy(
    document_id: str,
    repo: FileRepository = Depends(get_file_repository),
    storage: FileStorage = Depends(get_file_storage),
    user: dict[str, Any] = Depends(require_authenticated_user),
) -> Response:
    """
    A copy of a PDF for printing: every page gets a strip below it with the document ID and the
    page label (or page number), e.g. "EXAMPLE-1906-001 · 1v". The stored PDF is not changed.
    """
    file = repo.get_file_by_stable_id(document_id) or repo.get_file_by_id_or_stable_id(document_id)
    if file is None or file.file_type != "pdf":
        raise HTTPException(status_code=404, detail=f"PDF not found: {document_id}")
    if not check_file_access(file, user, "read"):
        raise HTTPException(status_code=403, detail="Access denied: You don't have permission to view this document")
    data = storage.read_file(file.id, "pdf")
    if data is None:
        raise HTTPException(status_code=404, detail=f"File content not found: {document_id}")
    stamped = stamp_pdf(data, file.doc_id)
    filename = re.sub(r"[^A-Za-z0-9._-]+", "_", file.doc_id) + "-print.pdf"
    return Response(stamped, media_type="application/pdf", headers={
        "Content-Disposition": f'attachment; filename="{filename}"',
        "Cache-Control": "no-store",
    })
