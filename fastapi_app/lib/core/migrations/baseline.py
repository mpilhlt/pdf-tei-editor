"""
The v1 baseline schema of the SQLite databases.

The schema code of each database (`db_schema.py`, `sessions.py`, `locking.py`)
creates the v1 baseline directly. Databases created by older releases reached
it through migrations 001-015, which are no longer shipped. Before the schema
code runs on an existing database, `check_baseline()` verifies that the
database has the baseline schema and refuses to open it otherwise, since the
current code would fail on it in less obvious ways.

The baseline also contains the trash columns of the files table (#126), which
the v0.92-v0.99 releases did not have: `add_trash_columns()` adds them to a
database of these releases when it is opened.

New migrations continue at version 016.
"""

import sqlite3
from dataclasses import dataclass, field

BASELINE_VERSION = 15
"""Last migration version contained in the baseline"""

FIRST_RELEASE_WITH_BASELINE_MIGRATIONS = "v0.92.0"
"""First release that ships all migrations up to BASELINE_VERSION"""

LAST_RELEASE_WITH_BASELINE_MIGRATIONS = "v0.99"
"""Last release line that ships migrations 001 to BASELINE_VERSION"""


class BaselineSchemaError(RuntimeError):
    """An existing database does not have the v1 baseline schema."""


@dataclass(frozen=True)
class TableRequirement:
    """
    What the baseline requires of one table of an existing database.

    Attributes:
        table: Table name
        columns: Columns the table must have
        absent_columns: Columns that older schemas had and the baseline dropped
        primary_key: Name of the single primary key column, if it changed in a migration
    """

    table: str
    columns: frozenset[str] = field(default_factory=frozenset)
    absent_columns: frozenset[str] = field(default_factory=frozenset)
    primary_key: str | None = None


@dataclass(frozen=True)
class BaselineRequirement:
    """
    What the baseline requires of an existing database.

    Attributes:
        main_table: The table whose presence makes a database "existing"; a database without it is new
        tables: Requirements per table
    """

    main_table: str
    tables: tuple[TableRequirement, ...]


METADATA_BASELINE = BaselineRequirement(
    main_table="files",
    tables=(
        TableRequirement(
            table="files",
            columns=frozenset({"status", "last_revision", "created_by", "parent_stable_id", "pdf_stable_id"}),
            absent_columns=frozenset({"superseded_by"}),
            primary_key="stable_id",
        ),
        TableRequirement(table="resource_overrides"),
        TableRequirement(table="resource_selection"),
    ),
)

SESSIONS_BASELINE = BaselineRequirement(
    main_table="sessions",
    tables=(
        TableRequirement(table="sessions", columns=frozenset({"token_id", "expires_at"})),
        TableRequirement(table="launch_tokens"),
    ),
)

LOCKS_BASELINE = BaselineRequirement(
    main_table="locks",
    tables=(
        TableRequirement(table="locks", columns=frozenset({"file_id"}), absent_columns=frozenset({"file_hash"})),
    ),
)


def _table_exists(conn: sqlite3.Connection, table: str) -> bool:
    row = conn.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", (table,)).fetchone()
    return row is not None


def baseline_problems(conn: sqlite3.Connection, requirement: BaselineRequirement) -> list[str]:
    """
    List how an existing database differs from the baseline.

    Args:
        conn: Connection to the database
        requirement: Baseline requirement of the database

    Returns:
        One message per difference; empty if the database is new or has the baseline schema
    """
    if not _table_exists(conn, requirement.main_table):
        return []
    problems: list[str] = []
    for table in requirement.tables:
        if not _table_exists(conn, table.table):
            problems.append(f"table {table.table} is missing")
            continue
        info = conn.execute(f'PRAGMA table_info("{table.table}")').fetchall()
        columns = {row[1] for row in info}
        for column in sorted(table.columns - columns):
            problems.append(f"column {table.table}.{column} is missing")
        for column in sorted(table.absent_columns & columns):
            problems.append(f"column {table.table}.{column} still exists")
        if table.primary_key is not None:
            primary_keys = [row[1] for row in info if row[5]]
            if primary_keys != [table.primary_key]:
                problems.append(f"primary key of {table.table} is {', '.join(primary_keys) or 'missing'}, not {table.primary_key}")
    return problems


def check_baseline(conn: sqlite3.Connection, db_name: str, requirement: BaselineRequirement) -> None:
    """
    Refuse an existing database that does not have the baseline schema.

    Args:
        conn: Connection to the database
        db_name: File name of the database, for the error message
        requirement: Baseline requirement of the database

    Raises:
        BaselineSchemaError: If the database predates the baseline
    """
    problems = baseline_problems(conn, requirement)
    if problems:
        raise BaselineSchemaError(
            f"{db_name} was created by an older release and has not run all database migrations up to {BASELINE_VERSION:03d} ({'; '.join(problems)}). This release no longer contains these migrations. Start the instance once with a release from {FIRST_RELEASE_WITH_BASELINE_MIGRATIONS} to {LAST_RELEASE_WITH_BASELINE_MIGRATIONS}.x on the same data directory, then upgrade again."
        )


TRASH_COLUMNS: dict[str, str] = {"deleted_at": "TIMESTAMP", "deleted_by": "TEXT", "deletion_id": "TEXT"}
"""Trash columns of the files table and their types"""


def add_trash_columns(conn: sqlite3.Connection) -> bool:
    """
    Add the trash columns to the files table of a database from the v0.92-v0.99 releases.

    Those releases released the storage reference of a file when it was deleted. Deleted rows get
    `deleted_at = updated_at` and one `deletion_id` per document and deletion time, and those whose
    content still has a storage reference entry hold a reference again, so that the content stays
    until they are purged. Rows whose content is gone stay in the trash; they can only be purged.
    Does nothing if the columns exist or the files table does not.

    Args:
        conn: Connection to metadata.db; the caller commits

    Returns:
        True if the columns were added
    """
    if not _table_exists(conn, "files"):
        return False
    columns = {row[1] for row in conn.execute("PRAGMA table_info(files)").fetchall()}
    if set(TRASH_COLUMNS) <= columns:
        return False
    for name, sql_type in TRASH_COLUMNS.items():
        if name not in columns:
            conn.execute(f"ALTER TABLE files ADD COLUMN {name} {sql_type}")
    conn.execute(
        """
        UPDATE files
        SET deleted_at = COALESCE(deleted_at, updated_at),
            deletion_id = COALESCE(deletion_id, 'legacy:' || doc_id || '@' || updated_at)
        WHERE deleted = 1
        """
    )
    if _table_exists(conn, "storage_refs"):
        conn.execute(
            """
            UPDATE storage_refs
            SET ref_count = ref_count + (SELECT COUNT(*) FROM files f WHERE f.id = storage_refs.file_hash AND f.deleted = 1),
                updated_at = CURRENT_TIMESTAMP
            WHERE file_hash IN (SELECT id FROM files WHERE deleted = 1)
            """
        )
    return True
