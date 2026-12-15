"""
Unit tests for the garbage collection of the data that restores replaced.

@testCovers fastapi_app/plugins/backup_restore/snapshots.py
"""

import shutil
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from typing import cast

from fastapi_app.lib.core.data_restore import PREVIOUS_DIR, STAGING_DIR
from fastapi_app.lib.core.gc_registry import GcContext
from fastapi_app.lib.repository.file_repository import FileRepository
from fastapi_app.lib.storage.file_storage import FileStorage
from fastapi_app.plugins.backup_restore.snapshots import collect_restore_snapshots


class TestRestoreSnapshots(unittest.TestCase):
    def setUp(self) -> None:
        self.data = Path(tempfile.mkdtemp())
        self.previous = self.data / PREVIOUS_DIR
        self.previous.mkdir()

    def tearDown(self) -> None:
        shutil.rmtree(self.data)

    def ctx(self, dry_run: bool = False) -> GcContext:
        return GcContext(
            deleted_before=datetime(2026, 6, 1).astimezone(), file_repo=cast(FileRepository, None),
            file_storage=cast(FileStorage, None), db_dir=self.data / "db", dry_run=dry_run,
        )

    def snapshot(self, name: str) -> None:
        (self.previous / name / "db").mkdir(parents=True)
        (self.previous / name / "db" / "metadata.db").write_bytes(b"x" * 10)
        (self.previous / name / "files").mkdir()
        (self.previous / name / "files" / "a.pdf").write_bytes(b"x" * 5)

    def names(self) -> set[str]:
        return {p.name for p in self.previous.iterdir()}

    def test_old_snapshots_deleted_newest_included(self) -> None:
        self.snapshot("20260101_000000")
        self.snapshot("20260301_000000")
        self.snapshot("20260701_000000")
        result = collect_restore_snapshots(self.ctx(), self.data)
        self.assertEqual(result.errors, [])
        self.assertEqual((result.items_deleted, result.bytes_freed), (2, 30))
        self.assertEqual(self.names(), {"20260701_000000"})

    def test_only_old_snapshot_is_deleted(self) -> None:
        self.snapshot("20260301_000000")
        self.assertEqual(collect_restore_snapshots(self.ctx(), self.data).items_deleted, 1)
        self.assertEqual(self.names(), set())

    def test_other_entries_untouched(self) -> None:
        self.snapshot("old-data")
        self.snapshot("20260101_00000")
        (self.previous / "20260101_000000").write_text("not a directory")
        collect_restore_snapshots(self.ctx(), self.data)
        self.assertEqual(self.names(), {"old-data", "20260101_00000", "20260101_000000"})

    def test_nothing_deleted_while_restore_pending(self) -> None:
        self.snapshot("20260101_000000")
        (self.data / STAGING_DIR).mkdir()
        (self.data / STAGING_DIR / "ready").touch()
        self.assertEqual(collect_restore_snapshots(self.ctx(), self.data).items_deleted, 0)
        self.assertEqual(self.names(), {"20260101_000000"})

    def test_dry_run_counts_and_deletes_nothing(self) -> None:
        self.snapshot("20260101_000000")
        result = collect_restore_snapshots(self.ctx(dry_run=True), self.data)
        self.assertEqual((result.items_deleted, result.bytes_freed), (1, 15))
        self.assertEqual(self.names(), {"20260101_000000"})

    def test_missing_directory(self) -> None:
        shutil.rmtree(self.previous)
        self.assertEqual(collect_restore_snapshots(self.ctx(), self.data).items_deleted, 0)


if __name__ == "__main__":
    unittest.main()
