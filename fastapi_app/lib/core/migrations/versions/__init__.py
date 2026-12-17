"""
Database migration versions.

Each migration should be a separate file in this directory.

Migrations are organized by target database to avoid unnecessary checks
and log noise when running migrations on specific databases.

Migrations 001-015 are part of the v1 baseline schema (see ../baseline.py),
which the schema code of each database creates directly. New migrations
continue at version 016.
"""

from .m016_add_revision_hash_columns import Migration016AddRevisionHashColumns

# Migrations by target database
LOCKS_MIGRATIONS: list[type] = []

METADATA_MIGRATIONS: list[type] = [
    Migration016AddRevisionHashColumns,
]

SESSIONS_MIGRATIONS: list[type] = []

# Base schema is created by AccessTokenStore in access_tokens.py
ACCESS_TOKENS_MIGRATIONS: list[type] = []

# Base schema is created by initialize_permissions_schema() in permissions_db.py
PERMISSIONS_MIGRATIONS: list[type] = []

# All migrations in order (for tools that need the complete list)
ALL_MIGRATIONS: list[type] = [
    *LOCKS_MIGRATIONS,
    *METADATA_MIGRATIONS,
    *SESSIONS_MIGRATIONS,
    *ACCESS_TOKENS_MIGRATIONS,
    *PERMISSIONS_MIGRATIONS,
]

__all__ = [
    "ACCESS_TOKENS_MIGRATIONS",
    "ALL_MIGRATIONS",
    "LOCKS_MIGRATIONS",
    "METADATA_MIGRATIONS",
    "PERMISSIONS_MIGRATIONS",
    "SESSIONS_MIGRATIONS",
]
