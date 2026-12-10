"""
Reading and writing the registered metadata fields of a TEI document, and merging metadata read from
a PDF into it.
"""

from dataclasses import dataclass, field
from typing import Literal, Optional, Sequence

from lxml import etree

from .fields import FieldValue, MetadataField

MetadataSyncMode = Literal["fill-missing", "prefer-pdf"]
"""How metadata from the PDF is merged into an extracted TEI document: ``fill-missing`` writes only
fields the TEI has no value for, ``prefer-pdf`` overwrites the TEI's values"""


@dataclass
class WriteResult:
    """Outcome of :func:`write_tei`."""

    changed: list[str] = field(default_factory=list)
    """Ids of the fields that were written"""
    skipped: list[str] = field(default_factory=list)
    """Ids of changed fields that were not written because their element holds markup"""


def normalize_value(value: Optional[FieldValue]) -> Optional[FieldValue]:
    """Empty values as None, strings stripped, names without empty parts, for comparison."""
    if value is None:
        return None
    if isinstance(value, str):
        return value.strip() or None
    items: list = []
    for item in value:
        if isinstance(item, dict):
            name = {k: v.strip() for k, v in item.items() if isinstance(v, str) and v.strip()}
            if name:
                items.append(name)
        elif isinstance(item, str) and item.strip():
            items.append(item.strip())
    return items or None


def read_tei(tei_root: etree._Element, fields: Sequence[MetadataField]) -> dict[str, FieldValue]:
    """The values of ``fields`` in a TEI document, by field id (fields without a value left out)."""
    values: dict[str, FieldValue] = {}
    for f in fields:
        value = normalize_value(f.tei.read(tei_root))
        if value is not None:
            values[f.id] = value
    return values


def write_tei(tei_root: etree._Element, values: dict[str, Optional[FieldValue]], fields: Sequence[MetadataField], force_structured: bool = False) -> WriteResult:
    """
    Write field values into a TEI document; only fields named in ``values`` whose value differs
    from the document's are written, so untouched parts of the header keep their markup.

    Args:
        tei_root: The TEI document, changed in place
        values: New values by field id; None or an empty value removes the field
        fields: The registered fields of the document's variant; ids not among them are ignored
        force_structured: Also write fields whose element contains markup (it is lost)
    """
    result = WriteResult()
    for f in fields:
        if f.id not in values:
            continue
        new = normalize_value(values[f.id])
        if new == normalize_value(f.tei.read(tei_root)):
            continue
        if not force_structured and f.tei.is_structured(tei_root):
            result.skipped.append(f.id)
            continue
        f.tei.write(tei_root, new)
        result.changed.append(f.id)
    return result


def merge_pdf_metadata(tei_root: etree._Element, pdf_values: dict[str, FieldValue], fields: Sequence[MetadataField], mode: MetadataSyncMode) -> WriteResult:
    """
    Merge values read from a PDF's XMP (:func:`~fastapi_app.lib.metadata.xmp.read_xmp`) into a TEI
    document according to ``mode``. Fields whose element holds markup are never overwritten.
    """
    current = read_tei(tei_root, fields)
    updates: dict[str, Optional[FieldValue]] = {}
    for field_id, value in pdf_values.items():
        if normalize_value(value) is None:
            continue
        if mode == "fill-missing" and field_id in current:
            continue
        updates[field_id] = value
    return write_tei(tei_root, updates, fields)


def to_doc_metadata(values: dict[str, FieldValue], fields: Sequence[MetadataField]) -> dict[str, FieldValue]:
    """The values of the fields that have a ``role``, keyed by role (the document's ``doc_metadata``)."""
    doc_metadata: dict[str, FieldValue] = {}
    for f in fields:
        if f.role and f.id in values:
            doc_metadata[f.role] = values[f.id]
    return doc_metadata
