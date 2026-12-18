"""
Storage of per-user preferences in `data/db/user-preferences.db`.

A preference is a JSON value stored under a namespaced key (`<plugin>.<name>`, e.g.
`inference-settings.favorites`) for one user. Unlike `UIStorage` in the browser, preferences
follow the user to every browser. Each user can only read and change their own preferences
(`/api/v1/users/me/preferences/{key}`). The garbage collection removes the preferences of
removed users; renaming a user moves them.
"""

import json
import logging
import re
import threading
from datetime import datetime, timezone
from pathlib import Path

from pydantic import JsonValue

from fastapi_app.config import get_settings
from fastapi_app.lib.core.db_utils import get_connection, init_database, transaction
from fastapi_app.lib.core.gc_registry import GcContext, GcResult, core_gc_prefix, register_gc_task
from fastapi_app.lib.permissions.user_utils import list_users

logger = logging.getLogger(__name__)

DB_FILE_NAME = "user-preferences.db"

# A key consists of at least two dot-separated parts of lowercase letters, digits and hyphens
KEY_PATTERN = re.compile(r"^[a-z0-9-]+(\.[a-z0-9-]+)+$")

# Largest serialized value in bytes; preferences are small settings, not file storage
MAX_VALUE_BYTES = 16 * 1024

PREFERENCES_SCHEMA = """
CREATE TABLE IF NOT EXISTS user_preference (
    username    TEXT NOT NULL,
    key         TEXT NOT NULL,
    value       TEXT NOT NULL,
    updated_at  TEXT NOT NULL,
    PRIMARY KEY (username, key)
);
"""


class PreferenceError(ValueError):
    """Raised for an invalid key or a value that is too large."""


def validate_key(key: str) -> None:
    """Raises PreferenceError if the key is not a namespaced key such as `inference-settings.favorites`."""
    if not KEY_PATTERN.match(key) or len(key) > 200:
        raise PreferenceError(f"Invalid preference key: {key!r}")


def serialize_value(value: JsonValue) -> str:
    """The value as JSON; raises PreferenceError if it exceeds MAX_VALUE_BYTES."""
    text = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    if len(text.encode("utf-8")) > MAX_VALUE_BYTES:
        raise PreferenceError(f"Preference value exceeds {MAX_VALUE_BYTES} bytes")
    return text


class UserPreferenceStore:
    """The preferences of all users."""

    def __init__(self, db_dir: Path):
        """
        Args:
            db_dir: Directory of the application databases
        """
        self.db_path = Path(db_dir) / DB_FILE_NAME
        init_database(self.db_path, PREFERENCES_SCHEMA, logger)

    def get(self, username: str, key: str) -> JsonValue:
        """The value of a preference of a user, or None if it is not set."""
        validate_key(key)
        row = get_connection(self.db_path).execute(
            "SELECT value FROM user_preference WHERE username = ? AND key = ?", (username, key)
        ).fetchone()
        return json.loads(row["value"]) if row else None

    def put(self, username: str, key: str, value: JsonValue) -> None:
        """Sets a preference of a user; a None value deletes it."""
        validate_key(key)
        if value is None:
            self.delete(username, key)
            return
        text = serialize_value(value)
        now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        with transaction(self.db_path) as conn:
            conn.execute(
                """
                INSERT INTO user_preference (username, key, value, updated_at) VALUES (?, ?, ?, ?)
                ON CONFLICT (username, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
                """,
                (username, key, text, now),
            )

    def delete(self, username: str, key: str) -> bool:
        """Deletes a preference of a user; returns False if it was not set."""
        validate_key(key)
        with transaction(self.db_path) as conn:
            cursor = conn.execute("DELETE FROM user_preference WHERE username = ? AND key = ?", (username, key))
            return cursor.rowcount > 0

    def usernames(self) -> set[str]:
        """The users who have preferences."""
        rows = get_connection(self.db_path).execute("SELECT DISTINCT username FROM user_preference").fetchall()
        return {row["username"] for row in rows}

    def count_of_users(self, usernames: set[str]) -> int:
        """The number of preferences of the given users."""
        if not usernames:
            return 0
        placeholders = ",".join("?" for _ in usernames)
        row = get_connection(self.db_path).execute(
            f"SELECT COUNT(*) AS n FROM user_preference WHERE username IN ({placeholders})", tuple(usernames)
        ).fetchone()
        return int(row["n"])

    def delete_of_users(self, usernames: set[str]) -> int:
        """Deletes the preferences of the given users; returns their number."""
        if not usernames:
            return 0
        placeholders = ",".join("?" for _ in usernames)
        with transaction(self.db_path) as conn:
            cursor = conn.execute(f"DELETE FROM user_preference WHERE username IN ({placeholders})", tuple(usernames))
            return cursor.rowcount

    def rename_user(self, old_username: str, new_username: str) -> int:
        """Moves the preferences of a user to a new username; returns their number."""
        with transaction(self.db_path) as conn:
            cursor = conn.execute(
                "UPDATE user_preference SET username = ? WHERE username = ?", (new_username, old_username)
            )
            return cursor.rowcount


_stores: dict[str, UserPreferenceStore] = {}
_stores_lock = threading.Lock()


def get_user_preference_store(db_dir: Path | None = None) -> UserPreferenceStore:
    """The preference store of a db directory (default: the configured one)."""
    db_dir = Path(db_dir or get_settings().db_dir)
    with _stores_lock:
        store = _stores.get(str(db_dir))
        if store is None:
            store = UserPreferenceStore(db_dir)
            _stores[str(db_dir)] = store
        return store


def reset_user_preference_stores() -> None:
    """Forgets the store singletons (tests)."""
    with _stores_lock:
        _stores.clear()


def collect_user_preference_garbage(ctx: GcContext) -> GcResult:
    """GC task: removes the preferences of removed users."""
    store = get_user_preference_store(ctx.db_dir)
    existing_users = {u["username"] for u in list_users(ctx.db_dir) if u.get("username")}
    removed_users = store.usernames() - existing_users
    count = store.count_of_users(removed_users) if ctx.dry_run else store.delete_of_users(removed_users)
    return GcResult(items_deleted=count, details={"removed_user_preferences": count})


def register_user_preference_gc_task() -> None:
    """Registers the cleanup of the preferences of removed users."""
    register_gc_task("user-preferences", "User preferences", collect_user_preference_garbage, order=620, i18n_prefix=core_gc_prefix("user-preferences"))


register_user_preference_gc_task()
