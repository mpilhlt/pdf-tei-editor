"""
Unit tests for the core support of the translation tools (#1261): review status files, message
validation, instance catalogs, the catalog source inventory and the endpoints that use them.

@testCovers fastapi_app/lib/i18n/status.py
@testCovers fastapi_app/lib/i18n/validation.py
@testCovers fastapi_app/lib/i18n/instance_layer.py
@testCovers fastapi_app/lib/i18n/sources.py
@testCovers fastapi_app/routers/i18n.py
@testCovers fastapi_app/lib/permissions/role_utils.py
@testCovers fastapi_app/lib/plugins/plugin_manifest.py
"""

import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from fastapi_app.lib.core.dependencies import require_authenticated_user
from fastapi_app.lib.i18n import instance_layer, sources
from fastapi_app.lib.i18n.instance_layer import (
    InstanceCatalogError,
    delete_instance_catalog,
    list_instance_locales,
    list_instance_namespaces,
    read_instance_catalog,
    unflatten,
    write_instance_catalog,
)
from fastapi_app.lib.i18n.sources import CatalogSource, list_sources, parse_github_url, shipped_catalog, shipped_status, summarize
from fastapi_app.lib.i18n.status import StatusEntry, StatusError, key_state, parse_status, read_status_file, serialize_status
from fastapi_app.lib.i18n.validation import check_message, placeholders, plural_category, plural_keys
from fastapi_app.lib.permissions.role_utils import ensure_roles
from fastapi_app.lib.plugins.plugin_manifest import ManifestError, PluginManifest, parse_manifest
from fastapi_app.lib.plugins.plugin_registry import PluginRecord
from fastapi_app.lib.plugins.plugin_state import InstalledPlugin
from fastapi_app.routers import i18n as i18n_router


def write_json(path: Path, content: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(content, ensure_ascii=False), encoding="utf-8")


class FakeRegistry:
    """The parts of PluginRegistry that the catalog functions use."""

    def __init__(self, records: list[PluginRecord]):
        self._records = records

    def get_records(self) -> list[PluginRecord]:
        return self._records

    def is_active(self, plugin_id: str) -> bool:
        return True


class TempProject(unittest.TestCase):
    """A project root with generated frontend catalogs and a data root, patched into the settings."""

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.project = self.root / "project"
        self.data = self.root / "data"
        generated = self.project / "app" / "src" / "generated" / "locales"
        write_json(generated / "index.json", {"locales": ["en", "de"]})
        write_json(generated / "en.json", {"trash:emptied_one": "{{count}} file deleted", "trash:emptied_other": "{{count}} files deleted", "trash:restore": "Restore", "trash:title": "Trash"})
        write_json(generated / "de.json", {"trash:emptied_one": "{{count}} Datei gelöscht", "trash:emptied_other": "{{count}} Dateien gelöscht", "trash:restore": "Wiederherstellen"})
        write_json(generated / "sources.json", {"namespaces": {"trash": "app/src/plugins/trash/locales"}})
        write_json(generated / "status" / "de.json", {
            "trash:emptied_one": {"state": "reviewed", "source": "{{count}} file deleted"},
            "trash:emptied_other": {"state": "reviewed", "source": "{{count}} files were deleted"},
            "trash:restore": {"state": "reviewed", "source": "Restore"},
        })
        self.server_locales = self.project / "fastapi_app" / "locales"
        write_json(self.server_locales / "en.json", {"errors": {"unexpected": "Unexpected error"}})
        settings = SimpleNamespace(project_root_dir=self.project, app_root_dir=self.project / "fastapi_app", data_root=self.data)
        for module in (sources, instance_layer):
            patcher = patch.object(module, "get_settings", return_value=settings)
            patcher.start()
            self.addCleanup(patcher.stop)


class TestStatus(unittest.TestCase):
    def test_parse_rejects_invalid_entries(self) -> None:
        self.assertEqual(parse_status({"keys": {"a": {"state": "draft", "source": "A"}}}, "x"), {"a": {"state": "draft", "source": "A"}})
        with self.assertRaises(StatusError):
            parse_status({"keys": {"a": {"state": "done", "source": "A"}}}, "x")
        with self.assertRaises(StatusError):
            parse_status({"keys": {"a": {"state": "draft"}}}, "x")
        with self.assertRaises(StatusError):
            parse_status([], "x")

    def test_serialize_writes_one_line_per_key_and_reads_back(self) -> None:
        entries: dict[str, StatusEntry] = {"b": {"state": "draft", "source": "Bé"}, "a": {"state": "reviewed", "source": "A"}}
        text = serialize_status(entries)
        self.assertEqual(text, '{"keys": {\n "b": {"state":"draft","source":"Bé"},\n "a": {"state":"reviewed","source":"A"}\n}}\n')
        self.assertEqual(parse_status(json.loads(text), "x"), entries)
        self.assertEqual(serialize_status({}), '{"keys": {}}\n')

    def test_key_state(self) -> None:
        english = {"a": "A", "b": "B new", "n_other": "{{count}} files"}
        translated = {"a": "Ä", "b": "Bö", "c": "C", "n_few": "{{count}} pliki"}
        status: dict[str, StatusEntry] = {"a": {"state": "reviewed", "source": "A"}, "b": {"state": "reviewed", "source": "B old"}, "n_few": {"state": "draft", "source": "{{count}} files"}}
        self.assertEqual(key_state("a", translated, english, status), "reviewed")
        self.assertEqual(key_state("b", translated, english, status), "outdated")
        self.assertEqual(key_state("c", translated, english, status), "draft")
        self.assertEqual(key_state("d", translated, english, status), "missing")
        self.assertEqual(key_state("n_few", translated, english, status), "draft")

    def test_read_status_file(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            locales = Path(tmp)
            self.assertEqual(read_status_file(locales, "de"), {})
            (locales / "status").mkdir()
            (locales / "status" / "de.json").write_text(serialize_status({"a": {"state": "draft", "source": "A"}}), encoding="utf-8")
            self.assertEqual(read_status_file(locales, "de"), {"a": {"state": "draft", "source": "A"}})
            (locales / "status" / "fr.json").write_text("{", encoding="utf-8")
            self.assertEqual(read_status_file(locales, "fr"), {})


class TestValidation(unittest.TestCase):
    def test_placeholders_must_match_english_except_count(self) -> None:
        english = {"deleted_one": "{{count}} file of {{user}}", "deleted_other": "{{count}} files of {{user}}", "plain": "Hello"}
        self.assertEqual(check_message("deleted_one", "eine Datei von {{user}}", english), [])
        self.assertEqual(check_message("deleted_few", "{{count}} pliki {{user}}", english), [])
        self.assertEqual(len(check_message("deleted_other", "{{count}} Dateien", english)), 1)
        self.assertEqual(len(check_message("plain", "  ", english)), 1)
        self.assertEqual(check_message("unknown", "x", english), ['"unknown" has no English message'])

    def test_plural_helpers(self) -> None:
        self.assertEqual(placeholders("{{b}} {{ a }} {{b}}"), ["a", "b"])
        self.assertEqual(plural_category("files_many"), "many")
        self.assertIsNone(plural_category("files"))
        self.assertEqual(plural_keys("files_one", ["other", "one", "few", "many"]), ["files_one", "files_few", "files_many", "files_other"])


class TestInstanceLayer(TempProject):
    def test_write_read_list_and_delete(self) -> None:
        write_instance_catalog("trash", "fr", {"restore": "Restaurer", "confirm.empty": "Vider ?"})
        write_instance_catalog("plugin.grobid", "fr", {"title": "GROBID"})
        write_instance_catalog("server", "nl", {"errors.unexpected": "Onverwachte fout"})
        self.assertEqual(json.loads((self.data / "locales" / "trash" / "fr.json").read_text(encoding="utf-8")), {"restore": "Restaurer", "confirm": {"empty": "Vider ?"}})
        self.assertEqual(list_instance_locales(), ["fr", "nl"])
        self.assertEqual(list_instance_namespaces("fr"), ["plugin.grobid", "trash"])
        self.assertEqual(read_instance_catalog("fr"), {"plugin.grobid:title": "GROBID", "trash:restore": "Restaurer", "trash:confirm.empty": "Vider ?"})
        self.assertEqual(read_instance_catalog("fr", "trash"), {"trash:restore": "Restaurer", "trash:confirm.empty": "Vider ?"})
        self.assertTrue(delete_instance_catalog("trash", "fr"))
        self.assertFalse(delete_instance_catalog("trash", "fr"))
        write_instance_catalog("plugin.grobid", "fr", {})
        self.assertEqual(list_instance_locales(), ["nl"])

    def test_rejects_english_invalid_names_and_structures(self) -> None:
        for namespace, locale in (("trash", "en"), ("../x", "fr"), ("trash", "FR"), ("Trash", "fr")):
            with self.assertRaises(InstanceCatalogError):
                write_instance_catalog(namespace, locale, {"a": "b"})
        with self.assertRaises(InstanceCatalogError):
            unflatten({"a": "b", "a.c": "d"})
        with self.assertRaises(InstanceCatalogError):
            unflatten({"a.c": "d", "a": "b"})
        self.assertEqual(read_instance_catalog("en"), {})


class TestSources(TempProject):
    def setUp(self) -> None:
        super().setUp()
        self.builtin = self.project / "fastapi_app" / "plugins" / "sample_plugin"
        write_json(self.builtin / "locales" / "en.json", {"title": "Sample"})
        self.package = self.root / "site" / "pte_plugin_grobid"
        write_json(self.package / "locales" / "en.json", {"title": "GROBID"})
        write_json(self.package / "locales" / "de.json", {"title": "GROBID"})
        self.no_locales = self.root / "site" / "pte_plugin_other"
        self.no_locales.mkdir(parents=True)
        readme = "https://github.com/mpilhlt/pte-plugins/tree/main/plugins/grobid#readme"
        self.registry = FakeRegistry([
            PluginRecord(id="sample-plugin", metadata={"name": "Sample Plugin"}, plugin=None, directory=self.builtin),
            PluginRecord(id="grobid", metadata={"name": "GROBID"}, plugin=None, directory=self.package, external=True, manifest=PluginManifest(readme=readme)),
            PluginRecord(id="other", metadata={}, plugin=None, directory=self.no_locales),
        ])

    def test_lists_frontend_server_and_plugin_sources(self) -> None:
        found = {s.namespace: s for s in list_sources(self.registry)}
        self.assertEqual(list(found), ["trash", "server", "plugin.sample-plugin", "plugin.grobid"])
        self.assertEqual((found["trash"].origin, found["trash"].path, found["trash"].directory), ("frontend", "app/src/plugins/trash/locales", None))
        self.assertEqual((found["server"].repository, found["server"].path), ("mpilhlt/pdf-tei-editor", "fastapi_app/locales"))
        self.assertEqual((found["plugin.sample-plugin"].repository, found["plugin.sample-plugin"].path, found["plugin.sample-plugin"].label), ("mpilhlt/pdf-tei-editor", "fastapi_app/plugins/sample_plugin/locales", "Sample Plugin"))
        self.assertEqual((found["plugin.grobid"].repository, found["plugin.grobid"].path), ("mpilhlt/pte-plugins", "plugins/grobid/src/pte_plugin_grobid/locales"))

    def test_upstream_from_manifest_source_or_installation(self) -> None:
        grobid = self.registry.get_records()[1]
        grobid.manifest = PluginManifest(source="https://github.com/me/fork/tree/dev/x/pte_plugin_grobid")
        self.assertEqual(list_sources(self.registry)[-1].path, "x/pte_plugin_grobid/locales")
        grobid.manifest = None
        installed = InstalledPlugin(id="grobid", package="pte_plugin_grobid", distribution="pte-plugin-grobid", version="1.0.0", path="x", repository="me/repo", tag="grobid-v1.0.0", sha256="")
        last = list_sources(self.registry, {"grobid": installed})[-1]
        self.assertEqual((last.repository, last.path), ("me/repo", None))

    def test_parse_github_url(self) -> None:
        self.assertEqual(parse_github_url("https://github.com/a/b"), ("a/b", ""))
        self.assertEqual(parse_github_url("https://github.com/a/b/blob/main/x/README.md"), ("a/b", "x/README.md"))
        self.assertIsNone(parse_github_url("https://gitlab.com/a/b"))

    def test_shipped_catalog_status_and_summary(self) -> None:
        trash = CatalogSource(namespace="trash", origin="frontend", label="trash")
        self.assertEqual(shipped_catalog(trash, "de")["restore"], "Wiederherstellen")
        self.assertEqual(shipped_status(trash, "de")["restore"], {"state": "reviewed", "source": "Restore"})
        write_instance_catalog("trash", "de", {"title": "Papierkorb"})
        summary = summarize(trash, "de")
        # the plural group counts once and is outdated (its _other form changed in English); "title" is missing
        self.assertEqual(vars(summary), {"messages": 3, "translated": 2, "reviewed": 1, "draft": 0, "outdated": 1, "missing": 1, "instance": 1})


class TestEndpoints(TempProject):
    def setUp(self) -> None:
        super().setUp()
        self.registry = FakeRegistry([])
        app = FastAPI()
        app.include_router(i18n_router.router, prefix="/api/v1")
        app.dependency_overrides[i18n_router.get_plugin_registry] = lambda: self.registry
        app.dependency_overrides[i18n_router.get_installed_plugins] = lambda: {}
        self.user: dict[str, Any] = {"username": "t", "roles": ["translator"]}
        app.dependency_overrides[require_authenticated_user] = lambda: self.user
        self.client = TestClient(app)
        # the server namespace of the test project
        patcher = patch.object(i18n_router, "catalog_sources", return_value=[("server", self.server_locales)])
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_locales_include_instance_catalogs(self) -> None:
        self.assertEqual(self.client.get("/api/v1/i18n/locales").json(), {"locales": ["en", "de"]})
        write_instance_catalog("trash", "pl", {"restore": "Przywróć"})
        self.assertEqual(self.client.get("/api/v1/i18n/locales").json(), {"locales": ["en", "de", "pl"]})

    def test_catalog_merges_instance_messages_over_shipped_ones(self) -> None:
        write_instance_catalog("server", "de", {"errors.unexpected": "Unerwartet"})
        write_instance_catalog("trash", "de", {"title": "Papierkorb"})
        catalog = self.client.get("/api/v1/i18n/catalogs/de").json()
        self.assertEqual(catalog, {"server:errors.unexpected": "Unerwartet", "trash:title": "Papierkorb"})

    def test_sources_require_translator_or_admin(self) -> None:
        response = self.client.get("/api/v1/i18n/sources")
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["locales"], ["de"])
        self.assertEqual([s["namespace"] for s in body["sources"]], ["trash", "server"])
        self.assertEqual(body["sources"][0]["locales"]["de"]["outdated"], 1)
        self.user["roles"] = ["admin"]
        self.assertEqual(self.client.get("/api/v1/i18n/sources").status_code, 200)
        self.user["roles"] = ["reviewer", "annotator"]
        response = self.client.get("/api/v1/i18n/sources")
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["detail"]["code"], "i18n.translator_required")


class TestRolesAndManifest(unittest.TestCase):
    def test_ensure_roles_adds_missing_roles_once(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db_dir = Path(tmp)
            role = {"id": "translator", "roleName": "Translator", "description": "d"}
            self.assertEqual(ensure_roles(db_dir, [role]), [])  # no roles file
            write_json(db_dir / "roles.json", [{"id": "admin", "roleName": "Administrator", "description": ""}])
            self.assertEqual(ensure_roles(db_dir, [role]), ["translator"])
            self.assertEqual(ensure_roles(db_dir, [role]), [])
            self.assertEqual([r["id"] for r in json.loads((db_dir / "roles.json").read_text())], ["admin", "translator"])

    def test_default_roles_contain_translator(self) -> None:
        roles = json.loads((Path(__file__).resolve().parents[3] / "config" / "roles.json").read_text())
        self.assertIn("translator", [r["id"] for r in roles])

    def test_manifest_source_must_be_a_url(self) -> None:
        self.assertEqual(parse_manifest('{"source": "https://github.com/a/b/tree/main/p"}').source, "https://github.com/a/b/tree/main/p")
        with self.assertRaises(ManifestError):
            parse_manifest('{"source": "plugins/grobid"}')


if __name__ == "__main__":
    unittest.main()
