"""
Verification of version histories with the cached revision hash columns (#207).

@testCovers fastapi_app/lib/services/revision_verification.py
@testCovers fastapi_app/lib/repository/file_repository.py
"""

import shutil
import tempfile
import unittest
from pathlib import Path
from typing import Optional

from fastapi_app.lib.core.database import DatabaseManager
from fastapi_app.lib.models.models import FileCreate, FileMetadata, FileUpdate
from fastapi_app.lib.repository.file_repository import FileRepository
from fastapi_app.lib.services.revision_verification import (
    check_new_version,
    find_problems,
    find_stale_hash_columns,
    stamp_frozen_versions,
    verification_states,
)
from fastapi_app.lib.storage.file_storage import FileStorage
from fastapi_app.lib.utils.revision_hash import stamp_revision_hashes


def make_tei(changes: list[str], text: str = "Hello") -> str:
    change_xml = "\n".join(changes)
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<TEI xmlns="http://www.tei-c.org/ns/1.0">
  <teiHeader>
    <fileDesc><titleStmt><title>T</title></titleStmt></fileDesc>
    <revisionDesc>
{change_xml}
    </revisionDesc>
  </teiHeader>
  <text><body><p>{text}</p></body></text>
</TEI>"""


def change(n: int) -> str:
    return f'      <change when="2026-10-0{n}T10:00:00Z" who="#anna" status="draft"><desc>Change {n}</desc></change>'


class RevisionVerificationTestCase(unittest.TestCase):
    def setUp(self) -> None:
        self.test_dir = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.test_dir, True)
        # Same layout as data_root: db/ next to files/
        self.db = DatabaseManager(self.test_dir / "db" / "metadata.db")
        self.repo = FileRepository(self.db)
        self.storage = FileStorage(self.test_dir / "files", self.db)

    def add(self, xml: str, parent: Optional[str] = None) -> str:
        content = xml.encode()
        file_hash, _ = self.storage.save_file(content, "tei", increment_ref=False)
        return self.repo.insert_file(FileCreate(
            id=file_hash, filename=f"{file_hash}.tei.xml", doc_id="doc1", file_type="tei",
            file_size=len(content), parent_stable_id=parent,
        )).stable_id

    def save(self, stable_id: str, xml: str) -> None:
        """Saves new content to an existing file, as the save route does."""
        file = self.file(stable_id)
        content = xml.encode()
        file_hash, _ = self.storage.save_file(content, "tei", increment_ref=False)
        self.repo.update_file(file.id, FileUpdate(id=file_hash, file_size=len(content)), stable_id=stable_id)

    def content(self, stable_id: str) -> str:
        raw = self.storage.read_file(self.file(stable_id).id, "tei")
        assert raw is not None
        return raw.decode()

    def file(self, stable_id: str) -> FileMetadata:
        file = self.repo.get_file_by_stable_id(stable_id)
        assert file is not None
        return file

    def states(self) -> dict[str, str]:
        return dict(verification_states(self.repo.get_all_files()))


class TestHashColumns(RevisionVerificationTestCase):

    def test_insert_computes_columns(self):
        xml = stamp_revision_hashes(make_tei([change(1)]))
        file = self.file(self.add(xml))
        self.assertEqual(len(file.revision_hashes or []), 1)
        self.assertEqual(file.text_hash, (file.revision_hashes or [])[0])

    def test_content_update_recomputes_columns(self):
        stable_id = self.add(stamp_revision_hashes(make_tei([change(1)])))
        self.save(stable_id, self.content(stable_id).replace("Hello", "Hallo"))
        file = self.file(stable_id)
        self.assertNotEqual(file.text_hash, (file.revision_hashes or [])[0])
        self.assertEqual(self.states()[stable_id], "unrevised_edits")

    def test_legacy_file(self):
        stable_id = self.add(make_tei([change(1)]))
        self.assertEqual(self.file(stable_id).revision_hashes, [None])
        self.assertEqual(self.states()[stable_id], "unverifiable")

    def test_stale_cache_is_found_and_fixed(self):
        stable_id = self.add(stamp_revision_hashes(make_tei([change(1)])))
        with self.db.transaction() as conn:
            conn.execute("UPDATE files SET text_hash = 'x' WHERE stable_id = ?", (stable_id,))
        self.assertEqual(find_stale_hash_columns(self.repo), [stable_id])
        self.assertEqual(find_stale_hash_columns(self.repo, fix=True), [stable_id])
        self.assertEqual(find_stale_hash_columns(self.repo), [])


class TestLineage(RevisionVerificationTestCase):

    def make_lineage(self) -> tuple[str, str]:
        parent_xml = stamp_revision_hashes(make_tei([change(1)]))
        parent = self.add(parent_xml)
        child = self.add(stamp_revision_hashes(make_tei([change(1), change(2)]), parent_xml), parent=parent)
        return parent, child

    def test_verified_lineage(self):
        parent, child = self.make_lineage()
        self.assertEqual(self.states(), {parent: "verified", child: "verified"})
        self.assertEqual(find_problems(self.repo), [])

    def test_freezing_records_snapshot(self):
        parent, _ = self.make_lineage()
        file = self.file(parent)
        self.assertEqual(file.frozen_text_hash, file.text_hash)

    def test_snapshot_is_text_at_freeze_time(self):
        parent = self.add(stamp_revision_hashes(make_tei([change(1)])))
        self.save(parent, self.content(parent).replace("Hello", "Hallo"))
        self.add(stamp_revision_hashes(make_tei([change(1), change(2)], "Hallo"), self.content(parent)), parent=parent)
        # Edited before the copy, without a revision: not an integrity problem
        self.assertEqual(self.states()[parent], "unrevised_edits")
        self.assertEqual(find_problems(self.repo), [])

    def test_frozen_file_changed_outside_the_editor(self):
        parent, child = self.make_lineage()
        self.save(parent, self.content(parent).replace("Hello", "Hallo"))
        self.assertEqual(self.states()[parent], "altered")
        self.assertEqual([p.stable_id for p in find_problems(self.repo)], [parent])
        # Copying it again reports it, and keeps the original snapshot
        before = self.file(parent)
        created = self.file(self.add(make_tei([change(1), change(3)], "Hallo"), parent=parent))
        warnings = check_new_version(before, True, created)
        self.assertEqual(len(warnings), 1)
        self.assertIn("has changed", warnings[0])
        self.assertEqual(self.states()[parent], "altered")

    def test_broken_link(self):
        parent_xml = stamp_revision_hashes(make_tei([change(1)]))
        parent = self.add(parent_xml)
        before = self.file(parent)
        # The child's copy of change 1 has another hash: it was not copied from this parent's text
        other = stamp_revision_hashes(make_tei([change(1)], "Other"))
        child = self.add(stamp_revision_hashes(make_tei([change(1), change(2)], "Other"), other), parent=parent)
        self.assertEqual(self.states()[child], "broken_link")
        warnings = check_new_version(before, False, self.file(child))
        self.assertEqual(len(warnings), 1)
        self.assertIn("does not continue", warnings[0])

    def test_unfreeze_and_refreeze_takes_new_snapshot(self):
        parent, child = self.make_lineage()
        self.repo.delete_file(self.file(child).id, stable_id=child)
        self.save(parent, self.content(parent).replace("Hello", "Hallo"))
        self.add(make_tei([change(1), change(3)], "Hallo"), parent=parent)
        self.assertNotEqual(self.states()[parent], "altered")


class TestStampFrozenVersions(RevisionVerificationTestCase):

    def legacy_lineage(self) -> tuple[str, str, str]:
        root = self.add(make_tei([change(1)]))
        middle = self.add(make_tei([change(1), change(2)]), parent=root)
        leaf = self.add(make_tei([change(1), change(2), change(3)], "Hallo"), parent=middle)
        return root, middle, leaf

    def test_dry_run_changes_nothing(self):
        root, middle, leaf = self.legacy_lineage()
        before = {s: self.file(s).id for s in (root, middle, leaf)}
        result = stamp_frozen_versions(self.repo, self.storage, dry_run=True)
        self.assertEqual(sorted(result.stamped), sorted([root, middle, leaf]))
        self.assertEqual({s: self.file(s).id for s in (root, middle, leaf)}, before)

    def test_stamps_frozen_versions_and_copies_into_descendants(self):
        root, middle, leaf = self.legacy_lineage()
        updated_before = self.file(leaf).updated_at
        result = stamp_frozen_versions(self.repo, self.storage)
        self.assertEqual(result.broken_links, [])
        root_hashes = self.file(root).revision_hashes or []
        middle_hashes = self.file(middle).revision_hashes or []
        leaf_hashes = self.file(leaf).revision_hashes or []
        self.assertIsNotNone(root_hashes[0])
        self.assertEqual(middle_hashes[0], root_hashes[0])
        self.assertIsNotNone(middle_hashes[1])
        # The leaf gets copies of its ancestors' hashes, but no hash of its own
        self.assertEqual(leaf_hashes, [root_hashes[0], middle_hashes[1], None])
        self.assertEqual(self.states(), {root: "verified", middle: "verified", leaf: "unverifiable"})
        self.assertEqual(self.file(leaf).updated_at, updated_before)
        # Frozen versions get their snapshot
        self.assertEqual(self.file(root).frozen_text_hash, self.file(root).text_hash)

    def test_is_idempotent(self):
        self.legacy_lineage()
        stamp_frozen_versions(self.repo, self.storage)
        self.assertEqual(stamp_frozen_versions(self.repo, self.storage).stamped, [])


if __name__ == "__main__":
    unittest.main()
