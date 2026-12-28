"""
The translation catalogs of the plugin fit the texts of the engine, which comes from the package ocr-kit.

@testCovers fastapi_app/plugins/ocrmypdf/plugin.py
"""

import unittest
from unittest.mock import patch

from ocr_kit.messages import TEXTS
from ocr_kit.ocrmypdf import OcrmypdfEngine

from fastapi_app.lib.i18n.catalog import builtin_catalog_sources, load_catalog


class TestEngineTexts(unittest.TestCase):
    def setUp(self) -> None:
        self.catalog = load_catalog("en", builtin_catalog_sources())

    def test_options(self) -> None:
        engine = OcrmypdfEngine()
        prefix = engine.i18n_prefix
        self.assertEqual(self.catalog[f"{prefix}.name"], engine.name)
        self.assertEqual(self.catalog[f"{prefix}.description"], engine.description)
        with patch.object(engine, "_get_tesseract_codes", return_value=["deu", "best/deu"]):
            options = engine.get_options()
        for key, option in options.items():
            self.assertEqual(self.catalog[f"{prefix}.options.{key}.label"], option.get("label"))
            self.assertEqual(self.catalog[f"{prefix}.options.{key}.description"], option.get("description"))
            for value in option.get("options", []):
                self.assertIn(f"{prefix}.options.{key}.values.{value}", self.catalog)

    def test_messages(self) -> None:
        for code, text in TEXTS.items():
            with self.subTest(code=code):
                self.assertEqual(self.catalog.get(code), text)


if __name__ == "__main__":
    unittest.main()
