"""Tests for migrate_tei_header() (conversion of older TEI header layouts)."""

import unittest

from lxml import etree

from fastapi_app.lib.utils.tei_header_migration import MIGRATION_DESC, migrate_tei_header
from fastapi_app.lib.utils.tei_utils import create_tei_document, create_tei_header, extract_tei_metadata, get_artifact_label

NS = {"tei": "http://www.tei-c.org/ns/1.0"}
XML_ID = "{http://www.w3.org/XML/1998/namespace}id"

LEGACY = """<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader>
<fileDesc>
  <titleStmt>
    <title level="a">A Title</title>
    <author><persName><forename>Jane</forename><surname>Doe</surname></persName></author>
    <respStmt><persName xml:id="anno">Anno</persName><resp>Annotator</resp></respStmt>
  </titleStmt>
  <editionStmt><edition><date>2025-01-01</date><title>Extraction</title><idno type="fileref">10.1234__abc</idno></edition></editionStmt>
  <publicationStmt>
    <publisher>ACME</publisher>
    <availability><licence target="https://creativecommons.org/licenses/by/4.0/"/></availability>
    <date type="publication">2020</date>
    <idno type="DOI">10.1234/abc</idno>
    <ptr target="https://example.org/abc"/>
  </publicationStmt>
  <sourceDesc><bibl>Jane Doe. (2020). A Title. DOI: 10.1234/abc</bibl>%s</sourceDesc>
</fileDesc>
<revisionDesc><change when="2025-01-01" status="draft"><desc>First version</desc></change></revisionDesc>
</teiHeader><text/></TEI>"""

BIBL_STRUCT = """<biblStruct><analytic><title level="a">A Title</title>
<author><persName><forename>Jane</forename><surname>Doe</surname></persName></author>
<idno type="DOI">10.1234/abc</idno></analytic>
<monogr><title level="j">Journal</title><imprint><date when="2020">2020</date></imprint></monogr></biblStruct>"""


def _parse(xml: str) -> etree._Element:
    return etree.fromstring(xml.encode("utf-8"))


class TestMigrateTeiHeader(unittest.TestCase):

    def test_legacy_without_biblstruct(self):
        root = _parse(LEGACY % "")
        done = migrate_tei_header(root)
        self.assertTrue(done)
        fd = root.find(".//tei:fileDesc", NS)
        self.assertEqual(fd.get(XML_ID), "_10.1234__abc")
        self.assertIsNone(fd.find("tei:editionStmt", NS))
        self.assertEqual([e.tag.split("}")[1] for e in fd.find("tei:publicationStmt", NS)], ["availability"])
        self.assertIsNone(fd.find("tei:titleStmt/tei:author", NS))
        self.assertIsNotNone(fd.find("tei:titleStmt/tei:respStmt", NS))
        # kept: it may hold data the created biblStruct lacks
        self.assertIsNotNone(fd.find("tei:sourceDesc/tei:bibl", NS))
        bs = fd.find("tei:sourceDesc/tei:biblStruct", NS)
        self.assertEqual(bs.findtext("tei:analytic/tei:title", namespaces=NS), "A Title")
        self.assertEqual(bs.findtext("tei:analytic/tei:author/tei:persName/tei:surname", namespaces=NS), "Doe")
        self.assertEqual(bs.findtext("tei:monogr/tei:imprint/tei:publisher", namespaces=NS), "ACME")
        self.assertEqual(bs.find("tei:monogr/tei:imprint/tei:date", NS).get("when"), "2020")
        self.assertEqual(bs.findtext("tei:idno[@type='DOI']", namespaces=NS), "10.1234/abc")
        self.assertEqual(bs.find("tei:ptr", NS).get("target"), "https://example.org/abc")
        meta = extract_tei_metadata(root)
        self.assertEqual(meta["doc_id"], "10.1234__abc")
        self.assertEqual(meta["title"], "A Title")
        self.assertEqual(meta["publisher"], "ACME")
        self.assertEqual(meta["date"], "2020")
        self.assertEqual(meta["doi"], "10.1234/abc")
        self.assertEqual(meta["url"], "https://example.org/abc")
        self.assertEqual(get_artifact_label(root), "Extraction")
        changes = root.findall(".//tei:revisionDesc/tei:change", NS)
        self.assertEqual(len(changes), 2)
        self.assertEqual(changes[-1].get("status"), "draft")
        self.assertTrue(changes[-1].findtext("tei:desc", namespaces=NS).startswith(MIGRATION_DESC))

    def test_legacy_with_biblstruct_drops_duplicates(self):
        root = _parse(LEGACY % BIBL_STRUCT)
        migrate_tei_header(root)
        bs = root.find(".//tei:sourceDesc/tei:biblStruct", NS)
        self.assertIsNone(root.find(".//tei:sourceDesc/tei:bibl", NS))
        self.assertEqual(len(bs.findall("tei:analytic/tei:author", NS)), 1)
        self.assertIsNone(root.find(".//tei:titleStmt/tei:author", NS))
        # DOI exists in analytic, not duplicated at biblStruct level
        self.assertEqual(len(list(bs.iter("{http://www.tei-c.org/ns/1.0}idno"))), 1)
        # the biblStruct date wins, publisher is added
        self.assertEqual(len(bs.findall("tei:monogr/tei:imprint/tei:date", NS)), 1)
        self.assertEqual(bs.findtext("tei:monogr/tei:imprint/tei:publisher", namespaces=NS), "ACME")
        self.assertEqual(extract_tei_metadata(root)["doi"], "10.1234/abc")

    def test_keeps_other_title_stmt_authors(self):
        xml = (LEGACY % BIBL_STRUCT).replace("<author><persName><forename>Jane</forename><surname>Doe</surname></persName></author>\n    <respStmt>", "<author><persName><forename>Max</forename><surname>Other</surname></persName></author>\n    <respStmt>", 1)
        root = _parse(xml)
        migrate_tei_header(root)
        self.assertEqual(root.findtext(".//tei:titleStmt/tei:author/tei:persName/tei:surname", namespaces=NS), "Other")

    def test_current_layout_unchanged(self):
        root = create_tei_document()
        header = create_tei_header("10.1234/x", {"title": "T", "authors": [{"given": "A", "family": "B"}], "date": "2021", "publisher": "P", "journal": "J"})
        root.append(etree.fromstring(etree.tostring(header).replace(b"<teiHeader>", b'<teiHeader xmlns="http://www.tei-c.org/ns/1.0">')))
        before = etree.tostring(root)
        self.assertEqual(migrate_tei_header(root, doc_id="x"), ["document identifier set as fileDesc/@xml:id"])
        root2 = _parse(etree.tostring(root).decode())
        self.assertEqual(migrate_tei_header(root2), [])
        self.assertNotEqual(before, etree.tostring(root))

    def test_bibl_without_structured_data_kept(self):
        xml = """<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader><fileDesc xml:id="x"><titleStmt><title>Letter</title></titleStmt><publicationStmt><availability/></publicationStmt><sourceDesc><bibl>Archive, box 1</bibl></sourceDesc></fileDesc></teiHeader></TEI>"""
        root = _parse(xml)
        self.assertEqual(migrate_tei_header(root), [])
        self.assertIsNotNone(root.find(".//tei:sourceDesc/tei:bibl", NS))

    def test_ms_desc_headers_keep_title_and_publication_stmt(self):
        xml = """<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader><fileDesc xml:id="x">
<titleStmt><title level="a">Letter</title><author><persName><surname>Writer</surname></persName></author></titleStmt>
<publicationStmt><authority>Archive</authority><idno type="document-id">x</idno></publicationStmt>
<sourceDesc><msDesc><msIdentifier><idno type="shelfmark">A 1</idno></msIdentifier></msDesc></sourceDesc>
</fileDesc></teiHeader></TEI>"""
        root = _parse(xml)
        self.assertEqual(migrate_tei_header(root), [])
        self.assertIsNotNone(root.find(".//tei:titleStmt/tei:author", NS))
        self.assertIsNotNone(root.find(".//tei:publicationStmt/tei:idno", NS))
        self.assertIsNone(root.find(".//tei:biblStruct", NS))

    def test_idempotent(self):
        for fixture in (LEGACY % "", LEGACY % BIBL_STRUCT):
            root = _parse(fixture)
            self.assertTrue(migrate_tei_header(root))
            self.assertEqual(migrate_tei_header(root), [])

    def test_no_record(self):
        root = _parse(LEGACY % "")
        migrate_tei_header(root, record=False)
        self.assertEqual(len(root.findall(".//tei:revisionDesc/tei:change", NS)), 1)


if __name__ == "__main__":
    unittest.main()
