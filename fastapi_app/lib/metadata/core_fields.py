"""
The core's base set of metadata fields: bibliographic fields of articles and books, mapped to Dublin
Core and PRISM in XMP and to the places where the editor and GROBID keep them in the TEI header.

The bibliographic description of the source is held only in ``sourceDesc/biblStruct``; the title
falls back to ``titleStmt/title`` for documents without one. A value is changed where it is read
from; missing values are written to ``sourceDesc/biblStruct``. ``core.docAuthors`` (the authors in
``titleStmt``) has no role: it is shown in the header editor only.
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
        id="core.title", i18n_prefix="server:metadata.fields.title", label="Title", role="title", section="Bibliographic data", order=10,
        tei=XPathMapping(
            read_paths=(f"{_BIBL}/tei:analytic/tei:title[@level='a']", ".//tei:titleStmt/tei:title[@level='a']"),
            write_path="fileDesc/sourceDesc/biblStruct/analytic/title[@level='a']",
        ),
        xmp=XmpProperty(DC, "dc", "title", "LangAlt"),
        help="The title of the work.",
    ),
    MetadataField(
        id="core.authors", i18n_prefix="server:metadata.fields.authors", label="Author(s)", role="authors", kind="names", repeatable=True, section="Bibliographic data", order=20,
        tei=PersNameMapping(read_paths=(f"{_BIBL}/tei:analytic/tei:author",), write_path="fileDesc/sourceDesc/biblStruct/analytic/author"),
        xmp=XmpProperty(DC, "dc", "creator", "Seq"),
        help="Family and given name of each author.",
    ),
    MetadataField(
        id="core.docAuthors", i18n_prefix="server:metadata.fields.docAuthors", label="Document author(s)", kind="names", repeatable=True, section="Bibliographic data", order=25,
        tei=PersNameMapping(read_paths=(".//tei:titleStmt/tei:author",), write_path="fileDesc/titleStmt/author"),
        help="Authors of this TEI document (titleStmt).",
    ),
    MetadataField(
        id="core.date", i18n_prefix="server:metadata.fields.date", label="Publication date", role="date", kind="date", section="Bibliographic data", order=30,
        tei=XPathMapping(
            read_paths=(f"{_BIBL}/tei:monogr/tei:imprint/tei:date",),
            write_path="fileDesc/sourceDesc/biblStruct/monogr/imprint/date",
        ),
        xmp=XmpProperty(DC, "dc", "date", "Seq"),
    ),
    MetadataField(
        id="core.journal", i18n_prefix="server:metadata.fields.journal", label="Journal", role="journal", section="Bibliographic data", order=40,
        tei=XPathMapping(read_paths=(f"{_BIBL}/tei:monogr/tei:title[@level='j']",), write_path="fileDesc/sourceDesc/biblStruct/monogr/title[@level='j']"),
        xmp=_prism("publicationName"),
    ),
    MetadataField(
        id="core.volume", i18n_prefix="server:metadata.fields.volume", label="Volume", role="volume", section="Bibliographic data", order=50,
        tei=XPathMapping(read_paths=(f"{_BIBL}/tei:monogr/tei:imprint/tei:biblScope[@unit='volume']",), write_path="fileDesc/sourceDesc/biblStruct/monogr/imprint/biblScope[@unit='volume']"),
        xmp=_prism("volume"),
    ),
    MetadataField(
        id="core.issue", i18n_prefix="server:metadata.fields.issue", label="Issue", role="issue", section="Bibliographic data", order=60,
        tei=XPathMapping(read_paths=(f"{_BIBL}/tei:monogr/tei:imprint/tei:biblScope[@unit='issue']",), write_path="fileDesc/sourceDesc/biblStruct/monogr/imprint/biblScope[@unit='issue']"),
        xmp=_prism("number"),
    ),
    MetadataField(
        id="core.pages", i18n_prefix="server:metadata.fields.pages", label="Pages", role="pages", section="Bibliographic data", order=70,
        tei=XPathMapping(read_paths=(f"{_BIBL}/tei:monogr/tei:imprint/tei:biblScope[@unit='page']",), write_path="fileDesc/sourceDesc/biblStruct/monogr/imprint/biblScope[@unit='page']"),
        xmp=_prism("pageRange"),
    ),
    MetadataField(
        id="core.publisher", i18n_prefix="server:metadata.fields.publisher", label="Publisher", role="publisher", section="Bibliographic data", order=80,
        tei=XPathMapping(
            read_paths=(f"{_BIBL}/tei:monogr/tei:imprint/tei:publisher",),
            write_path="fileDesc/sourceDesc/biblStruct/monogr/imprint/publisher",
        ),
        xmp=XmpProperty(DC, "dc", "publisher", "Bag"),
    ),
    MetadataField(
        id="core.doi", i18n_prefix="server:metadata.fields.doi", label="DOI", role="doi", kind="identifier", section="Identifiers", order=90,
        tei=XPathMapping(
            read_paths=(f"{_BIBL}/tei:idno[@type='DOI']", f"{_BIBL}/tei:analytic/tei:idno[@type='DOI']", f"{_BIBL}/tei:monogr/tei:idno[@type='DOI']"),
            write_path="fileDesc/sourceDesc/biblStruct/idno[@type='DOI']",
        ),
        xmp=_prism("doi"),
    ),
    MetadataField(
        id="core.url", i18n_prefix="server:metadata.fields.url", label="URL", role="url", kind="url", section="Identifiers", order=100,
        tei=XPathMapping(
            read_paths=(f"{_BIBL}/tei:ptr", f"{_BIBL}/tei:analytic/tei:ptr", f"{_BIBL}/tei:monogr/tei:ptr"),
            write_path="fileDesc/sourceDesc/biblStruct/ptr", attribute="target",
        ),
        xmp=_prism("url"),
    ),
    MetadataField(
        id="core.language", i18n_prefix="server:metadata.fields.language", label="Language", kind="text", section="Bibliographic data", order=120,
        tei=XPathMapping(read_paths=(".//tei:profileDesc/tei:langUsage/tei:language",), write_path="profileDesc/langUsage/language", attribute="ident"),
        xmp=XmpProperty(DC, "dc", "language", "Bag"),
        help='The language of the document as a BCP 47 code, e.g. "en" or "de" ("und" if undetermined).',
    ),
)
