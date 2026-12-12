"""
Manual test of migration 016 (trash columns, #126): not run in CI.

Run with: uv run python -m pytest fastapi_app/lib/core/migrations/tests/test_migration_016.py

@testCovers fastapi_app/lib/core/migrations/versions/m016_trash_columns.py
"""

import sqlite3
import unittest

from fastapi_app.lib.core.migrations.versions.m016_trash_columns import Migration016TrashColumns


class TestMigration016(unittest.TestCase):
    def setUp(self) -> None:
        self.conn = sqlite3.connect(":memory:")
        self.conn.executescript(
            """
            CREATE TABLE files (stable_id TEXT PRIMARY KEY, id TEXT, doc_id TEXT, deleted BOOLEAN DEFAULT 0,
                                updated_at TIMESTAMP);
            CREATE TABLE storage_refs (file_hash TEXT PRIMARY KEY, file_type TEXT, ref_count INTEGER,
                                       updated_at TIMESTAMP);
            INSERT INTO files VALUES ('live', 'shared', 'doc', 0, '2026-01-01 00:00:00');
            INSERT INTO files VALUES ('deleted-shared', 'shared', 'doc', 1, '2026-02-01 00:00:00');
            INSERT INTO files VALUES ('deleted-gone', 'gone', 'doc', 1, '2026-02-01 00:00:00');
            INSERT INTO storage_refs VALUES ('shared', 'tei', 1, NULL);
            """
        )

    def test_adds_columns_backfills_and_restores_references(self) -> None:
        migration = Migration016TrashColumns()
        self.assertTrue(migration.check_can_apply(self.conn))
        migration.upgrade(self.conn)
        self.assertFalse(migration.check_can_apply(self.conn))
        rows = dict(
            (r[0], r[1:]) for r in self.conn.execute("SELECT stable_id, deleted_at, deletion_id FROM files")
        )
        self.assertEqual(rows["live"], (None, None))
        self.assertEqual(rows["deleted-shared"], ("2026-02-01 00:00:00", "legacy:doc@2026-02-01 00:00:00"))
        self.assertEqual(rows["deleted-gone"][1], rows["deleted-shared"][1])
        refs = dict(self.conn.execute("SELECT file_hash, ref_count FROM storage_refs").fetchall())
        self.assertEqual(refs, {"shared": 2})


if __name__ == "__main__":
    unittest.main()
