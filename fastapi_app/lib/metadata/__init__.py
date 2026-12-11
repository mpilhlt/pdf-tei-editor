"""
Document metadata: a registry of fields per variant, each mapped to the TEI header and optionally to
an XMP property, with functions to read and write them in TEI documents and PDFs.

See docs/code-assistant/document-metadata.md.
"""

from .fields import (
    CHILD_ORDER,
    ChildOrder,
    FieldValue,
    MetadataField,
    PathStep,
    PersNameMapping,
    PersonName,
    TeiMapping,
    XmpProperty,
    XPathMapping,
    ensure_path,
    find_path,
    get_header,
    insert_child,
    new_element,
    parse_write_path,
    prune_empty,
)
from .registry import MetadataFieldRegistry, get_metadata_fields, register_metadata_fields, unregister_metadata_fields
from .sync import (
    FieldWarning,
    MetadataSyncMode,
    WriteResult,
    check_field_values,
    is_visible,
    merge_pdf_metadata,
    normalize_values,
    read_tei,
    to_doc_metadata,
    write_tei,
)
from .xmp import build_xmp, embed_xmp, read_pdf_xmp, read_xmp

__all__ = [
    "CHILD_ORDER",
    "ChildOrder",
    "PathStep",
    "ensure_path",
    "find_path",
    "get_header",
    "insert_child",
    "new_element",
    "parse_write_path",
    "prune_empty",
    "FieldValue",
    "FieldWarning",
    "check_field_values",
    "is_visible",
    "normalize_values",
    "MetadataField",
    "MetadataFieldRegistry",
    "MetadataSyncMode",
    "PersNameMapping",
    "PersonName",
    "TeiMapping",
    "WriteResult",
    "XPathMapping",
    "XmpProperty",
    "build_xmp",
    "embed_xmp",
    "get_metadata_fields",
    "merge_pdf_metadata",
    "read_pdf_xmp",
    "read_tei",
    "read_xmp",
    "register_metadata_fields",
    "to_doc_metadata",
    "unregister_metadata_fields",
    "write_tei",
]
