"""
Database copies that the migration manager makes before it migrates, and their garbage collection.

``MigrationManager._backup_database()`` writes ``<stem>_backup_<YYYYMMDD>_<HHMMSS>.db`` next to the
database. Name generation and matching live here, so that the GC task and the Backup & Restore plugin
(which leaves these copies out of the backup) recognize the same files.

The GC task ``migration-backups`` keeps the newest copy of each database and deletes the others whose
timestamp is older than ``GcContext.deleted_before``, together with their SQLite sidecar files.
"""

from __future__ import annotations

import logging
from datetime import datetime
from pathlib import Path

from fastapi_app.lib.core.gc_registry import GcContext, GcResult, core_gc_prefix, register_gc_task

logger = logging.getLogger(__name__)

BACKUP_INFIX = "_backup_"
TIMESTAMP_FORMAT = "%Y%m%d_%H%M%S"
SQLITE_SIDECAR_SUFFIXES = ("-wal", "-shm", "-journal")


def migration_backup_path(db_path: Path, when: datetime) -> Path:
    """
    The path of the copy of ``db_path`` that a migration started at ``when`` makes.

    Args:
        db_path: The database file
        when: The time of the backup

    Returns:
        ``<dir>/<stem>_backup_<YYYYMMDD>_<HHMMSS><suffix>``
    """
    return db_path.parent / f"{db_path.stem}{BACKUP_INFIX}{when.strftime(TIMESTAMP_FORMAT)}{db_path.suffix}"


def parse_timestamp(value: str) -> datetime | None:
    """
    Parse a ``<8 digits>_<6 digits>`` timestamp as written by :func:`migration_backup_path`.

    Returns:
        The time, or None if the value has another form or is not a valid date
    """
    date, sep, time = value.partition("_")
    if not (sep and len(date) == 8 and len(time) == 6 and (date + time).isdigit()):
        return None
    try:
        return datetime.strptime(value, TIMESTAMP_FORMAT)
    except ValueError:
        return None


def is_older_than(local_time: datetime, cutoff: datetime) -> bool:
    """
    Whether a timestamp from a file name (naive, local time of the server) is before ``cutoff``.

    Args:
        local_time: Naive time as written by ``datetime.now()``
        cutoff: Aware or naive time; a naive one is taken as local time too
    """
    if cutoff.tzinfo is None:
        return local_time < cutoff
    return local_time.astimezone() < cutoff


def parse_migration_backup(path: Path) -> tuple[str, datetime] | None:
    """
    The database stem and the time of a migration backup.

    Args:
        path: Any file path

    Returns:
        ``(stem, time)``, or None if the name is not that of a migration backup
    """
    if path.suffix != ".db":
        return None
    stem, sep, timestamp = path.stem.rpartition(BACKUP_INFIX)
    if not (stem and sep):
        return None
    when = parse_timestamp(timestamp)
    return (stem, when) if when is not None else None


def is_migration_backup(path: Path) -> bool:
    """Whether the file is a database copy that the migration manager made before migrating."""
    return parse_migration_backup(path) is not None


def _delete_backup(backup: Path, dry_run: bool, result: GcResult) -> None:
    """Delete a backup and its sidecars, or count them in a dry run; errors go to ``result.errors``."""
    freed = 0
    for path in [backup, *(backup.with_name(backup.name + s) for s in SQLITE_SIDECAR_SUFFIXES)]:
        try:
            if not path.is_file():
                continue
            size = path.stat().st_size
            if not dry_run:
                path.unlink()
            freed += size
        except OSError as e:
            logger.warning(f"Failed to delete migration backup {path}: {e}")
            result.errors.append(f"{path.name}: {e}")
    result.items_deleted += 1
    result.bytes_freed += freed


def collect_migration_backups(ctx: GcContext) -> GcResult:
    """
    Delete old migration backups in ``ctx.db_dir``, keeping the newest one of each database.

    Args:
        ctx: The GC run; ``deleted_before`` is the cutoff, ``dry_run`` only counts

    Returns:
        ``items_deleted`` counts backups, ``bytes_freed`` includes their sidecar files
    """
    result = GcResult()
    if not ctx.db_dir.is_dir():
        return result
    by_db: dict[str, list[tuple[datetime, Path]]] = {}
    for path in ctx.db_dir.iterdir():
        parsed = parse_migration_backup(path)
        if parsed is not None and path.is_file():
            stem, when = parsed
            by_db.setdefault(stem, []).append((when, path))
    for backups in by_db.values():
        backups.sort()
        for when, path in backups[:-1]:  # the newest one is kept
            if is_older_than(when, ctx.deleted_before):
                logger.info(f"{'Would delete' if ctx.dry_run else 'Deleting'} migration backup {path.name}")
                _delete_backup(path, ctx.dry_run, result)
    return result


def register_migration_backup_gc_task() -> None:
    """Register the ``migration-backups`` GC task."""
    register_gc_task("migration-backups", "Database backups from migrations", collect_migration_backups, order=800, i18n_prefix=core_gc_prefix("migration-backups"))


register_migration_backup_gc_task()
