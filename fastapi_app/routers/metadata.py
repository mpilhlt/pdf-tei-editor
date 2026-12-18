"""
Document metadata API: the registered metadata fields of a variant, their values in a TEI header
(for the header editor) and writing changed values into a header.

The header is sent and returned as XML, so the client keeps its editor state and puts the result
into the editor as one change. See docs/code-assistant/document-metadata.md.
"""

from typing import Any, Optional, Union

from fastapi import APIRouter, Depends, HTTPException
from lxml import etree
from pydantic import BaseModel, Field

from ..lib.core.dependencies import get_file_repository, get_file_storage, require_authenticated_user
from ..lib.i18n.messages import UserMessage
from ..lib.metadata import check_field_values, get_metadata_fields, read_pdf_xmp, read_xmp, write_tei
from ..lib.metadata.editor import document_variant, field_states
from ..lib.metadata.fields import MetadataField, get_header
from ..lib.permissions.access_control import check_file_access
from ..lib.repository.file_repository import FileRepository
from ..lib.storage.file_storage import FileStorage
from ..lib.utils.logging_utils import get_logger
from ..lib.utils.xml_utils import parse_untrusted_xml

logger = get_logger(__name__)
router = APIRouter(prefix="/metadata", tags=["metadata"])

FieldValueModel = Union[str, list[str], list[dict[str, str]]]


class MetadataFieldInfo(BaseModel):
    """A registered metadata field."""

    id: str
    label: str
    kind: str
    help: str = ""
    section: str = ""
    order: int = 0
    required: bool = False
    repeatable: bool = False
    choices: list[str] = Field(default_factory=list)
    xmp: Optional[str] = Field(None, description="Prefixed XMP property, e.g. dc:title")
    tei: Optional[str] = Field(None, description="Path relative to teiHeader where the value is written")
    visible_when: Optional["FieldCondition"] = Field(None, description="Shown in forms only while another field has one of the given values")
    derived: bool = Field(False, description="Follows from other fields: not shown in forms, not edited")
    read_only: bool = Field(False, description="Shown, but not edited")
    shared: bool = Field(False, description="Kept by \"New document from this one\" of the upload form")
    i18n_prefix: Optional[str] = Field(None, description="Prefix of the catalog keys that translate the texts of the field: `<prefix>.label`, `.help`, `.section`, `.values.<choice>`")


class FieldCondition(BaseModel):
    """Condition under which a field is shown."""

    field: str
    values: list[str]


MetadataFieldInfo.model_rebuild()


class CheckMetadataRequest(BaseModel):
    """Request body of POST /metadata/check."""

    variant: Optional[str] = None
    values: dict[str, Optional[FieldValueModel]] = Field(default_factory=dict, description="Values by field id")


class MetadataWarning(BaseModel):
    """A warning about the value of a field."""

    field: str
    label: str
    message: str
    message_detail: Optional[UserMessage] = Field(None, description="The message with its code, which the browser translates; its parameter `label` is the field's label")


class MetadataFieldState(BaseModel):
    """A field with its value in a document."""

    field: MetadataFieldInfo
    value: Optional[FieldValueModel] = None
    structured: bool = Field(False, description="The element holds markup the field cannot write; read-only")
    display: str = Field("", description="Text content of a structured field")
    sources: list[list[int]] = Field(default_factory=list, description="Element-child index paths, relative to teiHeader, of the elements the value was read from")
    pdf_value: Optional[FieldValueModel] = Field(None, description="Value in the PDF's XMP, if it differs")


class ReadMetadataRequest(BaseModel):
    """Request body of POST /metadata/read."""

    header: str = Field(..., description="The teiHeader element (or the whole TEI document) as XML")
    pdf_id: Optional[str] = Field(None, description="stable_id of the PDF whose XMP is compared")


class ReadMetadataResponse(BaseModel):
    """Response of POST /metadata/read."""

    variant: Optional[str] = None
    fields: list[MetadataFieldState]


class ApplyMetadataRequest(BaseModel):
    """Request body of POST /metadata/apply."""

    header: str = Field(..., description="The teiHeader element as XML")
    values: dict[str, Optional[FieldValueModel]] = Field(..., description="Changed values by field id; null or empty removes a value")


class ApplyMetadataResponse(BaseModel):
    """Response of POST /metadata/apply."""

    header: str = Field(..., description="The changed teiHeader element as XML")
    changed: list[str]
    skipped: list[str] = Field(default_factory=list, description="Fields not written because their element holds markup")


def _field_info(f: MetadataField) -> MetadataFieldInfo:
    write_path = getattr(f.tei, "write_path", None)
    attribute = getattr(f.tei, "attribute", None)
    return MetadataFieldInfo(
        id=f.id, label=f.label, kind=f.kind, help=f.help, section=f.section, order=f.order,
        required=f.required, repeatable=f.repeatable or f.kind == "names", choices=list(f.choices),
        xmp=f.xmp.qname if f.xmp else None,
        tei=(f"{write_path}/@{attribute}" if write_path and attribute else write_path),
        visible_when=FieldCondition(field=f.visible_when[0], values=list(f.visible_when[1])) if f.visible_when else None,
        derived=f.derived, read_only=f.read_only, shared=f.shared, i18n_prefix=f.i18n_prefix or None,
    )


def _parse_header(xml: str) -> etree._Element:
    try:
        root = parse_untrusted_xml(xml)
    except etree.XMLSyntaxError as e:
        raise HTTPException(status_code=400, detail=f"Invalid XML: {e}")
    if get_header(root) is None:
        raise HTTPException(status_code=400, detail="No teiHeader element")
    return root


def _pdf_xmp(pdf_id: str, user: dict[str, Any], file_repo: FileRepository, storage: FileStorage) -> Optional[str]:
    pdf = file_repo.get_file_by_stable_id(pdf_id)
    if pdf is None or pdf.file_type != "pdf":
        raise HTTPException(status_code=404, detail=f"PDF not found: {pdf_id}")
    if not check_file_access(pdf, user, "read"):
        raise HTTPException(status_code=403, detail="Access denied")
    path = storage.get_file_path(pdf.id, "pdf")
    if path is None or not path.exists():
        return None
    try:
        return read_pdf_xmp(path)
    except Exception as e:  # a damaged PDF must not break the editor
        logger.warning(f"Cannot read XMP of {pdf_id}: {e}")
        return None


@router.get("/fields", response_model=list[MetadataFieldInfo])
async def list_metadata_fields(
    variant: Optional[str] = None,
    user: dict[str, Any] = Depends(require_authenticated_user),
) -> list[MetadataFieldInfo]:
    """The metadata fields of a variant (the core base set without a variant)."""
    return [_field_info(f) for f in get_metadata_fields(variant)]


@router.post("/check", response_model=list[MetadataWarning])
async def check_metadata(
    request: CheckMetadataRequest,
    user: dict[str, Any] = Depends(require_authenticated_user),
) -> list[MetadataWarning]:
    """
    Warnings about metadata values before a document is created from them: empty required fields
    and the checks of the fields (e.g. a date in an unexpected form). Fields hidden by their
    `visible_when` condition are not checked.
    """
    values = {k: v for k, v in request.values.items() if v is not None}
    warnings = check_field_values(values, get_metadata_fields(request.variant))
    return [MetadataWarning(field=w.field, label=w.label, message=w.message, message_detail=w.detail) for w in warnings]


@router.post("/read", response_model=ReadMetadataResponse)
async def read_metadata(
    request: ReadMetadataRequest,
    user: dict[str, Any] = Depends(require_authenticated_user),
    file_repo: FileRepository = Depends(get_file_repository),
    storage: FileStorage = Depends(get_file_storage),
) -> ReadMetadataResponse:
    """The fields of the document's variant with their values, for the header editor."""
    root = _parse_header(request.header)
    variant = document_variant(root)
    fields = get_metadata_fields(variant)
    pdf_values = None
    if request.pdf_id:
        packet = _pdf_xmp(request.pdf_id, user, file_repo, storage)
        pdf_values = read_xmp(packet, fields) if packet else None
    states = field_states(root, fields, pdf_values)
    return ReadMetadataResponse(
        variant=variant,
        fields=[
            MetadataFieldState(field=_field_info(s.field), value=s.value, structured=s.structured, display=s.display, sources=s.sources, pdf_value=s.pdf_value)
            for s in states
        ],
    )


@router.post("/apply", response_model=ApplyMetadataResponse)
async def apply_metadata(
    request: ApplyMetadataRequest,
    user: dict[str, Any] = Depends(require_authenticated_user),
) -> ApplyMetadataResponse:
    """
    Write changed field values into a teiHeader. Only fields whose value differs are written;
    fields whose element holds markup are skipped. The document itself is not saved: the client
    puts the returned header into the editor.
    """
    root = _parse_header(request.header)
    fields = get_metadata_fields(document_variant(root))
    unknown = sorted(set(request.values) - {f.id for f in fields})
    if unknown:
        raise HTTPException(status_code=400, detail=f"Unknown metadata fields: {', '.join(unknown)}")
    result = write_tei(root, dict(request.values), fields)
    header = get_header(root)
    assert header is not None
    return ApplyMetadataResponse(header=etree.tostring(header, encoding="unicode", with_tail=False), changed=result.changed, skipped=result.skipped)
