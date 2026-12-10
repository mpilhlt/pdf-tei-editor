"""
Metadata of a PDF built from images: the values of the metadata fields of its variant (see
docs/code-assistant/document-metadata.md) are written into its XMP packet, next to the document ID
and the page labels that the builder writes, and title, authors and subject into its Info dictionary.
"""

from __future__ import annotations

import io
from collections.abc import Sequence

import pikepdf

from fastapi_app.lib.metadata import FieldValue, MetadataField, build_xmp, get_metadata_fields
from fastapi_app.lib.metadata.xmp import format_name


class MetadataError(ValueError):
    """Values that do not fit the fields of the variant."""


def check_values(values: dict[str, FieldValue], variant: str | None) -> list[MetadataField]:
    """
    The fields of the variant, after checking that every value belongs to one of them and has the
    right shape (text, list of texts, list of names for fields of kind `names`).

    Raises:
        MetadataError: for an unknown field id or a value of the wrong shape
    """
    fields = get_metadata_fields(variant)
    by_id = {field.id: field for field in fields}
    unknown = sorted(set(values) - set(by_id))
    if unknown:
        raise MetadataError(f"Unknown metadata fields for variant '{variant or 'default'}': {', '.join(unknown)}")
    for field_id, value in values.items():
        field = by_id[field_id]
        if isinstance(value, str):
            continue
        if not isinstance(value, list):
            raise MetadataError(f"{field_id}: expected a text or a list")
        if field.kind == "names":
            if not all(isinstance(item, dict) and set(item) <= {"given", "family"} and all(isinstance(v, str) for v in item.values()) for item in value):
                raise MetadataError(f"{field_id}: expected a list of names {{given, family}}")
        elif not all(isinstance(item, str) for item in value):
            raise MetadataError(f"{field_id}: expected a list of texts")
    return fields


def _text(value: FieldValue) -> str:
    if isinstance(value, str):
        return value.strip()
    return "; ".join(format_name(item) if isinstance(item, dict) else item.strip() for item in value if item)


_INFO_ROLES = {"title": pikepdf.Name.Title, "authors": pikepdf.Name.Author, "subject": pikepdf.Name.Subject}
"""Fields with these roles are also written into the Info dictionary."""


def apply_metadata(pdf_data: bytes, values: dict[str, FieldValue], fields: Sequence[MetadataField]) -> bytes:
    """
    The PDF with the values written into its XMP packet (other properties of the packet are kept)
    and, for fields with the role title, authors or subject, into its Info dictionary.
    """
    if not values:
        return pdf_data
    with pikepdf.open(io.BytesIO(pdf_data)) as pdf:
        current = pdf.Root.get("/Metadata")
        base = current.read_bytes().decode("utf-8") if isinstance(current, pikepdf.Stream) else None
        packet = build_xmp(values, fields, base_packet=base)
        stream = pdf.make_stream(packet.encode("utf-8"))
        stream.Type = pikepdf.Name.Metadata
        stream.Subtype = pikepdf.Name.XML
        pdf.Root.Metadata = stream
        for field in fields:
            key = _INFO_ROLES.get(field.role or "")
            if key is not None and field.id in values and _text(values[field.id]):
                pdf.docinfo[key] = _text(values[field.id])
        out = io.BytesIO()
        pdf.save(out, deterministic_id=True)
        return out.getvalue()
