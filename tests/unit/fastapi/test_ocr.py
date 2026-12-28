"""
Unit tests for the OCR infrastructure:
engine registry and the OCR endpoints.

@testCovers fastapi_app/lib/ocr/registry.py
@testCovers fastapi_app/lib/models/models_ocr.py
@testCovers fastapi_app/routers/ocr.py
@testCovers fastapi_app/lib/ocr/job_types.py
"""

import gc
import io
import logging
import os
import shutil
import tempfile
import threading
import time
import unittest
from functools import partial
from pathlib import Path
from types import SimpleNamespace
from typing import Any, Callable, Optional
from unittest.mock import MagicMock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from fastapi_jobqueue import JobManager, MemoryJobStore
from fastapi_jobqueue.errors import JobCancelled
from PIL import Image, ImageDraw

from fastapi_app.config import get_settings
from fastapi_app.lib.core import locking
from fastapi_app.lib.core.db_utils import close_all_connections
from fastapi_app.lib.core.dependencies import get_file_repository, get_file_storage, require_authenticated_user
from fastapi_app.lib.core.locking import acquire_lock, check_lock, release_lock, reset_locks_db_initialized
from fastapi_app.lib.jobs import create_job_manager, set_job_manager
from fastapi_app.lib.jobs import manager as manager_module
import pypdfium2 as pdfium

from fastapi_app.lib.models.models_ocr import TextQualityReport
from fastapi_app.lib.ocr import job_types as ocr_job_types
from ocr_kit.base import OcrEngine, OcrOption, OcrOptionValue, OcrResult, OcrWord
from ocr_kit.progress import report_progress
from ocr_kit.layout_check import extract_layer_words
from fastapi_app.lib.ocr.registry import OcrEngineRegistry
from ocr_kit.text_quality import analyze_text_layer
from fastapi_app.routers import ocr as ocr_router

PROJECT_ROOT = Path(__file__).resolve().parents[3]
TEXT_PDF = PROJECT_ROOT / "tests" / "e2e" / "fixtures" / "pdf" / "test-document.pdf"
EMPTY_PDF = PROJECT_ROOT / "app" / "public" / "empty.pdf"
USER = {"username": "alice", "roles": ["user", "annotator"], "groups": []}


def make_image_only_pdf(path: Path) -> None:
    """Write a one-page PDF that contains only an image (a fake scan)."""
    image = Image.new("RGB", (600, 800), "white")
    ImageDraw.Draw(image).rectangle((50, 50, 550, 100), fill="black")
    buffer = io.BytesIO()
    image.save(buffer, format="PDF", resolution=72)
    path.write_bytes(buffer.getvalue())


def word(text: str, left: float, top: float, width: float = 0.05, height: float = 0.01) -> OcrWord:
    """Create a word box."""
    return OcrWord(text=text, left=left, top=top, right=left + width, bottom=top + height)


def page_words(page_index: int) -> list[OcrWord]:
    """Return the words of the text layer of a page of TEXT_PDF."""
    document = pdfium.PdfDocument(str(TEXT_PDF))
    try:
        return extract_layer_words(document[page_index])
    finally:
        document.close()


def shifted(words: list[OcrWord], dy: float) -> list[OcrWord]:
    """Move word boxes down by a fraction of the page height."""
    return [OcrWord(w.text, w.left, w.top + dy, w.right, w.bottom + dy) for w in words]


class FakeEngine(OcrEngine):
    id = "fake"
    name = "Fake OCR"
    description = "Copies the input"

    def __init__(self):
        self.calls: list[tuple[list[str], dict[str, OcrOptionValue]]] = []
        self.rebuild_flags: list[bool] = []
        self.result: Optional[str | OcrResult] = "done"
        self.words: Optional[list[OcrWord]] = None
        """Words returned by recognize_words(); word recognition is unsupported if None."""
        self.error: Optional[Exception] = None
        """Exception raised by recognize(), if set."""
        self.during_recognize: Optional[Callable[[], None]] = None
        """Called inside recognize(), if set."""

    def get_options(self) -> dict[str, OcrOption]:
        return {
            "mode": {"type": "string", "options": ["a", "b"], "default": "a"},
            "flag": {"type": "boolean", "default": False},
        }

    def is_available(self) -> bool:
        return True

    def get_languages(self) -> list[str]:
        return ["de", "en", "zh-Hans"]

    def supports_word_recognition(self) -> bool:
        return self.words is not None

    def recognize_words(self, image_path: Path, languages: list[str]) -> list[OcrWord]:
        return self.words or []

    def recognize(
        self,
        input_path: Path,
        output_path: Path,
        languages: list[str],
        options: dict[str, OcrOptionValue],
        rebuild: bool = False,
    ) -> Optional[str | OcrResult]:
        self.calls.append((languages, options))
        self.rebuild_flags.append(rebuild)
        if self.during_recognize is not None:
            self.during_recognize()
        if self.error is not None:
            raise self.error
        shutil.copy(TEXT_PDF, output_path)
        return self.result


class FakeStorage:
    def __init__(self, root: Path):
        self.root = root
        self.saved: list[bytes] = []

    def get_file_path(self, file_hash: str, file_type: str) -> Optional[Path]:
        path = self.root / f"{file_hash}.{file_type}"
        return path if path.exists() else None

    def save_file(self, content: bytes, file_type: str, increment_ref: bool = True) -> tuple[str, Path]:
        self.saved.append(content)
        path = self.root / f"newhash.{file_type}"
        path.write_bytes(content)
        return "newhash", path


class FakeRepo:
    def __init__(self, files: dict[str, SimpleNamespace]):
        self.files = files
        self.updates: list[tuple[str, dict]] = []

    def get_file_by_stable_id(self, stable_id: str, include_deleted: bool = False) -> Optional[SimpleNamespace]:
        return self.files.get(stable_id)

    def update_file(self, file_id: str, updates, stable_id: Optional[str] = None) -> Optional[SimpleNamespace]:
        self.updates.append((file_id, updates.model_dump(exclude_unset=True)))
        return self.files.get(stable_id) if stable_id else None

    def create_pdf_version(self, stable_id: str, new_file_id: str, file_size: int, file_metadata: dict, created_by: Optional[str] = None):
        source = self.files[stable_id]
        self.updates.append((source.id, {"id": new_file_id, "file_size": file_size, "file_metadata": file_metadata}))
        new_stable_id = f"{stable_id}-new"
        self.files[new_stable_id] = SimpleNamespace(id=new_file_id, stable_id=new_stable_id, file_type="pdf", file_metadata=file_metadata)
        return self.files[new_stable_id]


class OcrJobsHarness:
    """
    Runs the OCR router with a job manager on a MemoryJobStore: the handlers of the OCR jobs use
    the fake repository and storage of the test, and the job's owner is looked up as the user.
    """

    tmp: Path
    client: TestClient
    manager: JobManager

    def start_app(self, test: unittest.TestCase, repo: object, storage: object, user: dict[str, Any]) -> TestClient:
        """Create the app and the manager, start the manager (TestClient context) and return the client."""
        test.enterContext(patch.dict(os.environ, {"DATA_ROOT": str(self.tmp)}))
        get_settings.cache_clear()
        reset_locks_db_initialized()
        test.addCleanup(self._restore, manager_module._manager)
        self.manager = create_job_manager(MemoryJobStore())
        self.manager.poll_interval = 0.02
        set_job_manager(self.manager)
        auth_manager = MagicMock()
        auth_manager.get_user_by_username.side_effect = lambda username: user if username == user["username"] else None
        test.enterContext(patch("fastapi_app.lib.jobs.auth.get_auth_manager", lambda: auth_manager))
        test.enterContext(patch.object(ocr_job_types, "_file_repository", lambda: repo))
        test.enterContext(patch("fastapi_app.lib.jobs.hooks._file_repository", lambda: repo))
        test.enterContext(patch.object(ocr_job_types, "_file_storage", lambda: storage))
        app = FastAPI(lifespan=self.manager.lifespan)
        app.include_router(ocr_router.router)
        app.dependency_overrides[require_authenticated_user] = lambda: user
        app.dependency_overrides[get_file_repository] = lambda: repo
        app.dependency_overrides[get_file_storage] = lambda: storage
        # the context manager runs the lifespan, which starts the manager, and keeps the event loop running
        self.client = TestClient(app).__enter__()
        test.addCleanup(self.client.__exit__, None, None, None)
        return self.client

    @staticmethod
    def _restore(saved: JobManager | None) -> None:
        manager_module._manager = saved
        get_settings.cache_clear()
        reset_locks_db_initialized()
        close_all_connections()
        gc.collect()

    def get_job(self, job_id: str) -> dict[str, Any]:
        return self.client.portal.call(self.manager.get, job_id).model_dump(mode="json")

    def wait_for(self, job: dict[str, Any], timeout: float = 30) -> dict[str, Any]:
        """Wait until a job is finished and return it."""
        deadline = time.monotonic() + timeout
        while job["status"] in ("queued", "active"):
            if time.monotonic() > deadline:
                raise AssertionError(f"Job did not finish: {job}")
            time.sleep(0.02)
            job = self.get_job(job["id"])
        return job

    def active_job_id(self) -> str:
        """The id of the job that runs (called from the engine's worker thread)."""
        jobs = self.client.portal.call(partial(self.manager.list, statuses=("active",)))
        assert len(jobs) == 1, jobs
        return jobs[0].id

    def cancel(self, job_id: str) -> None:
        """Cancel a job; called from the engine's worker thread or the test thread."""
        self.client.portal.call(self.manager.cancel, job_id)

    def restart_worker(self) -> None:
        """Stop the job manager like a worker that shuts down, and start it again like its replacement."""
        self.manager.maintenance_interval = 0.05
        self.client.portal.call(self.manager.stop)
        self.client.portal.call(self.manager.start)


class TestOcrRouter(OcrJobsHarness, unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)
        make_image_only_pdf(self.tmp / "oldhash.pdf")
        shutil.copy(TEXT_PDF, self.tmp / "texthash.pdf")
        self.pdf = SimpleNamespace(id="oldhash", stable_id="pdf1", file_type="pdf", file_metadata={"x": 1})
        self.text_pdf = SimpleNamespace(id="texthash", stable_id="pdf2", file_type="pdf", file_metadata={})
        self.tei = SimpleNamespace(id="teihash", stable_id="tei1", file_type="tei", file_metadata={})
        self.repo = FakeRepo({"pdf1": self.pdf, "pdf2": self.text_pdf, "tei1": self.tei})
        self.storage = FakeStorage(self.tmp)
        self.engine = FakeEngine()
        OcrEngineRegistry.reset_instance()
        self.addCleanup(OcrEngineRegistry.reset_instance)
        OcrEngineRegistry.get_instance().register(self.engine)
        OcrEngineRegistry.get_instance().register(UnavailableEngine())
        self.allowed = True
        self.enterContext(patch.object(ocr_job_types, "check_file_access", lambda file, user, op: self.allowed))
        self.enterContext(patch("fastapi_app.lib.jobs.hooks.check_file_access", lambda file, user, op: self.allowed))
        self.start_app(self, self.repo, self.storage, USER)

    def start(self, payload: dict[str, Any]) -> dict[str, Any]:
        """Submit an OCR job and return it."""
        response = self.client.post("/ocr", json=payload)
        self.assertEqual(response.status_code, 202, response.text)
        job = response.json()
        self.assertEqual(job["type"], "ocr")
        self.assertEqual(job["resources"], [f"file:{payload['stable_id']}"])
        return job

    def wait_for(self, job: dict[str, Any], timeout: float = 30) -> dict[str, Any]:
        """
        Wait until a job is finished and its PDF is unlocked, and return it: the job queue stores the
        finished status before it releases the resources, so a job started right after the status
        was read could otherwise find the PDF still locked (409).
        """
        finished = super().wait_for(job, timeout)
        for resource in finished["resources"]:
            if resource.startswith("file:"):
                self.assert_unlocked(resource.removeprefix("file:"))
        return finished

    def run_ocr(self, payload: dict[str, Any]) -> dict[str, Any]:
        """Submit an OCR job, wait for it and return the finished job."""
        return self.wait_for(self.start(payload))

    def ocr_result(self, payload: dict[str, Any]) -> dict[str, Any]:
        """Run OCR and return the result of the successful job."""
        job = self.run_ocr(payload)
        self.assertEqual(job["status"], "done", job.get("error"))
        return job["result"]

    def lock_of(self, stable_id: str) -> locking.LockStatus:
        return check_lock(stable_id, "other-session", get_settings().db_dir, logging.getLogger(__name__))

    def assert_unlocked(self, stable_id: str) -> None:
        """The lock is released right after the job is finished, possibly after the status was read."""
        deadline = time.monotonic() + 5
        while self.lock_of(stable_id)["is_locked"] and time.monotonic() < deadline:
            time.sleep(0.02)
        self.assertFalse(self.lock_of(stable_id)["is_locked"])

    def block_engine(self) -> tuple[threading.Event, threading.Event]:
        """Make the engine wait in its runs until the returned `release` event is set."""
        started = threading.Event()
        release = threading.Event()

        def during_recognize() -> None:
            started.set()
            release.wait(10)

        self.engine.during_recognize = during_recognize
        return started, release

    def test_list_engines_only_lists_available_engines(self):
        response = self.client.get("/ocr/engines")
        self.assertEqual(response.status_code, 200)
        engines = response.json()
        self.assertEqual([e["id"] for e in engines], ["fake"])
        self.assertEqual(engines[0]["languages"], ["de", "en", "zh-Hans"])
        self.assertEqual(engines[0]["default_languages"], ["en"])
        self.assertEqual(engines[0]["options"]["mode"]["options"], ["a", "b"])

    def test_text_quality(self):
        response = self.client.get("/ocr/text-quality/pdf1")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "missing")
        self.assertEqual(self.client.get("/ocr/text-quality/tei1").status_code, 404)
        self.assertEqual(self.client.get("/ocr/text-quality/nope").status_code, 404)
        self.allowed = False
        self.assertEqual(self.client.get("/ocr/text-quality/pdf1").status_code, 403)

    def test_apply_ocr_creates_a_new_pdf(self):
        body = self.ocr_result({"stable_id": "pdf1", "engine": "fake", "languages": ["deu", "zh-hans"], "options": {"flag": True}})
        self.assertTrue(body["changed"])
        self.assertEqual((body["stable_id"], body["source_stable_id"]), ("pdf1-new", "pdf1"))
        self.assertEqual(body["quality"]["status"], "good")
        self.assertEqual(body["quality"]["ocr_applied"]["languages"], ["de", "zh-Hans"])
        self.assertEqual(self.engine.calls, [(["de", "zh-Hans"], {"mode": "a", "flag": True})])
        file_id, update = self.repo.updates[0]
        self.assertEqual(file_id, "oldhash")
        self.assertEqual(update["id"], "newhash")
        self.assertEqual(update["file_size"], TEXT_PDF.stat().st_size)
        self.assertEqual(update["file_metadata"]["x"], 1)
        self.assertEqual(update["file_metadata"]["ocr"]["engine"], "fake")
        self.assertEqual(update["file_metadata"]["ocr"]["applied_by"], "alice")

    def test_the_pdf_is_locked_while_the_job_runs(self):
        started, release = self.block_engine()
        job = self.start({"stable_id": "pdf1", "engine": "fake"})
        try:
            self.assertTrue(started.wait(10))
            self.assertEqual(self.lock_of("pdf1"), {"is_locked": True, "locked_by": f"job:{job['id']}"})
        finally:
            release.set()
        self.assertEqual(self.wait_for(job)["status"], "done")
        self.assert_unlocked("pdf1")

    def test_text_quality_layout_check(self):
        # without an engine that recognizes words, the layout check is skipped
        body = self.client.get("/ocr/text-quality/pdf2?layout=true").json()
        self.assertEqual((body["status"], body["layout_checked"]), ("good", False))
        # recognized words at other places than in the text layer
        self.engine.words = shifted(page_words(2), 0.05)
        body = self.client.get("/ocr/text-quality/pdf2?layout=true").json()
        self.assertEqual((body["status"], body["layout_checked"]), ("poor", True))
        self.assertLess(body["layout_position_match"], 0.5)
        # without the parameter, only the character checks run
        body = self.client.get("/ocr/text-quality/pdf2").json()
        self.assertEqual((body["status"], body["layout_checked"]), ("good", False))
        # a missing text layer is not compared
        body = self.client.get("/ocr/text-quality/pdf1?layout=true").json()
        self.assertEqual((body["status"], body["layout_checked"]), ("missing", False))

    def test_apply_ocr_records_method_and_rebuild(self):
        self.engine.result = OcrResult(message="rasterized", method="force", fallback_reason="Ghostscript is not installed", models=["best/deu"])
        body = self.ocr_result({"stable_id": "pdf1", "engine": "fake", "rebuild": True})
        self.assertEqual((body["message"], body["method"], body["fallback_reason"]), ("rasterized", "force", "Ghostscript is not installed"))
        self.assertEqual(body["quality"]["ocr_applied"]["method"], "force")
        self.assertEqual(self.engine.rebuild_flags, [True])
        record = self.repo.updates[0][1]["file_metadata"]["ocr"]
        self.assertEqual((record["method"], record["fallback_reason"]), ("force", "Ghostscript is not installed"))
        self.assertEqual(record["models"], ["best/deu"])
        # engines that return a plain message record no method
        self.engine.result = "done"
        body = self.ocr_result({"stable_id": "pdf1", "engine": "fake"})
        self.assertEqual((body["message"], body["method"]), ("done", None))
        self.assertNotIn("method", body["quality"]["ocr_applied"])
        self.assertEqual(self.engine.rebuild_flags, [True, False])

    def test_apply_ocr_uses_default_languages(self):
        self.ocr_result({"stable_id": "pdf1", "engine": "fake"})
        self.assertEqual(self.engine.calls[0][0], ["en"])

    def test_progress_is_recorded_while_running(self):
        seen: list[dict[str, Any]] = []

        def during_recognize() -> None:
            report_progress("Recognizing text", 1, 4, "page")
            job_id = self.active_job_id()
            deadline = time.monotonic() + 10
            # the manager writes the progress with its next poll
            while time.monotonic() < deadline:
                progress = self.get_job(job_id)["progress"]
                if progress["phase"] == "Recognizing text":
                    seen.append(progress)
                    return
                time.sleep(0.02)

        self.engine.during_recognize = during_recognize
        job = self.run_ocr({"stable_id": "pdf1", "engine": "fake"})
        self.assertEqual(job["status"], "done")
        progress = seen[0]
        self.assertEqual((progress["phase"], progress["done"], progress["total"], progress["unit"], progress["value"]), ("Recognizing text", 1, 4, "page", 25))

    def test_failed_job_reports_the_error(self):
        self.engine.error = ValueError("The PDF is protected by a password")
        with self.assertLogs("fastapi_jobqueue", level="ERROR"):
            job = self.run_ocr({"stable_id": "pdf1", "engine": "fake"})
        self.assertEqual(job["status"], "error")
        self.assertEqual(job["error"], {"message": "The PDF is protected by a password", "status": 400, "code": None, "params": {}})
        self.engine.error = RuntimeError("tesseract crashed")
        with self.assertLogs("fastapi_app.lib.ocr.job_types", level="ERROR"), self.assertLogs("fastapi_jobqueue", level="ERROR"):
            job = self.run_ocr({"stable_id": "pdf1", "engine": "fake"})
        self.assertEqual((job["status"], job["error"]["status"]), ("error", 500))
        self.assertIn("tesseract crashed", job["error"]["message"])
        self.assertEqual(self.repo.updates, [])
        self.assert_unlocked("pdf1")

    def test_second_ocr_for_same_pdf_conflicts(self):
        started, release = self.block_engine()
        try:
            first = self.start({"stable_id": "pdf1", "engine": "fake"})
            self.assertTrue(started.wait(10))
            response = self.client.post("/ocr", json={"stable_id": "pdf1", "engine": "fake"})
            self.assertEqual(response.status_code, 409, response.text)
            self.assertEqual(response.json()["detail"]["message"], "Text recognition is already running for this PDF")
            # another PDF is queued behind the first job (one text recognition at a time)
            other = self.start({"stable_id": "pdf2", "engine": "fake"})
            time.sleep(0.2)
            self.assertEqual(self.get_job(other["id"])["status"], "queued")
            self.assertEqual(len(self.engine.calls), 1)
        finally:
            release.set()
        self.assertEqual(self.wait_for(first)["status"], "done")
        self.assertEqual(self.wait_for(other)["status"], "done")
        # once the job is finished, the PDF can be processed again
        self.assertEqual(self.run_ocr({"stable_id": "pdf1", "engine": "fake"})["status"], "done")

    def test_running_job_is_cancelled_at_the_next_progress_report(self):
        reports_after_cancel = []

        def during_recognize() -> None:
            self.cancel(self.active_job_id())
            report_progress("Recognizing text", 1, 4, "page")
            reports_after_cancel.append(True)

        self.engine.during_recognize = during_recognize
        job = self.run_ocr({"stable_id": "pdf1", "engine": "fake"})
        self.assertEqual(job["status"], "cancelled")
        self.assertIsNone(job["error"])
        self.assertEqual(reports_after_cancel, [])
        # the PDF is not replaced
        self.assertEqual(self.repo.updates, [])
        self.assertEqual(self.storage.saved, [])
        # the PDF can be processed again
        self.engine.during_recognize = None
        self.assertEqual(self.run_ocr({"stable_id": "pdf1", "engine": "fake"})["status"], "done")

    def test_cancelled_run_of_an_engine_without_progress_reports_is_discarded(self):
        self.engine.during_recognize = lambda: self.cancel(self.active_job_id())
        job = self.run_ocr({"stable_id": "pdf1", "engine": "fake"})
        self.assertEqual(job["status"], "cancelled")
        self.assertEqual(self.repo.updates, [])

    def test_engine_error_after_cancel_is_reported_as_cancelled(self):
        self.engine.during_recognize = lambda: self.cancel(self.active_job_id())
        # e.g. an engine that wraps the cancellation raised in its progress report in its own error
        self.engine.error = RuntimeError("pipeline aborted")
        job = self.run_ocr({"stable_id": "pdf1", "engine": "fake"})
        self.assertEqual(job["status"], "cancelled")

    def test_engine_lock_is_kept_until_a_cancelled_engine_returns(self):
        # the job task is cancelled while the engine thread runs on, e.g. when the worker stops,
        # the job loses its lease or an admin deletes the active job
        db_dir, log = get_settings().db_dir, logging.getLogger(__name__)

        def engine_lock_free() -> bool:
            """Whether another job could take the OCR engine lock (which check_lock does not report)."""
            if not acquire_lock(ocr_job_types.OCR_ENGINE_LOCK_ID, "job:probe", db_dir, log):
                return False
            release_lock(ocr_job_types.OCR_ENGINE_LOCK_ID, "job:probe", db_dir, log)
            return True

        started, release = self.block_engine()
        try:
            job = self.start({"stable_id": "pdf1", "engine": "fake"})
            self.assertTrue(started.wait(10))
            self.assertFalse(engine_lock_free())

            async def cancel_task() -> None:
                self.manager._running[job["id"]].task.cancel()

            with self.assertLogs(ocr_job_types.logger.name, level="WARNING") as logs:
                self.client.portal.call(cancel_task)
                time.sleep(0.5)
                # another worker must not start a second engine run meanwhile
                self.assertFalse(engine_lock_free())
                release.set()
                deadline = time.monotonic() + 5
                while not engine_lock_free() and time.monotonic() < deadline:
                    time.sleep(0.02)
                self.assertTrue(engine_lock_free())
            self.assertTrue(any("still runs" in line for line in logs.output), logs.output)
        finally:
            release.set()

    def test_job_interrupted_by_a_worker_restart_runs_again(self):
        # the engine reports progress until the run is stopped or released
        started, release = threading.Event(), threading.Event()
        stopped: list[bool] = []

        def during_recognize() -> None:
            if started.is_set():
                return  # the run after the restart
            started.set()
            try:
                while not release.wait(0.02):
                    report_progress("Recognizing text", 1, 4, "page")
            except JobCancelled:
                stopped.append(True)
                raise

        self.engine.during_recognize = during_recognize
        try:
            job = self.start({"stable_id": "pdf1", "engine": "fake"})
            self.assertTrue(started.wait(10))
            # stopping the worker stops the engine at its next progress report, without storing anything
            self.restart_worker()
            self.assertEqual(stopped, [True])
            self.assertEqual(self.storage.saved, [])
            job = self.wait_for(self.get_job(job["id"]))
        finally:
            release.set()
        self.assertEqual(job["status"], "done", job.get("error"))
        self.assertEqual(len(self.engine.calls), 2)
        self.assertEqual(job["result"]["stable_id"], "pdf1-new")
        self.assertEqual(len(self.storage.saved), 1)

    def test_resumed_job_does_not_run_the_engine_again_after_the_result_was_stored(self):
        # the worker stops while the job checks the stored text layer
        checking, release = threading.Event(), threading.Event()

        def blocking_analysis(path: Path) -> TextQualityReport:
            if not checking.is_set():
                checking.set()
                release.wait(10)
            return analyze_text_layer(path)

        self.enterContext(patch.object(ocr_job_types, "analyze_text_layer", blocking_analysis))
        try:
            job = self.start({"stable_id": "pdf1", "engine": "fake"})
            self.assertTrue(checking.wait(10))
            self.assertEqual(len(self.storage.saved), 1)
            self.restart_worker()
            job = self.wait_for(self.get_job(job["id"]))
        finally:
            release.set()
        self.assertEqual(job["status"], "done", job.get("error"))
        # the engine ran once, and the result was stored once
        self.assertEqual(len(self.engine.calls), 1)
        self.assertEqual(len(self.storage.saved), 1)
        self.assertEqual((job["result"]["stable_id"], job["result"]["source_stable_id"]), ("pdf1-new", "pdf1"))
        self.assertEqual(job["result"]["message"], "done")
        self.assertEqual(job["result"]["quality"]["ocr_applied"]["engine"], "fake")

    def test_queued_job_is_cancelled_at_once(self):
        started, release = self.block_engine()
        try:
            first = self.start({"stable_id": "pdf1", "engine": "fake"})
            self.assertTrue(started.wait(10))
            queued = self.start({"stable_id": "pdf2", "engine": "fake"})
            self.cancel(queued["id"])
            self.assertEqual(self.get_job(queued["id"])["status"], "cancelled")
        finally:
            release.set()
        self.assertEqual(self.wait_for(first)["status"], "done")
        self.assertEqual(len(self.engine.calls), 1)

    def test_job_must_hold_the_lock_of_its_pdf(self):
        # a job submitted through the job API without the resource of its PDF is refused
        # the job can fail and log before submit() returns: listen for the log before submitting
        with self.assertLogs("fastapi_jobqueue", level="ERROR"):
            job = self.client.portal.call(partial(self.manager.submit, "ocr", {"stable_id": "pdf1", "engine": "fake"}, owner="alice", resources=["file:pdf2"]))
            finished = self.wait_for(job.model_dump(mode="json"))
        self.assertEqual((finished["status"], finished["error"]["status"]), ("error", 400))
        self.assertEqual(self.engine.calls, [])

    def test_apply_ocr_validation(self):
        cases = [
            ({"engine": "unknown"}, 400),
            ({"engine": "unavailable"}, 400),
            ({"engine": "fake", "languages": ["fr"]}, 400),
            ({"engine": "fake", "languages": ["English"]}, 400),
            ({"engine": "fake", "options": {"other": 1}}, 400),
            ({"engine": "fake", "options": {"mode": "c"}}, 400),
            ({"engine": "fake", "options": {"flag": "yes"}}, 400),
            ({"engine": "fake", "stable_id": "tei1"}, 404),
        ]
        for payload, status in cases:
            response = self.client.post("/ocr", json={"stable_id": "pdf1", **payload})
            self.assertEqual(response.status_code, status, f"{payload}: {response.text}")
        self.allowed = False
        self.assertEqual(self.client.post("/ocr", json={"stable_id": "pdf1", "engine": "fake"}).status_code, 403)
        self.assertEqual(self.engine.calls, [])
        self.assertEqual(self.repo.updates, [])
        self.assertEqual(self.client.portal.call(self.manager.list), [])

    def test_old_job_routes_are_gone(self):
        self.assertEqual(self.client.get("/ocr/jobs/x").status_code, 404)
        self.assertEqual(self.client.post("/ocr/jobs/x/cancel").status_code, 404)


class UnavailableEngine(FakeEngine):
    id = "unavailable"

    def is_available(self) -> bool:
        return False


if __name__ == "__main__":
    unittest.main()
