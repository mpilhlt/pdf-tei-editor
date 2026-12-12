"""
Deleting a version leaves other rows with the same content alone.

A new version saved without changes has the content hash of its original, so both rows share
`files.id`. Deleting the version must not delete the original (e.g. the gold standard).

@testCovers fastapi_app/routers/files_delete.py
"""

import tempfile
import unittest
from pathlib import Path

from fastapi_app.lib.core.database import DatabaseManager
from fastapi_app.lib.models import FileCreate
from fastapi_app.lib.repository.file_repository import FileRepository
from fastapi_app.routers.files_delete import _soft_delete

CONTENT_HASH = "ab" * 32


class TestSoftDeleteSharedContent(unittest.TestCase):

    def setUp(self) -> None:
        temp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(temp_dir.cleanup)
        self.db = DatabaseManager(Path(temp_dir.name) / "metadata.db")
        self.repo = FileRepository(self.db)

    def _insert(self, version: int, is_gold: bool) -> str:
        return self.repo.insert_file(FileCreate(
            id=CONTENT_HASH,
            filename=f"doc-{version}.tei.xml",
            doc_id="doc",
            file_type="tei",
            file_size=1,
            version=version,
            is_gold_standard=is_gold,
        )).stable_id

    def test_deleting_a_version_keeps_the_gold_with_the_same_content(self) -> None:
        gold = self._insert(0, True)
        version = self._insert(1, False)
        version_metadata = self.repo.get_file_by_stable_id(version)
        assert version_metadata is not None

        self.assertTrue(_soft_delete(self.repo, version_metadata, {"username": "alice"}, "deletion-1"))

        gold_metadata = self.repo.get_file_by_stable_id(gold, include_deleted=True)
        deleted_metadata = self.repo.get_file_by_stable_id(version, include_deleted=True)
        assert gold_metadata is not None and deleted_metadata is not None
        self.assertFalse(gold_metadata.deleted)
        self.assertTrue(deleted_metadata.deleted)
        self.assertEqual(deleted_metadata.deleted_by, "alice")
        self.assertEqual(deleted_metadata.deletion_id, "deletion-1")
        self.assertIsNotNone(deleted_metadata.deleted_at)


if __name__ == "__main__":
    unittest.main()
