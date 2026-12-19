"""
Garbage collection of the data that restores replaced.

Applying a restore moves the previous contents of the data root to
``<data>/.restore-previous/<YYYYMMDD_HHMMSS>/`` (see ``fastapi_app.lib.core.data_restore``). The GC task
``restore-snapshots`` deletes these snapshots once their timestamp is older than
``GcContext.deleted_before``. Unlike the migration backups, the newest one is not kept: a snapshot is as
large as the data itself.
"""

from __future__ import annotations

import logging
import shutil
from pathlib import Path

from fastapi_app.lib.core.data_restore import PREVIOUS_DIR, is_restore_pending, restore_lock
from fastapi_app.lib.core.migrations.backups import is_older_than, parse_timestamp
from fastapi_app.plugin_api import GcContext, GcResult, register_gc_task, unregister_gc_task

logger = logging.getLogger(__name__)

TASK_ID = "restore-snapshots"


def _tree_size(directory: Path) -> int:
    """Summed size of the files below ``directory`` (links are not followed)."""
    total = 0
    for path in directory.rglob("*"):
        try:
            if path.is_file() and not path.is_symlink():
                total += path.stat().st_size
        except OSError:
            continue
    return total


def collect_restore_snapshots(ctx: GcContext, data_root: Path) -> GcResult:
    """
    Delete the snapshots in ``<data_root>/.restore-previous/`` that are older than the cutoff.

    Does nothing while a restore is staged: applying it writes a snapshot.

    Args:
        ctx: The GC run; ``deleted_before`` is the cutoff, ``dry_run`` only counts
        data_root: The application data root

    Returns:
        ``items_deleted`` counts snapshots, ``bytes_freed`` the size of their files
    """
    result = GcResult()
    previous = data_root / PREVIOUS_DIR
    if not previous.is_dir():
        return result
    with restore_lock(data_root):
        if is_restore_pending(data_root):
            logger.info("Restore snapshots are kept while a restore is pending")
            return result
        for snapshot in sorted(previous.iterdir()):
            when = parse_timestamp(snapshot.name)
            if when is None or snapshot.is_symlink() or not snapshot.is_dir():
                continue
            if not is_older_than(when, ctx.deleted_before):
                continue
            size = _tree_size(snapshot)
            logger.info(f"{'Would delete' if ctx.dry_run else 'Deleting'} restore snapshot {snapshot.name}")
            if not ctx.dry_run:
                try:
                    shutil.rmtree(snapshot)
                except OSError as e:
                    logger.warning(f"Failed to delete restore snapshot {snapshot}: {e}")
                    result.errors.append(f"{snapshot.name}: {e}")
                    continue
            result.items_deleted += 1
            result.bytes_freed += size
    return result


def register_snapshot_gc_task() -> None:
    """Register the ``restore-snapshots`` GC task (idempotent)."""
    from fastapi_app.config import get_settings

    register_gc_task(
        TASK_ID,
        "Data replaced by restores",
        lambda ctx: collect_restore_snapshots(ctx, get_settings().data_root),
        order=810,
        i18n_prefix=f"plugin.backup-restore:gc.{TASK_ID}",
    )


def unregister_snapshot_gc_task() -> None:
    """Remove the ``restore-snapshots`` GC task."""
    unregister_gc_task(TASK_ID)
