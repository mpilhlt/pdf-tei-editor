"""
Garbage-collection tasks of the file repository and storage (see ``lib/core/gc_registry.py``).

Tasks, in run order:

- ``deleted-files``: purge files in the trash deleted before ``deleted_before`` (records, physical files, permissions)
- ``superseded-pdfs``: purge PDFs that no file record references and that are not the canonical PDF of their document
- ``orphaned-storage-files``: delete storage files without a database record, remove empty shard dirs
- ``duplicate-entries``: remove duplicate database records (no dry run)
- ``tei-collections``: sync the collections of TEI files with their PDF (no dry run)
- ``inbox-assignment``: assign ``_inbox`` to files without a collection (no dry run)
- ``orphaned-xml``: purge TEI files whose document has no PDF, not even in the trash

In a dry run, ``bytes_freed`` of the purge tasks counts all existing physical files of the
purged records, also those that other records still reference.
"""

from __future__ import annotations

from fastapi_app.lib.core.gc_registry import GcContext, GcResult, core_gc_prefix, register_gc_task
from fastapi_app.lib.models.models import FileMetadata
from fastapi_app.lib.permissions.acl_utils import delete_permissions_for_file
from fastapi_app.lib.repository.file_repository import FileRepository
from fastapi_app.lib.sse.event_bus import get_event_bus
from fastapi_app.lib.storage.file_storage import FileStorage
from fastapi_app.lib.utils.logging_utils import get_logger

logger = get_logger(__name__)


def _file_size(storage: FileStorage, file: FileMetadata) -> int:
    path = storage.get_file_path(file.id, file.file_type)
    try:
        return path.stat().st_size if path and path.exists() else 0
    except OSError:
        return 0


def _purge_records(repo: FileRepository, storage: FileStorage, files: list[FileMetadata], dry_run: bool,
                   what: str) -> GcResult:
    """
    Permanently delete file records and the physical files no other record references.

    Releases the storage reference of each record, deletes its granular permissions and emits
    the `file.purged` event (see `purge_files()`).

    Args:
        repo: File repository
        storage: File storage
        files: The records to purge
        dry_run: Only count
        what: Description for log messages

    Returns:
        ``items_deleted`` = records purged; details ``records_purged`` and ``files_deleted``
    """
    result = GcResult()
    records = 0
    files_deleted = 0
    deleted_hashes: set[str] = set()
    for file in files:
        file_hash = file.id
        size = _file_size(storage, file)
        if dry_run:
            records += 1
            if size and file_hash not in deleted_hashes:
                files_deleted += 1
                result.bytes_freed += size
                deleted_hashes.add(file_hash)
            continue
        try:
            repo.permanently_delete_file(file_hash, stable_id=file.stable_id)
            records += 1
            repo.ref_manager.decrement_reference(file_hash)
            _after_purge(file)
            if file_hash in deleted_hashes:
                continue
            ref_count = repo.ref_manager.get_reference_count(file_hash)
            if ref_count != 0:
                logger.debug(f"Not deleting physical file {file_hash[:8]}... - still has {ref_count} reference(s)")
                continue
            path = storage.get_file_path(file_hash, file.file_type)
            if path and path.exists() and storage.delete_file(file_hash, file.file_type, decrement_ref=False):
                files_deleted += 1
                result.bytes_freed += size
                deleted_hashes.add(file_hash)
                repo.ref_manager.remove_reference_entry(file_hash)
                logger.debug(f"Deleted physical file {file_hash[:8]}... ({size} bytes)")
        except Exception as e:
            logger.warning(f"Failed to purge {what} {file_hash[:8]}...: {e}")
            result.errors.append(f"{file_hash[:8]}: {e}")
    result.items_deleted = records
    result.details = {"records_purged": records, "files_deleted": files_deleted}
    return result


def _after_purge(file: FileMetadata) -> None:
    """Delete the granular permissions of a purged file and emit `file.purged`."""
    delete_permissions_for_file(file.stable_id)
    get_event_bus().emit_from_thread("file.purged", stable_id=file.stable_id, doc_id=file.doc_id)


def purge_files(repo: FileRepository, storage: FileStorage, files: list[FileMetadata]) -> GcResult:
    """
    Permanently delete files from the trash (records, storage references, physical files no other
    record references, granular permissions) and emit `file.purged` for each.

    Args:
        repo: File repository
        storage: File storage
        files: Soft-deleted records

    Returns:
        ``items_deleted`` = records purged; details ``records_purged`` and ``files_deleted``
    """
    return _purge_records(repo, storage, files, False, "file")


def purge_deleted_files(ctx: GcContext) -> GcResult:
    """Purge soft-deleted files last updated before ``deleted_before`` (and matching ``sync_status``)."""
    files = ctx.file_repo.get_deleted_files_for_gc(deleted_before=ctx.deleted_before, sync_status=ctx.sync_status)
    return _purge_records(ctx.file_repo, ctx.file_storage, files, ctx.dry_run, "file")


def purge_unreferenced_pdfs(ctx: GcContext) -> GcResult:
    """
    Purge PDFs that no file record references any more and that are not the canonical PDF of their
    document, e.g. the PDF a text recognition run started from when no version was made from it
    (#944). Runs after ``deleted-files``: a soft-deleted version keeps its PDF until it is purged
    itself, so that it can still be restored.
    """
    files = ctx.file_repo.get_unreferenced_pdfs()
    for pdf in files:
        logger.info(f"{'Would delete' if ctx.dry_run else 'Deleting'} unreferenced PDF {pdf.stable_id} (doc_id={pdf.doc_id})")
    return _purge_records(ctx.file_repo, ctx.file_storage, files, ctx.dry_run, "unreferenced PDF")


def delete_orphaned_storage_files(ctx: GcContext) -> GcResult:
    """Delete files in storage that have no database record, and the shard directories they leave empty."""
    result = GcResult()
    shard_dirs = 0
    for file_hash, file_type, file_path, file_size in ctx.file_storage.find_orphaned_files(ctx.file_repo):
        if ctx.dry_run:
            result.items_deleted += 1
            result.bytes_freed += file_size
            continue
        try:
            file_path.unlink()
            result.items_deleted += 1
            result.bytes_freed += file_size
            ctx.file_repo.ref_manager.remove_reference_entry(file_hash)
            logger.info(f"Deleted orphaned file: {file_hash[:8]}... ({file_type}, {file_size} bytes)")
        except Exception as e:
            logger.error(f"Failed to delete orphaned file {file_hash[:8]}...: {e}")
            result.errors.append(f"{file_hash[:8]}: {e}")
            continue
        shard_dir = file_path.parent
        try:
            if shard_dir.exists() and not any(shard_dir.iterdir()):
                shard_dir.rmdir()
                shard_dirs += 1
        except OSError:
            pass
    result.details = {"files_deleted": result.items_deleted, "shard_dirs_removed": shard_dirs}
    return result


def remove_duplicate_entries(ctx: GcContext) -> GcResult:
    """Remove duplicate database records (same content, doc_id and file type)."""
    count = ctx.file_repo.remove_duplicate_entries()
    return GcResult(items_deleted=count, details={"records_purged": count})


def sync_tei_collections(ctx: GcContext) -> GcResult:
    """Give TEI files the collections of their PDF."""
    return GcResult(details={"rows_updated": ctx.file_repo.sync_tei_collections_with_pdf()})


def assign_inbox(ctx: GcContext) -> GcResult:
    """Assign the ``_inbox`` collection to files without a collection."""
    return GcResult(details={"rows_updated": ctx.file_repo.assign_inbox_to_collectionless_files()})


def purge_orphaned_xml(ctx: GcContext) -> GcResult:
    """Purge TEI files whose document has no PDF, not even in the trash."""
    files = ctx.file_repo.get_orphaned_xml_files()
    for file in files:
        logger.info(f"{'Would delete' if ctx.dry_run else 'Deleting'} orphaned XML file: {file.id[:8]}... "
                    f"(doc_id={file.doc_id}, variant={file.variant})")
    return _purge_records(ctx.file_repo, ctx.file_storage, files, ctx.dry_run, "orphaned XML file")


def register_file_gc_tasks() -> None:
    """Register the tasks of the file repository and storage."""
    register_gc_task("deleted-files", "Deleted files", purge_deleted_files, order=100, i18n_prefix=core_gc_prefix("deleted-files"))
    register_gc_task("superseded-pdfs", "Unreferenced PDFs", purge_unreferenced_pdfs, order=150, i18n_prefix=core_gc_prefix("superseded-pdfs"))
    register_gc_task("orphaned-storage-files", "Orphaned storage files", delete_orphaned_storage_files, order=200, i18n_prefix=core_gc_prefix("orphaned-storage-files"))
    register_gc_task("duplicate-entries", "Duplicate file records", remove_duplicate_entries, order=300,
                     supports_dry_run=False, i18n_prefix=core_gc_prefix("duplicate-entries"))
    register_gc_task("tei-collections", "TEI collections synced with PDF", sync_tei_collections, order=400,
                     supports_dry_run=False, i18n_prefix=core_gc_prefix("tei-collections"))
    register_gc_task("inbox-assignment", "Files moved to the inbox", assign_inbox, order=410, supports_dry_run=False, i18n_prefix=core_gc_prefix("inbox-assignment"))
    register_gc_task("orphaned-xml", "Orphaned XML files", purge_orphaned_xml, order=500, i18n_prefix=core_gc_prefix("orphaned-xml"))


register_file_gc_tasks()
