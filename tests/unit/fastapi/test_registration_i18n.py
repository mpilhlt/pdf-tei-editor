"""
Unit tests for the translation hooks of registrations (#1227): the ``i18n_prefix`` of
garbage-collection tasks, secret services and metadata fields, coded warnings of metadata checks,
the coded ``secret_required`` message and coded errors of extraction jobs.

@testCovers fastapi_app/lib/core/gc_registry.py
@testCovers fastapi_app/routers/files_gc.py::build_response
@testCovers fastapi_app/lib/secrets/services.py
@testCovers fastapi_app/routers/secrets.py
@testCovers fastapi_app/lib/metadata/sync.py::check_field_values
@testCovers fastapi_app/lib/metadata/core_fields.py
@testCovers fastapi_app/routers/metadata.py
@testCovers fastapi_app/lib/extraction/job_types.py::ExtractJobError
@testCovers fastapi_app/lib/i18n/messages.py::detail_message
"""

import unittest
from datetime import datetime
from pathlib import Path
from typing import cast

from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from fastapi_app.lib.core import gc_registry
from fastapi_app.lib.core.dependencies import require_authenticated_user
from fastapi_app.lib.core.gc_registry import GcContext, GcResult, list_gc_tasks, register_gc_task, run_gc
from fastapi_app.lib.extraction.job_types import ExtractJobError, _job_errors
from fastapi_app.lib.extraction.run import _coded_error
from fastapi_app.lib.i18n.messages import UserMessage, detail_message, find_english, user_error, user_message
from fastapi_app.lib.metadata import MetadataField, XPathMapping, check_field_values, register_metadata_fields, unregister_metadata_fields
from fastapi_app.lib.metadata.core_fields import CORE_FIELDS
from fastapi_app.lib.repository.file_repository import FileRepository
from fastapi_app.lib.secrets import (
    MissingSecretError,
    SecretServiceRegistry,
    get_secret_store,
    register_secret_service,
    secret_required_detail,
    unregister_secret_service,
)
from fastapi_app.lib.storage.file_storage import FileStorage
from fastapi_app.routers import metadata as metadata_router
from fastapi_app.routers import secrets as secrets_router
from fastapi_app.routers.files_gc import build_response


class TestGcTaskPrefix(unittest.TestCase):
    def setUp(self) -> None:
        self._saved = dict(gc_registry._tasks)
        gc_registry._tasks.clear()

    def tearDown(self) -> None:
        gc_registry._tasks.clear()
        gc_registry._tasks.update(self._saved)

    def test_prefix_reaches_the_response(self) -> None:
        register_gc_task("cache", "Cache", lambda ctx: GcResult(items_deleted=1), i18n_prefix="plugin.x:gc.cache")
        register_gc_task("plain", "Plain", lambda ctx: GcResult())
        context = GcContext(deleted_before=datetime.now(), file_repo=cast(FileRepository, None), file_storage=cast(FileStorage, None), db_dir=Path("."))
        runs = run_gc(context)
        self.assertEqual([(r.id, r.i18n_prefix) for r in runs], [("cache", "plugin.x:gc.cache"), ("plain", "")])
        tasks = build_response(runs, dry_run=False).tasks
        self.assertEqual([(t.id, t.label, t.i18n_prefix) for t in tasks], [("cache", "Cache", "plugin.x:gc.cache"), ("plain", "Plain", None)])


class TestCoreTexts(unittest.TestCase):
    """The core registrations have catalog entries whose English text is the registered text."""

    def test_gc_task_labels(self) -> None:
        import fastapi_app.main  # noqa: F401  (registers the core tasks)

        core = [t for t in list_gc_tasks() if t.i18n_prefix.startswith("server:")]
        self.assertGreaterEqual(len(core), 14)
        for task in core:
            self.assertEqual(find_english(f"{task.i18n_prefix}.label", {}), task.label, task.id)

    def test_metadata_fields(self) -> None:
        for f in CORE_FIELDS:
            self.assertTrue(f.i18n_prefix, f.id)
            self.assertEqual(find_english(f"{f.i18n_prefix}.label", {}), f.label, f.id)
            self.assertEqual(find_english(f"{f.i18n_prefix}.section", {}), f.section, f.id)
            if f.help:
                self.assertEqual(find_english(f"{f.i18n_prefix}.help", {}), f.help, f.id)

    def test_github_secret_service(self) -> None:
        from fastapi_app.lib.doc_rules.github_pull_request import register_github_secret_service

        register_github_secret_service()
        service = SecretServiceRegistry.get("github")
        assert service is not None
        self.assertEqual(find_english(f"{service.i18n_prefix}.label", {}), service.label)
        self.assertEqual(find_english(f"{service.i18n_prefix}.description", {}), service.description)


class TestSecretServices(unittest.TestCase):
    def tearDown(self) -> None:
        unregister_secret_service("test-svc")

    def test_secret_required_detail(self) -> None:
        register_secret_service("test-svc", "Test service", "A key", "https://example.org", i18n_prefix="plugin.x:secrets.svc")
        detail = secret_required_detail(MissingSecretError("test-svc"))
        self.assertEqual(detail["code"], "secret_required")
        self.assertEqual(detail["message_code"], "secrets.required")
        self.assertEqual(detail["params"], {"service": "Test service"})
        self.assertEqual(detail["message"], "Test service needs your API key")
        self.assertEqual(detail["i18n_prefix"], "plugin.x:secrets.svc")
        self.assertEqual(detail["i18n_params"], {})

    def test_message_parameters(self) -> None:
        register_secret_service("test-svc", "Endpoint", "Endpoint https://e.example", i18n_prefix="plugin.x:secrets.endpoint", i18n_params={"url": "https://e.example"})
        detail = secret_required_detail(MissingSecretError("test-svc"))
        self.assertEqual(detail["i18n_params"], {"url": "https://e.example"})

    def test_unregistered_service(self) -> None:
        detail = secret_required_detail(MissingSecretError("unknown-svc"))
        self.assertEqual((detail["label"], detail["i18n_prefix"]), ("unknown-svc", ""))

    def test_router_lists_the_prefix(self) -> None:
        register_secret_service("test-svc", "Test service", i18n_prefix="plugin.x:secrets.svc", i18n_params={"url": "https://e.example"})

        class Store:
            def list_services(self, username: str) -> list[str]:
                return []

        app = FastAPI()
        app.include_router(secrets_router.router, prefix="/api/v1")
        app.dependency_overrides[require_authenticated_user] = lambda: {"username": "u", "roles": ["user"]}
        app.dependency_overrides[get_secret_store] = lambda: Store()
        services = {s["id"]: s for s in TestClient(app).get("/api/v1/secrets").json()}
        self.assertEqual(services["test-svc"]["i18n_prefix"], "plugin.x:secrets.svc")
        self.assertEqual(services["test-svc"]["i18n_params"], {"url": "https://e.example"})


class TestMetadataTexts(unittest.TestCase):
    KIND = MetadataField(
        id="test.kind", label="Kind", required=True, choices=("letter", "note"), kind="choice", i18n_prefix="plugin.x:fields.kind",
        check=lambda value: [user_message("metadata.required_empty", {"label": "Kind"}), "plain text"],
        tei=XPathMapping((".//tei:notesStmt/tei:note[@type='kind']",), "fileDesc/notesStmt/note[@type=\"kind\"]"),
    )

    def tearDown(self) -> None:
        unregister_metadata_fields("test-plugin")

    def test_required_warning_is_coded(self) -> None:
        [warning] = check_field_values({}, [self.KIND])
        self.assertEqual(warning.message, "The required field Kind is empty.")
        self.assertEqual(warning.detail, UserMessage(code="metadata.required_empty", params={"label": "Kind"}, message="The required field Kind is empty."))

    def test_check_messages_keep_their_code(self) -> None:
        coded, plain = check_field_values({"test.kind": "letter"}, [self.KIND])
        self.assertEqual((coded.message, coded.detail and coded.detail.code), ("The required field Kind is empty.", "metadata.required_empty"))
        self.assertEqual((plain.message, plain.detail), ("plain text", None))

    def test_router(self) -> None:
        register_metadata_fields(["test-variant"], [self.KIND], "test-plugin")
        app = FastAPI()
        app.include_router(metadata_router.router, prefix="/api/v1")
        app.dependency_overrides[require_authenticated_user] = lambda: {"username": "u", "roles": ["user"]}
        client = TestClient(app)
        fields = {f["id"]: f for f in client.get("/api/v1/metadata/fields", params={"variant": "test-variant"}).json()}
        self.assertEqual(fields["test.kind"]["i18n_prefix"], "plugin.x:fields.kind")
        self.assertEqual(fields["core.title"]["i18n_prefix"], "server:metadata.fields.title")
        warnings = client.post("/api/v1/metadata/check", json={"variant": "test-variant", "values": {}}).json()
        self.assertEqual(warnings[0]["message_detail"]["code"], "metadata.required_empty")


class TestExtractJobErrors(unittest.TestCase):
    def test_coded_error(self) -> None:
        error = ExtractJobError(user_message("extraction.errors.failed", {"error": "boom"}), 500)
        self.assertEqual(str(error), "Extraction failed: boom")
        self.assertEqual((getattr(error, "code"), getattr(error, "params"), error.status_code), ("extraction.errors.failed", {"error": "boom"}, 500))
        self.assertEqual(error.user_message, UserMessage(code="extraction.errors.failed", params={"error": "boom"}, message="Extraction failed: boom"))

    def test_plain_error(self) -> None:
        error = ExtractJobError("boom", 400)
        self.assertFalse(hasattr(error, "code"))
        self.assertIsNone(error.user_message)

    def test_detail_message(self) -> None:
        self.assertEqual(detail_message("text"), "text")
        self.assertEqual(detail_message({"message": "m"}), "m")
        coded = detail_message(user_error(404, "extraction.errors.file_not_found", file_id="f").detail)
        self.assertEqual(coded, UserMessage(code="extraction.errors.file_not_found", params={"file_id": "f"}, message="File not found: f"))
        required = detail_message({"code": "secret_required", "message_code": "secrets.required", "params": {"service": "S", "bad": [1]}, "message": "S needs your API key"})
        self.assertEqual(required, UserMessage(code="secrets.required", params={"service": "S"}, message="S needs your API key"))

    def test_http_errors_become_coded_job_errors(self) -> None:
        with self.assertRaises(ExtractJobError) as raised:
            with _job_errors():
                raise user_error(400, "extraction.errors.unknown_extractor", extractor="nope")
        self.assertEqual((getattr(raised.exception, "code"), raised.exception.status_code), ("extraction.errors.unknown_extractor", 400))
        with self.assertRaises(ExtractJobError) as raised:
            with _job_errors():
                raise HTTPException(status_code=409, detail="plain")
        self.assertEqual((str(raised.exception), raised.exception.status_code), ("plain", 409))


class TestExtractorErrors(unittest.TestCase):
    """Errors of extractors keep their message code instead of becoming ``extraction.errors.failed``."""

    def test_user_error_is_kept(self) -> None:
        error = user_error(422, "extraction.errors.file_not_found", file_id="f")
        self.assertIs(_coded_error(error), error)

    def test_error_with_user_message(self) -> None:
        coded = _coded_error(ExtractJobError(user_message("extraction.errors.file_not_found", {"file_id": "f"}), 404))
        assert coded is not None
        self.assertEqual((coded.status_code, coded.detail["code"], coded.detail["params"]), (404, "extraction.errors.file_not_found", {"file_id": "f"}))

    def test_plain_errors_are_not_coded(self) -> None:
        self.assertIsNone(_coded_error(ValueError("boom")))
        self.assertIsNone(_coded_error(HTTPException(status_code=500, detail="plain")))
        self.assertIsNone(_coded_error(ExtractJobError("plain")))


class TestMetadataUpdateProgress(unittest.TestCase):
    def test_progress_label(self) -> None:
        message = user_message("metadata.update.progress", {"current": 3, "total": 10, "document": "doc-1"})
        self.assertEqual(message.message, "PDF 3/10: doc-1…")


if __name__ == "__main__":
    unittest.main()
