"""
Unit tests for the server translation catalogs, the translatable user messages and the catalog endpoint.

@testCovers fastapi_app/lib/i18n/catalog.py
@testCovers fastapi_app/lib/i18n/messages.py
@testCovers fastapi_app/routers/i18n.py
"""

import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from fastapi_app.lib.i18n import catalog as catalog_module
from fastapi_app.lib.i18n.catalog import (
    CatalogError,
    catalog_sources,
    flatten_catalog,
    is_locale,
    load_catalog,
    read_catalog_file,
)
from fastapi_app.lib.i18n.messages import find_english, interpolate, message_key, render_english, user_error, user_message
from fastapi_app.lib.jobs.manager import render_job_message
from fastapi_app.lib.plugins.plugin_registry import PluginRecord
from fastapi_app.routers import i18n as i18n_router


class FakeRegistry:
    """The parts of PluginRegistry that catalog_sources() uses."""

    def __init__(self, records: list[PluginRecord], active: set[str]):
        self._records = records
        self._active = active

    def get_records(self) -> list[PluginRecord]:
        return self._records

    def is_active(self, plugin_id: str) -> bool:
        return plugin_id in self._active


def write_json(path: Path, content: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(content), encoding="utf-8")


class TestCatalogs(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.core = self.root / "core"
        write_json(self.core / "en.json", {"files": {"not_found": "File not found: {{file_id}}"}})
        write_json(self.core / "de.json", {"files": {"not_found": "Datei nicht gefunden: {{file_id}}"}})
        self.active_dir = self.root / "review_queue"
        write_json(self.active_dir / "locales" / "en.json", {"title": "Review queue"})
        self.inactive_dir = self.root / "dashboard"
        write_json(self.inactive_dir / "locales" / "en.json", {"title": "Dashboard"})
        self.registry = FakeRegistry(
            [
                PluginRecord(id="review_queue", metadata={}, plugin=None, directory=self.active_dir),
                PluginRecord(id="dashboard", metadata={}, plugin=None, directory=self.inactive_dir),
                PluginRecord(id="no_dir", metadata={}, plugin=None, directory=None),
            ],
            active={"review_queue", "no_dir"},
        )
        patcher = patch.object(catalog_module, "CORE_LOCALES_DIR", self.core)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.addCleanup(self.tmp.cleanup)

    def test_flatten_joins_nested_keys_under_the_namespace(self) -> None:
        self.assertEqual(flatten_catalog("server", {"a": {"b": "x"}, "c": "y"}), {"server:a.b": "x", "server:c": "y"})

    def test_flatten_rejects_invalid_values_and_keys(self) -> None:
        with self.assertRaises(CatalogError):
            flatten_catalog("server", {"a": 1})  # type: ignore[dict-item]
        with self.assertRaises(CatalogError):
            flatten_catalog("server", {"a:b": "x"})

    def test_locale_codes(self) -> None:
        for value in ["de", "pt-BR", "zh-Hans"]:
            self.assertTrue(is_locale(value), value)
        for value in ["", "../en", "de/x", "DE", "german"]:
            self.assertFalse(is_locale(value), value)

    def test_sources_include_active_plugins_with_a_directory(self) -> None:
        namespaces = [namespace for namespace, _ in catalog_sources(self.registry)]  # type: ignore[arg-type]
        self.assertEqual(namespaces, ["server", "plugin.review_queue"])
        all_namespaces = [namespace for namespace, _ in catalog_sources(self.registry, active_only=False)]  # type: ignore[arg-type]
        self.assertEqual(all_namespaces, ["server", "plugin.review_queue", "plugin.dashboard"])

    def test_load_merges_the_sources_of_a_locale(self) -> None:
        sources = catalog_sources(self.registry)  # type: ignore[arg-type]
        self.assertEqual(
            load_catalog("en", sources),
            {"server:files.not_found": "File not found: {{file_id}}", "plugin.review_queue:title": "Review queue"},
        )
        self.assertEqual(load_catalog("de", sources), {"server:files.not_found": "Datei nicht gefunden: {{file_id}}"})
        self.assertEqual(load_catalog("../en", sources), {})

    def test_an_invalid_file_is_skipped(self) -> None:
        bad = self.root / "bad" / "en.json"
        bad.parent.mkdir()
        bad.write_text("[1]", encoding="utf-8")
        with self.assertLogs(catalog_module.logger, level="ERROR"):
            self.assertEqual(read_catalog_file(bad, "x"), {})

    def test_builtin_sources_include_installed_plugins(self) -> None:
        plugin_dir = Path(self.tmp.name) / "pte_plugin_example"
        (plugin_dir / "locales").mkdir(parents=True)
        without_locales = Path(self.tmp.name) / "pte_plugin_plain"
        without_locales.mkdir()
        catalog_module.builtin_catalog_sources.cache_clear()
        try:
            with patch.object(catalog_module, "get_installed_plugin_ids", return_value=[("example", plugin_dir), ("plain", without_locales)]):
                sources = catalog_module.builtin_catalog_sources()
        finally:
            catalog_module.builtin_catalog_sources.cache_clear()
        self.assertEqual(sources[0][0], "server")
        self.assertIn(("plugin.example", plugin_dir / "locales"), sources)
        self.assertNotIn("plugin.plain", [namespace for namespace, _ in sources])

    def test_a_changed_file_is_read_again(self) -> None:
        path = self.core / "en.json"
        self.assertIn("server:files.not_found", read_catalog_file(path, "server"))
        write_json(path, {"other": "Other"})
        # make the modification time differ even on file systems with a coarse resolution
        stat = path.stat()
        os.utime(path, (stat.st_atime, stat.st_mtime + 2))
        self.assertEqual(read_catalog_file(path, "server"), {"server:other": "Other"})


class TestMessages(unittest.TestCase):
    catalog = {
        "server:files.not_found": "File not found: {{file_id}}",
        "server:files.deleted_one": "{{count}} file deleted",
        "server:files.deleted_other": "{{count}} files deleted",
        "plugin.review_queue:empty": "The queue is empty",
    }

    def test_message_key(self) -> None:
        self.assertEqual(message_key("files.not_found"), "server:files.not_found")
        self.assertEqual(message_key("plugin.review_queue:empty"), "plugin.review_queue:empty")

    def test_interpolate_keeps_placeholders_without_value(self) -> None:
        self.assertEqual(interpolate("{{a}} and {{ b }}", {"a": 1}), "1 and {{ b }}")

    def test_render_english(self) -> None:
        self.assertEqual(render_english("files.not_found", {"file_id": "abc"}, self.catalog), "File not found: abc")
        self.assertEqual(render_english("files.deleted", {"count": 1}, self.catalog), "1 file deleted")
        self.assertEqual(render_english("files.deleted", {"count": 0}, self.catalog), "0 files deleted")
        self.assertEqual(render_english("plugin.review_queue:empty", {}, self.catalog), "The queue is empty")
        self.assertEqual(render_english("files.unknown", {}, self.catalog), "files.unknown")

    def test_user_message_and_error(self) -> None:
        message = user_message("files.not_found", {"file_id": "abc"}, self.catalog)
        self.assertEqual(message.model_dump(), {"code": "files.not_found", "params": {"file_id": "abc"}, "message": "File not found: abc"})
        with patch("fastapi_app.lib.i18n.messages._english_catalog", return_value=self.catalog):
            error = user_error(404, "files.not_found", file_id="abc")
        self.assertEqual(error.status_code, 404)
        self.assertEqual(error.detail, {"code": "files.not_found", "params": {"file_id": "abc"}, "message": "File not found: abc"})

    def test_core_catalogs_render_outside_the_server(self) -> None:
        self.assertEqual(render_english("errors.unexpected", {"error": "boom"}), "An unexpected error occurred: boom")

    def test_job_messages_render_from_the_catalogs(self) -> None:
        from fastapi_app.lib.jobs.manager import create_job_manager
        from fastapi_jobqueue import MESSAGES, MemoryJobStore

        self.assertIsNone(find_english("files.unknown", {}, self.catalog))
        manager = create_job_manager(MemoryJobStore())
        for code in MESSAGES:
            self.assertEqual(manager.render_message(code), MESSAGES[code], code)
        self.assertEqual(render_job_message("errors.unexpected", {"error": {"a": 1}}), 'An unexpected error occurred: {"a": 1}')
        self.assertIsNone(render_job_message("plugin.nope:unknown", {}))


class TestCatalogEndpoint(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        plugin_dir = Path(self.tmp.name) / "review_queue"
        write_json(plugin_dir / "locales" / "de.json", {"title": "Prüfliste"})
        registry = FakeRegistry([PluginRecord(id="review_queue", metadata={}, plugin=None, directory=plugin_dir)], {"review_queue"})
        app = FastAPI()
        app.include_router(i18n_router.router, prefix="/api/v1")
        app.dependency_overrides[i18n_router.get_plugin_registry] = lambda: registry
        self.client = TestClient(app)

    def test_returns_the_catalog_of_server_and_active_plugins_without_login(self) -> None:
        response = self.client.get("/api/v1/i18n/catalogs/de")
        self.assertEqual(response.status_code, 200)
        catalog = response.json()
        self.assertEqual(catalog["plugin.review_queue:title"], "Prüfliste")
        self.assertIn("server:errors.unexpected", catalog)

    def test_rejects_an_invalid_locale(self) -> None:
        self.assertEqual(self.client.get("/api/v1/i18n/catalogs/DE").status_code, 400)


if __name__ == "__main__":
    unittest.main()
