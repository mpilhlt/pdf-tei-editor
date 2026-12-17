"""
Database schema for the SQLite file metadata system.

This module defines the database schema including:
- files table with document-centric organization
- sync_metadata table for synchronization tracking
- All necessary indexes for efficient queries

See fastapi_app/prompts/schema-design.md for complete documentation.
"""

import sqlite3
from typing import Optional


# Main files table
CREATE_FILES_TABLE = """
CREATE TABLE IF NOT EXISTS files (
    stable_id TEXT PRIMARY KEY,        -- Stable short ID for URLs (6+ chars, never changes)
    id TEXT NOT NULL,                  -- Content hash (SHA-256) - physical file identifier (can be shared)
    filename TEXT NOT NULL,            -- Stored filename: {hash}{extension}

    -- Document identifier (groups related files: PDF + TEI versions)
    doc_id TEXT NOT NULL,              -- Document identifier (DOI, custom ID, etc.)
    doc_id_type TEXT DEFAULT 'doi',    -- Type of identifier: 'doi', 'custom', 'isbn', 'arxiv', etc.

    -- File properties
    file_type TEXT NOT NULL,           -- 'pdf', 'tei', 'rng' (determines file extension)
    mime_type TEXT,
    file_size INTEGER,

    -- File-specific metadata (TEI files only)
    label TEXT,                        -- User-assigned label (can override doc_metadata.title)
    variant TEXT,                      -- Variant identifier (TEI files only, NULL for PDF)
    status TEXT,                       -- Status of the last revisionDesc change (TEI files only)
    last_revision TEXT,                -- Timestamp of the last revisionDesc change (TEI files only)

    -- Version management (TEI files only)
    version INTEGER DEFAULT 1,         -- Version number for TEI files (NULL for PDF)
    is_gold_standard BOOLEAN DEFAULT 0,-- Mark as gold standard/reference version

    -- Synchronization tracking (see sync-design.md for details)
    deleted BOOLEAN DEFAULT 0,         -- Soft delete marker (for sync, filter with WHERE deleted = 0)
    deleted_at TIMESTAMP,              -- When the file was moved to the trash
    deleted_by TEXT,                   -- Username of the user who deleted the file
    deletion_id TEXT,                  -- Id shared by the files of one delete request (restored together)
    local_modified_at TIMESTAMP,       -- When local file last changed (triggers sync)
    remote_version INTEGER,            -- Remote version when last synced
    sync_status TEXT DEFAULT 'synced', -- 'synced', 'modified', 'pending_upload', 'pending_delete', 'conflict'
    sync_hash TEXT,                    -- Content hash at last sync (for conflict detection)

    -- Timestamps
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    -- Ownership and lineage
    created_by TEXT,                   -- Username of the creator (NULL: managed by reviewers)
    parent_stable_id TEXT,             -- stable_id of the TEI version this version was derived from
    pdf_stable_id TEXT,                -- stable_id of the PDF this TEI version belongs to (TEI files only)

    -- Revision hash chain (TEI files only, computed from the content, see revision_hash.py)
    revision_hashes TEXT,              -- JSON array: hash of each teiHeader change, null if it has none
    text_hash TEXT,                    -- Chain value of the current text, NULL if the last change has no hash
    frozen_text_hash TEXT,             -- text_hash when the file was frozen (a version was copied from it)

    -- Document-level metadata (populated only for PDF files, inherited by TEI files)
    -- NULL for TEI files - use JOIN to get from PDF when needed
    doc_collections TEXT,              -- JSON array: ["corpus1", "corpus2"] (PDF only)
    doc_metadata TEXT,                 -- JSON object: {author, title, date, doi, ...} (PDF only)

    -- File-specific metadata (extraction method, custom fields, etc.)
    file_metadata TEXT                 -- JSON object: {extraction_method: "grobid", ...}
)
"""

# Sync metadata table
CREATE_SYNC_METADATA_TABLE = """
CREATE TABLE IF NOT EXISTS sync_metadata (
    key TEXT PRIMARY KEY,
    value TEXT,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
)
"""

# Document rules: per-user overrides of rule resources and the override each user selected
CREATE_RESOURCE_OVERRIDES_TABLE = """
CREATE TABLE IF NOT EXISTS resource_overrides (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    resource_key TEXT NOT NULL,
    owner TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    text TEXT NOT NULL,
    format TEXT NOT NULL,
    base_url TEXT NOT NULL,
    base_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
)
"""

CREATE_RESOURCE_SELECTION_TABLE = """
CREATE TABLE IF NOT EXISTS resource_selection (
    owner TEXT NOT NULL,
    kind TEXT NOT NULL,
    resource_key TEXT NOT NULL,
    override_id TEXT NOT NULL REFERENCES resource_overrides (id) ON DELETE CASCADE,
    PRIMARY KEY (owner, kind, resource_key)
)
"""

# All indexes for efficient queries
CREATE_INDEXES = [
    # Core indexes
    "CREATE INDEX IF NOT EXISTS idx_content_hash ON files(id)",  # Content hash lookups
    "CREATE INDEX IF NOT EXISTS idx_doc_id ON files(doc_id)",
    "CREATE INDEX IF NOT EXISTS idx_doc_id_type ON files(doc_id, file_type)",
    "CREATE INDEX IF NOT EXISTS idx_file_type ON files(file_type)",
    "CREATE INDEX IF NOT EXISTS idx_variant ON files(variant)",
    "CREATE INDEX IF NOT EXISTS idx_status ON files(status) WHERE status IS NOT NULL",
    "CREATE INDEX IF NOT EXISTS idx_last_revision ON files(last_revision) WHERE last_revision IS NOT NULL",
    "CREATE INDEX IF NOT EXISTS idx_created_at ON files(created_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_is_gold ON files(is_gold_standard) WHERE is_gold_standard = 1",
    "CREATE INDEX IF NOT EXISTS idx_created_by ON files(created_by)",
    "CREATE INDEX IF NOT EXISTS idx_parent_stable_id ON files(parent_stable_id)",
    "CREATE INDEX IF NOT EXISTS idx_pdf_stable_id ON files(pdf_stable_id)",

    # Sync-related indexes
    "CREATE INDEX IF NOT EXISTS idx_sync_status ON files(sync_status) WHERE sync_status != 'synced'",
    "CREATE INDEX IF NOT EXISTS idx_deleted ON files(deleted) WHERE deleted = 1",
    "CREATE INDEX IF NOT EXISTS idx_deletion_id ON files(deletion_id) WHERE deletion_id IS NOT NULL",
    "CREATE INDEX IF NOT EXISTS idx_local_modified ON files(local_modified_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_remote_version ON files(remote_version)",

    # Document rules
    "CREATE INDEX IF NOT EXISTS idx_resource_overrides_owner_key ON resource_overrides (owner, kind, resource_key)",
]

# Initial sync metadata
INITIAL_SYNC_METADATA = [
    ("last_sync_time", "1970-01-01T00:00:00Z"),
    ("remote_version", "0"),
    ("sync_in_progress", "0"),
    ("last_sync_summary", "{}"),
]


def initialize_database(conn: sqlite3.Connection, logger=None, db_path=None) -> None:
    """
    Initialize database schema with all tables and indexes.

    Creates the v1 baseline schema (see migrations/baseline.py):
    - files table
    - sync_metadata table
    - resource_overrides and resource_selection tables (document rules)
    - All necessary indexes
    - Initial sync metadata

    Refuses an existing database that predates the baseline. Also runs any
    pending migrations if db_path is provided.

    This function is idempotent - safe to call multiple times.

    Args:
        conn: SQLite database connection
        logger: Optional logger instance
        db_path: Optional path to database file (needed for migrations)

    Raises:
        sqlite3.Error: If database initialization fails
        BaselineSchemaError: If the database predates the v1 baseline schema
    """
    from .migrations.baseline import METADATA_BASELINE, add_trash_columns, check_baseline

    check_baseline(conn, "metadata.db", METADATA_BASELINE)
    try:
        cursor = conn.cursor()

        if logger:
            logger.info("Creating database tables...")

        # Create tables
        cursor.execute(CREATE_FILES_TABLE)
        if add_trash_columns(conn) and logger:
            logger.info("Added the trash columns to the files table")
        cursor.execute(CREATE_SYNC_METADATA_TABLE)
        cursor.execute(CREATE_RESOURCE_OVERRIDES_TABLE)
        cursor.execute(CREATE_RESOURCE_SELECTION_TABLE)

        # Create indexes
        for index_sql in CREATE_INDEXES:
            cursor.execute(index_sql)

        # Insert initial sync metadata (ignore if already exists)
        for key, value in INITIAL_SYNC_METADATA:
            cursor.execute(
                "INSERT OR IGNORE INTO sync_metadata (key, value) VALUES (?, ?)",
                (key, value)
            )

        conn.commit()

        if logger:
            logger.info("Database schema initialized successfully")

        # Run migrations if db_path provided
        if db_path:
            from pathlib import Path
            from .migration_runner import run_migrations_if_needed
            from .migrations.versions import METADATA_MIGRATIONS

            run_migrations_if_needed(
                db_path=Path(db_path),
                migrations=METADATA_MIGRATIONS,
                logger=logger
            )

    except sqlite3.Error as e:
        if logger:
            logger.error(f"Failed to initialize database: {e}")
        raise


def get_schema_version() -> str:
    """
    Get the current schema version.

    Returns:
        Schema version string

    Version history:
        1.0.0 - Initial schema with content-hash based IDs
        2.0.0 - Added stable_id field for permanent short IDs
        3.0.0 - Changed PRIMARY KEY from id (content hash) to stable_id
    """
    return "3.0.0"
