"""
Pydantic models for file API operations.
"""

from pydantic import BaseModel, ConfigDict, Field
from typing import Optional, List, Dict, Any, Literal
from datetime import datetime


# Response models - New simplified structure

class DocumentMetadata(BaseModel):
    """Document metadata extracted from TEI header"""
    model_config = ConfigDict(from_attributes=True)

    title: str
    authors: List[Dict[str, Any]] = []
    date: Optional[str] = None
    publisher: Optional[str] = None


class FileItemModel(BaseModel):
    """Base model for files with label field"""
    model_config = ConfigDict(from_attributes=True)

    id: str                                    # Stable ID for URLs and references
    filename: str
    file_type: str                             # 'pdf' or 'tei'
    label: str                                 # Display label
    file_size: int
    created_at: datetime
    updated_at: datetime
    created_by: Optional[str] = None           # Username of user who created this file


class ArtifactModel(FileItemModel):
    """Artifact file - extends FileItemModel with artifact-specific properties"""
    variant: Optional[str] = None              # Variant name or null
    version: Optional[int] = None              # Version number or null for gold
    is_gold_standard: bool                     # True for gold standards
    status: Optional[str] = None               # Last revision status (from TEI revisionDesc)
    is_locked: bool                            # Lock status
    access_control: Optional[Dict[str, Any]] = None  # Access control rules or null
    created_by: Optional[str] = None           # Username of user who created this file
    parent_id: Optional[str] = None            # Stable ID of the version this file was copied from
    is_frozen: bool = False                    # True if a version was copied from this file (read-only history)
    verification: Optional[str] = None         # Revision hash chain state of a TEI file: verified, unrevised_edits, broken_link, altered, unverifiable
    pdf_id: Optional[str] = None               # Stable ID of the PDF the file is attached to (#944)


class DocumentGroupModel(BaseModel):
    """Document with source file and artifacts"""
    model_config = ConfigDict(from_attributes=True)

    doc_id: str
    collections: List[str]                     # All collections
    doc_metadata: Dict[str, Any]               # Metadata from TEI header
    source: FileItemModel                      # Source file: the canonical PDF (#944), or the primary XML
    artifacts: List[ArtifactModel]             # All artifact files (flattened)
    pdfs: List[FileItemModel] = []             # All PDFs of the document, oldest first (#944)


class FileListResponseModel(BaseModel):
    """Response for GET /api/files/list"""
    files: List[DocumentGroupModel]


# Request models
class UploadResponse(BaseModel):
    """Response for POST /api/files/upload"""
    type: str           # 'pdf' or 'xml'
    stable_id: str      # The stable id of the file in the metadata databae
    doc_id: str         # The document identifier (DOI or other), used for metadata lookup


class SaveFileRequest(BaseModel):
    """Request for POST /api/files/save"""
    xml_string: str
    file_id: str                           # Stable file ID or content hash to update; for new_version=True, this is the source file
    new_version: bool = False              # If True, create new version (file_id identifies source); if False, update file_id
    encoding: Optional[str] = None         # 'base64' if encoded


class SaveFileResponse(BaseModel):
    """Response for POST /api/files/save"""
    status: str         # 'saved', 'new', 'new_gold', 'promoted_to_gold'
    file_id: str        # Stable file ID of the saved file
    warnings: List[str] = Field(default_factory=list)  # Problems of the revision history of a new version (the file is saved anyway)


class DeleteFilesRequest(BaseModel):
    """Request for POST /api/files/delete"""
    files: List[str]    # List of file hashes or paths


class DeleteFilesResponse(BaseModel):
    """Response for POST /api/files/delete"""
    result: str         # 'ok'


class DeleteHistoryRequest(BaseModel):
    """Request for POST /api/v1/files/delete_history"""
    file_id: str                 # Stable ID or hash of the version to delete
    dry_run: bool = False        # Only return the files that would be deleted


class DeleteHistoryResponse(BaseModel):
    """Response for POST /api/v1/files/delete_history"""
    files: List[str]             # Stable IDs, the version first, then its ancestors
    deleted: bool                # False for a dry run


class TrashFileItem(BaseModel):
    """One deleted file in the trash"""
    stable_id: str
    file_type: str               # 'pdf', 'tei', 'rng'
    label: Optional[str] = None
    variant: Optional[str] = None
    is_gold_standard: bool = False
    restorable: bool             # False if the stored content is missing


class TrashGroupItem(BaseModel):
    """The files of one delete request"""
    deletion_id: str
    doc_id: str
    doc_label: str
    collections: List[str] = []
    deleted_at: Optional[datetime] = None
    deleted_by: Optional[str] = None
    purge_at: Optional[datetime] = None  # When the retention purges the files; None if the retention is off
    files: List[TrashFileItem]


class TrashListResponse(BaseModel):
    """Response for GET /api/v1/files/trash"""
    groups: List[TrashGroupItem]  # Most recently deleted first
    retention_days: int          # 0: files stay until an admin purges them
    can_purge: bool              # Whether the current user may purge (admins)


class RestoreFilesRequest(BaseModel):
    """Request for POST /api/v1/files/restore"""
    deletion_ids: List[str] = []  # Restore the files of these delete requests
    stable_ids: List[str] = []    # Restore these files
    dry_run: bool = False


class RestoreFilesResponse(BaseModel):
    """Response for POST /api/v1/files/restore"""
    restored: List[str]          # Stable IDs of the (to be) restored files, PDFs first
    gold_removed: List[str] = [] # Restored gold standard versions that became normal versions
    missing_content: List[str] = []  # Files that cannot be restored, their content is gone
    dry_run: bool = False


class PurgeFilesRequest(BaseModel):
    """Request for POST /api/v1/files/purge"""
    deletion_ids: List[str] = []
    stable_ids: List[str] = []
    all: bool = False            # Empty the trash
    dry_run: bool = False


class PurgeFilesResponse(BaseModel):
    """Response for POST /api/v1/files/purge"""
    purged: List[str]            # Stable IDs of the (to be) purged files
    files_deleted: int = 0       # Stored files deleted (content no other record uses)
    bytes_freed: int = 0
    errors: List[str] = []
    dry_run: bool = False


class MoveFilesRequest(BaseModel):
    """Request for POST /api/files/move"""
    pdf_id: str                  # Hash or stable_id
    destination_collection: str


class MoveFilesResponse(BaseModel):
    """Response for POST /api/files/move"""
    new_pdf_id: str


class CopyFilesRequest(BaseModel):
    """Request for POST /api/files/copy"""
    pdf_id: str                  # Hash or stable_id
    destination_collection: str


class CopyFilesResponse(BaseModel):
    """Response for POST /api/files/copy"""
    new_pdf_id: str


class GetLocksResponse(BaseModel):
    """Response for GET /api/files/locks"""
    locked_files: List[str]    # List of file IDs (stable IDs)


class AcquireLockRequest(BaseModel):
    """Request for POST /api/files/acquire_lock"""
    file_id: str
    # Take the lock over if another session of the same user holds it; that session gets a `lockTakenOver` event
    take_over: bool = False


# acquire_lock returns the plain string "OK", no response model


class ReleaseLockRequest(BaseModel):
    """Request for POST /api/files/release_lock"""
    file_id: str


class ReleaseLockResponse(BaseModel):
    """Response for POST /api/files/release_lock"""
    action: str         # 'released', 'already_released'
    message: str


class LockedDetail(BaseModel):
    """`detail` of the 423 response of POST /api/files/acquire_lock: who holds the lock"""
    code: Literal["locked"] = "locked"
    # 'user': a session of another user (or of an unknown user), 'own_session': another session
    # of the requesting user (e.g. another tab), 'process': a non-session holder such as a job
    holder: Literal["user", "own_session", "process"]
    username: Optional[str] = None  # the user holding the lock, if holder is 'user' or 'own_session'
    message: str  # notice to show to the user, in English
    # message code of the notice and its parameters, which the browser translates (`code` is taken)
    message_code: Optional[str] = None
    params: dict[str, str | int | float | bool | None] = Field(default_factory=dict)


class CheckLockRequest(BaseModel):
    """Request for POST /api/files/check_lock"""
    file_id: str


class CheckLockResponse(BaseModel):
    """Response for POST /api/files/check_lock"""
    is_locked: bool
    locked_by: Optional[str] = None


class HeartbeatRequest(BaseModel):
    """Request for POST /api/files/heartbeat"""
    file_id: str        # Hash or stable_id


class HeartbeatResponse(BaseModel):
    """Response for POST /api/files/heartbeat"""
    status: str         # 'lock_refreshed'


class GarbageCollectRequest(BaseModel):
    """Request for POST /api/files/garbage_collect"""
    deleted_before: Optional[datetime] = None  # Purge files deleted before this time; default: the trash retention (files.trash.retention-days)
    sync_status: Optional[str] = None  # Optional filter by sync_status
    dry_run: bool = False  # Report what would be deleted without deleting anything
    tasks: Optional[list[str]] = None  # Only run these GC tasks (ids); all if omitted


class GarbageCollectTaskResult(BaseModel):
    """Result of one garbage-collection task"""
    id: str
    label: str
    items_deleted: int = 0
    bytes_freed: int = 0
    details: dict[str, int] = {}  # Task-specific counts, e.g. records_purged, rows_updated
    errors: list[str] = []
    skipped: bool = False  # True if the task did not run (no dry-run support)
    i18n_prefix: str | None = None  # Prefix of the catalog key that translates the label: <prefix>.label


class GarbageCollectTotals(BaseModel):
    """Totals of all garbage-collection tasks"""
    items_deleted: int = 0
    bytes_freed: int = 0


class GarbageCollectResponse(BaseModel):
    """Response for POST /api/files/garbage_collect"""
    tasks: list[GarbageCollectTaskResult] = []  # One entry per task, in run order
    totals: GarbageCollectTotals = GarbageCollectTotals()
    dry_run: bool = False
    # Deprecated: derived from the task results
    purged_count: int  # Number of database records purged
    files_deleted: int  # Number of physical files deleted
    storage_freed: int  # Bytes freed in file storage (without caches)
    orphaned_xml_deleted: int = 0  # Number of orphaned XML files deleted (XML with no PDF)
    plugin_items_deleted: dict[str, int] = {}  # Number of plugin data items deleted, by plugin id
    annotation_rules_cache_deleted: int = 0  # Number of annotation-rules fetch cache entries deleted
