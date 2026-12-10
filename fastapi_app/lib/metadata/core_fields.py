"""
The core's base set of metadata fields: bibliographic fields of articles and books, mapped to Dublin
Core and PRISM in XMP and to the places where the editor and GROBID keep them in the TEI header.

The read paths of the fields with a ``role`` are those ``extract_tei_metadata()`` used before the
registry existed, so ``doc_metadata`` stays the same. A value read from a fallback location is
changed where it is; missing values are written to ``sourceDesc/biblStruct``. ``core.docAuthors``
(the authors in ``titleStmt``) has no role: it is shown in the header editor only.
"""

from .fields import MetadataField, PersNameMapping, XmpProperty, XPathMapping

CORE_SOURCE = "core"

DC = "http://purl.org/dc/elements/1.1/"
PRISM = "http://prismstandard.org/namespaces/basic/3.0/"
"""PRISM basic; older versions (2.0, 2.1) are accepted when reading"""

_BIBL = ".//tei:sourceDesc/tei:biblStruct"


def _prism(name: str) -> XmpProperty:
    return XmpProperty(PRISM, "prism", name, "Text", namespace_prefix_match=True)


CORE_FIELDS: tuple[MetadataField, ...] = (
    MetadataField(
        id="core.title", label="Title", role="title", section="Bibliographic data", order=10,
        tei=XPathMapping(
            read_paths=(f"{_BIBL}/tei:analytic/tei:title[@level='a']", ".//tei:titleStmt/tei:title[@level='a']"),
            write_path="fileDesc/sourceDesc/biblStruct/analytic/title[@level='a']",
        ),
        xmp=XmpProperty(DC, "dc", "title", "LangAlt"),
        help="The title of the work.",
    ),
    MetadataField(
        id="core.authors", label="Author(s)", role="authors", kind="names", repeatable=True, section="Bibliographic data", order=20,
        tei=PersNameMapping(read_paths=(f"{_BIBL}/tei:analytic/tei:author",), write_path="fileDesc/sourceDesc/biblStruct/analytic/author"),
        xmp=XmpProperty(DC, "dc", "creator", "Seq"),
        help="Family and given name of each author.",
    ),
    MetadataField(
        id="core.docAuthors", label="Document author(s)", kind="names", repeatable=True, section="Bibliographic data", order=25,
        tei=PersNameMapping(read_paths=(".//tei:titleStmt/tei:author",), write_path="fileDesc/titleStmt/author"),
        help="Authors of this TEI document (titleStmt).",
    ),
    MetadataField(
        id="core.date", label="Publication date", role="date", kind="date", section="Bibliographic data", order=30,
        tei=XPathMapping(
            read_paths=(f"{_BIBL}/tei:monogr/tei:imprint/tei:date", ".//tei:publicationStmt/tei:date[@type='publication']"),
            write_path="fileDesc/sourceDesc/biblStruct/monogr/imprint/date",
        ),
        xmp=XmpProperty(DC, "dc", "date", "Seq"),
    ),
    MetadataField(
        id="core.journal", label="Journal", role="journal", section="Bibliographic data", order=40,
        tei=XPathMapping(read_paths=(f"{_BIBL}/tei:monogr/tei:title[@level='j']",), write_path="fileDesc/sourceDesc/biblStruct/monogr/title[@level='j']"),
        xmp=_prism("publicationName"),
    ),
    MetadataField(
        id="core.volume", label="Volume", role="volume", section="Bibliographic data", order=50,
        tei=XPathMapping(read_paths=(f"{_BIBL}/tei:monogr/tei:imprint/tei:biblScope[@unit='volume']",), write_path="fileDesc/sourceDesc/biblStruct/monogr/imprint/biblScope[@unit='volume']"),
        xmp=_prism("volume"),
    ),
    MetadataField(
        id="core.issue", label="Issue", role="issue", section="Bibliographic data", order=60,
        tei=XPathMapping(read_paths=(f"{_BIBL}/tei:monogr/tei:imprint/tei:biblScope[@unit='issue']",), write_path="fileDesc/sourceDesc/biblStruct/monogr/imprint/biblScope[@unit='issue']"),
        xmp=_prism("number"),
    ),
    MetadataField(
        id="core.pages", label="Pages", role="pages", section="Bibliographic data", order=70,
        tei=XPathMapping(read_paths=(f"{_BIBL}/tei:monogr/tei:imprint/tei:biblScope[@unit='page']",), write_path="fileDesc/sourceDesc/biblStruct/monogr/imprint/biblScope[@unit='page']"),
        xmp=_prism("pageRange"),
    ),
    MetadataField(
        id="core.publisher", label="Publisher", role="publisher", section="Bibliographic data", order=80,
        tei=XPathMapping(
            read_paths=(f"{_BIBL}/tei:monogr/tei:imprint/tei:publisher", ".//tei:publicationStmt/tei:publisher"),
            write_path="fileDesc/sourceDesc/biblStruct/monogr/imprint/publisher",
            fallback_on_empty=False,
        ),
        xmp=XmpProperty(DC, "dc", "publisher", "Bag"),
    ),
    MetadataField(
        id="core.doi", label="DOI", role="doi", kind="identifier", section="Identifiers", order=90,
        tei=XPathMapping(
            read_paths=(f"{_BIBL}/tei:idno[@type='DOI']", ".//tei:publicationStmt/tei:idno[@type='DOI']"),
            write_path="fileDesc/sourceDesc/biblStruct/idno[@type='DOI']",
        ),
        xmp=_prism("doi"),
    ),
    MetadataField(
        id="core.url", label="URL", role="url", kind="url", section="Identifiers", order=100,
        tei=XPathMapping(
            read_paths=(f"{_BIBL}/tei:ptr", ".//tei:publicationStmt/tei:ptr"),
            write_path="fileDesc/sourceDesc/biblStruct/ptr", attribute="target",
        ),
        xmp=_prism("url"),
    ),
    MetadataField(
        id="core.source", label="Source citation", kind="textarea", section="Bibliographic data", order=110,
        tei=XPathMapping(read_paths=(".//tei:sourceDesc/tei:bibl",), write_path="fileDesc/sourceDesc/bibl"),
        xmp=XmpProperty(DC, "dc", "source"),
        help="A free-text bibliographic citation of the source.",
    ),
    MetadataField(
        id="core.language", label="Language", kind="text", section="Bibliographic data", order=120,
        tei=XPathMapping(read_paths=(".//tei:profileDesc/tei:langUsage/tei:language",), write_path="profileDesc/langUsage/language", attribute="ident"),
        xmp=XmpProperty(DC, "dc", "language", "Bag"),
        help='The language of the document as a BCP 47 code, e.g. "en" or "de" ("und" if undetermined).',
    ),
)
