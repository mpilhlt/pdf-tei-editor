"""
File list API router for FastAPI.

Implements GET /api/files/list - Returns document-centric file listing.

Key features:
- Database queries instead of filesystem scan
- Document-centric grouping (PDF + TEI files)
- Stable IDs in response
- Lock status integration
- Access control filtering
- Optional variant filtering
"""

from fastapi import APIRouter, Depends, Query, Request
from typing import Optional, Dict, List
from collections import defaultdict

from ..lib.core.database import DatabaseManager
from ..lib.repository.file_repository import FileRepository
from ..lib.models.models_files import (
    FileListResponseModel,
    DocumentGroupModel,
    FileItemModel,
    ArtifactModel
)
from ..lib.core.dependencies import (
    get_db,
    get_file_repository,
    get_current_user,
    get_session_id
)
from ..lib.core.locking import get_all_active_locks
from ..lib.permissions.access_control import DocumentAccessFilter
from ..lib.permissions.user_utils import get_user_collections
from ..config import get_settings
from ..lib.services.revision_verification import verification_states
from ..lib.utils.logging_utils import get_logger


logger = get_logger(__name__)
router = APIRouter(prefix="/files", tags=["files"])


@router.get("/list", response_model=FileListResponseModel)
def list_files(
    request: Request,
    variant: Optional[str] = Query(None, description="Filter by variant"),
    refresh: bool = Query(False, description="Force refresh (deprecated in FastAPI)"),
    repo: FileRepository = Depends(get_file_repository),
    session_id: Optional[str] = Depends(get_session_id),
    current_user: Optional[dict] = Depends(get_current_user)
) -> FileListResponseModel:
    """
    List all files grouped by document.

    Returns files in simplified document-centric structure:
    - One entry per document (doc_id)
    - Source file (PDF or primary XML) + flattened artifacts array
    - Lock information for each file
    - Access control filtering applied
    - Stable IDs throughout

    Note: 'refresh' parameter ignored - database is always current.

    Args:
        variant: Optional variant filter (e.g., "grobid")
        refresh: Deprecated parameter (ignored)
        repo: File repository (injected)
        session_id: Current session ID (injected)
        current_user: Current user dict (injected)

    Returns:
        FileListResponseModel with files property containing List of DocumentGroupModel objects
    """
    logger.debug(f"Listing files - variant={variant}, user={current_user}")

    # Get all non-deleted files from database
    all_files = repo.list_files(include_deleted=False)

    logger.debug(f"Found {len(all_files)} total files")

    # The only PDF of a document in the list is its canonical PDF (see `listed_file_sql`).
    # Both lookups replace per-document queries, which made the request take many seconds.
    canonical_pdfs = {f.doc_id: f for f in all_files if f.file_type == 'pdf'}
    document_pdfs = repo.get_all_document_pdfs()

    # Group files by doc_id
    documents_map: Dict[str, DocumentGroupModel] = {}

    for file_metadata in all_files:
        doc_id = file_metadata.doc_id

        # Initialize document group if not exists
        if doc_id not in documents_map:
            # Get PDF file for this document to get collections/metadata
            pdf_file = canonical_pdfs.get(doc_id)

            if pdf_file:
                # Normal case: document has a PDF source
                source_item = _build_file_item(pdf_file)
                documents_map[doc_id] = DocumentGroupModel(
                    doc_id=doc_id,
                    collections=pdf_file.doc_collections or [],
                    doc_metadata=pdf_file.doc_metadata or {},
                    source=source_item,
                    artifacts=[],
                    pdfs=[_build_file_item(pdf) for pdf in document_pdfs.get(doc_id, [])],
                )
            else:
                # Standalone file case (e.g., RNG schema) - file is its own source
                # This handles XML-to-XML extractions that don't have a PDF source
                source_item = _build_file_item(file_metadata)

                # For standalone files with variants, create an artifact entry for filtering
                # This allows variant filtering to work (e.g., filter by "rng")
                artifacts = []
                if file_metadata.variant:
                    # Create artifact from the source file for filtering purposes
                    artifact = _build_artifact(file_metadata)
                    artifacts.append(artifact)

                documents_map[doc_id] = DocumentGroupModel(
                    doc_id=doc_id,
                    collections=file_metadata.doc_collections or [],
                    doc_metadata=file_metadata.doc_metadata or {},
                    source=source_item,
                    artifacts=artifacts
                )

        doc_group = documents_map[doc_id]

        # Skip source files (already added as source above)
        if file_metadata.file_type == 'pdf':
            continue

        # Skip standalone files that are their own source (already added as source + artifact if variant exists)
        if doc_group.source.id == file_metadata.stable_id:
            continue

        # Build artifact for TEI and RNG files
        if file_metadata.file_type in ['tei', 'rng']:
            artifact = _build_artifact(file_metadata)
            doc_group.artifacts.append(artifact)

    logger.debug(f"Grouped into {len(documents_map)} documents")

    # Versions that a (non-deleted) version was copied from are frozen
    frozen_ids = {f.parent_stable_id for f in all_files if f.parent_stable_id}
    # Revision hash chain state of the TEI versions, from the cached hash columns (#207)
    states = verification_states(all_files)
    for doc_group in documents_map.values():
        for artifact in doc_group.artifacts:
            artifact.is_frozen = artifact.id in frozen_ids
            artifact.verification = states.get(artifact.id)

    # Apply variant filtering if specified
    if variant is not None:
        documents_map = _apply_variant_filtering(documents_map, variant)
        logger.debug(f"After variant filter: {len(documents_map)} documents")

    # Add lock information (local + remote)
    settings = get_settings()
    try:
        active_locks = get_all_active_locks(settings.db_dir, logger)
        _add_lock_info(documents_map, active_locks, session_id)
    except Exception as e:
        logger.error(f"Error getting lock info: {e}")
        # Continue without lock info
    try:
        _add_remote_lock_info(documents_map, repo)
    except Exception as e:
        logger.error(f"Error getting remote lock info: {e}")

    # Apply collection-based filtering first
    settings = get_settings()
    accessible_collections = get_user_collections(current_user, settings.db_dir)

    if accessible_collections is not None:
        # User has limited collection access - filter documents and their collection lists
        logger.debug(f"Filtering by collections: {accessible_collections}")
        files_data = []
        for doc_group in documents_map.values():
            doc_collections = doc_group.collections or []
            # Filter collections to only those the user can access
            accessible_doc_collections = [col for col in doc_collections if col in accessible_collections]

            # Only include document if user has access to at least one of its collections
            if accessible_doc_collections:
                # Update the document's collections list to only show accessible collections
                doc_group.collections = accessible_doc_collections
                files_data.append(doc_group)
        logger.debug(f"After collection filtering: {len(files_data)} documents")
    else:
        # User has access to all collections (admin or wildcard)
        files_data = list(documents_map.values())
        logger.debug(f"User has access to all collections")

    # Apply document-level access control filtering
    files_data = DocumentAccessFilter.filter_files_by_access(files_data, current_user)

    logger.debug(f"After access control: {len(files_data)} documents")

    return FileListResponseModel(files=files_data)


def _build_file_item(file_metadata) -> FileItemModel:
    """
    Build FileItemModel from FileMetadata (for source files).

    Args:
        file_metadata: FileMetadata model

    Returns:
        FileItemModel with stable_id as id, label from file.label, doc_metadata.title, doc_id, or filename
    """
    # Priority: file.label > doc_metadata.title > doc_id > filename
    label = None

    if file_metadata.label and file_metadata.label.lower() not in ['untitled', 'unknown title']:
        label = file_metadata.label
    elif file_metadata.doc_metadata and isinstance(file_metadata.doc_metadata, dict):
        title = file_metadata.doc_metadata.get('title', '')
        if title and title.lower() not in ['untitled', 'unknown title']:
            label = title

    # Fallback to doc_id or filename
    if not label:
        if file_metadata.doc_id:
            label = file_metadata.doc_id
        else:
            # Remove extension from filename
            import os
            label = os.path.splitext(file_metadata.filename)[0]

    return FileItemModel(
        id=file_metadata.stable_id,
        filename=file_metadata.filename,
        file_type=file_metadata.file_type,
        label=label,
        file_size=file_metadata.file_size or 0,
        created_at=file_metadata.created_at,
        updated_at=file_metadata.updated_at,
        created_by=file_metadata.created_by  # Owner for access control
    )


def _build_artifact(file_metadata) -> ArtifactModel:
    """
    Build ArtifactModel from FileMetadata (for TEI artifacts).

    Args:
        file_metadata: FileMetadata model

    Returns:
        ArtifactModel with all required fields, content hash stored as private attribute
    """
    # Extract label - prefer metadata label (edition title), with smart fallbacks
    if file_metadata.label and file_metadata.label.lower() not in ['untitled', 'unknown title']:
        label = file_metadata.label
    elif file_metadata.is_gold_standard:
        label = f"Gold ({file_metadata.variant})" if file_metadata.variant else "Gold"
    else:
        # Fallback to doc_id or filename
        if file_metadata.doc_id:
            label = file_metadata.doc_id
        else:
            import os
            label = os.path.splitext(file_metadata.filename)[0]

    artifact = ArtifactModel(
        id=file_metadata.stable_id,
        filename=file_metadata.filename,
        file_type=file_metadata.file_type,
        label=label,
        file_size=file_metadata.file_size or 0,
        created_at=file_metadata.created_at,
        updated_at=file_metadata.updated_at,
        variant=file_metadata.variant,
        version=file_metadata.version,
        is_gold_standard=file_metadata.is_gold_standard,
        status=file_metadata.status,
        is_locked=False,  # Will be updated later
        access_control=None,  # Will be updated later if needed
        created_by=file_metadata.created_by,  # Owner for access control
        parent_id=file_metadata.parent_stable_id,
        pdf_id=file_metadata.pdf_stable_id
    )

    # Store content hash as private attribute for internal use (e.g., locking)
    artifact._content_hash = file_metadata.id  # type: ignore

    return artifact


def _add_remote_lock_info(
    documents: Dict[str, DocumentGroupModel],
    repo: FileRepository,
) -> None:
    """Mark artifacts as locked if a non-expired remote lock exists for them.

    Remote lock state is populated during WebDAV sync and stored in
    sync_metadata['remote_locks'].  Artifacts already marked locked by the
    local lock check are left unchanged.

    Args:
        documents: Dict of doc_id -> DocumentGroupModel (modified in place).
        repo: File repository used to read the remote lock cache.
    """
    from datetime import datetime, timezone
    _REMOTE_LOCK_TTL_SECONDS = 90 + 360

    remote_locks = repo.get_remote_locks()
    if not remote_locks:
        return

    now = datetime.now(timezone.utc)
    for doc_group in documents.values():
        for artifact in doc_group.artifacts:
            if artifact.is_locked:
                continue  # already locked locally
            lock_info = remote_locks.get(artifact.id)
            if not lock_info:
                continue
            updated_at_str = lock_info.get("updated_at") or lock_info.get("acquired_at", "")
            if not updated_at_str:
                continue
            try:
                updated_at = datetime.fromisoformat(updated_at_str)
                if updated_at.tzinfo is None:
                    updated_at = updated_at.replace(tzinfo=timezone.utc)
                age_seconds = (now - updated_at).total_seconds()
                if age_seconds < _REMOTE_LOCK_TTL_SECONDS:
                    artifact.is_locked = True
            except (ValueError, TypeError):
                continue


def _apply_variant_filtering(
    documents: Dict[str, DocumentGroupModel],
    variant: str
) -> Dict[str, DocumentGroupModel]:
    """
    Filter documents to only those with artifacts matching the specified variant.

    Args:
        documents: Dict of doc_id -> DocumentGroupModel
        variant: Variant name to filter by

    Returns:
        Filtered dict with only matching documents
    """
    filtered = {}
    for doc_id, doc_group in documents.items():
        # Check if any artifact has the matching variant
        has_variant = any(
            artifact.variant == variant
            for artifact in doc_group.artifacts
        )
        if has_variant:
            filtered[doc_id] = doc_group
    return filtered


def _add_lock_info(
    documents: Dict[str, DocumentGroupModel],
    active_locks: Dict[str, str],
    session_id: Optional[str]
) -> None:
    """
    Add lock status to artifacts in document groups (modifies in place).

    Args:
        documents: Dict of doc_id -> DocumentGroupModel
        active_locks: Dict of content_hash -> session_id
        session_id: Current session ID
    """
    for doc_group in documents.values():
        for artifact in doc_group.artifacts:
            if artifact.id in active_locks and active_locks[artifact.id] != session_id:
                artifact.is_locked = True
