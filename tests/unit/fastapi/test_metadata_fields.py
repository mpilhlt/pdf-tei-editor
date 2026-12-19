"""
Unit tests for the metadata field registry, the TEI mappings, XMP packets and PDF/TEI merging.

@testCovers fastapi_app/lib/metadata/fields.py
@testCovers fastapi_app/lib/metadata/registry.py
@testCovers fastapi_app/lib/metadata/core_fields.py
@testCovers fastapi_app/lib/metadata/sync.py
@testCovers fastapi_app/lib/metadata/xmp.py
@testCovers fastapi_app/lib/metadata/editor.py
@testCovers fastapi_app/routers/metadata.py
@testCovers fastapi_app/lib/utils/tei_utils.py
"""

import tempfile
import unittest
from pathlib import Path

import pikepdf
from fastapi import FastAPI
from fastapi.testclient import TestClient
from lxml import etree

from fastapi_app.lib.core.dependencies import get_file_repository, get_file_storage, require_authenticated_user
from fastapi_app.lib.metadata.editor import field_states
from fastapi_app.routers import metadata as metadata_router

from fastapi_app.lib.metadata import (
    CHILD_ORDER,
    PathStep,
    ensure_path,
    find_path,
    parse_write_path,
    prune_empty,
    MetadataField,
    MetadataFieldRegistry,
    PersNameMapping,
    XmpProperty,
    XPathMapping,
    build_xmp,
    check_field_values,
    normalize_values,
    embed_xmp,
    get_metadata_fields,
    merge_pdf_metadata,
    read_pdf_xmp,
    read_tei,
    read_xmp,
    register_metadata_fields,
    to_doc_metadata,
    unregister_metadata_fields,
    write_tei,
)
from fastapi_app.lib.metadata.core_fields import CORE_FIELDS
from fastapi_app.lib.utils.tei_utils import extract_tei_metadata

TEI = "http://www.tei-c.org/ns/1.0"

ARTICLE = f"""<TEI xmlns="{TEI}"><teiHeader><fileDesc>
  <titleStmt><title level="a">Fallback title</title></titleStmt>
  <publicationStmt><availability><licence target="https://creativecommons.org/licenses/by/4.0/"/></availability></publicationStmt>
  <sourceDesc><biblStruct>
    <analytic>
      <author><persName><forename>Ada</forename><surname>Lovelace</surname></persName></author>
      <author><persName><surname>Babbage</surname></persName></author>
      <title level="a">On engines</title>
    </analytic>
    <monogr><title level="j">Notes</title><imprint><publisher>Legacy Press</publisher><date>1843</date><biblScope unit="volume">3</biblScope></imprint></monogr>
    <idno type="DOI">10.1/legacy</idno>
    <ptr target="https://example.org/a"/>
  </biblStruct></sourceDesc>
</fileDesc></teiHeader><text><body/></text></TEI>"""

EMPTY = f'<TEI xmlns="{TEI}"><teiHeader><fileDesc><titleStmt/></fileDesc></teiHeader><text/></TEI>'


def parse(xml: str) -> etree._Element:
    return etree.fromstring(xml.encode())


def find(root: etree._Element, path: str) -> etree._Element:
    elem = root.find(path)
    assert elem is not None, path
    return elem


def field(field_id: str) -> MetadataField:
    return next(f for f in CORE_FIELDS if f.id == field_id)


class TestCoreFields(unittest.TestCase):
    def test_read_article(self) -> None:
        values = read_tei(parse(ARTICLE), CORE_FIELDS)
        self.assertEqual(values["core.title"], "On engines")
        self.assertEqual(values["core.authors"], [{"given": "Ada", "family": "Lovelace"}, {"family": "Babbage"}])
        self.assertEqual(values["core.date"], "1843")
        self.assertEqual(values["core.journal"], "Notes")
        self.assertEqual(values["core.volume"], "3")
        self.assertEqual(values["core.publisher"], "Legacy Press")
        self.assertEqual(values["core.doi"], "10.1/legacy")
        self.assertEqual(values["core.url"], "https://example.org/a")
        self.assertNotIn("core.issue", values)

    def test_doc_metadata_by_role(self) -> None:
        root = parse(ARTICLE)
        doc_metadata = to_doc_metadata(read_tei(root, CORE_FIELDS), CORE_FIELDS)
        self.assertEqual(doc_metadata, extract_tei_metadata(root)["doc_metadata"])
        self.assertEqual(list(doc_metadata), ["title", "authors", "date", "journal", "volume", "publisher", "doi", "url"])

    def test_title_fallback(self) -> None:
        root = parse(ARTICLE)
        analytic = find(root, f".//{{{TEI}}}analytic")
        analytic.remove(find(analytic, f"{{{TEI}}}title"))
        self.assertEqual(read_tei(root, CORE_FIELDS)["core.title"], "Fallback title")


class TestXPathMapping(unittest.TestCase):
    def test_create_in_schema_order(self) -> None:
        root = parse(EMPTY)
        result = write_tei(root, {"core.doi": "10.1/x", "core.volume": "7", "core.title": "T"}, CORE_FIELDS)
        self.assertEqual(sorted(result.changed), ["core.doi", "core.title", "core.volume"])
        bibl = find(root, f".//{{{TEI}}}sourceDesc/{{{TEI}}}biblStruct")
        self.assertEqual([etree.QName(c).localname for c in bibl], ["analytic", "monogr", "idno"])
        self.assertEqual(read_tei(root, CORE_FIELDS), {"core.title": "T", "core.volume": "7", "core.doi": "10.1/x"})
        fd = find(root, f".//{{{TEI}}}fileDesc")
        self.assertEqual([etree.QName(c).localname for c in fd], ["titleStmt", "sourceDesc"])

    def test_remove_prunes_empty_parents(self) -> None:
        root = parse(EMPTY)
        write_tei(root, {"core.volume": "7"}, CORE_FIELDS)
        write_tei(root, {"core.volume": None}, CORE_FIELDS)
        self.assertIsNone(root.find(f".//{{{TEI}}}sourceDesc"))

    def test_attribute_value(self) -> None:
        root = parse(ARTICLE)
        write_tei(root, {"core.url": "https://example.org/b"}, CORE_FIELDS)
        self.assertEqual(find(root, f".//{{{TEI}}}biblStruct/{{{TEI}}}ptr").get("target"), "https://example.org/b")

    def test_unchanged_fields_are_not_written(self) -> None:
        root = parse(ARTICLE)
        before = etree.tostring(root)
        result = write_tei(root, {"core.title": " On engines ", "core.authors": [{"family": "Lovelace", "given": "Ada"}, {"family": "Babbage"}]}, CORE_FIELDS)
        self.assertEqual(result.changed, [])
        self.assertEqual(etree.tostring(root), before)

    def test_structured_field_is_skipped(self) -> None:
        root = parse(ARTICLE.replace("<title level=\"a\">On engines</title>", "<title level=\"a\">On <hi>engines</hi></title>"))
        result = write_tei(root, {"core.title": "Other"}, CORE_FIELDS)
        self.assertEqual(result.skipped, ["core.title"])
        self.assertIsNotNone(root.find(f".//{{{TEI}}}hi"))
        result = write_tei(root, {"core.title": "Other"}, CORE_FIELDS, force_structured=True)
        self.assertEqual(result.changed, ["core.title"])

    def test_repeatable(self) -> None:
        mapping = XPathMapping(read_paths=(".//tei:profileDesc/tei:textClass/tei:keywords/tei:term",), write_path="profileDesc/textClass/keywords/term", repeatable=True)
        root = parse(EMPTY)
        mapping.write(root, ["a", "b", "c"])
        self.assertEqual(mapping.read(root), ["a", "b", "c"])
        mapping.write(root, ["x"])
        self.assertEqual(mapping.read(root), ["x"])
        mapping.write(root, [])
        self.assertIsNone(root.find(f".//{{{TEI}}}profileDesc"))


class TestPaths(unittest.TestCase):
    def test_absent_predicate(self) -> None:
        steps = parse_write_path('profileDesc/abstract[not(@type)]')
        self.assertEqual(steps[-1], PathStep("abstract", (), ("type",)))
        header = parse(f'<teiHeader xmlns="{TEI}"><profileDesc><abstract type="x"/><abstract/></profileDesc></teiHeader>')
        found = find_path(header, steps)
        self.assertEqual(len(found), 1)
        self.assertIsNone(found[0].get("type"))

    def test_xml_attribute_predicate(self) -> None:
        header = parse(f'<teiHeader xmlns="{TEI}"><profileDesc><langUsage><language xml:lang="de"/></langUsage></profileDesc></teiHeader>')
        self.assertEqual(len(find_path(header, parse_write_path('profileDesc/langUsage/language[@xml:lang="de"]'))), 1)

    def test_ensure_path_in_order_and_namespace(self) -> None:
        header = parse(f'<teiHeader xmlns="{TEI}"><fileDesc><sourceDesc><msDesc><msIdentifier/><physDesc/></msDesc></sourceDesc></fileDesc></teiHeader>')
        elem = ensure_path(header, parse_write_path("fileDesc/sourceDesc/msDesc/msContents/msItem/title"))
        self.assertEqual(etree.QName(elem).namespace, TEI)
        ms = find(header, f".//{{{TEI}}}msDesc")
        self.assertLess(list(ms).index(find(ms, f"{{{TEI}}}msContents")), list(ms).index(find(ms, f"{{{TEI}}}physDesc")))

    def test_ensure_path_without_namespace_and_own_order(self) -> None:
        header = etree.fromstring("<teiHeader><fileDesc><sourceDesc><biblStruct><monogr><imprint/></monogr></biblStruct></sourceDesc></fileDesc></teiHeader>")
        order = {**CHILD_ORDER, "monogr": ("title", "respStmt", "imprint")}
        ensure_path(header, parse_write_path("fileDesc/sourceDesc/biblStruct/monogr/respStmt"), order)
        ensure_path(header, parse_write_path("fileDesc/sourceDesc/biblStruct/monogr/title"), order)
        monogr = header.find(".//monogr")
        self.assertEqual([c.tag for c in monogr], ["title", "respStmt", "imprint"])

    def test_prune_empty_options(self) -> None:
        header = parse(f'<teiHeader xmlns="{TEI}"><fileDesc><notesStmt><note type="entities"><p/></note></notesStmt></fileDesc></teiHeader>')
        p = find(header, f".//{{{TEI}}}p")
        note = p.getparent()
        note.remove(p)
        prune_empty(note, header)
        self.assertIsNotNone(header.find(f".//{{{TEI}}}note"), "an attribute is content by default")
        prune_empty(note, header, prunable={"note", "notesStmt"}, ignore_attrs=("type",))
        self.assertIsNotNone(header.find(f".//{{{TEI}}}fileDesc"), "fileDesc is not prunable")
        self.assertIsNone(header.find(f".//{{{TEI}}}notesStmt"))


class TestPersNameMapping(unittest.TestCase):
    def test_replace_keeps_position(self) -> None:
        root = parse(ARTICLE)
        write_tei(root, {"core.authors": [{"given": "Charles", "family": "Babbage"}]}, CORE_FIELDS)
        analytic = find(root, f".//{{{TEI}}}analytic")
        self.assertEqual([etree.QName(c).localname for c in analytic], ["author", "title"])
        self.assertEqual(read_tei(root, CORE_FIELDS)["core.authors"], [{"given": "Charles", "family": "Babbage"}])

    def test_create_in_order(self) -> None:
        root = parse(EMPTY)
        write_tei(root, {"core.title": "T", "core.authors": [{"family": "A"}, {"family": "B"}, {"family": "C"}]}, CORE_FIELDS)
        analytic = find(root, f".//{{{TEI}}}analytic")
        self.assertEqual([etree.QName(c).localname for c in analytic], ["author", "author", "author", "title"])
        authors = read_tei(root, CORE_FIELDS)["core.authors"]
        self.assertEqual([n["family"] for n in authors if isinstance(n, dict)], ["A", "B", "C"])

    def test_affiliation_is_structured(self) -> None:
        root = parse(ARTICLE.replace("</persName></author>", "</persName><affiliation>X</affiliation></author>", 1))
        self.assertTrue(field("core.authors").tei.is_structured(root))


class TestRegistry(unittest.TestCase):
    def tearDown(self) -> None:
        unregister_metadata_fields("test-plugin")

    def test_variant_override_and_addition(self) -> None:
        shelfmark = MetadataField(id="test.shelfmark", label="Shelfmark", role="shelfmark", tei=XPathMapping((".//tei:msIdentifier/tei:idno",), "fileDesc/sourceDesc/msDesc/msIdentifier/idno"))
        title = MetadataField(id="core.title", label="Title", role="title", tei=XPathMapping((".//tei:titleStmt/tei:title",), "fileDesc/titleStmt/title"))
        register_metadata_fields(["test-variant"], [title, shelfmark], "test-plugin")
        ids = [f.id for f in get_metadata_fields("test-variant")]
        self.assertEqual(ids[0], "core.title")
        self.assertEqual(ids[-1], "test.shelfmark")
        self.assertIs(get_metadata_fields("test-variant")[0], title)
        self.assertNotIn("test.shelfmark", [f.id for f in get_metadata_fields("other")])
        self.assertIn("test-plugin", MetadataFieldRegistry.get_instance().variant_sources("test-variant"))

    def test_extract_tei_metadata_uses_variant_fields(self) -> None:
        shelfmark = MetadataField(id="test.shelfmark", label="Shelfmark", role="shelfmark", tei=XPathMapping((".//tei:msIdentifier/tei:idno",), "fileDesc/sourceDesc/msDesc/msIdentifier/idno"))
        register_metadata_fields(["test-variant"], [shelfmark], "test-plugin")
        xml = EMPTY.replace("<titleStmt/>", "<titleStmt/><sourceDesc><msDesc><msIdentifier><idno>Ms. 1</idno></msIdentifier></msDesc></sourceDesc>")
        xml = xml.replace("</fileDesc>", '</fileDesc><encodingDesc><appInfo><application ident="x" type="extractor"><label type="variant-id">test-variant</label></application></appInfo></encodingDesc>')
        self.assertEqual(extract_tei_metadata(parse(xml))["doc_metadata"], {"shelfmark": "Ms. 1"})

    def test_duplicate_ids_rejected(self) -> None:
        f = field("core.title")
        with self.assertRaises(ValueError):
            register_metadata_fields(["v"], [f, f], "test-plugin")


class TestXmp(unittest.TestCase):
    def test_round_trip(self) -> None:
        values = read_tei(parse(ARTICLE), CORE_FIELDS)
        packet = build_xmp(values, CORE_FIELDS)
        self.assertIn("<rdf:Alt>", packet)
        self.assertIn("Lovelace, Ada", packet)
        self.assertEqual(read_xmp(packet, CORE_FIELDS), values)

    def test_older_prism_and_attribute_form(self) -> None:
        packet = """<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
          <rdf:Description rdf:about="" xmlns:prism="http://prismstandard.org/namespaces/basic/2.1/" prism:volume="12" prism:doi="10.1/y"/>
        </rdf:RDF></x:xmpmeta>"""
        self.assertEqual(read_xmp(packet, CORE_FIELDS), {"core.volume": "12", "core.doi": "10.1/y"})

    def test_base_packet_keeps_other_properties(self) -> None:
        base = build_xmp({"core.title": "Old"}, CORE_FIELDS).replace(
            "</rdf:RDF>", '<rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/"><xmp:CreatorTool>ocrmypdf</xmp:CreatorTool></rdf:Description></rdf:RDF>'
        )
        packet = build_xmp({"core.title": "New"}, CORE_FIELDS, base_packet=base)
        self.assertIn("ocrmypdf", packet)
        self.assertNotIn("Old", packet)
        self.assertEqual(read_xmp(packet, CORE_FIELDS), {"core.title": "New"})

    def test_custom_namespace_and_repeatable(self) -> None:
        ns = "https://example.org/ns/1.0/"
        f = MetadataField(id="t.langs", label="Languages", repeatable=True, tei=XPathMapping((".//tei:language",), "profileDesc/langUsage/language", repeatable=True), xmp=XmpProperty(ns, "ex", "languages", "Bag"))
        packet = build_xmp({"t.langs": ["de", "hu"]}, [f])
        self.assertEqual(read_xmp(packet, [f]), {"t.langs": ["de", "hu"]})

    def test_pdf_embed_and_read(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            src, out = Path(tmp) / "in.pdf", Path(tmp) / "out.pdf"
            pdf = pikepdf.new()
            pdf.add_blank_page()
            pdf.save(src)
            self.assertIsNone(read_pdf_xmp(src))
            embed_xmp(src, out, build_xmp({"core.title": "Árvíztűrő"}, CORE_FIELDS))
            packet = read_pdf_xmp(out)
            self.assertIsNotNone(packet)
            self.assertEqual(read_xmp(packet or "", CORE_FIELDS), {"core.title": "Árvíztűrő"})
            with self.assertRaises(ValueError):
                embed_xmp(out, out, packet or "")


class TestMergePdfMetadata(unittest.TestCase):
    def test_fill_missing(self) -> None:
        root = parse(ARTICLE)
        result = merge_pdf_metadata(root, {"core.title": "From PDF", "core.issue": "2"}, CORE_FIELDS, "fill-missing")
        self.assertEqual(result.changed, ["core.issue"])
        self.assertEqual(read_tei(root, CORE_FIELDS)["core.title"], "On engines")

    def test_prefer_pdf(self) -> None:
        root = parse(ARTICLE)
        result = merge_pdf_metadata(root, {"core.title": "From PDF", "core.issue": "2"}, CORE_FIELDS, "prefer-pdf")
        self.assertEqual(sorted(result.changed), ["core.issue", "core.title"])
        self.assertEqual(read_tei(root, CORE_FIELDS)["core.title"], "From PDF")


TITLESTMT_ONLY = f"""<TEI xmlns="{TEI}"><teiHeader><fileDesc>
  <titleStmt><title level="a">T</title><author><persName><forename>Gianna</forename><surname>Iacino</surname></persName></author><respStmt><resp>Annotator</resp></respStmt></titleStmt>
  <publicationStmt><availability/></publicationStmt>
  <sourceDesc/>
</fileDesc></teiHeader><text/></TEI>"""


class TestFallbackLocations(unittest.TestCase):
    def test_values_change_where_they_are(self) -> None:
        root = parse(TITLESTMT_ONLY)
        values = read_tei(root, CORE_FIELDS)
        self.assertNotIn("core.authors", values)
        self.assertEqual(values["core.title"], "T")
        self.assertEqual(values["core.docAuthors"], [{"given": "Gianna", "family": "Iacino"}])
        result = write_tei(root, {"core.publisher": "Other", "core.title": "U", "core.docAuthors": [{"family": "Du", "given": "Keli"}]}, CORE_FIELDS)
        self.assertEqual(sorted(result.changed), ["core.docAuthors", "core.publisher", "core.title"])
        self.assertEqual(find(root, f".//{{{TEI}}}titleStmt/{{{TEI}}}title").text, "U")
        self.assertEqual(find(root, f".//{{{TEI}}}sourceDesc/{{{TEI}}}biblStruct/{{{TEI}}}monogr/{{{TEI}}}imprint/{{{TEI}}}publisher").text, "Other")
        self.assertIsNone(root.find(f".//{{{TEI}}}publicationStmt/{{{TEI}}}publisher"))
        title_stmt = find(root, f".//{{{TEI}}}titleStmt")
        self.assertEqual([etree.QName(c).localname for c in title_stmt], ["title", "author", "respStmt"])
        self.assertEqual(read_tei(root, CORE_FIELDS)["core.docAuthors"], [{"given": "Keli", "family": "Du"}])

    def test_language_attribute(self) -> None:
        root = parse(TITLESTMT_ONLY)
        write_tei(root, {"core.language": "de"}, CORE_FIELDS)
        self.assertEqual(find(root, f".//{{{TEI}}}profileDesc/{{{TEI}}}langUsage/{{{TEI}}}language").get("ident"), "de")
        write_tei(root, {"core.language": None}, CORE_FIELDS)
        self.assertIsNone(root.find(f".//{{{TEI}}}profileDesc"))

    def test_field_states(self) -> None:
        root = parse(TITLESTMT_ONLY.replace("<title level=\"a\">T</title>", "<title level=\"a\">A <hi>B</hi></title>"))
        states = {s.field.id: s for s in field_states(root, CORE_FIELDS, {"core.publisher": "Nomos", "core.doi": "10.1/z"})}
        self.assertTrue(states["core.title"].structured)
        self.assertEqual(states["core.title"].display, "A B")
        self.assertEqual(states["core.docAuthors"].sources, [[0, 0, 1]])
        self.assertEqual(states["core.publisher"].pdf_value, "Nomos")
        self.assertEqual(states["core.doi"].pdf_value, "10.1/z")


class TestMetadataRouter(unittest.TestCase):
    def setUp(self) -> None:
        app = FastAPI()
        app.include_router(metadata_router.router, prefix="/api/v1")
        app.dependency_overrides[require_authenticated_user] = lambda: {"username": "u", "roles": ["reviewer"]}
        app.dependency_overrides[get_file_repository] = lambda: None
        app.dependency_overrides[get_file_storage] = lambda: None
        self.client = TestClient(app)

    def test_fields(self) -> None:
        response = self.client.get("/api/v1/metadata/fields")
        self.assertEqual(response.status_code, 200)
        title = response.json()[0]
        self.assertEqual((title["id"], title["xmp"], title["tei"]), ("core.title", "dc:title", "fileDesc/sourceDesc/biblStruct/analytic/title[@level='a']"))

    def test_read_and_apply(self) -> None:
        header = etree.tostring(find(parse(TITLESTMT_ONLY), f"{{{TEI}}}teiHeader"), encoding="unicode")
        read = self.client.post("/api/v1/metadata/read", json={"header": header})
        self.assertEqual(read.status_code, 200)
        values = {f["field"]["id"]: f["value"] for f in read.json()["fields"]}
        self.assertEqual(values["core.title"], "T")
        applied = self.client.post("/api/v1/metadata/apply", json={"header": header, "values": {"core.publisher": "Other", "core.title": "T"}})
        self.assertEqual(applied.status_code, 200)
        body = applied.json()
        self.assertEqual(body["changed"], ["core.publisher"])
        self.assertIn("<publisher>Other</publisher>", body["header"])
        self.assertTrue(body["header"].startswith("<teiHeader"))

    def test_rejects_unknown_fields_and_bad_xml(self) -> None:
        self.assertEqual(self.client.post("/api/v1/metadata/apply", json={"header": "<teiHeader/>", "values": {"x.y": "1"}}).status_code, 400)
        self.assertEqual(self.client.post("/api/v1/metadata/read", json={"header": "<teiHeader"}).status_code, 400)


if __name__ == "__main__":
    unittest.main()


class TestFormAttributes(unittest.TestCase):
    """Derived fields, visibility conditions and checks."""

    NAME = MetadataField(id="test.name", label="Name", required=True, tei=XPathMapping((".//tei:titleStmt/tei:title[@type='main']",), "fileDesc/titleStmt/title[@type=\"main\"]"))
    TITLE = MetadataField(id="core.title", label="Title", role="title", derived=True, xmp=XmpProperty("http://purl.org/dc/elements/1.1/", "dc", "title", "LangAlt"), tei=XPathMapping((".//tei:titleStmt/tei:title",), "fileDesc/titleStmt/title"))
    KIND = MetadataField(id="test.kind", label="Kind", tei=XPathMapping((".//tei:notesStmt/tei:note[@type='kind']",), "fileDesc/notesStmt/note[@type=\"kind\"]"))
    PAGES = MetadataField(
        id="test.pages", label="Pages", visible_when=("test.kind", ("Letter", "postcard")),
        check=lambda value: [] if str(value).isdigit() else [f"{value} is no number"],
        tei=XPathMapping((".//tei:extent",), "fileDesc/extent"),
    )

    def tearDown(self) -> None:
        unregister_metadata_fields("test-plugin")

    def test_normalize_fills_derived_fields(self) -> None:
        values = normalize_values({"test.name": "  A letter ", "core.title": "ignored"}, [self.NAME, self.TITLE])
        self.assertEqual(values, {"test.name": "A letter", "core.title": "A letter"})

    def test_check_values(self) -> None:
        fields = [self.NAME, self.TITLE, self.KIND, self.PAGES]
        messages = [(w.field, w.message) for w in check_field_values({"test.kind": "letter", "test.pages": "two"}, fields)]
        self.assertEqual(messages, [("test.name", "The required field Name is empty."), ("test.pages", "two is no number")])
        # hidden by its condition: not checked
        self.assertEqual([w.field for w in check_field_values({"test.name": "x", "test.kind": "notes", "test.pages": "two"}, fields)], [])

    def test_router_lists_attributes_and_checks(self) -> None:
        register_metadata_fields(["test-variant"], [self.TITLE, self.NAME, self.KIND, self.PAGES], "test-plugin")
        app = FastAPI()
        app.include_router(metadata_router.router, prefix="/api/v1")
        app.dependency_overrides[require_authenticated_user] = lambda: {"username": "u", "roles": ["user"]}
        client = TestClient(app)
        fields = {f["id"]: f for f in client.get("/api/v1/metadata/fields", params={"variant": "test-variant"}).json()}
        self.assertTrue(fields["core.title"]["derived"])
        self.assertEqual(fields["test.pages"]["visible_when"], {"field": "test.kind", "values": ["Letter", "postcard"]})
        response = client.post("/api/v1/metadata/check", json={"variant": "test-variant", "values": {"test.name": "N", "test.kind": "Postcard", "test.pages": "x"}})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [{"field": "test.pages", "label": "Pages", "message": "x is no number", "message_detail": None}])
