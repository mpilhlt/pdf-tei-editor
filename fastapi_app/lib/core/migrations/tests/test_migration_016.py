"""
Migration 016: revision hash columns (#207). Manual verification, not run in CI.

Run with: uv run python -m pytest fastapi_app/lib/core/migrations/tests/test_migration_016.py
"""

import shutil
import sqlite3
import tempfile
import unittest
from pathlib import Path

from fastapi_app.lib.core.database import DatabaseManager
from fastapi_app.lib.core.migrations.versions.m016_add_revision_hash_columns import Migration016AddRevisionHashColumns
from fastapi_app.lib.models.models import FileCreate
from fastapi_app.lib.repository.file_repository import FileRepository
from fastapi_app.lib.storage.file_storage import FileStorage
from fastapi_app.lib.utils.revision_hash import stamp_revision_hashes


def make_tei(changes: list[str]) -> str:
    change_xml = "\n".join(changes)
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<TEI xmlns="http://www.tei-c.org/ns/1.0">
  <teiHeader>
    <fileDesc><titleStmt><title>T</title></titleStmt></fileDesc>
    <revisionDesc>
{change_xml}
    </revisionDesc>
  </teiHeader>
  <text><body><p>Hello</p></body></text>
</TEI>"""


def change(n: int) -> str:
    return f'      <change when="2026-10-0{n}T10:00:00Z" who="#anna" status="draft"><desc>Change {n}</desc></change>'


class TestMigration016(unittest.TestCase):

    def test_adds_and_backfills_columns(self):
        test_dir = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, test_dir, True)
        db = DatabaseManager(test_dir / "db" / "metadata.db")
        repo = FileRepository(db)
        storage = FileStorage(test_dir / "files", db)
        parent_xml = stamp_revision_hashes(make_tei([change(1)]))
        ids = []
        for xml, parent in ((parent_xml, None), (make_tei([change(1), change(2)]), "first")):
            content = xml.encode()
            file_hash, _ = storage.save_file(content, "tei", increment_ref=False)
            ids.append(repo.insert_file(FileCreate(
                id=file_hash, filename=f"{file_hash}.tei.xml", doc_id="doc1", file_type="tei",
                file_size=len(content), parent_stable_id=ids[0] if parent else None,
            )).stable_id)

        conn = sqlite3.connect(test_dir / "db" / "metadata.db")
        self.addCleanup(conn.close)
        for column in ("revision_hashes", "text_hash", "frozen_text_hash"):
            conn.execute(f"ALTER TABLE files DROP COLUMN {column}")
        migration = Migration016AddRevisionHashColumns()
        self.assertTrue(migration.check_can_apply(conn))
        migration.upgrade(conn)
        conn.commit()
        self.assertFalse(migration.check_can_apply(conn))

        parent = repo.get_file_by_stable_id(ids[0])
        child = repo.get_file_by_stable_id(ids[1])
        assert parent is not None and child is not None
        self.assertIsNotNone(parent.text_hash)
        self.assertEqual(parent.frozen_text_hash, parent.text_hash)
        self.assertEqual(child.revision_hashes, [None, None])
        self.assertIsNone(child.frozen_text_hash)


if __name__ == "__main__":
    unittest.main()
