"""Unit tests for load_plugin_html(): templates are read from the plugin's static/ directory only (#255)."""

import tempfile
import unittest
from pathlib import Path

from fastapi_app.lib.plugins.plugin_tools import load_plugin_html


class TestLoadPluginHtml(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.plugin_dir = Path(self._tmp.name)
        self.caller = str(self.plugin_dir / "routes.py")

    def test_reads_template_from_static(self):
        (self.plugin_dir / "static").mkdir()
        (self.plugin_dir / "static" / "view.html").write_text("<html><head></head><body>ok</body></html>", encoding="utf-8")
        html = load_plugin_html(self.caller, "view.html", inject_sandbox=False)
        self.assertIn("ok", html)

    def test_ignores_html_directory(self):
        (self.plugin_dir / "html").mkdir()
        (self.plugin_dir / "html" / "view.html").write_text("<html></html>", encoding="utf-8")
        with self.assertRaises(FileNotFoundError):
            load_plugin_html(self.caller, "view.html", inject_sandbox=False)


if __name__ == "__main__":
    unittest.main()
