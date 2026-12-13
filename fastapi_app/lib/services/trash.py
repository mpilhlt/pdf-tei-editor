"""
The trash of deleted files (#126).

Deleting a file moves it to the trash (`deleted = 1`, see `routers/files_delete.py`): it keeps its
stored content, permissions and bookmarks, and records when, by whom and in which delete request
(`deletion_id`) it was deleted. From the trash, a file is

- restored (`restore_files()`): by the users who could delete it,
- purged (`purge_trash()`): by admins, or automatically `files.trash.retention-days` after it was
  deleted (`purge_expired()`, run daily by `trash_retention_task()` and by the garbage collection).

Restore rules: the files of one delete request come back together; a restored TEI file brings back
the deleted PDF of its document if the document has no other PDF; a restored gold standard version
becomes a normal version if its document and variant have another gold standard meanwhile. Files
whose content is missing from the storage (deleted before the trash existed) cannot be restored.
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import AsyncIterator, Iterable
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi_app.lib.core.gc_registry import GcResult
from fastapi_app.lib.models.models import FileMetadata, FileUpdate
from fastapi_app.lib.permissions.access_control import check_file_access
from fastapi_app.lib.permissions.acl_utils import user_is_admin
from fastapi_app.lib.permissions.user_utils import get_user_collections
from fastapi_app.lib.repository.file_repository import FileRepository
from fastapi_app.lib.storage.file_gc import purge_files
from fastapi_app.lib.storage.file_storage import FileStorage
from fastapi_app.lib.utils.config_utils import get_config

logger = logging.getLogger(__name__)

RETENTION_CONFIG_KEY = "files.trash.retention-days"
DEFAULT_RETENTION_DAYS = 30
RETENTION_CHECK_INTERVAL = 3600.0
"""Seconds between the checks whether the daily retention purge is due"""
RETENTION_RUN_INTERVAL = timedelta(days=1)
LAST_PURGE_KEY = "trash_last_retention_purge"
"""Key in the `sync_metadata` table: time of the last retention purge (any worker)"""


def retention_days() -> int:
    """The configured retention of the trash in days; 0 keeps deleted files until they are purged by hand."""
    try:
        return max(0, int(get_config().get(RETENTION_CONFIG_KEY, default=DEFAULT_RETENTION_DAYS) or 0))
    except (TypeError, ValueError):
        return DEFAULT_RETENTION_DAYS


def retention_cutoff(now: datetime | None = None) -> datetime | None:
    """Files deleted before this time are due for purging; None if the retention is off."""
    days = retention_days()
    if days == 0:
        return None
    return (now or datetime.now(timezone.utc)) - timedelta(days=days)


@dataclass
class TrashGroup:
    """The files of one delete request that the user may see."""

    deletion_id: str
    doc_id: str
    doc_label: str
    collections: list[str]
    deleted_at: datetime | None
    deleted_by: str | None
    files: list[FileMetadata] = field(default_factory=list)


@dataclass
class RestoreResult:
    """What a restore brought back (or would bring back in a dry run)."""

    restored: list[FileMetadata] = field(default_factory=list)
    gold_removed: list[str] = field(default_factory=list)
    """stable_ids of restored gold standard versions that became normal versions"""
    missing_content: list[str] = field(default_factory=list)
    """stable_ids of files that cannot be restored because their content is gone"""


class _DocInfo:
    """Collections and title of documents, from all their PDFs including deleted ones, cached."""

    def __init__(self, repo: FileRepository):
        self.repo = repo
        self._pdfs: dict[str, list[FileMetadata]] = {}

    def pdfs(self, doc_id: str) -> list[FileMetadata]:
        if doc_id not in self._pdfs:
            self._pdfs[doc_id] = [
                f for f in self.repo.get_files_by_doc_id(doc_id, include_deleted=True, include_all_pdfs=True)
                if f.file_type == "pdf"
            ]
        return self._pdfs[doc_id]

    def _main_pdf(self, doc_id: str) -> FileMetadata | None:
        pdfs = self.pdfs(doc_id)
        live = [p for p in pdfs if not p.deleted]
        return (live or pdfs or [None])[-1]

    def collections(self, file: FileMetadata) -> list[str]:
        pdf = self._main_pdf(file.doc_id)
        return list((pdf.doc_collections if pdf else None) or file.doc_collections or [])

    def title(self, doc_id: str) -> str:
        pdf = self._main_pdf(doc_id)
        title = (pdf.doc_metadata or {}).get("title") if pdf else None
        return str(title or (pdf.label if pdf else None) or doc_id)


def _may_restore(file: FileMetadata, user: dict, docs: _DocInfo, user_collections: list[str] | None) -> bool:
    """Whether the user may see and restore a deleted file: may delete it and access its collection."""
    if user_is_admin(user):
        return True
    if not check_file_access(file, user, "delete"):
        return False
    if user_collections is None:
        return True
    return any(c in user_collections for c in docs.collections(file))


def content_exists(storage: FileStorage, file: FileMetadata) -> bool:
    """Whether the stored content of a file exists."""
    path = storage.get_file_path(file.id, file.file_type)
    return bool(path and path.exists())


def list_trash(repo: FileRepository, user: dict, db_dir: Path) -> list[TrashGroup]:
    """
    The deleted files the user may restore, grouped by delete request, most recent first.

    Args:
        repo: File repository
        user: The current user
        db_dir: The db directory (projects, for the collection access)

    Returns:
        One group per delete request with at least one file the user may see
    """
    docs = _DocInfo(repo)
    user_collections = get_user_collections(user, db_dir)
    groups: dict[str, TrashGroup] = {}
    for file in repo.get_deleted_files():
        if not _may_restore(file, user, docs, user_collections):
            continue
        deletion_id = file.deletion_id or f"file:{file.stable_id}"
        group = groups.get(deletion_id)
        if group is None:
            group = groups[deletion_id] = TrashGroup(
                deletion_id=deletion_id,
                doc_id=file.doc_id,
                doc_label=docs.title(file.doc_id),
                collections=docs.collections(file),
                deleted_at=file.deleted_at,
                deleted_by=file.deleted_by,
            )
        group.files.append(file)
    for group in groups.values():
        # PDF first, then the TEI files by version label
        group.files.sort(key=lambda f: (f.file_type != "pdf", f.label or "", f.stable_id))
    return list(groups.values())


def _select(repo: FileRepository, deletion_ids: Iterable[str], stable_ids: Iterable[str]) -> list[FileMetadata]:
    """The deleted files of the given delete requests and stable_ids, without duplicates."""
    selected: dict[str, FileMetadata] = {}
    for deletion_id in deletion_ids:
        if deletion_id.startswith("file:"):
            stable_ids = [*stable_ids, deletion_id[len("file:"):]]
            continue
        for file in repo.get_files_by_deletion_id(deletion_id):
            selected[file.stable_id] = file
    for stable_id in stable_ids:
        file = repo.get_file_by_stable_id(stable_id, include_deleted=True)
        if file is not None and file.deleted:
            selected[file.stable_id] = file
    return list(selected.values())


def _required_pdf(file: FileMetadata, docs: _DocInfo, selected: dict[str, FileMetadata]) -> FileMetadata | None:
    """The deleted PDF that a restored TEI file needs, if its document would otherwise have no PDF."""
    if file.file_type != "tei":
        return None
    pdfs = docs.pdfs(file.doc_id)
    if not pdfs or any(not p.deleted or p.stable_id in selected for p in pdfs):
        return None
    own = next((p for p in pdfs if p.stable_id == file.pdf_stable_id), None)
    return own or max(pdfs, key=lambda p: (p.deleted_at or datetime.min, p.created_at))


def restore_files(
    repo: FileRepository,
    storage: FileStorage,
    user: dict,
    db_dir: Path,
    deletion_ids: Iterable[str] = (),
    stable_ids: Iterable[str] = (),
    dry_run: bool = False,
) -> RestoreResult:
    """
    Restore files from the trash.

    Args:
        repo: File repository
        storage: File storage
        user: The current user
        db_dir: The db directory
        deletion_ids: Delete requests whose files the user may see are restored
        stable_ids: Single files to restore
        dry_run: Only report what would be restored

    Returns:
        The restored files (the PDFs they need included), demoted gold versions, files without content

    Raises:
        PermissionError: If the user may not restore one of the given files
    """
    docs = _DocInfo(repo)
    user_collections = get_user_collections(user, db_dir)
    requested_ids = set(stable_ids)
    selected: dict[str, FileMetadata] = {}
    for file in _select(repo, deletion_ids, requested_ids):
        if _may_restore(file, user, docs, user_collections):
            selected[file.stable_id] = file
        elif file.stable_id in requested_ids:
            raise PermissionError(f"Insufficient permissions to restore {file.stable_id}")
    # The PDF a restored TEI file needs comes back with it
    for file in list(selected.values()):
        pdf = _required_pdf(file, docs, selected)
        if pdf is not None:
            selected[pdf.stable_id] = pdf

    result = RestoreResult()
    # PDFs first, so that the TEI files have their PDF when they come back
    for file in sorted(selected.values(), key=lambda f: f.file_type != "pdf"):
        if not content_exists(storage, file):
            result.missing_content.append(file.stable_id)
            continue
        demote = file.is_gold_standard and _has_other_gold(repo, file)
        if demote:
            result.gold_removed.append(file.stable_id)
        if dry_run:
            result.restored.append(file)
            continue
        restored = repo.undelete_file(file.id, stable_id=file.stable_id)
        if demote:
            restored = repo.update_file(file.id, FileUpdate(is_gold_standard=False), stable_id=file.stable_id)
        logger.info(f"Restored {file.stable_id} ({file.file_type}, doc {file.doc_id}) from the trash")
        result.restored.append(restored)
    return result


def _has_other_gold(repo: FileRepository, file: FileMetadata) -> bool:
    """Whether the document and variant of a file have a (non-deleted) gold standard version."""
    return any(
        f.is_gold_standard and f.stable_id != file.stable_id and (f.variant or None) == (file.variant or None)
        for f in repo.get_files_by_doc_id(file.doc_id)
        if f.file_type == "tei"
    )


def purge_trash(
    repo: FileRepository,
    storage: FileStorage,
    deletion_ids: Iterable[str] = (),
    stable_ids: Iterable[str] = (),
    everything: bool = False,
    dry_run: bool = False,
) -> tuple[list[str], GcResult]:
    """
    Permanently delete files from the trash (admins only; the caller checks the role).

    Args:
        repo: File repository
        storage: File storage
        deletion_ids: Delete requests to purge
        stable_ids: Single files to purge
        everything: Empty the whole trash
        dry_run: Only report what would be purged

    Returns:
        The stable_ids of the (to be) purged files and the purge result
    """
    files = repo.get_deleted_files() if everything else _select(repo, deletion_ids, stable_ids)
    stable_id_list = [f.stable_id for f in files]
    if dry_run:
        return stable_id_list, GcResult(items_deleted=len(files))
    logger.info(f"Purging {len(files)} file(s) from the trash")
    return stable_id_list, purge_files(repo, storage, files)


def purge_expired(repo: FileRepository, storage: FileStorage, now: datetime | None = None) -> int:
    """
    Purge the files deleted longer ago than the retention; returns the number of purged files.

    Args:
        repo: File repository
        storage: File storage
        now: The current time (tests)
    """
    cutoff = retention_cutoff(now)
    if cutoff is None:
        return 0
    files = repo.get_deleted_files_for_gc(deleted_before=cutoff)
    if not files:
        return 0
    logger.info(f"Purging {len(files)} file(s) deleted more than {retention_days()} days ago from the trash")
    return purge_files(repo, storage, files).items_deleted


def claim_retention_run(repo: FileRepository, now: datetime | None = None) -> bool:
    """Whether this worker runs the daily retention purge now (the last run of any worker is a day ago)."""
    return repo.claim_periodic_run(LAST_PURGE_KEY, RETENTION_RUN_INTERVAL, now or datetime.now(timezone.utc))


def run_retention_purge(repo: FileRepository, storage: FileStorage) -> int:
    """The daily retention purge, if it is due; returns the number of purged files."""
    if retention_days() == 0 or not claim_retention_run(repo):
        return 0
    return purge_expired(repo, storage)


@asynccontextmanager
async def trash_retention_task(interval: float = RETENTION_CHECK_INTERVAL) -> AsyncIterator[None]:
    """While the context is open (the app lifespan), purge expired files from the trash once a day."""
    import anyio.to_thread

    from fastapi_app.lib.core.dependencies import get_db, get_file_repository, get_file_storage

    async def run() -> None:
        while True:
            try:
                # In an AnyIO worker thread, so that the purge can emit `file.purged`
                await anyio.to_thread.run_sync(run_retention_purge, get_file_repository(get_db()), get_file_storage())
            except Exception:
                logger.exception("Could not purge expired files from the trash")
            await asyncio.sleep(interval)

    task = asyncio.create_task(run(), name="trash-retention")
    try:
        yield
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
