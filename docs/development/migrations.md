# Database Migrations

This document describes the database migration infrastructure for managing schema changes in the PDF-TEI Editor.

## Overview

The migration system provides a robust, versioned approach to database schema evolution with:

- **Versioned migrations** - Sequential migration scripts with version numbers
- **Automatic backups** - Database is backed up before each migration
- **Transactional safety** - Migrations run in transactions with automatic rollback on failure
- **Idempotent operations** - Safe to run multiple times
- **Rollback support** - Can revert migrations if needed
- **Migration history** - Tracks which migrations have been applied

## v1 Baseline Schema

The schema code of each database creates the v1 baseline schema directly: `fastapi_app/lib/core/db_schema.py` (metadata.db), `SESSIONS_SCHEMA` in `fastapi_app/lib/core/sessions.py` (sessions.db) and `init_locks_db()` in `fastapi_app/lib/core/locking.py` (locks.db). The baseline contains everything up to migration 015 and the trash columns of `files` (`deleted_at`, `deleted_by`, `deletion_id`). `add_trash_columns()` in `baseline.py` adds these columns to a metadata.db of the v0.92–v0.99 releases when it is opened, records the deletion time of deleted rows and restores their storage references. The migration lists are empty, and new migrations continue at version 016.

Before the schema code runs on an existing database, `check_baseline()` in `fastapi_app/lib/core/migrations/baseline.py` compares its tables and columns with the requirement of the database (`METADATA_BASELINE`, `SESSIONS_BASELINE`, `LOCKS_BASELINE`) and raises `BaselineSchemaError` if they differ, so the server does not start on a database the current code cannot read. The error names the releases (v0.92.0 to v0.99.x) that bring such a database to the baseline: start the instance once with one of them on the same data directory, then upgrade. A database without the main table of the requirement counts as new.

When a migration changes the schema, change the schema code too, so that new databases get the new schema directly, and update the baseline requirement only if databases without the change must be refused.

## Architecture

The migration infrastructure is located in `fastapi_app/lib/core/migrations/`:

```text
fastapi_app/lib/core/migrations/
├── __init__.py              # Public API exports
├── base.py                  # Migration base class
├── baseline.py              # v1 baseline schema requirements, check_baseline()
├── manager.py               # MigrationManager for running migrations
├── utils.py                 # Helpers shared by migrations
├── tests/                   # Manual migration tests (not run in CI), test_migration_XXX.py
└── versions/                # Individual migration files
    ├── __init__.py          # Migration lists per database
    └── mXXX_description.py  # One file per migration, from m016
```

## Creating a Migration

### 1. Create a Migration File

Create a new file in `fastapi_app/lib/core/migrations/versions/` with the naming pattern `mXXX_description.py`:

```python
"""
Migration XXX: Brief description

Detailed description of what this migration does and why.

Before: Description of old schema
After: Description of new schema
"""

import sqlite3
from ..base import Migration


class MigrationXXX_Description(Migration):
    """
    One-line summary of the migration.

    Details about the migration, what it changes, and any caveats.
    """

    @property
    def version(self) -> int:
        """Migration version number (must be unique and sequential)."""
        return XXX

    @property
    def description(self) -> str:
        """Human-readable description."""
        return "Brief description of what this migration does"

    def check_can_apply(self, conn: sqlite3.Connection) -> bool:
        """
        Optional: Check if migration can be applied.

        Returns False if migration is not applicable (already applied,
        prerequisites not met, etc.).

        Args:
            conn: SQLite connection

        Returns:
            True if migration should be applied, False to skip
        """
        # Example: Check if a column exists
        cursor = conn.execute("PRAGMA table_info(my_table)")
        columns = {row[1] for row in cursor.fetchall()}

        # Skip if already migrated
        if "new_column" in columns:
            self.logger.info("Migration already applied")
            return False

        return True

    def upgrade(self, conn: sqlite3.Connection) -> None:
        """
        Apply the migration.

        This runs within a transaction - if it raises an exception,
        all changes will be rolled back automatically.

        Args:
            conn: SQLite connection (in transaction)

        Raises:
            Exception: If migration fails
        """
        self.logger.info("Applying migration XXX")

        # Example: Add a new column
        conn.execute("""
            ALTER TABLE my_table
            ADD COLUMN new_column TEXT
        """)

        self.logger.info("Migration XXX complete")

    def downgrade(self, conn: sqlite3.Connection) -> None:
        """
        Revert the migration.

        This runs within a transaction - if it raises an exception,
        all changes will be rolled back automatically.

        Args:
            conn: SQLite connection (in transaction)

        Raises:
            Exception: If rollback fails
        """
        self.logger.info("Reverting migration XXX")

        # Example: Remove the column (SQLite requires table recreation)
        conn.execute("""
            CREATE TABLE my_table_new AS
            SELECT col1, col2 FROM my_table
        """)
        conn.execute("DROP TABLE my_table")
        conn.execute("ALTER TABLE my_table_new RENAME TO my_table")

        self.logger.info("Migration XXX reverted")
```

### 2. Register the Migration

Add your migration to `fastapi_app/lib/core/migrations/versions/__init__.py` in the appropriate database-specific list:

```python
from .mXXX_description import MigrationXXX_Description

# Migrations by target database
METADATA_MIGRATIONS: list[type] = [
    MigrationXXX_Description,  # Add your migration to the correct list
]
```

`ALL_MIGRATIONS` collects the database-specific lists.

**Important:** Add migrations to the database-specific list that matches their target database (`LOCKS_MIGRATIONS`, `METADATA_MIGRATIONS`, `SESSIONS_MIGRATIONS`, `ACCESS_TOKENS_MIGRATIONS`, `PERMISSIONS_MIGRATIONS`). This prevents unnecessary migration checks and log noise. Version numbers are global across all lists and continue after the baseline (015).

### 3. Test the Migration

Create comprehensive tests in `fastapi_app/lib/core/migrations/tests/`:

**IMPORTANT:** Migration tests should NOT be part of the main test suite. They are for manual verification only and should be placed in the migration directory structure.

```python
"""
Unit tests for migration XXX.

@testCovers fastapi_app/lib/core/migrations/versions/mXXX_description.py
"""

import logging
import unittest
import sqlite3
import tempfile
from pathlib import Path

from fastapi_app.lib.core.migrations import MigrationManager
from fastapi_app.lib.core.migrations.versions.mXXX_description import MigrationXXX_Description


class TestMigrationXXX(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.mkdtemp()
        self.db_path = Path(self.temp_dir) / "test.db"
        # Create logger configured to suppress expected warnings
        self.logger = logging.getLogger("test_migration_XXX")
        self.logger.setLevel(logging.ERROR)  # Suppress INFO and WARNING

    def tearDown(self):
        import shutil
        if Path(self.temp_dir).exists():
            shutil.rmtree(self.temp_dir)

    def test_migration_applies_successfully(self):
        # Create database with old schema
        with sqlite3.connect(str(self.db_path)) as conn:
            conn.execute("CREATE TABLE my_table (col1 TEXT, col2 TEXT)")
            conn.commit()

        # Run migration
        manager = MigrationManager(self.db_path, self.logger)
        manager.register_migration(MigrationXXX_Description(self.logger))
        applied = manager.run_migrations(skip_backup=True)

        self.assertEqual(applied, 1)

        # Verify new schema
        with sqlite3.connect(str(self.db_path)) as conn:
            cursor = conn.execute("PRAGMA table_info(my_table)")
            columns = {row[1] for row in cursor.fetchall()}
            self.assertIn("new_column", columns)

    def test_migration_is_idempotent(self):
        # Run migration twice
        manager = MigrationManager(self.db_path, self.logger)
        manager.register_migration(MigrationXXX_Description(self.logger))

        applied1 = manager.run_migrations(skip_backup=True)
        applied2 = manager.run_migrations(skip_backup=True)

        self.assertEqual(applied1, 1)
        self.assertEqual(applied2, 0)  # Not re-applied
```

Save this file as `fastapi_app/lib/core/migrations/tests/test_migration_XXX.py`.

To run the migration tests manually:

```bash
# Run specific migration test
uv run python -m pytest fastapi_app/lib/core/migrations/tests/test_migration_XXX.py -v

# Run all migration tests
uv run python -m pytest fastapi_app/lib/core/migrations/tests/ -v
```

## Running Migrations

### Automatic Migration (Recommended)

Migrations run automatically when the application starts for all databases. This is handled by the centralized migration runner.

If you're adding a new database, see [Adding New Databases](adding-new-databases.md) for how to integrate automatic migrations.

### Manual Migration (CLI)

Use the `bin/migrations/run-migration.py` script to run migrations manually:

```bash
# Run all pending migrations (default: data/db/metadata.db)
uv run python bin/migrations/run-migration.py --db-path data/db/metadata.db

# Show which migrations would run
uv run python bin/migrations/run-migration.py --dry-run
```

### Manual Migration (Python)

For advanced use cases, you can run migrations programmatically using the centralized runner:

```python
from pathlib import Path
from fastapi_app.lib.core.migration_runner import run_migrations_if_needed
from fastapi_app.lib.core.migrations.versions import METADATA_MIGRATIONS
import logging

logger = logging.getLogger(__name__)
db_path = Path("data/db/metadata.db")

# Run migrations (idempotent - safe to call multiple times)
applied = run_migrations_if_needed(
    db_path=db_path,
    migrations=METADATA_MIGRATIONS,  # Use database-specific migration list
    logger=logger
)
print(f"Applied {applied} migrations")
```

Or use the MigrationManager directly for more control:

```python
from pathlib import Path
from fastapi_app.lib.core.migrations import MigrationManager
from fastapi_app.lib.core.migrations.versions import METADATA_MIGRATIONS
import logging

logger = logging.getLogger(__name__)
db_path = Path("data/db/metadata.db")

# Initialize manager
manager = MigrationManager(db_path, logger)

# Register migrations for this database
for migration_class in METADATA_MIGRATIONS:
    manager.register_migration(migration_class(logger))

# Run all pending migrations
applied = manager.run_migrations()
print(f"Applied {applied} migrations")

# View migration history
history = manager.get_migration_history()
for record in history:
    print(f"Version {record['version']}: {record['description']}")
    print(f"  Applied: {record['applied_at']}")
    print(f"  Success: {record['success']}")
```

## Migration Best Practices

### DO

1. **Use sequential version numbers** - Increment by 1, starting after the baseline (016)
2. **Make migrations idempotent** - Use `check_can_apply()` to skip if already applied
3. **Use `IF NOT EXISTS` clauses** - For CREATE TABLE, CREATE INDEX, etc.
4. **Test thoroughly** - Write unit tests for upgrade and downgrade
5. **Document changes** - Include clear descriptions and comments
6. **Keep migrations focused** - One logical change per migration
7. **Use transactions** - Migrations automatically run in transactions
8. **Handle data migration** - If changing data format, include data transformation

### DON'T

1. **Don't modify old migrations** - Once deployed, migrations are immutable
2. **Don't reuse version numbers** - They are global across all databases
3. **Don't delete migrations** - Only a new baseline replaces them (see [v1 Baseline Schema](#v1-baseline-schema))
4. **Don't assume order** - Don't rely on migrations running in a specific environment
5. **Don't make breaking changes without migration** - Always provide upgrade path

### SQLite-Specific Considerations

SQLite has some limitations compared to other databases:

1. **No ALTER TABLE DROP COLUMN** (SQLite before 3.35) - Must recreate table:

   ```python
   # Create new table without column
   conn.execute("CREATE TABLE new_table AS SELECT col1, col2 FROM old_table")
   conn.execute("DROP TABLE old_table")
   conn.execute("ALTER TABLE new_table RENAME TO old_table")
   # Recreate indexes
   ```

2. **No ALTER TABLE RENAME COLUMN** (older SQLite) - Must recreate table:

   ```python
   # Create new table with new column name
   conn.execute("CREATE TABLE new_table (new_name TEXT, other_col TEXT)")
   conn.execute("INSERT INTO new_table SELECT old_name, other_col FROM old_table")
   conn.execute("DROP TABLE old_table")
   conn.execute("ALTER TABLE new_table RENAME TO old_table")
   ```

3. **Foreign key constraints** - Disabled by default, must enable:

   ```python
   conn.execute("PRAGMA foreign_keys = ON")
   ```

## Troubleshooting

### Migration Fails

If a migration fails:

1. **Check the logs** - Migration errors are logged with full stack traces
2. **Review the backup** - A backup is created before each migration run
3. **Check migration history** - Failed migrations are recorded with `success=0`
4. **Fix and retry** - Fix the migration code and restart the application

### Restore from Backup

Backups are created in the same directory as the database:

```bash
# Backups are named: {db_name}_backup_{timestamp}.db
ls data/db/locks_backup_*.db

# To restore:
cp data/db/locks_backup_20231219_120000.db data/db/locks.db
```

Garbage collection (task `migration-backups`) keeps the newest backup of each database and deletes the older ones once they are older than the trash retention (or the `deleted_before` of the run), with their `-wal`, `-shm` and `-journal` files. Name generation and matching are in `fastapi_app/lib/core/migrations/backups.py`.

### Manual Rollback

To rollback a migration manually:

```python
from fastapi_app.lib.core.migrations import MigrationManager

manager = MigrationManager(db_path, logger)
# Register migrations...

# Rollback to version 1 (removes migrations 2, 3, etc.)
rolled_back = manager.rollback_migration(target_version=1)
print(f"Rolled back {rolled_back} migrations")
```

### Clear Migration History

To reset migration history (destructive - use with caution):

```python
import sqlite3

with sqlite3.connect("data/db/locks.db") as conn:
    conn.execute("DROP TABLE IF EXISTS migration_history")
    conn.commit()
```

## Migration Workflow

1. **Development:**
   - Create migration file
   - Write upgrade and downgrade methods
   - Add to the appropriate database-specific migration list AND `ALL_MIGRATIONS`
   - Write tests
   - Test locally

2. **Testing:**
   - Run unit tests
   - Test on development database
   - Verify rollback works
   - Test with existing data

3. **Deployment:**
   - Commit migration to repository
   - Migration runs automatically on server startup
   - Monitor logs for successful application
   - Keep backup available for 30 days

4. **Post-Deployment:**
   - Verify migration applied successfully
   - Monitor application for issues
   - Keep rollback plan ready

## Data Migrations vs. Schema Migrations

This document describes **database schema migrations** - versioned changes to database structure (tables, columns, indexes).

**Data migrations** are different - they update file contents or data format without changing database schema. Data migrations:

- Live in `bin/migrations/` directory (not `fastapi_app/lib/core/migrations/versions/`)
- Run manually via command line (not automatically on startup)
- Update file contents in content-addressed storage
- Don't use the `Migration` base class or `MigrationManager`
- May change content hashes, requiring database record updates to point to new hashes

### Available Data Migrations

The scripts in `bin/migrations/` and their purpose are listed in `bin/migrations/README.md` (e.g. `migrate-tei-header-layout.py`, `fix-doc-ids.py`, `update-tei-metadata.py`, `encrypt-masked-config-values.py`).

## Future Enhancements

Potential improvements to the migration system:

- Better conflict detection for concurrent migrations
- Schema version tracking in application
- Migration performance metrics
- Web UI for migration management
