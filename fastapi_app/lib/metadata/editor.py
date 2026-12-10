"""
Server side of the header editor: the fields of a document with their values, whether they can be
edited, where in the header they are, and how the PDF's XMP differs.
"""

import re
from dataclasses import dataclass
from typing import Optional, Sequence

from lxml import etree

from .fields import NS, FieldValue, MetadataField, get_header
from .sync import normalize_value

_VARIANT_PATH = ".//tei:application[@type='extractor']/tei:label[@type='variant-id']"


@dataclass
class FieldState:
    """A field of a document as the header editor shows it."""

    field: MetadataField
    value: Optional[FieldValue]
    structured: bool
    """The element holds markup the field cannot write; shown read-only"""
    display: str
    """For a structured field: its text content with collapsed whitespace"""
    sources: list[list[int]]
    """Element-child index paths, relative to teiHeader, of the elements the value was read from"""
    pdf_value: Optional[FieldValue] = None
    """The value in the PDF's XMP, if it differs from the document's"""


def document_variant(tei_root: etree._Element) -> Optional[str]:
    """The variant id in the extractor's application metadata of a TEI document or header."""
    label = tei_root.find(_VARIANT_PATH, NS)
    return label.text.strip() if label is not None and label.text and label.text.strip() else None


def element_path(elem: etree._Element, header: etree._Element) -> Optional[list[int]]:
    """Indices among element children from ``header`` down to ``elem`` (None if outside it)."""
    path: list[int] = []
    current: Optional[etree._Element] = elem
    while current is not None and current is not header:
        parent = current.getparent()
        if parent is None:
            return None
        path.insert(0, [c for c in parent if isinstance(c.tag, str)].index(current))
        current = parent
    return path if current is header else None


def _collapse(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def field_states(tei_root: etree._Element, fields: Sequence[MetadataField], pdf_values: Optional[dict[str, FieldValue]] = None) -> list[FieldState]:
    """The fields of a document for the header editor."""
    header = get_header(tei_root)
    states: list[FieldState] = []
    for f in fields:
        value = normalize_value(f.tei.read(tei_root))
        structured = f.tei.is_structured(tei_root)
        located = f.tei.locate(tei_root) if hasattr(f.tei, "locate") else []
        sources = [p for p in (element_path(e, header) for e in located) if p is not None] if header is not None else []
        display = " · ".join(_collapse("".join(str(t) for t in e.itertext())) for e in located) if structured else ""
        pdf_value = normalize_value((pdf_values or {}).get(f.id))
        states.append(FieldState(f, value, structured, display, sources, pdf_value if pdf_value != value else None))
    return states
