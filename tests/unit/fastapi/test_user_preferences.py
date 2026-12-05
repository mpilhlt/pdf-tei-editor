"""
Unit tests for user preferences: the store, the REST endpoints (own user only, key and size validation), renaming and the garbage collection.

@testCovers fastapi_app/lib/user_preferences/store.py
@testCovers fastapi_app/routers/user_preferences.py
@testCovers fastapi_app/lib/models/models_user_preferences.py
"""

import gc
import json
import os
import shutil
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from fastapi_app.config import get_settings
from fastapi_app.lib.core.db_utils import close_all_connections
from fastapi_app.lib.core.dependencies import require_authenticated_user
from fastapi_app.lib.core.gc_registry import GcContext
from fastapi_app.lib.user_preferences import store as store_module
from fastapi_app.lib.user_preferences.store import (
    MAX_VALUE_BYTES,
    PreferenceError,
    UserPreferenceStore,
    collect_user_preference_garbage,
)
from fastapi_app.routers import user_preferences as preferences_router

ALICE = {"username": "alice", "roles": ["user"], "groups": []}
BOB = {"username": "bob", "roles": ["user"], "groups": []}
KEY = "inference-settings.favorites"
FAVORITES = [{"provider_id": "kisski", "model_id": "glm-4.7", "label": "KISSKI/GLM 4.7"}]


class TempDbTestCase(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.db_dir = self.tmp / "db"
        self.db_dir.mkdir()
        (self.db_dir / "users.json").write_text(json.dumps([ALICE, BOB]))
        self.env = patch.dict(os.environ, {"DATA_ROOT": str(self.tmp)})
        self.env.start()
        get_settings.cache_clear()
        self.store = UserPreferenceStore(self.db_dir)

    def tearDown(self):
        self.env.stop()
        get_settings.cache_clear()
        close_all_connections()
        gc.collect()
        shutil.rmtree(self.tmp)


class TestUserPreferenceStore(TempDbTestCase):
    def test_put_get_overwrite_delete(self):
        self.assertIsNone(self.store.get("alice", KEY))
        self.store.put("alice", KEY, FAVORITES)
        self.store.put("bob", KEY, [])
        self.assertEqual(self.store.get("alice", KEY), FAVORITES)
        self.assertEqual(self.store.get("bob", KEY), [])
        self.store.put("alice", KEY, {"other": True})
        self.assertEqual(self.store.get("alice", KEY), {"other": True})
        self.assertTrue(self.store.delete("alice", KEY))
        self.assertFalse(self.store.delete("alice", KEY))
        self.assertIsNone(self.store.get("alice", KEY))
        self.assertEqual(self.store.get("bob", KEY), [])

    def test_none_deletes(self):
        self.store.put("alice", KEY, FAVORITES)
        self.store.put("alice", KEY, None)
        self.assertEqual(self.store.usernames(), set())

    def test_invalid_keys_are_rejected(self):
        for key in ["favorites", "Inference.favorites", "a..b", "a.b/c", ".a", "a b.c"]:
            with self.assertRaises(PreferenceError, msg=key):
                self.store.put("alice", key, 1)

    def test_oversized_value_is_rejected(self):
        with self.assertRaises(PreferenceError):
            self.store.put("alice", KEY, "x" * MAX_VALUE_BYTES)

    def test_rename_user(self):
        self.store.put("alice", KEY, FAVORITES)
        self.store.put("alice", "other-plugin.setting", 1)
        self.assertEqual(self.store.rename_user("alice", "alicia"), 2)
        self.assertIsNone(self.store.get("alice", KEY))
        self.assertEqual(self.store.get("alicia", KEY), FAVORITES)

    def test_gc_removes_preferences_of_removed_users(self):
        self.store.put("alice", KEY, FAVORITES)
        self.store.put("carol", KEY, FAVORITES)
        self.store.put("carol", "other-plugin.setting", 1)

        def context(dry_run: bool) -> GcContext:
            return GcContext(
                deleted_before=datetime.now(timezone.utc), file_repo=None, file_storage=None,  # type: ignore[arg-type]
                db_dir=self.db_dir, dry_run=dry_run,
            )

        with patch.object(store_module, "get_user_preference_store", lambda db_dir=None: self.store):
            dry = collect_user_preference_garbage(context(True))
            self.assertEqual(dry.items_deleted, 2)
            self.assertEqual(self.store.usernames(), {"alice", "carol"})
            result = collect_user_preference_garbage(context(False))
        self.assertEqual(result.details, {"removed_user_preferences": 2})
        self.assertEqual(self.store.usernames(), {"alice"})


class TestUserPreferenceRoutes(TempDbTestCase):
    def setUp(self):
        super().setUp()
        self.user = ALICE
        app = FastAPI()
        app.include_router(preferences_router.router, prefix="/api/v1")
        app.dependency_overrides[require_authenticated_user] = lambda: self.user
        app.dependency_overrides[preferences_router.get_store] = lambda: self.store
        self.client = TestClient(app)
        self.url = f"/api/v1/users/me/preferences/{KEY}"

    def test_unset_preference_is_null(self):
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"key": KEY, "value": None})

    def test_put_get_delete(self):
        response = self.client.put(self.url, json={"value": FAVORITES})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["value"], FAVORITES)
        self.assertEqual(self.client.get(self.url).json()["value"], FAVORITES)
        self.assertEqual(self.client.delete(self.url).json()["value"], None)
        self.assertIsNone(self.client.get(self.url).json()["value"])

    def test_preferences_are_private(self):
        self.client.put(self.url, json={"value": FAVORITES})
        self.user = BOB
        self.assertIsNone(self.client.get(self.url).json()["value"])
        self.client.put(self.url, json={"value": []})
        self.user = ALICE
        self.assertEqual(self.client.get(self.url).json()["value"], FAVORITES)

    def test_invalid_key_and_oversized_value_are_400(self):
        self.assertEqual(self.client.get("/api/v1/users/me/preferences/favorites").status_code, 400)
        self.assertEqual(self.client.put("/api/v1/users/me/preferences/favorites", json={"value": 1}).status_code, 400)
        self.assertEqual(self.client.put(self.url, json={"value": "x" * MAX_VALUE_BYTES}).status_code, 400)


if __name__ == "__main__":
    unittest.main()
