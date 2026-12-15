"""
Race between an annotator saving a document and a reviewer adding to its standOff.

The annotator's `POST /files/save` reads the stored file, merges the other users' standOff
contributions into the annotator's text and writes the result. A reviewer's contribution
(`files_comments.py`) is a read-modify-write of the same stored file. `save_file` does not take the
per-file lock that the contribution endpoints use, and the stored file is read before the awaited
`document.save` event handlers run, so a contribution that lands in between is overwritten.

The save therefore writes under the content lock (`lib/core/content_lock.py`) and merges again if the
stored file changed since it read it. The race is made deterministic by running the reviewer's
request inside the `document.save` event, which `save_file` awaits after it has read the stored file
and before it writes the new one.

@testCovers fastapi_app/routers/files_save.py
@testCovers fastapi_app/routers/files_comments.py
"""

import asyncio
import hashlib
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from typing import Any, Awaitable, Callable
from unittest.mock import AsyncMock, MagicMock, patch

from fastapi_app.lib.core import content_lock
from fastapi_app.lib.models.models_files import SaveFileRequest
from fastapi import HTTPException

from fastapi_app.lib.models.models_messages import ReplyRequest, StandOffSaveRequest
from fastapi_app.routers import files_comments, files_save

FIXTURE = Path(__file__).parent.parent / "fixtures" / "standoff" / "messages-sample.tei.xml"
STABLE_ID = "stable01"
REPLY_TEXT = "Reviewer reply added while the annotator saves"
BODY_EDIT = "Ibid., pp."

ANNOTATOR = {"username": "jdoe", "fullname": "Jane Doe", "roles": ["annotator"]}
REVIEWER = {"username": "asmith", "fullname": "Anna Smith", "roles": ["reviewer"]}


class FakeStorage:
    """Content-addressed in-memory storage."""

    def __init__(self) -> None:
        self.files: dict[str, bytes] = {}

    def save_file(self, content: bytes, file_type: str, increment_ref: bool = True) -> tuple[str, str]:
        file_hash = hashlib.sha256(content).hexdigest()
        self.files[file_hash] = content
        return file_hash, f"/fake/{file_hash}"

    def read_file(self, file_hash: str, file_type: str) -> bytes | None:
        return self.files.get(file_hash)


class TestAnnotatorSaveVersusReviewerContribution(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.original = FIXTURE.read_text(encoding="utf-8").replace("<fileDesc>", '<fileDesc xml:id="doc1">', 1)
        # the annotator's editor holds the text as loaded, plus the annotator's own edit of the body
        self.annotator_text = self.original.replace("Ibid., p.", BODY_EDIT, 1)
        self.assertNotEqual(self.annotator_text, self.original)

        self.storage = FakeStorage()
        file_hash, _ = self.storage.save_file(self.original.encode("utf-8"), "tei")
        self.file = SimpleNamespace(
            id=file_hash, stable_id=STABLE_ID, doc_id="doc1", file_type="tei", variant=None, version=2,
            is_gold_standard=False, doc_collections=["c1"], label=None, status=None, pdf_stable_id=None,
        )

        self.repo = MagicMock()
        # like the repository, every fetch returns a new object, a snapshot of the record
        self.repo.get_file_by_id_or_stable_id.side_effect = lambda _id: SimpleNamespace(**vars(self.file))
        self.repo.get_file_by_stable_id.side_effect = lambda _id: SimpleNamespace(**vars(self.file))
        self.repo.get_gold_standard.return_value = None
        self.repo.get_pdf_for_document.return_value = None
        self.repo.is_frozen.return_value = False

        def update_file(file_id: str, updates: Any, stable_id: str | None = None) -> SimpleNamespace:
            if updates.id:
                self.file.id = updates.id
            return self.file

        self.repo.update_file.side_effect = update_file
        content_lock._process_locks.clear()
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        settings = patch.object(content_lock, "get_settings", return_value=SimpleNamespace(db_dir=Path(tmp.name)))
        settings.start()
        self.addCleanup(settings.stop)

    def stored_text(self) -> str:
        content = self.storage.read_file(self.file.id, "tei")
        assert content is not None
        return content.decode("utf-8")

    async def reviewer_replies(self) -> None:
        await files_comments.add_comment_reply(
            STABLE_ID, "uc-aaa111", ReplyRequest(text=REPLY_TEXT), user=REVIEWER, session_id="reviewer-session",
            file_repo=self.repo, file_storage=self.storage, sse_service=MagicMock(), session_manager=MagicMock(),
        )

    async def annotator_saves(self, during_save: Callable[[], Awaitable[None]] | None = None) -> None:
        """Runs `save_file`; `during_save` runs inside the awaited `document.save` event."""
        async def emit(event: str, **_kwargs: Any) -> None:
            if event == "document.save" and during_save:
                await during_save()

        bus = MagicMock()
        bus.emit = AsyncMock(side_effect=emit)
        http_request = SimpleNamespace(url=SimpleNamespace(scheme="http", netloc="localhost"))
        with (
            patch.object(files_save, "get_settings", return_value=SimpleNamespace(db_dir=Path("."))),
            patch.object(files_save, "acquire_lock", return_value=True),
            patch.object(files_save, "get_all_active_locks", return_value={}),
            patch.object(files_save, "_validate_collection_access", return_value=["c1"]),
            patch.object(files_save, "emit_document_saved", new=AsyncMock()),
            patch.object(files_save, "broadcast_to_other_sessions"),
            patch("fastapi_app.lib.sse.event_bus.get_event_bus", return_value=bus),
            patch("fastapi_app.lib.utils.xml_utils.apply_entity_encoding_from_config", side_effect=lambda xml: xml),
        ):
            response = await files_save.save_file(
                SaveFileRequest(xml_string=self.annotator_text, file_id=STABLE_ID),
                http_request,  # type: ignore[arg-type]
                user=ANNOTATOR, session_id="annotator-session", file_repo=self.repo, file_storage=self.storage,
                sse_service=MagicMock(), session_manager=MagicMock(),
            )
        self.assertEqual(response.status, "saved")

    def with_new_comment(self, xml: str) -> str:
        """`xml` with a comment of the reviewer added to the comment list."""
        comment = (
            '<annotation xml:id="uc-new001" motivation="commenting" target="#xpath(/TEI/text/back/listBibl/bibl[1])" resp="#asmith">'
            '<revisionDesc><change when="2026-12-15T10:00:00Z" who="#asmith"/></revisionDesc>'
            '<note type="fingerprint">aaaaaaaa</note><note type="comment">New comment</note></annotation>\n    '
        )
        marker = "</listAnnotation>\n  </standOff>"
        self.assertIn(marker, xml)
        return xml.replace(marker, comment + marker, 1)

    async def reviewer_saves_standoff(self, xml: str) -> Any:
        return await files_comments.save_standoff_contribution(
            STABLE_ID, StandOffSaveRequest(xml_string=xml), user=REVIEWER, session_id="reviewer-session",
            file_repo=self.repo, file_storage=self.storage, sse_service=MagicMock(), session_manager=MagicMock(),
        )

    def reviewer_patches(self) -> Any:
        bus = MagicMock()
        bus.emit = AsyncMock()
        return patch.multiple(
            files_comments,
            check_file_access=MagicMock(return_value=True),
            broadcast_to_other_sessions=MagicMock(),
            get_event_bus=MagicMock(return_value=bus),
        )

    async def test_reply_added_before_the_save_is_kept(self) -> None:
        """Control: the merge on save keeps a reply that is already stored."""
        with self.reviewer_patches():
            await self.reviewer_replies()
        self.assertIn(REPLY_TEXT, self.stored_text())

        await self.annotator_saves()

        result = self.stored_text()
        self.assertIn(BODY_EDIT, result)
        self.assertIn(REPLY_TEXT, result)

    async def test_reply_added_during_the_save_is_kept(self) -> None:
        """The reply lands after `save_file` read the stored file and before it writes: the save merges again."""
        with self.reviewer_patches():
            await self.annotator_saves(during_save=self.reviewer_replies)

        result = self.stored_text()
        self.assertIn(BODY_EDIT, result)
        self.assertIn(REPLY_TEXT, result)

    async def test_standoff_of_an_editor_with_a_changed_text_is_refused(self) -> None:
        """The annotator saved text changes that the reviewer's editor has not followed yet."""
        stale_editor_text = self.with_new_comment(self.original)
        stored = self.annotator_text
        self.storage.files.clear()
        self.file.id, _ = self.storage.save_file(stored.encode("utf-8"), "tei")

        with self.reviewer_patches(), self.assertRaises(HTTPException) as raised:
            await self.reviewer_saves_standoff(stale_editor_text)

        self.assertEqual(raised.exception.status_code, 409)
        self.assertEqual(raised.exception.detail["code"], files_comments.TEXT_CHANGED_CODE)
        self.assertEqual(self.stored_text(), stored)

    async def test_standoff_of_an_editor_with_the_stored_text_is_saved(self) -> None:
        with self.reviewer_patches():
            response = await self.reviewer_saves_standoff(self.with_new_comment(self.original))
        self.assertEqual(response.status, "saved")
        self.assertIn("New comment", self.stored_text())

    async def test_formatting_of_the_text_is_no_change(self) -> None:
        """The editor serializes the text differently (indentation, line breaks) from the stored file."""
        reformatted = self.original.replace("\n    <front/>", "\n\n        <front/>", 1)
        self.assertNotEqual(reformatted, self.original)
        with self.reviewer_patches():
            response = await self.reviewer_saves_standoff(self.with_new_comment(reformatted))
        self.assertEqual(response.status, "saved")


class TestContentLock(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        content_lock._process_locks.clear()
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        settings = patch.object(content_lock, "get_settings", return_value=SimpleNamespace(db_dir=Path(tmp.name)))
        settings.start()
        self.addCleanup(settings.stop)

    async def test_cycles_on_one_file_do_not_overlap(self) -> None:
        running = 0
        overlap = False

        async def cycle() -> None:
            nonlocal running, overlap
            async with content_lock.locked_content("stable01"):
                running += 1
                overlap = overlap or running > 1
                await asyncio.sleep(0.02)
                running -= 1

        await asyncio.gather(*(cycle() for _ in range(5)))
        self.assertFalse(overlap)

    async def test_file_lock_of_another_process_is_waited_for_and_times_out(self) -> None:
        """A handle on the lock file stands for another worker that holds the lock."""
        from fastapi_app.lib.utils.file_lock import NonBlockingFileLock

        stripe = content_lock._stripe("stable01")
        other_worker = NonBlockingFileLock(content_lock._lock_dir() / f"{stripe:02d}.lock")
        self.assertTrue(other_worker.try_acquire())
        try:
            with self.assertRaises(content_lock.ContentLockTimeout):
                async with content_lock.locked_content("stable01", timeout=0.1):
                    self.fail("The lock of another worker was ignored")
        finally:
            other_worker.release()
        async with content_lock.locked_content("stable01", timeout=0.1):
            pass


if __name__ == "__main__":
    unittest.main()
