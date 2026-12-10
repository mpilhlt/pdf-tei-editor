"""
Metadata fields in XMP packets and PDFs.

:func:`build_xmp` writes the values of fields that have an :class:`XmpProperty` into an XMP packet,
:func:`read_xmp` reads them back. :func:`read_pdf_xmp` and :func:`embed_xmp` get and set the packet of
a PDF file. Names (fields of kind ``names``) are stored as ``Family, Given``.
"""

from pathlib import Path
from typing import Optional, Sequence

import pikepdf
from lxml import etree

from .fields import FieldValue, MetadataField, PersonName, XmpProperty

RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#"
X = "adobe:ns:meta/"
XML_LANG = "{http://www.w3.org/XML/1998/namespace}lang"

_PACKET_BEGIN = '<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>\n'
_PACKET_END = '\n<?xpacket end="w"?>'


def format_name(name: PersonName) -> str:
    """``Family, Given`` (or the one part that is present)."""
    family = (name.get("family") or "").strip()
    given = (name.get("given") or "").strip()
    return f"{family}, {given}" if family and given else (family or given)


def parse_name(text: str) -> PersonName:
    """Parse ``Family, Given``; without a comma, the last word is the family name."""
    text = text.strip()
    if "," in text:
        family, given = (part.strip() for part in text.split(",", 1))
    else:
        parts = text.rsplit(" ", 1)
        family, given = (parts[1], parts[0]) if len(parts) == 2 else (text, "")
    name: PersonName = {}
    if given:
        name["given"] = given
    if family:
        name["family"] = family
    return name


def _items(field: MetadataField, value: FieldValue) -> list[str]:
    """The value as a list of strings."""
    if isinstance(value, str):
        return [value.strip()] if value.strip() else []
    items: list[str] = []
    for item in value:
        text = format_name(item) if isinstance(item, dict) else str(item).strip()
        if text:
            items.append(text)
    return items


def _matches_namespace(prop: XmpProperty, namespace: Optional[str]) -> bool:
    if namespace is None:
        return False
    if namespace == prop.namespace:
        return True
    if prop.namespace_prefix_match:
        # e.g. http://prismstandard.org/namespaces/basic/3.0/ also matches .../basic/2.1/
        stem = prop.namespace.rstrip("/").rsplit("/", 1)[0] + "/"
        return namespace.startswith(stem)
    return False


def _is_property(elem_or_qname: str, prop: XmpProperty) -> bool:
    qname = etree.QName(elem_or_qname)
    return qname.localname == prop.name and _matches_namespace(prop, qname.namespace)


def _parse_packet(packet: str | bytes) -> Optional[etree._Element]:
    """The rdf:RDF element of a packet, or None if it cannot be parsed."""
    data = packet.encode("utf-8") if isinstance(packet, str) else packet
    parser = etree.XMLParser(resolve_entities=False, no_network=True, remove_blank_text=True)
    try:
        root = etree.fromstring(data.strip(b"\x00 \t\r\n"), parser)
    except etree.XMLSyntaxError:
        return None
    if etree.QName(root).localname == "RDF" and etree.QName(root).namespace == RDF:
        return root
    return root.find(f".//{{{RDF}}}RDF")


def _property_values(elem: etree._Element) -> list[str]:
    """The values of a property element: its text, or the items of its Seq/Bag/Alt."""
    container = next((c for c in elem if isinstance(c.tag, str) and etree.QName(c).namespace == RDF and etree.QName(c).localname in ("Seq", "Bag", "Alt")), None)
    if container is None:
        text = (elem.text or "").strip() or (elem.get(f"{{{RDF}}}resource") or "").strip()
        return [text] if text else []
    items = [li for li in container if isinstance(li.tag, str) and etree.QName(li).localname == "li"]
    if etree.QName(container).localname == "Alt":
        # x-default first
        items.sort(key=lambda li: 0 if li.get(XML_LANG) == "x-default" else 1)
    return [t for t in ((li.text or "").strip() for li in items) if t]


def read_xmp(packet: str | bytes, fields: Sequence[MetadataField]) -> dict[str, FieldValue]:
    """
    Read the values of ``fields`` from an XMP packet.

    Both the element form and the attribute form of simple properties are read, in every
    ``rdf:Description``. LangAlt yields the ``x-default`` text (or the first one); list types yield
    all items for repeatable fields and names, else the first item.

    Returns:
        Values by field id; fields without an XMP property or without a value are left out
    """
    rdf = _parse_packet(packet)
    if rdf is None:
        return {}
    descriptions = rdf.findall(f"{{{RDF}}}Description")
    result: dict[str, FieldValue] = {}
    for field in fields:
        prop = field.xmp
        if prop is None:
            continue
        values: list[str] = []
        for desc in descriptions:
            for key, val in desc.attrib.items():
                if isinstance(key, str) and isinstance(val, str) and _is_property(key, prop) and val.strip():
                    values.append(val.strip())
            for child in desc:
                if isinstance(child.tag, str) and _is_property(child.tag, prop):
                    values.extend(_property_values(child))
            if values:
                break
        if not values:
            continue
        if field.kind == "names":
            result[field.id] = [parse_name(v) for v in values]
        elif field.repeatable:
            result[field.id] = values
        else:
            result[field.id] = values[0]
    return result


def build_xmp(values: dict[str, FieldValue], fields: Sequence[MetadataField], base_packet: Optional[str | bytes] = None) -> str:
    """
    Build an XMP packet with the values of ``fields`` (by field id).

    Args:
        values: Field values by id; fields without a value or XMP property are skipped
        fields: The fields to write
        base_packet: An existing packet whose other properties are kept; the properties of
            ``fields`` are removed from it and written anew

    Returns:
        The packet, including the ``<?xpacket?>`` processing instructions
    """
    props = [f.xmp for f in fields if f.xmp is not None]
    rdf = _parse_packet(base_packet) if base_packet else None
    if rdf is not None:
        xmpmeta = rdf.getparent()
        if xmpmeta is None or etree.QName(xmpmeta).localname != "xmpmeta":
            xmpmeta = etree.Element(f"{{{X}}}xmpmeta", nsmap={"x": X})
            xmpmeta.append(rdf)
        for desc in rdf.findall(f"{{{RDF}}}Description"):
            for key in list(desc.attrib):
                if isinstance(key, str) and any(_is_property(key, p) for p in props):
                    del desc.attrib[key]
            for child in list(desc):
                if isinstance(child.tag, str) and any(_is_property(child.tag, p) for p in props):
                    desc.remove(child)
            if not len(desc) and set(desc.attrib) <= {f"{{{RDF}}}about"}:
                rdf.remove(desc)
    else:
        xmpmeta = etree.Element(f"{{{X}}}xmpmeta", nsmap={"x": X})
        rdf = etree.SubElement(xmpmeta, f"{{{RDF}}}RDF", nsmap={"rdf": RDF})

    nsmap: dict[str, str] = {}
    entries: list[tuple[XmpProperty, list[str]]] = []
    for field in fields:
        prop = field.xmp
        value = values.get(field.id)
        if prop is None or value is None:
            continue
        items = _items(field, value)
        if not items:
            continue
        if nsmap.get(prop.prefix, prop.namespace) != prop.namespace:
            raise ValueError(f"XMP prefix {prop.prefix!r} is used for two namespaces")
        nsmap[prop.prefix] = prop.namespace
        entries.append((prop, items))

    if entries:
        desc = etree.SubElement(rdf, f"{{{RDF}}}Description", nsmap=nsmap)
        desc.set(f"{{{RDF}}}about", "")
        for prop, items in entries:
            elem = etree.SubElement(desc, f"{{{prop.namespace}}}{prop.name}")
            if prop.value_type == "Text":
                elem.text = items[0] if len(items) == 1 else "; ".join(items)
                continue
            container_name = {"Seq": "Seq", "Bag": "Bag", "LangAlt": "Alt"}[prop.value_type]
            container = etree.SubElement(elem, f"{{{RDF}}}{container_name}")
            for index, item in enumerate(items if prop.value_type != "LangAlt" else items[:1]):
                li = etree.SubElement(container, f"{{{RDF}}}li")
                if prop.value_type == "LangAlt":
                    li.set(XML_LANG, "x-default")
                li.text = item

    body = etree.tostring(xmpmeta, encoding="unicode", pretty_print=True)
    return _PACKET_BEGIN + body.rstrip("\n") + _PACKET_END


def read_pdf_xmp(pdf_path: str | Path) -> Optional[str]:
    """The XMP packet of a PDF file, or None if it has none."""
    with pikepdf.open(pdf_path) as pdf:
        metadata = pdf.Root.get("/Metadata")
        if metadata is None or not isinstance(metadata, pikepdf.Stream):
            return None
        return metadata.read_bytes().decode("utf-8", errors="replace")


def embed_xmp(pdf_in: str | Path, pdf_out: str | Path, packet: str) -> None:
    """
    Write a copy of ``pdf_in`` to ``pdf_out`` with ``packet`` as its XMP metadata (replacing any
    packet it had; merge with :func:`build_xmp`'s ``base_packet`` to keep other properties).
    ``pdf_out`` may not be ``pdf_in``.
    """
    if Path(pdf_in).resolve() == Path(pdf_out).resolve():
        raise ValueError("embed_xmp() cannot overwrite its input file")
    with pikepdf.open(pdf_in) as pdf:
        stream = pdf.make_stream(packet.encode("utf-8"))
        stream["/Type"] = pikepdf.Name("/Metadata")
        stream["/Subtype"] = pikepdf.Name("/XML")
        pdf.Root["/Metadata"] = stream
        pdf.save(pdf_out)
