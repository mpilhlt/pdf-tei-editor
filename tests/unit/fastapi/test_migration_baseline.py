"""
Tests for the v1 baseline schema check of the SQLite databases.

@testCovers fastapi_app/lib/core/migrations/baseline.py
@testCovers fastapi_app/lib/core/db_schema.py
@testCovers fastapi_app/lib/core/sessions.py
@testCovers fastapi_app/lib/core/locking.py
"""

import logging
import shutil
import sqlite3
import tempfile
import unittest
from pathlib import Path

from fastapi_app.lib.core.db_schema import initialize_database
from fastapi_app.lib.core.locking import init_locks_db
from fastapi_app.lib.core.migration_runner import reset_migration_cache
from fastapi_app.lib.core.migrations.baseline import (
    LOCKS_BASELINE,
    METADATA_BASELINE,
    SESSIONS_BASELINE,
    BaselineSchemaError,
    baseline_problems,
)
from fastapi_app.lib.core.sessions import SessionManager

# Schemas of databases from before the baseline migrations
OLD_FILES_TABLE = """
CREATE TABLE files (
    id TEXT PRIMARY KEY,
    stable_id TEXT,
    filename TEXT NOT NULL,
    doc_id TEXT NOT NULL,
    file_type TEXT NOT NULL,
    deleted BOOLEAN DEFAULT 0
)
"""
OLD_SESSIONS_TABLE = "CREATE TABLE sessions (session_id TEXT PRIMARY KEY, username TEXT NOT NULL, created_at REAL NOT NULL, last_access REAL NOT NULL)"
OLD_LOCKS_TABLE = "CREATE TABLE locks (file_hash TEXT PRIMARY KEY, session_id TEXT NOT NULL, acquired_at TIMESTAMP, updated_at TIMESTAMP)"


class TestBaselineSchema(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.logger = logging.getLogger("test_migration_baseline")
        self.logger.setLevel(logging.ERROR)
        reset_migration_cache()

    def tearDown(self):
        reset_migration_cache()
        shutil.rmtree(self.tmp)

    def _problems(self, name: str, requirement) -> list[str]:
        with sqlite3.connect(str(self.tmp / name)) as conn:
            return baseline_problems(conn, requirement)

    def test_new_databases_have_the_baseline_schema(self):
        db_path = self.tmp / "metadata.db"
        with sqlite3.connect(str(db_path)) as conn:
            initialize_database(conn, self.logger, db_path)
        SessionManager(self.tmp, self.logger)
        init_locks_db(self.tmp, self.logger, force=True)

        self.assertEqual(self._problems("metadata.db", METADATA_BASELINE), [])
        self.assertEqual(self._problems("sessions.db", SESSIONS_BASELINE), [])
        self.assertEqual(self._problems("locks.db", LOCKS_BASELINE), [])

    def test_initialization_is_idempotent(self):
        db_path = self.tmp / "metadata.db"
        for _ in range(2):
            with sqlite3.connect(str(db_path)) as conn:
                initialize_database(conn, self.logger, db_path)
            SessionManager(self.tmp, self.logger)
            init_locks_db(self.tmp, self.logger, force=True)
            reset_migration_cache()

    def test_old_metadata_db_is_refused(self):
        db_path = self.tmp / "metadata.db"
        with sqlite3.connect(str(db_path)) as conn:
            conn.execute(OLD_FILES_TABLE)
            with self.assertRaises(BaselineSchemaError) as ctx:
                initialize_database(conn, self.logger, db_path)
        message = str(ctx.exception)
        self.assertIn("metadata.db", message)
        self.assertIn("column files.status is missing", message)
        self.assertIn("primary key of files is id, not stable_id", message)
        self.assertIn("v0.92.0", message)

    def test_metadata_db_with_superseded_by_is_refused(self):
        db_path = self.tmp / "metadata.db"
        with sqlite3.connect(str(db_path)) as conn:
            initialize_database(conn, self.logger, db_path)
            conn.execute("ALTER TABLE files ADD COLUMN superseded_by TEXT")
        self.assertEqual(self._problems("metadata.db", METADATA_BASELINE), ["column files.superseded_by still exists"])

    def test_old_sessions_db_is_refused(self):
        with sqlite3.connect(str(self.tmp / "sessions.db")) as conn:
            conn.execute(OLD_SESSIONS_TABLE)
        with self.assertRaises(BaselineSchemaError) as ctx:
            SessionManager(self.tmp, self.logger)
        self.assertIn("column sessions.token_id is missing", str(ctx.exception))
        self.assertIn("table launch_tokens is missing", str(ctx.exception))

    def test_old_locks_db_is_refused(self):
        with sqlite3.connect(str(self.tmp / "locks.db")) as conn:
            conn.execute(OLD_LOCKS_TABLE)
        with self.assertRaises(BaselineSchemaError) as ctx:
            init_locks_db(self.tmp, self.logger, force=True)
        self.assertIn("column locks.file_hash still exists", str(ctx.exception))


if __name__ == "__main__":
    unittest.main()
