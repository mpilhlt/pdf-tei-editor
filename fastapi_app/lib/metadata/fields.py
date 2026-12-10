"""
Metadata field definitions: what a document's metadata consists of, how each field is read from and
written to the TEI header, and which XMP property holds it in a PDF.

Fields are registered per variant in :mod:`fastapi_app.lib.metadata.registry`; the core contributes
a base set (:mod:`fastapi_app.lib.metadata.core_fields`), plugins add fields or override them by id.
"""

import re
from dataclasses import dataclass, field
from typing import Literal, Optional, Protocol, Union

from lxml import etree

TEI_NS = "http://www.tei-c.org/ns/1.0"
NS = {"tei": TEI_NS}

PersonName = dict[str, str]
"""A person's name: ``{"family": ..., "given": ...}``, either key may be missing."""

FieldValue = Union[str, list[str], list[PersonName]]
"""The value of a field: text, a list of texts (repeatable fields) or a list of names (kind ``names``)."""

FieldKind = Literal["text", "textarea", "date", "names", "choice", "languages", "keywords", "identifier", "url"]

XmpValueType = Literal["Text", "Seq", "Bag", "LangAlt"]


@dataclass(frozen=True)
class XmpProperty:
    """An XMP property that holds a field in a PDF."""

    namespace: str
    """Namespace URI, e.g. ``http://purl.org/dc/elements/1.1/``"""
    prefix: str
    """Preferred prefix when writing, e.g. ``dc``"""
    name: str
    """Local name, e.g. ``title``"""
    value_type: XmpValueType = "Text"
    """``Text`` (simple value), ``Seq``/``Bag`` (ordered/unordered list), ``LangAlt`` (language alternatives)"""
    namespace_prefix_match: bool = False
    """When reading, also accept namespaces that start with ``namespace`` (versioned vocabularies such as PRISM)"""

    @property
    def qname(self) -> str:
        """Prefixed name, e.g. ``dc:title``."""
        return f"{self.prefix}:{self.name}"


class TeiMapping(Protocol):
    """How a field is read from and written to a TEI document."""

    def read(self, tei_root: etree._Element) -> Optional[FieldValue]:
        """Return the field's value, or None if the document has none."""
        ...

    def write(self, tei_root: etree._Element, value: Optional[FieldValue]) -> None:
        """Set the field's value; None or an empty value removes it."""
        ...

    def is_structured(self, tei_root: etree._Element) -> bool:
        """Whether the element holding the value contains markup this mapping cannot write without loss."""
        ...

    def locate(self, tei_root: etree._Element) -> list[etree._Element]:
        """The elements the value is read from (empty if the document has none)."""
        ...


@dataclass(frozen=True)
class MetadataField:
    """A metadata field of a document."""

    id: str
    """Stable id, namespaced by the contributor (``core.title``, ``archival.shelfmark``)"""
    label: str
    tei: TeiMapping
    kind: FieldKind = "text"
    help: str = ""
    section: str = ""
    order: int = 0
    required: bool = False
    repeatable: bool = False
    xmp: Optional[XmpProperty] = None
    role: Optional[str] = None
    """Key of the field in the document's ``doc_metadata`` (``title``, ``authors``, ``date``, ``doi``, ...), if any"""
    choices: tuple[str, ...] = field(default_factory=tuple)


# --- Paths ---------------------------------------------------------------------------------------

_STEP_RE = re.compile(r"^([A-Za-z_][\w.-]*)((?:\[@[\w:.-]+=(?:\"[^\"]*\"|'[^']*')\])*)$")
_PRED_RE = re.compile(r"\[@([\w:.-]+)=(?:\"([^\"]*)\"|'([^']*)')\]")


@dataclass(frozen=True)
class PathStep:
    """One step of a write path: an element name and the attribute values it must carry."""

    name: str
    attrs: tuple[tuple[str, str], ...] = ()


def parse_write_path(path: str) -> tuple[PathStep, ...]:
    """
    Parse a write path such as ``fileDesc/publicationStmt/idno[@type="DOI"]`` (relative to teiHeader).

    Raises:
        ValueError: If a step is not ``name`` or ``name[@attr="value"]...``
    """
    steps: list[PathStep] = []
    for raw in path.strip("/").split("/"):
        match = _STEP_RE.match(raw)
        if not match:
            raise ValueError(f"Unsupported step {raw!r} in write path {path!r}")
        attrs = tuple((m.group(1), m.group(2) if m.group(2) is not None else m.group(3)) for m in _PRED_RE.finditer(match.group(2)))
        steps.append(PathStep(match.group(1), attrs))
    return tuple(steps)


CHILD_ORDER: dict[str, tuple[str, ...]] = {
    "teiHeader": ("fileDesc", "encodingDesc", "profileDesc", "xenoData", "revisionDesc"),
    "fileDesc": ("titleStmt", "editionStmt", "extent", "publicationStmt", "seriesStmt", "notesStmt", "sourceDesc"),
    "titleStmt": ("title", "author", "editor", "sponsor", "funder", "principal", "meeting", "respStmt"),
    "publicationStmt": ("publisher", "distributor", "authority", "pubPlace", "address", "idno", "availability", "date", "ptr"),
    "biblStruct": ("analytic", "monogr", "series", "note", "idno", "ptr", "relatedItem", "citedRange"),
    "analytic": ("author", "editor", "respStmt", "title", "date", "idno", "textLang", "ptr"),
    "monogr": ("author", "editor", "respStmt", "title", "idno", "textLang", "edition", "meeting", "imprint", "biblScope"),
    "imprint": ("pubPlace", "publisher", "distributor", "date", "biblScope"),
    "profileDesc": ("abstract", "creation", "langUsage", "textClass", "correspDesc", "particDesc", "settingDesc"),
}
"""Order of the children of header elements, used when an element has to be created."""


def _local(tag: object) -> str:
    return etree.QName(tag).localname if isinstance(tag, str) else ""


def _matches(elem: etree._Element, step: PathStep) -> bool:
    return _local(elem.tag) == step.name and all(elem.get(k) == v for k, v in step.attrs)


def _insert_child(parent: etree._Element, child: etree._Element) -> None:
    """Insert ``child`` into ``parent`` after the siblings that come before it in :data:`CHILD_ORDER`."""
    order = CHILD_ORDER.get(_local(parent.tag))
    name = _local(child.tag)
    if order and name in order:
        rank = order.index(name)
        index = 0
        for i, sibling in enumerate(parent):
            sib_name = _local(sibling.tag)
            if sib_name in order and order.index(sib_name) <= rank:
                index = i + 1
        parent.insert(index, child)
        return
    parent.append(child)


def _qualify(name: str) -> str:
    if name.startswith("xml:"):
        return "{http://www.w3.org/XML/1998/namespace}" + name[4:]
    return name


def get_header(tei_root: etree._Element, create: bool = False) -> Optional[etree._Element]:
    """The teiHeader of a TEI document (created as first child if ``create`` and missing)."""
    header = tei_root.find("tei:teiHeader", NS)
    if header is None and _local(tei_root.tag) == "teiHeader":
        return tei_root
    if header is None and create:
        header = etree.Element(f"{{{TEI_NS}}}teiHeader")
        tei_root.insert(0, header)
    return header


def ensure_path(anchor: etree._Element, steps: tuple[PathStep, ...]) -> etree._Element:
    """Return the element at ``steps`` below ``anchor``, creating missing elements in schema order."""
    current = anchor
    for step in steps:
        found = next((c for c in current if isinstance(c.tag, str) and _matches(c, step)), None)
        if found is None:
            found = etree.Element(f"{{{TEI_NS}}}{step.name}")
            for key, value in step.attrs:
                found.set(_qualify(key), value)
            _insert_child(current, found)
        current = found
    return current


def find_path(anchor: etree._Element, steps: tuple[PathStep, ...]) -> list[etree._Element]:
    """All elements at ``steps`` below ``anchor`` (every step may match several elements)."""
    level = [anchor]
    for step in steps:
        level = [c for parent in level for c in parent if isinstance(c.tag, str) and _matches(c, step)]
    return level


def prune_empty(elem: Optional[etree._Element], stop: etree._Element) -> None:
    """Remove ``elem`` and its ancestors below ``stop`` while they have no children, text or attributes."""
    while elem is not None and elem is not stop:
        if len(elem) or (elem.text and elem.text.strip()) or elem.attrib:
            return
        parent = elem.getparent()
        if parent is None:
            return
        parent.remove(elem)
        elem = parent


def _has_child_elements(elem: etree._Element) -> bool:
    return any(isinstance(c.tag, str) for c in elem)


# --- Mappings ------------------------------------------------------------------------------------


@dataclass(frozen=True)
class XPathMapping:
    """
    A field held as text (or an attribute value) of one element per value.

    ``read_paths`` are ElementPath expressions relative to the TEI root, tried in order (with the
    ``tei`` prefix, e.g. ``.//tei:titleStmt/tei:title``). ``write_path`` is the path relative to
    teiHeader where the value is written, in the step syntax of :func:`parse_write_path`; elements
    are created in schema order when missing.
    """

    read_paths: tuple[str, ...]
    write_path: str
    attribute: Optional[str] = None
    """Attribute that holds the value; without it, the element's text"""
    repeatable: bool = False
    fallback_on_empty: bool = True
    """Try the next read path also when an element exists but has no value (else only when it is missing)"""

    def _value_of(self, elem: etree._Element) -> str:
        raw = elem.get(_qualify(self.attribute)) if self.attribute else elem.text
        return (raw or "").strip()

    def read(self, tei_root: etree._Element) -> Optional[FieldValue]:
        """See :class:`TeiMapping`."""
        for path in self.read_paths:
            if self.repeatable:
                values = [v for v in (self._value_of(e) for e in tei_root.findall(path, NS)) if v]
                if values:
                    return values
                continue
            elem = tei_root.find(path, NS)
            if elem is None:
                continue
            value = self._value_of(elem)
            if value:
                return value
            if not self.fallback_on_empty:
                return None
        return None

    def locate(self, tei_root: etree._Element) -> list[etree._Element]:
        """See :class:`TeiMapping`: the elements of the first read path that yields the value."""
        for path in self.read_paths:
            if self.repeatable:
                elems = [e for e in tei_root.findall(path, NS) if self._value_of(e)]
                if elems:
                    return elems
                continue
            elem = tei_root.find(path, NS)
            if elem is None:
                continue
            if self._value_of(elem) or not self.fallback_on_empty:
                return [elem]
        return []

    def _targets(self, tei_root: etree._Element) -> tuple[Optional[etree._Element], tuple[PathStep, ...], list[etree._Element]]:
        """
        The elements a write updates: those at the write path, else the ones the value was read
        from (a value found at a fallback location is changed where it is).
        """
        header = get_header(tei_root)
        steps = parse_write_path(self.write_path)
        if header is None:
            return header, steps, []
        return header, steps, (find_path(header, steps) or self.locate(tei_root))

    def write(self, tei_root: etree._Element, value: Optional[FieldValue]) -> None:
        """See :class:`TeiMapping`."""
        values = [v.strip() for v in ([value] if isinstance(value, str) else (value or [])) if isinstance(v, str) and v.strip()]
        if not self.repeatable:
            values = values[:1]
        header, steps, existing = self._targets(tei_root)
        if header is None:
            if not values:
                return
            header = get_header(tei_root, create=True)
            assert header is not None
        last: Optional[etree._Element] = None
        for index, text in enumerate(values):
            if index < len(existing):
                elem = existing[index]
            elif last is None:
                elem = ensure_path(header, steps)
            else:
                elem = etree.Element(last.tag)
                for key, val in steps[-1].attrs:
                    elem.set(_qualify(key), val)
                last.addnext(elem)
            if self.attribute:
                elem.set(_qualify(self.attribute), text)
            else:
                elem.text = text
            last = elem
        for elem in existing[len(values):]:
            if self.attribute:
                if _qualify(self.attribute) in elem.attrib:
                    del elem.attrib[_qualify(self.attribute)]
                if elem.text and elem.text.strip() or len(elem) or [k for k in elem.attrib if (k, elem.get(k)) not in steps[-1].attrs]:
                    continue
            else:
                elem.text = None
                if len(elem):
                    continue
            parent = elem.getparent()
            if parent is not None:
                parent.remove(elem)
                prune_empty(parent, header)

    def is_structured(self, tei_root: etree._Element) -> bool:
        """See :class:`TeiMapping`: values held as text are lost if the element has child elements."""
        if self.attribute:
            return False
        return any(_has_child_elements(e) for e in self._targets(tei_root)[2])


@dataclass(frozen=True)
class PersNameMapping:
    """
    A list of persons, each a ``persName`` with ``forename`` and ``surname`` inside a wrapper element
    (``author``, ``editor``) at ``write_path`` (relative to teiHeader), read from ``read_paths``
    (ElementPath expressions for the wrapper elements, relative to the TEI root).
    """

    read_paths: tuple[str, ...]
    write_path: str

    def locate(self, tei_root: etree._Element) -> list[etree._Element]:
        """See :class:`TeiMapping`: the wrapper elements of the first read path that yields names."""
        for path in self.read_paths:
            wrappers = [w for w in tei_root.findall(path, NS) if w.find("tei:persName", NS) is not None]
            if wrappers and self.read(tei_root, (path,)):
                return wrappers
        return []

    def read(self, tei_root: etree._Element, read_paths: Optional[tuple[str, ...]] = None) -> Optional[FieldValue]:
        """See :class:`TeiMapping`."""
        for path in read_paths or self.read_paths:
            names: list[PersonName] = []
            for wrapper in tei_root.findall(path, NS):
                pers = wrapper.find("tei:persName", NS)
                if pers is None:
                    continue
                name: PersonName = {}
                given = pers.find("tei:forename", NS)
                family = pers.find("tei:surname", NS)
                if given is not None and given.text:
                    name["given"] = given.text.strip()
                if family is not None and family.text:
                    name["family"] = family.text.strip()
                if name:
                    names.append(name)
            if names:
                return names
        return None

    def write(self, tei_root: etree._Element, value: Optional[FieldValue]) -> None:
        """See :class:`TeiMapping`: replaces the wrapper elements at ``write_path``."""
        names = [n for n in (value or []) if isinstance(n, dict) and (n.get("given") or n.get("family"))]
        header = get_header(tei_root, create=bool(names))
        if header is None:
            return
        steps = parse_write_path(self.write_path)
        existing = find_path(header, steps) or self.locate(tei_root)
        parent = existing[0].getparent() if existing else (ensure_path(header, steps[:-1]) if names else None)
        anchor_index = parent.index(existing[0]) if existing and parent is not None else None
        for elem in existing:
            elem_parent = elem.getparent()
            if elem_parent is not None:
                elem_parent.remove(elem)
        if parent is None:
            return
        created: list[etree._Element] = []
        for name in names:
            wrapper = etree.Element(f"{{{TEI_NS}}}{steps[-1].name}")
            for key, val in steps[-1].attrs:
                wrapper.set(_qualify(key), val)
            pers = etree.SubElement(wrapper, f"{{{TEI_NS}}}persName")
            if name.get("given"):
                etree.SubElement(pers, f"{{{TEI_NS}}}forename").text = name["given"]
            if name.get("family"):
                etree.SubElement(pers, f"{{{TEI_NS}}}surname").text = name["family"]
            created.append(wrapper)
        if anchor_index is not None:
            for offset, wrapper in enumerate(created):
                parent.insert(anchor_index + offset, wrapper)
        else:
            for wrapper in created:
                _insert_child(parent, wrapper)
                # keep the persons in the given order
                if len(created) > 1 and wrapper is not created[0]:
                    created[created.index(wrapper) - 1].addnext(wrapper)
        if not created:
            prune_empty(parent, header)

    def is_structured(self, tei_root: etree._Element) -> bool:
        """See :class:`TeiMapping`: persons with more than forename/surname (e.g. affiliations) would lose them."""
        header = get_header(tei_root)
        if header is None:
            return False
        for wrapper in find_path(header, parse_write_path(self.write_path)) or self.locate(tei_root):
            for child in wrapper:
                if not isinstance(child.tag, str):
                    continue
                if _local(child.tag) != "persName":
                    return True
                if any(isinstance(g.tag, str) and _local(g.tag) not in ("forename", "surname") for g in child):
                    return True
        return False
