"""
Trash of deleted files (#126): deleting keeps the content, restore rules, purge and retention.

@testCovers fastapi_app/lib/services/trash.py
@testCovers fastapi_app/lib/repository/file_repository.py
@testCovers fastapi_app/lib/storage/file_gc.py
@testCovers fastapi_app/routers/files_delete.py
"""

import shutil
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

from fastapi_app.lib.core.database import DatabaseManager
from fastapi_app.lib.core.gc_registry import GcContext
from fastapi_app.lib.models.models import FileCreate
from fastapi_app.lib.repository.file_repository import FileRepository
from fastapi_app.lib.services import trash
from fastapi_app.lib.storage.file_gc import purge_orphaned_xml
from fastapi_app.lib.storage.file_storage import FileStorage
from fastapi_app.routers.files_delete import _soft_delete

ADMIN = {"username": "admin", "roles": ["admin"]}
ALICE = {"username": "alice", "roles": ["annotator"]}


class TrashTestCase(unittest.TestCase):
    def setUp(self) -> None:
        self.test_dir = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.test_dir, True)
        self.db = DatabaseManager(self.test_dir / "metadata.db")
        self.repo = FileRepository(self.db)
        self.storage = FileStorage(self.test_dir / "files", self.db)
        self.counter = 0

    def add(self, file_type: str, doc_id: str = "doc1", **kwargs: object) -> str:
        """Saves content and inserts a file record; returns its stable_id."""
        self.counter += 1
        content = f"<{file_type} n='{self.counter}'/>".encode()
        file_hash, _ = self.storage.save_file(content, file_type, increment_ref=False)
        defaults: dict[str, object] = {"doc_collections": ["c1"]} if file_type == "pdf" else {}
        defaults.update(kwargs)
        return self.repo.insert_file(FileCreate(
            id=file_hash, filename=f"{file_hash}.{file_type}", doc_id=doc_id, file_type=file_type,
            file_size=len(content), **defaults,  # type: ignore[arg-type]
        )).stable_id

    def delete(self, deletion_id: str, *stable_ids: str, user: dict = ALICE) -> None:
        for stable_id in stable_ids:
            file = self.repo.get_file_by_stable_id(stable_id)
            assert file is not None
            self.assertTrue(_soft_delete(self.repo, file, user, deletion_id))

    def file(self, stable_id: str):
        file = self.repo.get_file_by_stable_id(stable_id, include_deleted=True)
        assert file is not None
        return file

    def restore(self, user: dict = ADMIN, **kwargs: object) -> trash.RestoreResult:
        return trash.restore_files(self.repo, self.storage, user, self.test_dir, **kwargs)  # type: ignore[arg-type]


class TestDeleteAndRestore(TrashTestCase):
    def test_deleted_file_keeps_its_content_and_comes_back(self) -> None:
        tei = self.add("tei", label="Version 1")
        content_hash = self.file(tei).id
        self.delete("d1", tei)
        deleted = self.file(tei)
        self.assertTrue(deleted.deleted)
        self.assertEqual((deleted.deleted_by, deleted.deletion_id), ("alice", "d1"))
        self.assertTrue(trash.content_exists(self.storage, deleted))
        self.assertEqual(self.repo.ref_manager.get_reference_count(content_hash), 1)

        result = self.restore(deletion_ids=["d1"])
        self.assertEqual([f.stable_id for f in result.restored], [tei])
        restored = self.file(tei)
        self.assertFalse(restored.deleted)
        self.assertIsNone(restored.deletion_id)
        self.assertEqual(self.repo.ref_manager.get_reference_count(content_hash), 1)

    def test_restore_of_a_tei_brings_back_the_deleted_pdf_of_its_document(self) -> None:
        pdf = self.add("pdf")
        tei = self.add("tei", pdf_stable_id=pdf)
        self.delete("all", pdf, tei)
        dry = self.restore(stable_ids=[tei], dry_run=True)
        self.assertEqual([f.stable_id for f in dry.restored], [pdf, tei])
        self.assertTrue(self.file(tei).deleted)

        self.restore(stable_ids=[tei])
        self.assertFalse(self.file(pdf).deleted)
        self.assertFalse(self.file(tei).deleted)

    def test_restore_keeps_the_pdf_in_the_trash_if_the_document_has_another(self) -> None:
        old_pdf = self.add("pdf")
        self.add("pdf")
        tei = self.add("tei", pdf_stable_id=old_pdf)
        self.delete("d1", old_pdf)
        self.delete("d2", tei)
        self.restore(stable_ids=[tei])
        self.assertTrue(self.file(old_pdf).deleted)

    def test_restored_gold_becomes_a_normal_version_if_another_gold_exists(self) -> None:
        self.add("pdf")
        gold = self.add("tei", is_gold_standard=True, variant="v")
        self.delete("d1", gold)
        new_gold = self.add("tei", is_gold_standard=True, variant="v")
        result = self.restore(deletion_ids=["d1"])
        self.assertEqual(result.gold_removed, [gold])
        self.assertFalse(self.file(gold).is_gold_standard)
        self.assertTrue(self.file(new_gold).is_gold_standard)

    def test_file_without_content_cannot_be_restored(self) -> None:
        tei = self.add("tei")
        self.delete("d1", tei)
        file = self.file(tei)
        path = self.storage.get_file_path(file.id, file.file_type)
        assert path is not None
        path.unlink()
        result = self.restore(deletion_ids=["d1"])
        self.assertEqual((result.restored, result.missing_content), ([], [tei]))
        self.assertTrue(self.file(tei).deleted)


class TestTrashList(TrashTestCase):
    def test_groups_by_delete_request_and_filters_by_permission_and_collection(self) -> None:
        pdf = self.add("pdf", doc_metadata={"title": "Title 1"})
        tei = self.add("tei")
        other_pdf = self.add("pdf", doc_id="doc2", doc_collections=["c2"])
        self.delete("all", pdf, tei)
        self.delete("other", other_pdf)

        groups = trash.list_trash(self.repo, ADMIN, self.test_dir)
        self.assertEqual({g.deletion_id for g in groups}, {"all", "other"})
        group = next(g for g in groups if g.deletion_id == "all")
        self.assertEqual((group.doc_label, group.collections, group.deleted_by), ("Title 1", ["c1"], "alice"))
        self.assertEqual([f.stable_id for f in group.files], [pdf, tei])

        with patch.object(trash, "check_file_access", lambda file, user, op: file.stable_id != tei), \
                patch.object(trash, "get_user_collections", lambda user, db_dir: ["c1"]):
            groups = trash.list_trash(self.repo, ALICE, self.test_dir)
            self.assertEqual([(g.deletion_id, [f.stable_id for f in g.files]) for g in groups], [("all", [pdf])])
            with self.assertRaises(PermissionError):
                self.restore(user=ALICE, stable_ids=[tei])


class TestPurgeAndRetention(TrashTestCase):
    def test_purge_releases_content_and_permissions(self) -> None:
        tei = self.add("tei")
        file = self.file(tei)
        self.delete("d1", tei)
        with patch("fastapi_app.lib.storage.file_gc.delete_permissions_for_file") as delete_permissions:
            purged, result = trash.purge_trash(self.repo, self.storage, deletion_ids=["d1"])
        self.assertEqual(purged, [tei])
        self.assertEqual(result.details["files_deleted"], 1)
        delete_permissions.assert_called_once_with(tei)
        self.assertIsNone(self.repo.get_file_by_stable_id(tei, include_deleted=True))
        self.assertFalse(trash.content_exists(self.storage, file))

    def test_purge_expired_respects_the_retention(self) -> None:
        old, recent = self.add("tei"), self.add("tei")
        self.delete("d1", old)
        self.delete("d2", recent)
        with self.db.transaction() as conn:
            conn.execute("UPDATE files SET deleted_at = '2000-01-01 00:00:00' WHERE stable_id = ?", (old,))
        with patch.object(trash, "retention_days", lambda: 0):
            self.assertEqual(trash.purge_expired(self.repo, self.storage), 0)
        with patch.object(trash, "retention_days", lambda: 30):
            self.assertEqual(trash.purge_expired(self.repo, self.storage), 1)
        self.assertIsNone(self.repo.get_file_by_stable_id(old, include_deleted=True))
        self.assertIsNotNone(self.repo.get_file_by_stable_id(recent, include_deleted=True))

    def test_retention_purge_runs_once_a_day_across_workers(self) -> None:
        now = datetime(2026, 12, 12, 12, 0, tzinfo=timezone.utc)
        self.assertTrue(trash.claim_retention_run(self.repo, now))
        self.assertFalse(trash.claim_retention_run(self.repo, now + timedelta(hours=23)))
        self.assertTrue(trash.claim_retention_run(self.repo, now + timedelta(hours=24)))

    def test_tei_stays_while_the_pdf_of_its_document_is_in_the_trash(self) -> None:
        pdf = self.add("pdf")
        tei = self.add("tei")
        self.delete("d1", pdf)
        ctx = GcContext(
            deleted_before=datetime.now(timezone.utc), file_repo=self.repo, file_storage=self.storage,
            db_dir=self.test_dir,
        )
        self.assertEqual(purge_orphaned_xml(ctx).items_deleted, 0)
        self.assertFalse(self.file(tei).deleted)


if __name__ == "__main__":
    unittest.main()
