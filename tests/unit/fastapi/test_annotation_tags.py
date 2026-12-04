"""
Unit tests for generate_annotation_tags(): the chip list of the XML
editor's visual annotation mode, generated from a RelaxNG schema.

@testCovers fastapi_app/lib/utils/annotation_tags.py
"""

import os
import tempfile
import unittest
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).parent.parent.parent.parent))

from unittest.mock import patch

from fastapi_app.lib.utils.annotation_tags import (
    PALETTE,
    PINNED_COLORS,
    clear_annotation_tags_cache,
    generate_annotation_tags,
)

FIXTURE_RNG = """<?xml version="1.0" encoding="UTF-8"?>
<grammar xmlns="http://relaxng.org/ns/structure/1.0"
  xmlns:a="http://relaxng.org/ns/compatibility/annotations/1.0">
  <start><ref name="p"/></start>
  <define name="p">
    <element name="p">
      <mixed>
        <zeroOrMore>
          <choice>
            <ref name="lb"/>
            <ref name="unclear"/>
            <ref name="choice"/>
            <ref name="gap"/>
          </choice>
        </zeroOrMore>
      </mixed>
    </element>
  </define>
  <define name="lb"><element name="lb"><empty/></element></define>
  <define name="unclear">
    <element name="unclear">
      <a:documentation>text that cannot be read with certainty</a:documentation>
      <optional><attribute name="reason"><choice><value>illegible</value><value>faded</value></choice></attribute></optional>
      <text/>
    </element>
  </define>
  <define name="choice">
    <element name="choice">
      <ref name="abbr"/>
      <ref name="expan"/>
    </element>
  </define>
  <define name="gap">
    <element name="gap">
      <optional><attribute name="reason"/></optional>
      <empty/>
    </element>
  </define>
  <define name="abbr">
    <element name="abbr">
      <optional><attribute name="lang" ns="http://www.w3.org/XML/1998/namespace"/></optional>
      <text/>
    </element>
  </define>
  <define name="expan">
    <element name="expan">
      <optional><attribute><name ns="http://www.w3.org/XML/1998/namespace">lang</name></attribute></optional>
      <mixed><zeroOrMore><ref name="lb"/></zeroOrMore></mixed>
    </element>
  </define>
</grammar>
"""


class TestGenerateAnnotationTags(unittest.TestCase):

    def setUp(self):
        clear_annotation_tags_cache()
        self.addCleanup(clear_annotation_tags_cache)
        self.tmpdir = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmpdir.cleanup)
        self.schema_path = Path(self.tmpdir.name) / "fixture.rng"
        self.schema_path.write_text(FIXTURE_RNG, encoding="utf-8")

    def _tags(self, **kwargs):
        return {t["tag"]: t for t in generate_annotation_tags(self.schema_path, "p", **kwargs)}

    def test_root_and_children_minus_exclude(self):
        self.assertEqual(sorted(self._tags(exclude={"lb"})), ["choice", "gap", "p", "unclear"])

    def test_exclude_is_removed_from_child_tags(self):
        self.assertEqual(self._tags(exclude={"lb"})["p"]["childTags"], ["choice", "gap", "unclear"])

    def test_expand_adds_children_of_named_chips(self):
        tags = self._tags(exclude={"lb"}, expand=["choice"])
        self.assertEqual(sorted(tags), ["abbr", "choice", "expan", "gap", "p", "unclear"])
        self.assertEqual(tags["expan"]["childTags"], [])

    def test_empty_flag(self):
        tags = self._tags(exclude={"lb"}, expand=["choice"])
        self.assertTrue(tags["gap"]["empty"], "no text and no children")
        self.assertFalse(tags["choice"]["empty"], "no text, but child elements")
        self.assertFalse(tags["unclear"]["empty"], "text")
        self.assertFalse(tags["expan"]["empty"], "mixed content, even with its only child excluded")

    def test_read_only_flag(self):
        tags = self._tags(exclude={"lb"}, read_only={"p"})
        self.assertTrue(tags["p"]["readOnly"])
        self.assertFalse(tags["unclear"]["readOnly"])

    def test_read_only_adds_tag_outside_scope(self):
        tags = {t["tag"]: t for t in generate_annotation_tags(self.schema_path, "choice", read_only={"p", "missing"})}
        self.assertEqual(sorted(tags), ["abbr", "choice", "expan", "p"])
        self.assertTrue(tags["p"]["readOnly"])
        self.assertFalse(tags["choice"]["readOnly"])

    def test_tag_data(self):
        unclear = self._tags()["unclear"]
        self.assertEqual(unclear["label"], "unclear")
        self.assertEqual(unclear["description"], "text that cannot be read with certainty")
        self.assertIn({"reason": "faded"}, [v["attrs"] for v in unclear["variants"]])
        self.assertTrue(unclear["bareAllowed"])

    def test_xml_namespace_attribute_keeps_prefix(self):
        tags = self._tags(expand=["choice"])
        for tag in ("abbr", "expan"):
            self.assertEqual(tags[tag]["attributes"], [{"name": "xml:lang", "values": None, "required": False}])

    def test_colors_distinct_and_from_palette(self):
        colors = [t["color"] for t in self._tags(expand=["choice"]).values()]
        self.assertEqual(len(colors), len(set(colors)))
        self.assertTrue(set(colors) <= set(PALETTE))

    def test_palette_has_no_greys(self):
        # issue #1019: grey entries made tags such as biblScope look unannotated
        for color in PALETTE:
            r, g, b = (int(color[i:i + 2], 16) for i in (1, 3, 5))
            self.assertGreater(max(r, g, b) - min(r, g, b), 35, color)

    def test_pinned_colors_are_palette_entries(self):
        self.assertTrue(set(PINNED_COLORS.values()) <= set(PALETTE))
        self.assertEqual(PINNED_COLORS["ref"], "#cba6f7")

    def test_pinned_color_wins_and_is_not_reused(self):
        pinned = PALETTE[0]
        with patch.dict(PINNED_COLORS, {"unclear": pinned}, clear=True):
            tags = self._tags(expand=["choice"])
        self.assertEqual(tags["unclear"]["color"], pinned)
        others = [t["color"] for name, t in tags.items() if name != "unclear"]
        self.assertNotIn(pinned, others)

    def test_missing_schema_returns_empty(self):
        self.assertEqual(generate_annotation_tags(self.schema_path.with_name("missing.rng"), "p"), [])

    def test_unknown_root_returns_empty(self):
        self.assertEqual(generate_annotation_tags(self.schema_path, "div"), [])

    def test_result_is_a_copy(self):
        generate_annotation_tags(self.schema_path, "p")[0]["label"] = "changed"
        self.assertNotIn("changed", [t["label"] for t in generate_annotation_tags(self.schema_path, "p")])

    def test_regenerated_when_schema_changes(self):
        self.assertIn("unclear", self._tags())
        self.schema_path.write_text(FIXTURE_RNG.replace("<ref name=\"unclear\"/>", ""), encoding="utf-8")
        stat = self.schema_path.stat()
        os.utime(self.schema_path, (stat.st_atime, stat.st_mtime + 10))
        self.assertNotIn("unclear", self._tags())


if __name__ == "__main__":
    unittest.main()
