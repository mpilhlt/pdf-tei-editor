"""
Trash API router (#126): list, restore and purge deleted files.

- GET  /api/v1/files/trash   - the deleted files the user may restore, grouped by delete request
- POST /api/v1/files/restore - restore deleted files (users who could delete them)
- POST /api/v1/files/purge   - permanently delete files from the trash (admins)

The rules are in `lib/services/trash.py`.
"""

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException

from ..config import get_settings
from ..lib.core.dependencies import (
    get_file_repository,
    get_file_storage,
    get_session_id,
    get_session_manager,
    get_sse_service,
    require_admin_user,
    require_authenticated_user,
)
from ..lib.core.sessions import SessionManager
from ..lib.models.models_files import (
    PurgeFilesRequest,
    PurgeFilesResponse,
    RestoreFilesRequest,
    RestoreFilesResponse,
    TrashFileItem,
    TrashGroupItem,
    TrashListResponse,
)
from ..lib.permissions.acl_utils import user_is_admin
from ..lib.repository.file_repository import FileRepository
from ..lib.services.trash import content_exists, list_trash, purge_trash, restore_files, retention_days
from ..lib.sse.event_bus import get_event_bus
from ..lib.sse.sse_service import SSEService
from ..lib.sse.sse_utils import broadcast_to_other_sessions
from ..lib.storage.file_storage import FileStorage
from ..lib.utils.logging_utils import get_logger

logger = get_logger(__name__)
router = APIRouter(prefix="/files", tags=["files"])


def _utc(value: datetime | None) -> datetime | None:
    """SQLite timestamps are UTC without a time zone; send them with one."""
    return value.replace(tzinfo=timezone.utc) if value is not None and value.tzinfo is None else value


@router.get("/trash", response_model=TrashListResponse)
def get_trash(
    repo: FileRepository = Depends(get_file_repository),
    storage: FileStorage = Depends(get_file_storage),
    current_user: dict = Depends(require_authenticated_user),
) -> TrashListResponse:
    """
    The deleted files the current user may restore: files they could delete, in collections they
    can access (admins: all), grouped by delete request, most recently deleted first.
    """
    days = retention_days()
    groups = [
        TrashGroupItem(
            deletion_id=group.deletion_id,
            doc_id=group.doc_id,
            doc_label=group.doc_label,
            collections=group.collections,
            deleted_at=_utc(group.deleted_at),
            deleted_by=group.deleted_by,
            purge_at=_utc(group.deleted_at + timedelta(days=days)) if days and group.deleted_at else None,
            files=[
                TrashFileItem(
                    stable_id=f.stable_id,
                    file_type=f.file_type,
                    label=f.label,
                    variant=f.variant,
                    is_gold_standard=f.is_gold_standard,
                    restorable=content_exists(storage, f),
                )
                for f in group.files
            ],
        )
        for group in list_trash(repo, current_user, get_settings().db_dir)
    ]
    return TrashListResponse(groups=groups, retention_days=days, can_purge=user_is_admin(current_user))


@router.post("/restore", response_model=RestoreFilesResponse)
async def restore(
    body: RestoreFilesRequest,
    repo: FileRepository = Depends(get_file_repository),
    storage: FileStorage = Depends(get_file_storage),
    current_user: dict = Depends(require_authenticated_user),
    session_id: str = Depends(get_session_id),
    sse_service: SSEService = Depends(get_sse_service),
    session_manager: SessionManager = Depends(get_session_manager),
) -> RestoreFilesResponse:
    """
    Restore files from the trash: the files of the given delete requests that the user may
    restore, and the given single files. A restored TEI file brings back the deleted PDF of its
    document if the document has no other PDF. With `dry_run`, only the files that would come back
    are returned.

    Raises:
        HTTPException: 400 without files, 403 if the user may not restore a given single file
    """
    if not body.deletion_ids and not body.stable_ids:
        raise HTTPException(status_code=400, detail="No files to restore")
    try:
        result = restore_files(
            repo, storage, current_user, get_settings().db_dir,
            deletion_ids=body.deletion_ids, stable_ids=body.stable_ids, dry_run=body.dry_run,
        )
    except PermissionError as e:
        raise HTTPException(status_code=403, detail=str(e))
    restored = [f.stable_id for f in result.restored]
    if restored and not body.dry_run:
        broadcast_to_other_sessions(
            sse_service=sse_service,
            session_manager=session_manager,
            current_session_id=session_id,
            event_type="fileDataChanged",
            data={"reason": "files_restored", "stable_ids": restored},
            logger=logger,
        )
        event_bus = get_event_bus()
        for file in result.restored:
            await event_bus.emit("file.restored", stable_id=file.stable_id, doc_id=file.doc_id)
    return RestoreFilesResponse(
        restored=restored,
        gold_removed=result.gold_removed,
        missing_content=result.missing_content,
        dry_run=body.dry_run,
    )


@router.post("/purge", response_model=PurgeFilesResponse)
def purge(
    body: PurgeFilesRequest,
    repo: FileRepository = Depends(get_file_repository),
    storage: FileStorage = Depends(get_file_storage),
    current_user: dict = Depends(require_admin_user),
    session_id: str = Depends(get_session_id),
    sse_service: SSEService = Depends(get_sse_service),
    session_manager: SessionManager = Depends(get_session_manager),
) -> PurgeFilesResponse:
    """
    Permanently delete files from the trash (admins): the files of the given delete requests and
    the given single files, or with `all` the whole trash. Releases their stored content,
    permissions and bookmarks and emits `file.purged` for each.

    Raises:
        HTTPException: 400 without files
    """
    if not body.all and not body.deletion_ids and not body.stable_ids:
        raise HTTPException(status_code=400, detail="No files to purge")
    purged, result = purge_trash(
        repo, storage,
        deletion_ids=body.deletion_ids, stable_ids=body.stable_ids, everything=body.all, dry_run=body.dry_run,
    )
    if purged and not body.dry_run:
        logger.info(f"User {current_user.get('username')} purged {len(purged)} file(s) from the trash")
        broadcast_to_other_sessions(
            sse_service=sse_service,
            session_manager=session_manager,
            current_session_id=session_id,
            event_type="fileDataChanged",
            data={"reason": "files_purged", "stable_ids": purged},
            logger=logger,
        )
    return PurgeFilesResponse(
        purged=purged,
        files_deleted=result.details.get("files_deleted", 0),
        bytes_freed=result.bytes_freed,
        errors=result.errors,
        dry_run=body.dry_run,
    )
