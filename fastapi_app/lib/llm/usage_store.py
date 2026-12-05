"""
Storage of the LLM inference usage in `data/db/inference_usage.db` (see usage.py).

`inference_call` has one row per call. `rate_limit_state` keeps the last rate-limit headers per
provider and model: with a shared key they are the same for every user (`scope` is empty), with a
user's own key they are the user's (`scope` is the username).

Rows older than `llm.usage.retention-days` (0 keeps all) are deleted at startup and, while the
server runs, at most once a day when a call is recorded.
"""

import json
import logging
import threading
import time
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi_app.config import get_settings
from fastapi_app.lib.core.db_utils import get_connection, init_database, transaction

from .usage import InferenceCall, SYSTEM_USER

logger = logging.getLogger(__name__)

DB_FILE_NAME = "inference_usage.db"

RETENTION_CONFIG_KEY = "llm.usage.retention-days"
RETENTION_ENV_VAR = "LLM_USAGE_RETENTION_DAYS"
DEFAULT_RETENTION_DAYS = 730

#: Seconds between two prunings while the server runs
PRUNE_INTERVAL_SECONDS = 24 * 60 * 60

#: Shared-key scope of `rate_limit_state`
SHARED_SCOPE = ""

USAGE_SCHEMA = """
CREATE TABLE IF NOT EXISTS inference_call (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at        TEXT NOT NULL,
    username          TEXT NOT NULL,
    provider_id       TEXT NOT NULL,
    model_id          TEXT NOT NULL,
    mode              TEXT NOT NULL,
    image_count       INTEGER NOT NULL DEFAULT 0,
    feature           TEXT,
    stable_id         TEXT,
    prompt_tokens     INTEGER,
    completion_tokens INTEGER,
    total_tokens      INTEGER,
    attempts          INTEGER NOT NULL DEFAULT 0,
    outcome           TEXT NOT NULL,
    duration_ms       INTEGER NOT NULL,
    own_key           INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_inference_call_user ON inference_call(username, created_at);
CREATE INDEX IF NOT EXISTS idx_inference_call_created ON inference_call(created_at);
CREATE INDEX IF NOT EXISTS idx_inference_call_stable_id ON inference_call(stable_id);

CREATE TABLE IF NOT EXISTS rate_limit_state (
    scope       TEXT NOT NULL,
    provider_id TEXT NOT NULL,
    model_id    TEXT NOT NULL,
    headers     TEXT NOT NULL,
    updated_at  TEXT NOT NULL,
    PRIMARY KEY (scope, provider_id, model_id)
);
"""


def _iso(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def now_iso() -> str:
    """The current time as an ISO timestamp in UTC."""
    return _iso(datetime.now(timezone.utc))


@dataclass(frozen=True)
class UsageTotal:
    """The calls of one provider, model and mode in a period."""

    provider_id: str
    model_id: str
    mode: str
    requests: int
    failed: int
    images: int
    prompt_tokens: int
    completion_tokens: int
    total_tokens: int
    #: Calls whose service reported no token counts
    without_tokens: int


@dataclass(frozen=True)
class RateLimitState:
    """The last rate-limit headers of a provider and model."""

    provider_id: str
    model_id: str
    own_key: bool
    headers: dict[str, str]
    updated_at: str


class InferenceUsageStore:
    """The usage database of one db directory. Thread-safe through SQLite transactions."""

    def __init__(self, db_dir: Path):
        self.db_path = Path(db_dir) / DB_FILE_NAME
        init_database(self.db_path, USAGE_SCHEMA, logger)
        self._last_pruned = 0.0

    def record(self, call: InferenceCall) -> None:
        """Store a finished call and, if it brought rate-limit headers, the last rate-limit state."""
        created_at = now_iso()
        usage = call.usage
        with transaction(self.db_path) as conn:
            conn.execute(
                "INSERT INTO inference_call (created_at, username, provider_id, model_id, mode, image_count, feature, stable_id, prompt_tokens, completion_tokens, total_tokens, attempts, outcome, duration_ms, own_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    created_at, call.username, call.provider_id, call.model_id, call.mode, call.image_count,
                    call.context.feature, call.context.stable_id, usage.prompt_tokens, usage.completion_tokens,
                    usage.total_tokens, usage.attempts, call.outcome, call.duration_ms, int(call.own_key),
                ),
            )
            if usage.rate_limit_headers:
                scope = call.username if call.own_key else SHARED_SCOPE
                conn.execute(
                    "INSERT OR REPLACE INTO rate_limit_state (scope, provider_id, model_id, headers, updated_at) VALUES (?, ?, ?, ?, ?)",
                    (scope, call.provider_id, call.model_id, json.dumps(usage.rate_limit_headers), created_at),
                )
        if time.monotonic() - self._last_pruned > PRUNE_INTERVAL_SECONDS:
            self.prune_expired()

    def totals(self, username: str | None, since: datetime | None) -> list[UsageTotal]:
        """The calls per provider, model and mode since a time (None: all), of one user or (None) of all users."""
        clauses: list[str] = []
        params: list[str] = []
        if username is not None:
            clauses.append("username = ?")
            params.append(username)
        if since is not None:
            clauses.append("created_at >= ?")
            params.append(_iso(since))
        where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        rows = get_connection(self.db_path).execute(
            f"""SELECT provider_id, model_id, mode, COUNT(*) AS requests,
                       SUM(outcome != 'ok') AS failed, SUM(image_count) AS images,
                       COALESCE(SUM(prompt_tokens), 0) AS prompt_tokens,
                       COALESCE(SUM(completion_tokens), 0) AS completion_tokens,
                       COALESCE(SUM(total_tokens), 0) AS total_tokens,
                       SUM(total_tokens IS NULL) AS without_tokens
                FROM inference_call {where}
                GROUP BY provider_id, model_id, mode
                ORDER BY requests DESC, provider_id, model_id, mode""",
            params,
        ).fetchall()
        return [
            UsageTotal(
                provider_id=row["provider_id"], model_id=row["model_id"], mode=row["mode"], requests=row["requests"],
                failed=row["failed"] or 0, images=row["images"] or 0, prompt_tokens=row["prompt_tokens"],
                completion_tokens=row["completion_tokens"], total_tokens=row["total_tokens"],
                without_tokens=row["without_tokens"] or 0,
            )
            for row in rows
        ]

    def rate_limits(self, username: str | None) -> list[RateLimitState]:
        """The last rate-limit state of the shared keys and, for a user, of their own keys (None: of all users)."""
        if username is None:
            rows = get_connection(self.db_path).execute(
                "SELECT * FROM rate_limit_state ORDER BY provider_id, model_id, scope"
            ).fetchall()
        else:
            rows = get_connection(self.db_path).execute(
                "SELECT * FROM rate_limit_state WHERE scope IN (?, ?) ORDER BY provider_id, model_id, scope",
                (SHARED_SCOPE, username),
            ).fetchall()
        return [
            RateLimitState(
                provider_id=row["provider_id"], model_id=row["model_id"], own_key=row["scope"] != SHARED_SCOPE,
                headers=json.loads(row["headers"]), updated_at=row["updated_at"],
            )
            for row in rows
        ]

    def usernames(self) -> list[str]:
        """The users with recorded calls, sorted, `SYSTEM_USER` last."""
        rows = get_connection(self.db_path).execute("SELECT DISTINCT username FROM inference_call ORDER BY username").fetchall()
        names = [row["username"] for row in rows]
        return sorted(name for name in names if name != SYSTEM_USER) + ([SYSTEM_USER] if SYSTEM_USER in names else [])

    def has_calls(self, username: str) -> bool:
        """Whether the user has recorded calls."""
        row = get_connection(self.db_path).execute("SELECT 1 FROM inference_call WHERE username = ? LIMIT 1", (username,)).fetchone()
        return row is not None

    def prune(self, before: datetime) -> int:
        """Delete the calls and rate-limit states older than a time; returns the number of deleted calls."""
        cutoff = _iso(before)
        with transaction(self.db_path) as conn:
            deleted = conn.execute("DELETE FROM inference_call WHERE created_at < ?", (cutoff,)).rowcount
            conn.execute("DELETE FROM rate_limit_state WHERE updated_at < ?", (cutoff,))
        return deleted

    def prune_expired(self) -> int:
        """Delete the rows older than the configured retention; returns the number of deleted calls."""
        self._last_pruned = time.monotonic()
        days = retention_days()
        if days <= 0:
            return 0
        deleted = self.prune(datetime.now(timezone.utc) - timedelta(days=days))
        if deleted:
            logger.info(f"Deleted {deleted} inference usage record(s) older than {days} days")
        return deleted

    def rename_user(self, old_username: str, new_username: str) -> int:
        """Move the calls and own-key rate-limit states of a user to a new name; returns the number of moved calls."""
        with transaction(self.db_path) as conn:
            moved = conn.execute("UPDATE inference_call SET username = ? WHERE username = ?", (new_username, old_username)).rowcount
            conn.execute("UPDATE OR REPLACE rate_limit_state SET scope = ? WHERE scope = ?", (new_username, old_username))
        return moved


def retention_days() -> int:
    """The configured retention in days; 0 keeps all."""
    from fastapi_app.lib.utils.config_utils import get_config

    value = get_config().get(RETENTION_CONFIG_KEY, DEFAULT_RETENTION_DAYS)
    try:
        return max(0, int(value))
    except (TypeError, ValueError):
        logger.warning(f"Invalid {RETENTION_CONFIG_KEY} value {value!r}, using {DEFAULT_RETENTION_DAYS}")
        return DEFAULT_RETENTION_DAYS


def register_usage_config() -> None:
    """Create the retention config key from the environment variable, if it does not exist yet."""
    from fastapi_app.lib.plugins.plugin_tools import get_plugin_config

    get_plugin_config(
        RETENTION_CONFIG_KEY,
        RETENTION_ENV_VAR,
        default=DEFAULT_RETENTION_DAYS,
        value_type="number",
        description="Days for which the usage of LLM inference (requests, tokens, rate limits) is kept; 0 keeps all",
    )


_stores: dict[str, InferenceUsageStore] = {}
_stores_lock = threading.Lock()


def get_usage_store(db_dir: Path | None = None) -> InferenceUsageStore:
    """The usage store of a db directory (default: the configured one)."""
    db_dir = Path(db_dir or get_settings().db_dir)
    with _stores_lock:
        store = _stores.get(str(db_dir))
        if store is None:
            store = InferenceUsageStore(db_dir)
            _stores[str(db_dir)] = store
        return store


def reset_usage_stores() -> None:
    """Forgets the store singletons (tests)."""
    with _stores_lock:
        _stores.clear()
