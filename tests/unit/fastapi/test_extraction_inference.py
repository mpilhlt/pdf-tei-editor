"""
Unit tests for the LLM requirements of extractors (`inference` / `uses_inference_model`).

@testCovers fastapi_app/lib/extraction/inference.py
@testCovers fastapi_app/lib/extraction/registry.py
@testCovers fastapi_app/lib/models/models_extraction.py
"""

import unittest

from fastapi_app.lib.extraction.inference import normalize_inference, required_capabilities
from fastapi_app.lib.models.models_extraction import ExtractorInfo

BASE = {"id": "x", "name": "X", "description": "", "input": ["pdf"], "output": ["xml"]}


class TestRequiredCapabilities(unittest.TestCase):
    def test_extractor_without_llm(self):
        self.assertIsNone(required_capabilities(BASE))
        self.assertIsNone(required_capabilities({**BASE, "uses_inference_model": False}))

    def test_flag_is_an_alias_of_chat(self):
        self.assertEqual(required_capabilities({**BASE, "uses_inference_model": True}), ["chat"])

    def test_capabilities_include_chat(self):
        self.assertEqual(required_capabilities({**BASE, "inference": {"capabilities": ["vision"]}}), ["chat", "vision"])
        self.assertEqual(required_capabilities({**BASE, "inference": {}}), ["chat"])


class TestNormalizeInference(unittest.TestCase):
    def test_flag_gets_inference(self):
        info = normalize_inference({**BASE, "uses_inference_model": True})
        self.assertEqual(info["inference"], {"capabilities": ["chat"]})
        self.assertTrue(info["uses_inference_model"])

    def test_inference_sets_flag(self):
        info = normalize_inference({**BASE, "inference": {"capabilities": ["vision"]}})
        self.assertEqual(info["inference"], {"capabilities": ["chat", "vision"]})
        self.assertTrue(info["uses_inference_model"])

    def test_no_llm(self):
        info = normalize_inference(BASE)
        self.assertIsNone(info["inference"])
        self.assertFalse(info["uses_inference_model"])

    def test_original_is_not_changed(self):
        original = {**BASE, "uses_inference_model": True}
        normalize_inference(original)
        self.assertNotIn("inference", original)

    def test_normalized_info_is_a_valid_extractor_info(self):
        info = ExtractorInfo(**{**normalize_inference({**BASE, "inference": {"capabilities": ["vision"]}}), "available": True})
        assert info.inference is not None
        self.assertEqual(info.inference.capabilities, ["chat", "vision"])
        self.assertTrue(info.uses_inference_model)


if __name__ == "__main__":
    unittest.main()
