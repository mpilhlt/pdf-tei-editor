"""
Migration 016: Add the revision hash columns to the files table

Caches the revision hash chain of each TEI file in metadata.db, so that versions can be verified
without reading the files (see docs/history/2026-12/2026-12-17-revision-hash-verification.md).

Before: files has no revision hash columns.
After: files.revision_hashes, files.text_hash and files.frozen_text_hash exist. The first two are
computed from the stored content of every non-deleted TEI file. frozen_text_hash is set to
text_hash for the files that are frozen (a non-deleted file was copied from them).
"""

import json
import sqlite3

from fastapi_app.lib.core.migrations.base import Migration

COLUMNS = ("revision_hashes", "text_hash", "frozen_text_hash")


class Migration016AddRevisionHashColumns(Migration):
    """Add and backfill the revision hash columns of the files table."""

    @property
    def version(self) -> int:
        return 16

    @property
    def description(self) -> str:
        return "Add revision hash columns (revision_hashes, text_hash, frozen_text_hash) to files"

    def check_can_apply(self, conn: sqlite3.Connection) -> bool:
        columns = {row[1] for row in conn.execute("PRAGMA table_info(files)").fetchall()}
        if "id" not in columns:
            self.logger.info("Files table does not exist yet, skipping migration")
            return False
        if all(column in columns for column in COLUMNS):
            self.logger.info("Migration already applied (revision hash columns exist)")
            return False
        return True

    def upgrade(self, conn: sqlite3.Connection) -> None:
        columns = {row[1] for row in conn.execute("PRAGMA table_info(files)").fetchall()}
        for column in COLUMNS:
            if column not in columns:
                conn.execute(f"ALTER TABLE files ADD COLUMN {column} TEXT")
        self._populate(conn)

    def _populate(self, conn: sqlite3.Connection) -> None:
        from fastapi_app.lib.core.migrations.utils import get_file_storage_paths
        from fastapi_app.lib.utils.hash_utils import get_storage_path
        from fastapi_app.lib.utils.revision_hash import compute_hash_columns

        _, files_dir = get_file_storage_paths(conn)
        if not files_dir or not files_dir.exists():
            self.logger.debug(f"Files directory not found: {files_dir}, skipping data population")
            return

        rows = conn.execute("SELECT id, stable_id FROM files WHERE file_type = 'tei' AND deleted = 0").fetchall()
        count = 0
        for file_id, stable_id in rows:
            path = get_storage_path(files_dir, file_id, "tei")
            if not path.exists():
                continue
            hashes, text_hash = compute_hash_columns(path.read_bytes())
            conn.execute(
                "UPDATE files SET revision_hashes = ?, text_hash = ? WHERE stable_id = ?",
                (json.dumps(hashes), text_hash, stable_id),
            )
            count += 1
        conn.execute(
            "UPDATE files SET frozen_text_hash = text_hash WHERE file_type = 'tei' AND deleted = 0 AND stable_id IN (SELECT parent_stable_id FROM files WHERE parent_stable_id IS NOT NULL AND deleted = 0)"
        )
        self.logger.info(f"Computed revision hash columns for {count} TEI file(s)")

    def downgrade(self, conn: sqlite3.Connection) -> None:
        for column in COLUMNS:
            conn.execute(f"ALTER TABLE files DROP COLUMN {column}")
