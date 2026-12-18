"""
Unit tests for the translation marks of generate_datatable_page() (#1227).

@testCovers fastapi_app/lib/plugins/plugin_tools.py
"""

import unittest

from fastapi_app.lib.plugins.plugin_tools import generate_datatable_page


class TestDatatablePageI18n(unittest.TestCase):
    def test_title_and_headers_are_marked(self) -> None:
        html = generate_datatable_page(
            title="Edit <History>",
            headers=["Date", "User"],
            rows=[["2026-12-18", "alice"]],
            title_key="plugin.example:title",
            header_keys=["plugin.example:columns.date", None],
        )
        self.assertIn('<title data-i18n="plugin.example:title">Edit &lt;History&gt;</title>', html)
        self.assertIn('<h1 data-i18n="plugin.example:title">Edit &lt;History&gt;</h1>', html)
        self.assertIn('<th data-i18n="plugin.example:columns.date">Date</th><th>User</th>', html)
        self.assertIn("server:plugin_page.datatable.", html)
        self.assertIn("i18n.ready", html)

    def test_without_keys_the_page_is_unmarked(self) -> None:
        html = generate_datatable_page(title="T", headers=["A"], rows=[], enable_sandbox_client=False)
        self.assertNotIn("data-i18n=", html)
        self.assertIn("<th>A</th>", html)


if __name__ == "__main__":
    unittest.main()
