"""
Migration 016: Trash columns of the files table (#126)

Deleted files are kept in a trash until they are restored or purged. A soft delete now keeps the
stored content (its storage reference is released when the file is purged) and records when, by
whom and in which delete request the file was deleted.

Before: files has no deleted_at, deleted_by, deletion_id columns; a soft delete released the
storage reference of the file, so the content of a deleted file is gone unless other rows share it.

After:
- files.deleted_at, files.deleted_by, files.deletion_id exist (deletion_id indexed)
- Deleted rows get deleted_at = updated_at and one deletion_id per document and deletion time
- Deleted rows whose content still has a storage reference entry hold a reference again, so that
  the content stays until they are purged. Rows whose content is gone stay in the trash; they
  cannot be restored, only purged.
"""

import sqlite3

from fastapi_app.lib.core.migrations.base import Migration

NEW_COLUMNS = {"deleted_at": "TIMESTAMP", "deleted_by": "TEXT", "deletion_id": "TEXT"}


class Migration016TrashColumns(Migration):
    """Add the trash columns and keep the content of deleted files."""

    @property
    def version(self) -> int:
        return 16

    @property
    def description(self) -> str:
        return "Add deleted_at, deleted_by, deletion_id to files; deleted files keep their storage reference"

    def check_can_apply(self, conn: sqlite3.Connection) -> bool:
        columns = {row[1] for row in conn.execute("PRAGMA table_info(files)").fetchall()}
        if "id" not in columns:
            self.logger.info("Files table does not exist yet, skipping migration")
            return False
        index = conn.execute(
            "SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'idx_deletion_id'"
        ).fetchone()
        return not (set(NEW_COLUMNS) <= columns and index)

    def upgrade(self, conn: sqlite3.Connection) -> None:
        columns = {row[1] for row in conn.execute("PRAGMA table_info(files)").fetchall()}
        for name, sql_type in NEW_COLUMNS.items():
            if name not in columns:
                self.logger.info(f"Adding {name} column to files table")
                conn.execute(f"ALTER TABLE files ADD COLUMN {name} {sql_type}")
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_deletion_id ON files(deletion_id) WHERE deletion_id IS NOT NULL"
        )
        updated = conn.execute(
            """
            UPDATE files
            SET deleted_at = COALESCE(deleted_at, updated_at),
                deletion_id = COALESCE(deletion_id, 'legacy:' || doc_id || '@' || updated_at)
            WHERE deleted = 1
            """
        ).rowcount
        if updated:
            self.logger.info(f"Recorded the deletion time of {updated} deleted file(s)")
        has_refs = conn.execute(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'storage_refs'"
        ).fetchone()
        if not has_refs:
            return
        restored = conn.execute(
            """
            UPDATE storage_refs
            SET ref_count = ref_count + (SELECT COUNT(*) FROM files f WHERE f.id = storage_refs.file_hash AND f.deleted = 1),
                updated_at = CURRENT_TIMESTAMP
            WHERE file_hash IN (SELECT id FROM files WHERE deleted = 1)
            """
        ).rowcount
        if restored:
            self.logger.info(f"Deleted files keep the content of {restored} stored file(s) until they are purged")

    def downgrade(self, conn: sqlite3.Connection) -> None:
        conn.execute("DROP INDEX IF EXISTS idx_deletion_id")
        for name in NEW_COLUMNS:
            conn.execute(f"ALTER TABLE files DROP COLUMN {name}")
