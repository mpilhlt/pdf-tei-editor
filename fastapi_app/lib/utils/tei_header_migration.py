"""
Conversion of TEI headers in older layouts to the current one.

The current layout keeps the bibliographic description of the source only in
``fileDesc/sourceDesc/biblStruct``. ``titleStmt`` holds the title of the document and the persons
responsible for it, ``publicationStmt`` the licence. The document identifier is
``fileDesc/@xml:id``, the label of a version the ``note[@type="label"]`` of a ``revisionDesc/change``.

Older layouts carried the same bibliographic data also in ``titleStmt/author``,
``publicationStmt`` (``publisher``, ``date``, ``idno``, ``ptr``) and ``sourceDesc/bibl``, and the
document identifier and version label in ``editionStmt/edition`` (``idno[@type="fileref"]``,
``title``). :func:`migrate_tei_header` moves these values to their current places (where those
are still empty) and removes the old elements.
"""

import datetime
from typing import Optional

from lxml import etree

from fastapi_app.lib.metadata.fields import CHILD_ORDER, PathStep, ensure_path, insert_child
from fastapi_app.lib.utils.doi_utils import encode_for_xml_id, normalize_legacy_encoding

TEI_NS = "http://www.tei-c.org/ns/1.0"
XML_ID = "{http://www.w3.org/XML/1998/namespace}id"
NS = {"tei": TEI_NS}

MIGRATION_DESC = "Converted the TEI header to the current layout"
"""Description of the ``revisionDesc/change`` that records the conversion"""


def _t(name: str) -> str:
    return f"{{{TEI_NS}}}{name}"


def _text(elem: Optional[etree._Element]) -> str:  # type: ignore[name-defined]
    return "".join(str(t) for t in elem.itertext()).strip() if elem is not None else ""


def _remove(elem: etree._Element) -> None:  # type: ignore[name-defined]
    """Remove an element (the header is re-indented when the document is serialized)."""
    parent = elem.getparent()
    if parent is not None:
        parent.remove(elem)


def _move(elem: etree._Element, parent: etree._Element) -> None:  # type: ignore[name-defined]
    """Move ``elem`` into ``parent`` at its place in schema order."""
    _remove(elem)
    elem.tail = None
    insert_child(parent, elem, CHILD_ORDER)


def _person_key(wrapper: etree._Element) -> str:  # type: ignore[name-defined]
    return " ".join(_text(wrapper).split()).casefold()


def _migrate_edition_stmt(file_desc: etree._Element, header: etree._Element, doc_id: Optional[str]) -> list[str]:  # type: ignore[name-defined]
    """Move the document identifier and version label out of ``editionStmt`` and remove it."""
    done: list[str] = []
    edition_stmt = file_desc.find("tei:editionStmt", NS)
    fileref: Optional[str] = None
    if edition_stmt is not None:
        idno = edition_stmt.find(".//tei:idno[@type='fileref']", NS)
        if idno is not None and idno.text and idno.text.strip():
            fileref = normalize_legacy_encoding(idno.text.strip())
    if not file_desc.get(XML_ID):
        source = fileref or (normalize_legacy_encoding(doc_id) if doc_id else None)
        if source:
            file_desc.set(XML_ID, encode_for_xml_id(source))
            done.append("document identifier set as fileDesc/@xml:id")
    if edition_stmt is None:
        return done
    title = edition_stmt.find(".//tei:edition/tei:title", NS)
    label = _text(title)
    changes = header.findall("tei:revisionDesc/tei:change", NS)
    if label and changes and not header.findall("tei:revisionDesc/tei:change/tei:note[@type='label']", NS):
        note = etree.Element(_t("note"), type="label")
        note.text = label
        changes[0].insert(0, note)
        done.append("version label moved to revisionDesc")
    _remove(edition_stmt)
    done.append("editionStmt removed")
    return done


def _source_bibl_struct(source_desc: etree._Element) -> Optional[etree._Element]:  # type: ignore[name-defined]
    """The ``biblStruct`` that describes the source: the first one without ``@type``, else the first one."""
    structs = source_desc.findall("tei:biblStruct", NS)
    untyped = [s for s in structs if s.get("type") is None]
    return (untyped or structs or [None])[0]


def _migrate_bibliographic_data(file_desc: etree._Element) -> list[str]:  # type: ignore[name-defined]
    """Move bibliographic data out of ``titleStmt`` and ``publicationStmt`` into ``sourceDesc/biblStruct``."""
    done: list[str] = []
    title_stmt = file_desc.find("tei:titleStmt", NS)
    pub_stmt = file_desc.find("tei:publicationStmt", NS)
    authors = title_stmt.findall("tei:author", NS) if title_stmt is not None else []
    pub_parts = [
        e for e in (pub_stmt if pub_stmt is not None else [])
        if isinstance(e.tag, str) and etree.QName(e).localname in ("publisher", "date", "idno", "ptr")
    ]
    source_desc = file_desc.find("tei:sourceDesc", NS)
    bibl_struct = _source_bibl_struct(source_desc) if source_desc is not None else None
    created = bibl_struct is None

    if bibl_struct is None:
        if not authors and not any(_text(e) or e.get("target") for e in pub_parts):
            return done
        source_desc = source_desc if source_desc is not None else ensure_path(file_desc, (PathStep("sourceDesc"),), CHILD_ORDER)
        bibl_struct = etree.Element(_t("biblStruct"))
        insert_child(source_desc, bibl_struct, CHILD_ORDER)
        title = title_stmt.find("tei:title[@level='a']", NS) if title_stmt is not None else None
        if title is not None and _text(title):
            analytic = ensure_path(bibl_struct, (PathStep("analytic"),), CHILD_ORDER)
            insert_child(analytic, etree.fromstring(etree.tostring(title, with_tail=False)), CHILD_ORDER)
        done.append("sourceDesc/biblStruct created")

    # Authors: titleStmt/author held the authors of the source
    if authors:
        existing = {_person_key(a) for a in bibl_struct.findall("tei:analytic/tei:author", NS)}
        moved = 0
        for author in authors:
            if not existing:
                analytic = ensure_path(bibl_struct, (PathStep("analytic"),), CHILD_ORDER)
                _move(author, analytic)
                moved += 1
            elif _person_key(author) in existing:
                _remove(author)
        if existing:
            done.append("titleStmt/author duplicating the source authors removed")
        elif moved:
            done.append("titleStmt/author moved to biblStruct/analytic")

    # publicationStmt: values go to the biblStruct unless it has them already
    for elem in pub_parts:
        name = etree.QName(elem).localname
        if not (_text(elem) or elem.get("target")):
            _remove(elem)
            continue
        if name == "publisher":
            if bibl_struct.find("tei:monogr/tei:imprint/tei:publisher", NS) is None:
                _move(elem, ensure_path(bibl_struct, (PathStep("monogr"), PathStep("imprint")), CHILD_ORDER))
            else:
                _remove(elem)
        elif name == "date":
            if bibl_struct.find("tei:monogr/tei:imprint/tei:date", NS) is None:
                if elem.get("type") == "publication":
                    del elem.attrib["type"]
                if not elem.get("when") and _text(elem):
                    elem.set("when", _text(elem))
                _move(elem, ensure_path(bibl_struct, (PathStep("monogr"), PathStep("imprint")), CHILD_ORDER))
            else:
                _remove(elem)
        elif name == "idno":
            id_type = elem.get("type")
            same = [i for i in bibl_struct.iter(_t("idno")) if i.get("type") == id_type]
            if same:
                _remove(elem)
            else:
                _move(elem, bibl_struct)
        elif name == "ptr":
            if bibl_struct.find(".//tei:ptr", NS) is None:
                _move(elem, bibl_struct)
            else:
                _remove(elem)
    if pub_parts:
        done.append("bibliographic data moved from publicationStmt to sourceDesc/biblStruct")

    # sourceDesc/bibl: in the older layout, a plain-text citation of the data in a biblStruct that
    # existed before. It is kept next to a biblStruct created here, since it may hold data the
    # biblStruct lacks (journal, volume, pages), and in headers that are not in the older layout.
    if source_desc is not None and not created and (authors or pub_parts):
        bibls = source_desc.findall("tei:bibl", NS)
        for bibl in bibls:
            _remove(bibl)
        if bibls:
            done.append("sourceDesc/bibl removed")
    return done


def migrate_tei_header(root: etree._Element, doc_id: Optional[str] = None, record: bool = True) -> list[str]:  # type: ignore[name-defined]
    """
    Convert the header of a TEI document in an older layout to the current one, in place.

    - ``editionStmt/edition/idno[@type="fileref"]`` (or ``doc_id``) becomes ``fileDesc/@xml:id``
      if that is missing; ``editionStmt/edition/title`` becomes the ``note[@type="label"]`` of the
      first ``revisionDesc/change`` if no change has a label; ``editionStmt`` is removed.
    - ``titleStmt/author`` moves to ``sourceDesc/biblStruct/analytic/author`` if the biblStruct has
      no authors, else it is removed where it repeats one of them (other persons stay).
    - ``publicationStmt/publisher``, ``date``, ``idno`` and ``ptr`` move to the biblStruct where it
      lacks them, else they are removed.
    - ``sourceDesc/bibl`` is removed if the header has bibliographic data in ``titleStmt`` or
      ``publicationStmt`` and a biblStruct; it is kept if the biblStruct is created by the
      conversion (the bibl may hold data that it lacks, such as the journal).

    A ``sourceDesc/biblStruct`` is created when there is bibliographic data to move into it.
    Headers whose ``sourceDesc`` has an ``msDesc`` (archival documents) keep ``titleStmt`` and
    ``publicationStmt`` as they are.

    Args:
        root: TEI root element (namespaced)
        doc_id: Document identifier to set as ``fileDesc/@xml:id`` if the document has none
        record: Record the conversion as a ``revisionDesc/change`` (keeping the document's status)

    Returns:
        Descriptions of what was changed (empty if the header already has the current layout)
    """
    header = root.find("tei:teiHeader", NS)
    if header is None:
        return []
    file_desc = header.find("tei:fileDesc", NS)
    if file_desc is None:
        return []
    done = _migrate_edition_stmt(file_desc, header, doc_id)
    # A source described by an msDesc (archival documents) is not a publication: there,
    # titleStmt/author and publicationStmt describe the document itself
    if file_desc.find("tei:sourceDesc/tei:msDesc", NS) is None:
        done += _migrate_bibliographic_data(file_desc)
    if done and record:
        _record_change(header, done)
    return done


def _record_change(header: etree._Element, done: list[str]) -> None:  # type: ignore[name-defined]
    """Append a ``revisionDesc/change`` that describes the conversion, with the document's last status."""
    from fastapi_app.lib.utils.tei_utils import get_last_status

    revision_desc = header.find("tei:revisionDesc", NS)
    if revision_desc is None:
        revision_desc = etree.SubElement(header, _t("revisionDesc"))
    root = header.getparent()
    status = (get_last_status(root) if root is not None else None) or "draft"
    change = etree.SubElement(revision_desc, _t("change"))
    change.set("when", datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"))
    change.set("status", status)
    desc = etree.SubElement(change, _t("desc"))
    desc.text = f"{MIGRATION_DESC}: {'; '.join(done)}."


def migrate_tei_content(content: bytes, doc_id: Optional[str] = None) -> Optional[bytes]:
    """
    Convert a serialized TEI document with a header in an older layout (see :func:`migrate_tei_header`).

    The conversion is recorded in ``revisionDesc``; the header is re-indented, the rest of the
    document and its processing instructions are kept.

    Args:
        content: The TEI document
        doc_id: Document identifier to set as ``fileDesc/@xml:id`` if the document has none

    Returns:
        The converted document, or None if its header already has the current layout

    Raises:
        lxml.etree.XMLSyntaxError: If the document is not well-formed
    """
    from fastapi_app.lib.utils.tei_utils import extract_processing_instructions, serialize_tei_with_formatted_header
    from fastapi_app.lib.utils.xml_utils import parse_untrusted_xml

    root = parse_untrusted_xml(content)
    if not migrate_tei_header(root, doc_id):
        return None
    text = content.decode("utf-8", errors="replace")
    return serialize_tei_with_formatted_header(root, extract_processing_instructions(text)).encode("utf-8")
