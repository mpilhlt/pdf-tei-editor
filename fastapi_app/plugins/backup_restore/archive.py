"""
Backup archive creation for the Backup & Restore plugin.

Builds the backup ZIP on disk (not in memory) from a snapshot of the data, so
that files the application changes or deletes while the ZIP is written do not
make the backup fail. The snapshot hard-links the content-addressed storage
files, which are never changed in place, copies the other files of ``db/`` and
snapshots SQLite databases with the SQLite backup API.
"""

import hashlib
import json
import logging
import os
import shutil
import sqlite3
import tempfile
import zipfile
from collections.abc import Callable
from pathlib import Path

from fastapi_app.lib.core.data_restore import BACKUP_MANIFEST
from fastapi_app.plugins.backup_restore.manifest import build_manifest

logger = logging.getLogger(__name__)

# Subdirectories of the data root that are included in a backup
BACKUP_DIRS = ("db", "files")

# SQLite sidecar files that must not be archived (the snapshot is self-contained)
SQLITE_SIDECAR_SUFFIXES = ("-wal", "-shm", "-journal")


# Database copies that migrations leave in db/ (`<stem>_backup_<YYYYMMDD>_<HHMMSS>.db`) are not
# archived either: they are only needed to undo a migration on the instance itself.

# Files (relative to the data root) that are never archived: the job queue is transient and its
# SQLite file may be mid-write. The job output directory `jobs/` is outside BACKUP_DIRS, so the
# ZIP, which a backup job writes there, is not archived into itself.
EXCLUDED_FILES = ("db/jobs.db",)

SNAPSHOT_PHASE = "Creating snapshot"
PROGRESS_PHASE = "Adding files"


def snapshot_sqlite(source: Path, target: Path) -> None:
    """Write a consistent copy of a SQLite database using the backup API.

    Args:
        source: Path of the live database
        target: Path of the snapshot file to create
    """
    src = sqlite3.connect(f"file:{source}?mode=ro", uri=True)
    try:
        dst = sqlite3.connect(target)
        try:
            src.backup(dst)
        finally:
            dst.close()
    finally:
        src.close()


def _is_sqlite_sidecar(path: Path) -> bool:
    return path.name.endswith(SQLITE_SIDECAR_SUFFIXES)


def _is_migration_backup(path: Path) -> bool:
    """Whether the file is a database copy that the migration manager made before migrating.

    These are named ``<stem>_backup_<YYYYMMDD>_<HHMMSS>.db``
    (see ``MigrationManager._backup_database()``).
    """
    if path.suffix != ".db":
        return False
    stem, sep, timestamp = path.stem.rpartition("_backup_")
    date, _, time = timestamp.partition("_")
    return bool(stem and sep) and len(date) == 8 and len(time) == 6 and (date + time).isdigit()


def _is_excluded(path: Path, data_root: Path) -> bool:
    """Whether the file is a SQLite sidecar, a migration backup or one of EXCLUDED_FILES (or a sidecar of one)."""
    return (
        _is_sqlite_sidecar(path)
        or _is_migration_backup(path)
        or path.relative_to(data_root).as_posix() in EXCLUDED_FILES
    )


def _list_files(directory: Path, data_root: Path) -> list[Path]:
    """The files of ``directory`` to archive, sorted; vanished files and directories are ignored."""
    if not directory.exists():
        return []
    files: list[Path] = []
    for p in sorted(directory.rglob("*")):
        try:
            if p.is_file() and not _is_excluded(p, data_root):
                files.append(p)
        except OSError:
            continue
    return files


def _link_or_copy(source: Path, target: Path) -> bool:
    """Hard-link ``source`` to ``target``, or copy it if linking is not possible.

    Returns:
        False if ``source`` no longer exists, True otherwise
    """
    target.parent.mkdir(parents=True, exist_ok=True)
    try:
        os.link(source, target)
        return True
    except FileNotFoundError:
        return False
    except OSError:
        pass
    try:
        shutil.copy2(source, target)
        return True
    except FileNotFoundError:
        return False


def _copy_db_file(source: Path, target: Path) -> bool:
    """Copy a file of ``db/``: SQLite databases through the backup API, other files byte for byte.

    Returns:
        False if ``source`` no longer exists, True otherwise
    """
    target.parent.mkdir(parents=True, exist_ok=True)
    try:
        if source.suffix == ".db":
            if not source.exists():
                return False
            snapshot_sqlite(source, target)
        else:
            shutil.copy2(source, target)
        return True
    except FileNotFoundError:
        return False


def create_snapshot(
    data_root: Path,
    snap_root: Path,
    progress: Callable[[int, int, str], None] | None = None,
    check_cancelled: Callable[[], None] | None = None,
) -> None:
    """Snapshot the archived directories of ``data_root`` into ``snap_root``.

    ``files/`` is linked before and after ``db/`` is snapshotted, so that every storage file
    the database snapshot references is in the snapshot unless it was created and deleted
    again while the snapshot was taken. Files that vanish while the snapshot is taken are
    skipped: they were deleted before it was complete.

    Args:
        data_root: Application data root
        snap_root: Empty directory that receives the snapshot, on the same file system as
            ``data_root`` so that hard links can be used
        progress: Called with (files done, total files, phase) after each file
        check_cancelled: Called before each file; raises to abort
    """
    storage_files = _list_files(data_root / "files", data_root)
    db_files = _list_files(data_root / "db", data_root)
    total = len(storage_files) + len(db_files)
    done = 0

    def add(source: Path, copy: Callable[[Path, Path], bool]) -> None:
        nonlocal done
        if check_cancelled is not None:
            check_cancelled()
        if not copy(source, snap_root / source.relative_to(data_root)):
            logger.debug(f"Skipping {source}: deleted while the backup snapshot was taken")
        done += 1
        if progress is not None:
            progress(min(done, total), total, SNAPSHOT_PHASE)

    for source in storage_files:
        add(source, _link_or_copy)
    for source in db_files:
        add(source, _copy_db_file)
    # storage files written while the database was snapshotted
    for source in _list_files(data_root / "files", data_root):
        target = snap_root / source.relative_to(data_root)
        if not target.exists():
            if check_cancelled is not None:
                check_cancelled()
            _link_or_copy(source, target)


def create_backup_zip(
    data_root: Path,
    tmp_dir: Path,
    pte_version: str | None,
    progress: Callable[[int, int, str], None] | None = None,
    check_cancelled: Callable[[], None] | None = None,
) -> tuple[Path, str]:
    """Create the backup ZIP of ``db/`` and ``files/`` in ``tmp_dir``.

    The ZIP is built from a snapshot (see ``create_snapshot()``) in ``tmp_dir``, which is
    deleted afterwards, also when the backup fails or is cancelled.

    Args:
        data_root: Application data root
        tmp_dir: Directory in which the ZIP and the snapshot are created.
            Must not be inside any of the archived directories, and should be on the
            same file system as ``data_root``.
        pte_version: Application version recorded in the backup manifest
        progress: Called with (files done, total files, phase) after each file, first in the
            phase ``SNAPSHOT_PHASE``, then in ``PROGRESS_PHASE``
        check_cancelled: Called before each file; raises to abort. The partial ZIP is deleted.

    Returns:
        Tuple of (path of the ZIP file, hex SHA-256 of the ZIP file). The caller
        deletes the file.
    """
    tmp_dir.mkdir(parents=True, exist_ok=True)
    fd, zip_name = tempfile.mkstemp(prefix="backup_", suffix=".zip", dir=tmp_dir)
    zip_path = Path(zip_name)
    os.close(fd)

    try:
        with tempfile.TemporaryDirectory(prefix="backup_snapshot_", dir=tmp_dir) as snap_dir_name:
            snap_root = Path(snap_dir_name)
            create_snapshot(data_root, snap_root, progress, check_cancelled)
            with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as zf:
                zf.writestr(BACKUP_MANIFEST, json.dumps(build_manifest(pte_version), indent=2))
                files = [p for name in BACKUP_DIRS for p in _list_files(snap_root / name, snap_root)]
                for done, file_path in enumerate(files, 1):
                    if check_cancelled is not None:
                        check_cancelled()
                    zf.write(file_path, file_path.relative_to(snap_root).as_posix())
                    if progress is not None:
                        progress(done, len(files), PROGRESS_PHASE)

        digest = hashlib.sha256()
        with open(zip_path, "rb") as f:
            for chunk in iter(lambda: f.read(1024 * 1024), b""):
                digest.update(chunk)
        return zip_path, digest.hexdigest()
    except BaseException:
        zip_path.unlink(missing_ok=True)
        raise
