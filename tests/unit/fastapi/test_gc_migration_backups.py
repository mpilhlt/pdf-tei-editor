"""
Unit tests for the garbage collection of database copies made by migrations.

@testCovers fastapi_app/lib/core/migrations/backups.py
"""

import shutil
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from typing import cast

from fastapi_app.lib.core.gc_registry import GcContext
from fastapi_app.lib.core.migrations.backups import (
    collect_migration_backups,
    is_migration_backup,
    migration_backup_path,
    parse_migration_backup,
)
from fastapi_app.lib.repository.file_repository import FileRepository
from fastapi_app.lib.storage.file_storage import FileStorage


class TestNaming(unittest.TestCase):
    def test_generated_name_is_recognized(self) -> None:
        when = datetime(2026, 11, 3, 12, 0, 5)
        path = migration_backup_path(Path("/data/db/metadata.db"), when)
        self.assertEqual(path, Path("/data/db/metadata_backup_20261103_120005.db"))
        self.assertEqual(parse_migration_backup(path), ("metadata", when))

    def test_other_names_are_not_backups(self) -> None:
        for name in [
            "metadata.db", "my_backup_notes.db", "jobs.db", "metadata_backup_20261103_120005.db-wal",
            "metadata_backup_2026110_120005.db", "metadata_backup_20261399_120005.db", "_backup_20261103_120005.db",
            "metadata_backup_20261103_120005.json",
        ]:
            self.assertFalse(is_migration_backup(Path(name)), name)
        self.assertTrue(is_migration_backup(Path("my_backup_db_backup_20261103_120005.db")))


class TestCollect(unittest.TestCase):
    def setUp(self) -> None:
        self.db_dir = Path(tempfile.mkdtemp())
        self.cutoff = datetime(2026, 6, 1)

    def tearDown(self) -> None:
        shutil.rmtree(self.db_dir)

    def ctx(self, dry_run: bool = False) -> GcContext:
        return GcContext(
            deleted_before=self.cutoff, file_repo=cast(FileRepository, None),
            file_storage=cast(FileStorage, None), db_dir=self.db_dir, dry_run=dry_run,
        )

    def write(self, *names: str) -> None:
        for name in names:
            (self.db_dir / name).write_bytes(b"x" * 10)

    def names(self) -> set[str]:
        return {p.name for p in self.db_dir.iterdir()}

    def test_old_backups_deleted_with_sidecars_newest_kept(self) -> None:
        self.write(
            "metadata.db",
            "metadata_backup_20260101_000000.db", "metadata_backup_20260101_000000.db-wal",
            "metadata_backup_20260101_000000.db-shm", "metadata_backup_20260102_000000.db-journal",
            "metadata_backup_20260102_000000.db",
            "metadata_backup_20260301_000000.db",  # newest, older than the cutoff: kept
            "locks_backup_20260101_000000.db",  # only backup of its database: kept
        )
        result = collect_migration_backups(self.ctx())
        self.assertEqual(result.errors, [])
        self.assertEqual(result.items_deleted, 2)
        self.assertEqual(result.bytes_freed, 50)
        self.assertEqual(self.names(), {
            "metadata.db", "metadata_backup_20260301_000000.db", "locks_backup_20260101_000000.db",
        })

    def test_backups_newer_than_cutoff_kept(self) -> None:
        self.write("metadata_backup_20260701_000000.db", "metadata_backup_20260801_000000.db")
        result = collect_migration_backups(self.ctx())
        self.assertEqual(result.items_deleted, 0)
        self.assertEqual(len(self.names()), 2)

    def test_other_files_untouched(self) -> None:
        self.write("metadata.db", "my_backup_notes.db", "jobs.db", "jobs.db-wal")
        collect_migration_backups(self.ctx())
        self.assertEqual(self.names(), {"metadata.db", "my_backup_notes.db", "jobs.db", "jobs.db-wal"})

    def test_dry_run_counts_and_deletes_nothing(self) -> None:
        self.write(
            "metadata_backup_20260101_000000.db", "metadata_backup_20260101_000000.db-wal",
            "metadata_backup_20260301_000000.db",
        )
        before = self.names()
        result = collect_migration_backups(self.ctx(dry_run=True))
        self.assertEqual((result.items_deleted, result.bytes_freed), (1, 20))
        self.assertEqual(self.names(), before)

    def test_aware_cutoff(self) -> None:
        self.write("metadata_backup_20260101_000000.db", "metadata_backup_20260301_000000.db")
        ctx = self.ctx()
        ctx.deleted_before = datetime(2026, 6, 1).astimezone()
        self.assertEqual(collect_migration_backups(ctx).items_deleted, 1)


if __name__ == "__main__":
    unittest.main()
