# Database Architecture

This document describes the database architecture and file metadata management system in the PDF-TEI Editor.

## Overview

The application uses **SQLite** for file metadata storage with a document-centric design. The database stores metadata about PDF and TEI files, their relationships, and sync tracking information. The filesystem contains the actual file content, while the database provides fast querying and relationship management.

## Key Design Principles

### 1. Reconstructable Database

The database does not contain information that cannot be reconstructed from the filesystem (TEI/PDF content). In case of corruption or being outdated after WebDAV sync, it can be rebuilt from the files.

### 2. Document-Centric Model

- **PDF files** store document metadata (collections, metadata, etc.)
- **TEI files** inherit metadata from their associated PDF via `doc_id`; each TEI file is attached to the PDF it was made from (`pdf_stable_id`)
- All files sharing a `doc_id` represent artifacts of the same document; a document can have several PDFs (see [Backend Plugins - OCR Engines](../code-assistant/backend-plugins.md#ocr-engines))

### 3. Soft Deletes

Files are marked as deleted (`deleted = 1`) rather than removed from the database. This:

- Enables sync tracking (know what was deleted since last sync)
- Preserves history for debugging
- Allows undelete operations

### 4. Sync-Ready Schema

While sync implementation is complete, the schema was designed from the start to support efficient synchronization:

- `local_modified_at` - Change tracking for delta sync
- `sync_status` - Sync state machine
- `sync_hash` - Conflict detection
- `deleted` - Soft delete marker (replaces `.deleted` files)

## Database Location

- `<DATA_ROOT>/db/metadata.db` (`settings.db_dir`, i.e. `data/db/metadata.db` by default; `DATA_ROOT` is configurable)
- **Tests**: Temporary directory for isolation

## Configuration Management

The application uses a two-tier configuration system:

### Default Configuration

Location: `config/` directory (version-controlled)

- `config.json` - Application configuration defaults
- `users.json` - Default user accounts
- `groups.json` - Default user groups
- `collections.json` - Default collections
- `projects.json` - Default projects
- `roles.json` - Role definitions

### Runtime Configuration

Location: `data/db/` directory (gitignored)

- `config.json` - Runtime configuration (copied from `config/` on startup)
- `users.json` - User accounts (copied from `config/` on startup)
- `groups.json` - User groups (copied from `config/` on startup)
- `collections.json` - Collections (copied from `config/` on startup)
- `projects.json` - Projects (copied from `config/` on startup)
- `roles.json` - Roles (copied from `config/` on startup)

Several worker processes and `bin/manage.py` change `users.json`. Code that changes it must use `modify_users()` from [fastapi_app/lib/utils/users_file.py](../../fastapi_app/lib/utils/users_file.py), which holds a file lock (`data/db/users.lock`) from reading the file until the changed version is written:

```python
with modify_users(settings.db_dir) as users:
    user = find_user(username, users)
    user["fullname"] = fullname  # change the list in place; it is saved at the end of the block
```

If `users.json` is not valid JSON or cannot be read, `modify_users()` raises an error and leaves the file as it is. Logins are refused in this case and the error is logged; restore the file from a backup or repair it by hand.

### Initialization Pattern

On server startup ([fastapi_app/lib/core/db_init.py](../../fastapi_app/lib/core/db_init.py)):

1. Check if `data/db/*.json` files exist
2. If missing, copy from `config/*.json`
3. Merge missing keys into `data/db/config.json` (preserves existing values) and overwrite metadata entries (`.type`, `.values`, `.description`, `.masked`, `.format`) that differ from `config/config.json`, so that changed descriptions, allowed values or formats reach existing installations. Metadata of keys not in the template (e.g. plugin settings) is kept
4. SQLite databases created on first access (on-demand)

This ensures:

- **Clean branches** - No database file conflicts in git
- **Easy reset** - Delete `data/db/`, restart server
- **Default recovery** - Missing files auto-restore
- **Safe updates** - Preserves user customizations

## Database Schema

### Files Table

The `files` table stores all file metadata:

Schema in `fastapi_app/lib/core/db_schema.py` (the v1 baseline, see [migrations.md](migrations.md#v1-baseline-schema)), extended by the migrations in `fastapi_app/lib/core/migrations/versions/`. Current columns:

```sql
CREATE TABLE files (
    stable_id TEXT PRIMARY KEY,         -- Stable short ID for URLs (never changes)
    id TEXT NOT NULL,                   -- SHA-256 content hash (physical file, can be shared)
    filename TEXT NOT NULL,             -- Stored filename: {hash}{extension}

    doc_id TEXT NOT NULL,               -- Document identifier (groups related files)
    doc_id_type TEXT DEFAULT 'doi',     -- 'doi', 'custom', ...

    file_type TEXT NOT NULL,            -- 'pdf' | 'tei' | 'rng'
    mime_type TEXT,
    file_size INTEGER,

    label TEXT,                         -- User-assigned label (TEI)
    variant TEXT,                       -- Variant identifier (TEI only)
    status TEXT,                        -- Revision status from the TEI
    last_revision TEXT,                 -- Timestamp of the last revision change
    version INTEGER DEFAULT 1,          -- Version number (TEI)
    is_gold_standard BOOLEAN DEFAULT 0,
    created_by TEXT,                    -- Username
    parent_stable_id TEXT,              -- stable_id of the version this TEI file was copied from
    pdf_stable_id TEXT,                 -- PDF a TEI file was made from
    revision_hashes TEXT,               -- JSON array: revision hash of each teiHeader change (TEI)
    text_hash TEXT,                     -- Chain value of the current text (TEI)
    frozen_text_hash TEXT,              -- text_hash when the file was frozen (TEI)

    deleted BOOLEAN DEFAULT 0,          -- Soft delete marker
    local_modified_at TIMESTAMP,        -- When the local file last changed
    remote_version INTEGER,             -- Remote version when last synced
    sync_status TEXT DEFAULT 'synced',  -- 'synced', 'modified', 'pending_upload', 'pending_delete', 'conflict'
    sync_hash TEXT,                     -- Content hash at last sync

    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    doc_collections TEXT,               -- JSON array (PDF only)
    doc_metadata TEXT,                  -- JSON object (PDF only)
    file_metadata TEXT                  -- JSON object: file-specific metadata
)
```

**Indexes** (`CREATE_INDEXES` in `db_schema.py` plus migrations): `idx_content_hash` (`id`), `idx_doc_id`, `idx_doc_id_type`, `idx_file_type`, `idx_variant`, `idx_status`, `idx_created_at`, `idx_is_gold`, `idx_sync_status`, `idx_deleted`, `idx_local_modified`, `idx_remote_version`, `idx_created_by`, `idx_parent_stable_id`, `idx_pdf_stable_id`.

A TEI file is **frozen** (superseded, read-only) while a non-deleted file has its `stable_id` as `parent_stable_id`. The state is derived, never stored: deleting the copy unfreezes the source. See `FileRepository.is_frozen()` / `get_frozen_stable_ids()` and [docs/history/2026-10/2026-10-24-version-freeze.md](../history/2026-10/2026-10-24-version-freeze.md).

The **revision hash columns** cache the revision hash chain of a TEI file (`fastapi_app/lib/utils/revision_hash.py`). `revision_hashes` and `text_hash` are a function of the content: `FileRepository` computes them from the stored file wherever it sets a row's content hash (`id`): `insert_file()`, `update_file()`, `update_file_content()`, `restore_file()`, `update_doc_id()`, `rewrite_tei_content()`. Code that writes the `id` column must go through these methods, or the cache goes stale (`bin/verify-revision-hashes.py --recompute` finds such rows). `frozen_text_hash` is set when a file becomes frozen (a child is inserted or restored and it had no other child) and is not changed while it stays frozen. The verification state of a version (`verified`, `unrevised_edits`, `broken_link`, `altered`, `unverifiable`) is derived from these columns by `verification_states()` in `fastapi_app/lib/services/revision_verification.py`, see [docs/history/2026-12/2026-12-17-revision-hash-verification.md](../history/2026-12/2026-12-17-revision-hash-verification.md).

### Sync Metadata Table

Stores WebDAV sync state:

```sql
CREATE TABLE sync_metadata (
    key TEXT PRIMARY KEY,
    value TEXT,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
)
```

Initial keys: `last_sync_time`, `remote_version`, `sync_in_progress`, `last_sync_summary`.

### Storage References Table

Tracks filesystem references for safe cleanup:

```sql
CREATE TABLE storage_refs (
    file_hash TEXT PRIMARY KEY,     -- SHA-256 content hash
    file_type TEXT NOT NULL,
    ref_count INTEGER NOT NULL DEFAULT 0,  -- Number of files referencing this hash
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CHECK(ref_count >= 0)
)
```

Created by `StorageReferenceManager` (`fastapi_app/lib/storage/storage_references.py`) in `metadata.db`. Enables safe deletion:

- Only delete filesystem files when `ref_count = 0`
- Multiple database records can reference same file content
- Git-style hash-sharded storage (`data/files/ab/abcdef....tei.xml`, `get_storage_path()` in `fastapi_app/lib/utils/hash_utils.py`)

## Database Components

### DatabaseManager

Location: [fastapi_app/lib/core/database.py](../../fastapi_app/lib/core/database.py)

Provides connection management and transactions:

```python
class DatabaseManager:
    def __init__(self, db_path: Path, logger=None):
        """Initialize database manager and ensure schema exists."""

    @contextmanager
    def get_connection(self) -> sqlite3.Connection:
        """Context manager for database connections."""

    @contextmanager
    def transaction(self) -> sqlite3.Connection:
        """Context manager for transactions with auto-commit/rollback."""
```

**Features:**

- Thread-safe connection management
- Automatic schema initialization
- Row factory for dict-like access
- Foreign keys enabled
- Write-Ahead Logging (WAL) mode for better performance

**Usage:**

```python
# Simple query
with db_manager.get_connection() as conn:
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM files WHERE deleted = 0")
    files = cursor.fetchall()

# Transaction
with db_manager.transaction() as conn:
    cursor = conn.cursor()
    cursor.execute("INSERT INTO files ...")
    cursor.execute("UPDATE files ...")
    # Auto-commit on exit, rollback on exception
```

### FileRepository

Location: [fastapi_app/lib/repository/file_repository.py](../../fastapi_app/lib/repository/file_repository.py)

Provides high-level CRUD operations with Pydantic models:

```python
class FileRepository:
    def __init__(self, db_manager: DatabaseManager, logger=None):
        """Initialize repository with storage reference counting."""
```

#### Core CRUD Operations

All queries **filter `deleted = 0` by default** unless explicitly requesting deleted files.

```python
# Create
def insert_file(self, file_data: FileCreate) -> FileMetadata:
    """Insert new file record. Returns created FileMetadata."""

# Read
def get_file_by_id(self, file_id: str, include_deleted: bool = False) -> Optional[FileMetadata]:
    """Get file by content hash."""

def get_file_by_stable_id(self, stable_id: str, include_deleted: bool = False) -> Optional[FileMetadata]:
    """Get file by stable ID."""

def get_file_by_id_or_stable_id(self, file_id: str) -> Optional[FileMetadata]:
    """Get file by either stable_id or content hash."""

# Update
def update_file(self, file_id: str, updates: FileUpdate, stable_id: Optional[str] = None) -> FileMetadata:
    """Update file record. Returns updated FileMetadata."""

# Delete (soft)
def delete_file(self, file_id: str, stable_id: Optional[str] = None) -> None:
    """Mark file as deleted (sets deleted = 1)."""
```

#### Document-Centric Queries

```python
def get_files_by_doc_id(self, doc_id: str, include_deleted: bool = False, include_all_pdfs: bool = False) -> List[FileMetadata]:
    """Get all files for a document (only the canonical PDF unless include_all_pdfs)."""

def get_pdf_for_document(self, doc_id: str) -> Optional[FileMetadata]:
    """Get the canonical PDF of a document."""

def get_pdf_for_file(self, file: FileMetadata) -> Optional[FileMetadata]:
    """Get the PDF a TEI file is attached to (pdf_stable_id)."""

def get_document_pdfs(self, doc_id: str, include_deleted: bool = False) -> List[FileMetadata]:
    """Get all PDFs of a document."""

def get_latest_tei_version(self, doc_id: str, variant: Optional[str] = None) -> Optional[FileMetadata]:
    """Get most recent TEI version (excludes gold standard)."""

def get_gold_standard(self, doc_id: str) -> Optional[FileMetadata]:
    """Get gold standard TEI file for document."""

def get_all_versions(self, doc_id: str, variant: Optional[str] = None) -> List[FileMetadata]:
    """Get all TEI versions (excludes gold standard and deleted)."""

def is_frozen(self, stable_id: str) -> bool:
    """True if a non-deleted file was copied from this file."""
```

#### Metadata Inheritance

TEI files inherit `doc_collections` and `doc_metadata` from the canonical PDF of their document:

```python
def get_file_with_doc_metadata(
    self,
    file_id: str
) -> Optional[FileWithDocMetadata]:
    """
    Get file with inherited document metadata.

    For TEI files, returns both:
    - doc_collections/doc_metadata (NULL for TEI)
    - inherited_doc_collections/inherited_doc_metadata (from PDF via JOIN)
    """
```

**SQL Implementation:**

```sql
SELECT
    tei.*,
    pdf.doc_collections as inherited_doc_collections,
    pdf.doc_metadata as inherited_doc_metadata
FROM files tei
LEFT JOIN files pdf ON pdf.stable_id = <canonical_pdf_sql('tei.doc_id')> AND pdf.deleted = 0
WHERE tei.id = ? AND tei.deleted = 0
```

#### List and Filter

```python
def list_files(
    self,
    collection: Optional[str] = None,
    variant: Optional[str] = None,
    file_type: Optional[str] = None,
    include_deleted: bool = False,
    include_all_pdfs: bool = False
) -> List[FileMetadata]:
    """
    List files with optional filters.

    Args:
        collection: Filter by collection ID
        variant: Filter by variant
        file_type: Filter by file_type ('pdf' | 'tei' | 'rng')
        include_deleted: Include soft-deleted files
        include_all_pdfs: List all PDFs of a document, not only the canonical one
    """
```

#### Sync Support

```python
def get_deleted_files(self) -> List[FileMetadata]:
    """Get files marked as deleted (for sync reconciliation)."""

def mark_deleted(self, file_id: str) -> None:
    """Soft delete with sync tracking."""

def update_sync_status(self, file_id: str, sync_update: SyncUpdate) -> FileMetadata:
    """Update sync tracking fields."""

def get_sync_metadata(self, key: str) -> Optional[str]:
    """Get sync metadata value."""

def set_sync_metadata(self, key: str, value: str) -> None:
    """Set sync metadata value."""
```

### StorageReferenceManager

Location: [fastapi_app/lib/storage/storage_references.py](../../fastapi_app/lib/storage/storage_references.py)

Manages reference counting for safe filesystem cleanup:

```python
class StorageReferenceManager:
    def __init__(self, db_manager: DatabaseManager, logger=None): ...

    def increment_reference(self, file_hash: str, file_type: str) -> int:
        """Increment reference count when file is added. Returns the new count."""

    def decrement_reference(self, file_hash: str) -> tuple[int, bool]:
        """
        Decrement reference count when file is deleted.
        Returns the new count and whether the file can be deleted from the filesystem.
        """
```

**Usage:**

```python
# When creating file
file_repo.insert_file(file_data)
ref_manager.increment_reference(file_data.id, file_data.file_type)

# When deleting file
file_repo.permanently_delete_file(file_id)
new_count, can_delete = ref_manager.decrement_reference(file_id)
if can_delete:
    # Safe to delete from filesystem
    os.remove(storage_path)
```

## Pydantic Models

Location: [fastapi_app/lib/models/models.py](../../fastapi_app/lib/models/models.py)

Type-safe models for database operations:

```python
class FileMetadata(BaseModel):
    """Complete file record from database (abridged)."""
    id: str                      # content hash
    stable_id: str
    filename: str
    doc_id: str
    file_type: str               # 'pdf', 'tei', 'rng'
    file_size: int
    label: Optional[str] = None
    variant: Optional[str] = None
    status: Optional[str] = None
    last_revision: Optional[str] = None
    version: Optional[int] = 1
    is_gold_standard: bool = False
    doc_collections: list[str] = Field(default_factory=list)
    doc_metadata: dict = Field(default_factory=dict)
    file_metadata: dict = Field(default_factory=dict)
    sync_status: str = 'modified'
    local_modified_at: datetime = Field(default_factory=datetime.now)
    sync_hash: Optional[str] = None
    deleted: bool = False
    created_at: datetime = Field(default_factory=datetime.now)
    updated_at: datetime = Field(default_factory=datetime.now)
    created_by: Optional[str] = None
    parent_stable_id: Optional[str] = None
    pdf_stable_id: Optional[str] = None
    revision_hashes: Optional[list[Optional[str]]] = None
    text_hash: Optional[str] = None
    frozen_text_hash: Optional[str] = None

class FileCreate(BaseModel):
    """Model for creating new file records."""
    id: str                      # content hash
    stable_id: Optional[str] = None  # auto-generated if not provided
    filename: str
    doc_id: str
    doc_id_type: str = 'custom'
    file_type: str
    file_size: int
    # ... (further optional fields of FileMetadata)

class FileUpdate(BaseModel):
    """Model for updating file records (all fields optional)."""
    doc_collections: Optional[list[str]] = None
    doc_metadata: Optional[dict] = None
    file_metadata: Optional[dict] = None
    pdf_stable_id: Optional[str] = None
    # ...

class FileWithDocMetadata(FileMetadata):
    """File with inherited document metadata from PDF."""
    inherited_doc_collections: list[str] = Field(default_factory=list)
    inherited_doc_metadata: dict = Field(default_factory=dict)
```

## File Storage Layout

Files are stored using Git-style hash sharding:

```text
data/
├── files/
│   ├── ab/
│   │   ├── abcd1234...5678.pdf      # {hash}{extension}
│   │   └── abef9876...4321.tei.xml
│   └── 12/
│       └── 1234abcd...ef56.tei.xml
└── db/
    └── metadata.db
```

**Benefits:**

- Prevents directory with too many files (filesystem limits)
- Fast lookups using hash prefix
- Content-addressable storage (deduplication)

## Database Initialization

### Application Startup

Location: [fastapi_app/lib/core/startup.py](../../fastapi_app/lib/core/startup.py)

The lifespan in `fastapi_app/main.py` calls `initialize_data(settings)`. It holds a file lock, so that the worker processes, which start at the same time, initialize the data directory one after the other. `ensure_db_initialized()` (`fastapi_app/lib/core/db_init.py`) copies the default configuration files; `initialize_all_databases()` (`fastapi_app/lib/core/database_init.py`) creates the SQLite databases and runs their migrations.

### For Tests

Tests use isolated temporary directories:

```python
import tempfile
from pathlib import Path
from fastapi_app.lib.core.db_init import initialize_db_from_config

# Create temporary database
with tempfile.TemporaryDirectory() as tmpdir:
    db_dir = Path(tmpdir) / "db"
    config_dir = Path("config")

    initialize_db_from_config(config_dir, db_dir)

    # Run tests with isolated database
    db_manager = DatabaseManager(db_dir / "metadata.db")
```

## Query Patterns

### Document Grouping

Get all files for a document with inherited metadata:

```python
files = file_repo.get_files_by_doc_id("doc123")
pdf = file_repo.get_pdf_for_document("doc123")
gold = file_repo.get_gold_standard("doc123")
versions = file_repo.get_all_versions("doc123")
```

### Collection Filtering

Find all documents in a collection:

```python
files = file_repo.list_files(collection="manuscripts")

# Documents appear if ANY collection matches
# doc_collections = ["manuscripts", "letters"] matches collection="manuscripts"
```

### Metadata Inheritance Example

```python
# PDF file stores metadata
pdf = FileMetadata(
    id="abc123...",
    file_type="pdf",
    doc_id="doc1",
    doc_collections=["manuscripts"],
    doc_metadata={"title": "Medieval Text"}
)

# TEI file inherits metadata
tei = file_repo.get_file_with_doc_metadata("def456...")
# tei.doc_collections = None (TEI doesn't store)
# tei.inherited_doc_collections = ["manuscripts"] (from PDF)
# tei.inherited_doc_metadata = {"title": "Medieval Text"}
```

## Performance Considerations

### Indexes

Critical indexes for common queries:

- `idx_doc_id`, `idx_doc_id_type` - Document grouping
- `idx_file_type` - File type filtering
- `idx_deleted` - Deleted files (partial index, `WHERE deleted = 1`)
- `stable_id` is the primary key - API lookups

### WAL Mode

Write-Ahead Logging enables:

- Concurrent readers with single writer
- Better performance for write-heavy workloads
- Crash recovery

### Connection Pooling

Single DatabaseManager instance per application:

- **Connection Pooling**: Implemented using `queue.Queue` to reuse connections and reduce file open/close overhead.
- **Singleton Pattern**: `_DatabaseManagerSingleton` ensures one pool per database file.
- **Concurrency**: Optimized for high concurrency with WAL mode and explicit transaction management.
- **Thread-safe**: Context managers handle connection checkout/return and transaction boundaries.

## Migration and Maintenance

### Database Rebuild

If database becomes corrupted or outdated:

Stop the server first (see [SQLite Connection Management](../code-assistant/database-connections.md#recovery-from-disk-io-error)), then:

```bash
# Remove database
rm data/db/metadata.db

# Start the server again; an empty database is created.
# Re-import the PDF and TEI files from a directory or ZIP export:
uv run python bin/import_files.py /path/to/files --collection my_collection
```

### Schema Updates

Schema changes require a versioned migration in `fastapi_app/lib/core/migrations/versions/` (see [Database Migrations](migrations.md)); `initialize_database()` runs pending migrations. Test with a clean database and an existing database.

### Backup

```bash
# Backup database (stop the server first, or use the backup-restore plugin)
cp data/db/metadata.db data/db/metadata.db.backup

# Backup configuration
cp -r data/db/ data/db.backup/
```

## Testing

### Unit Tests

Location: `tests/unit/fastapi/`

```bash
# Database initialization tests
uv run python -m pytest tests/unit/fastapi/test_db_init.py -v

# File repository tests (PDFs of a document)
uv run python -m pytest tests/unit/fastapi/test_pdf_versions.py -v
```

### Test Isolation

Tests use temporary directories:

```python
def test_file_operations():
    with tempfile.TemporaryDirectory() as tmpdir:
        db_path = Path(tmpdir) / "test.db"
        db_manager = DatabaseManager(db_path)
        file_repo = FileRepository(db_manager)

        # Test operations in isolation
        # ...
```

## Messages Database

`data/db/messages.db` holds the index behind the [messages](../user-manual/messages.md) feature (`fastapi_app/lib/messages/`). Like `metadata.db` it can be reconstructed: everything except the read state is derived from the stand-off lists of the TEI files.

| Table | Content |
| --- | --- |
| `occurrence` | One row per message key, recipient and file (`stable_id`) in which the source was found, with the message data (kind, author, text, excerpt, unit path or thread id, timestamps, `settled_note`) |
| `message` | One row per key and recipient, derived from its newest occurrence (by file `updated_at`); keeps the first `created_at` |
| `read_state` | Keys a recipient has read; survives a rebuild |

Message keys identify a message across copies of a document: `c:<doc_id>:<comment xml:id>` for comments, `r:<doc_id>:<variant>:<reviewer>:<fingerprint>` for review marks, and `r:<doc_id>:<variant>:<llm reviewer>:run-<when>` for the collapsed marks of one LLM review run. A mark that disappears from a re-saved file stays as a settled occurrence.

The index is updated by `document.saved`, `file.deleted` and `file.restored` event handlers, built at startup when the file is missing, and rebuilt with `POST /api/v1/messages/rebuild`.

## Related Documentation

- [Architecture Overview](architecture.md) - Complete system architecture
- [Configuration Management](configuration.md) - Config files and CLI
- [Access Control](access-control.md) - RBAC and collection-based access
- [Collections](collections.md) - Collection management system
- [Testing](testing.md) - Testing infrastructure
