"""
Unit tests for changes of users.json by several worker processes, and with an unreadable file.

@testCovers fastapi_app/lib/utils/users_file.py
@testCovers fastapi_app/lib/utils/auth.py
@testCovers fastapi_app/lib/permissions/user_utils.py
@testCovers fastapi_app/lib/utils/rename_utils.py
@testCovers fastapi_app/routers/users.py
"""

import json
import logging
import multiprocessing
import tempfile
import threading
import unittest
from collections.abc import Callable
from multiprocessing.queues import Queue
from multiprocessing.synchronize import Barrier
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from unittest.mock import MagicMock, patch

from fastapi import HTTPException

from fastapi_app.lib.permissions import user_utils
from fastapi_app.lib.utils.auth import AuthManager
from fastapi_app.lib.utils.data_utils import load_entity_data, save_entity_data
from fastapi_app.lib.utils.file_lock import exclusive_file_lock
from fastapi_app.lib.utils.rename_utils import rename_user
from fastapi_app.routers import users as users_router

WORKERS = 4
ROUNDS = 10
ADMIN = {"username": "admin", "roles": ["*"]}


def _user(username: str) -> dict[str, Any]:
    return {"username": username, "fullname": username, "email": "", "roles": ["user"], "groups": [], "passwd_hash": "x"}


def _worker(db_dir: Path, worker: int, barrier: Barrier, results: Queue) -> None:
    """Create, change and delete users through the different writers, in step with the other workers."""
    logging.disable(logging.CRITICAL)
    auth = AuthManager(db_dir)
    errors: list[str] = []
    router_settings = patch.object(users_router, "get_settings", return_value=SimpleNamespace(db_dir=db_dir))
    router_config = patch.object(users_router, "get_config", return_value=MagicMock(get=MagicMock(return_value=None)))
    with router_settings, router_config, patch.object(user_utils.password_hash, "hash_password", return_value="x"):
        for i in range(ROUNDS):
            barrier.wait(60)
            try:
                auth.create_user(f"auth-{worker}-{i}", "x")
                user_utils.add_user(db_dir, f"cli-{worker}-{i}", "secret")
                users_router.create_user_endpoint(users_router.CreateUserRequest(username=f"api-{worker}-{i}", password="secret"), ADMIN)
                auth.update_user("shared", **{f"flag-{worker}-{i}": True})
                auth.delete_user(f"obsolete-{worker}-{i}")
                if auth.get_user_by_username("shared") is None:
                    errors.append("an existing user was not found")
            except Exception as e:
                errors.append(f"{type(e).__name__}: {e}")
    results.put(errors)


class UsersFileTestCase(unittest.TestCase):
    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db_dir = Path(tmp.name)
        self.users_file = self.db_dir / "users.json"
        settings = patch.object(users_router, "get_settings", return_value=SimpleNamespace(db_dir=self.db_dir))
        settings.start()
        self.addCleanup(settings.stop)
        config = patch.object(users_router, "get_config", return_value=MagicMock(get=MagicMock(return_value=None)))
        config.start()
        self.addCleanup(config.stop)

    def usernames(self) -> set[str]:
        return {user["username"] for user in json.loads(self.users_file.read_text())}

    def writers(self) -> dict[str, Callable[[], object]]:
        """All functions that change users.json, each called so that it changes the user alice or adds one."""
        db_dir, auth, router = self.db_dir, AuthManager(self.db_dir), users_router
        validators = (
            patch.object(user_utils, "validate_role", return_value=True),
            patch("fastapi_app.lib.permissions.group_utils.validate_group", return_value=True),
        )
        for validator in validators:
            validator.start()
            self.addCleanup(validator.stop)
        return {
            "AuthManager.create_user": lambda: auth.create_user("new", "x"),
            "AuthManager.update_user": lambda: auth.update_user("alice", email="a@example.com"),
            "AuthManager.delete_user": lambda: auth.delete_user("alice"),
            "add_user": lambda: user_utils.add_user(db_dir, "new", "secret"),
            "remove_user": lambda: user_utils.remove_user(db_dir, "alice"),
            "update_user_password": lambda: user_utils.update_user_password(db_dir, "alice", "secret"),
            "add_role_to_user": lambda: user_utils.add_role_to_user(db_dir, "alice", "annotator"),
            "remove_role_from_user": lambda: user_utils.remove_role_from_user(db_dir, "alice", "user"),
            "add_group_to_user": lambda: user_utils.add_group_to_user(db_dir, "alice", "g2"),
            "remove_group_from_user": lambda: user_utils.remove_group_from_user(db_dir, "alice", "g1"),
            "set_user_property": lambda: user_utils.set_user_property(db_dir, "alice", "fullname", "Alice A."),
            "rename_user": lambda: self.rename("alice", "alicia"),
            "POST /users": lambda: router.create_user_endpoint(router.CreateUserRequest(username="new", password="secret"), ADMIN),
            "PUT /users/{username}": lambda: router.update_user_endpoint("alice", router.UpdateUserRequest(fullname="Alice A."), ADMIN),
            "PUT /users/me/profile": lambda: router.update_own_profile(router.UpdateProfileRequest(fullname="Alice A."), {"username": "alice"}),
            "DELETE /users/{username}": lambda: router.delete_user_endpoint("alice", ADMIN),
        }

    def rename(self, old: str, new: str) -> dict[str, int]:
        """Rename a user with all stores other than the JSON files replaced by mocks."""
        stores = (
            "bookmarks.store.get_bookmark_store", "core.access_tokens.get_access_token_store", "llm.usage_store.get_usage_store",
            "messages.service.get_message_store", "secrets.store.get_secret_store", "user_preferences.store.get_user_preference_store",
        )
        patches = [patch(f"fastapi_app.lib.{store}") for store in stores]
        for p in patches:
            p.start()
        try:
            return rename_user(self.db_dir, old, new, MagicMock(), MagicMock(), None)
        finally:
            for p in patches:
                p.stop()

    def reset(self) -> None:
        save_entity_data(self.db_dir, "users", [_user("alice") | {"groups": ["g1"]}, _user("bob")])


class TestConcurrentWriters(UsersFileTestCase):
    """The production server runs several worker processes, and the CLI can run at the same time."""

    def test_processes_lose_no_change(self) -> None:
        obsolete = [_user(f"obsolete-{w}-{i}") for w in range(WORKERS) for i in range(ROUNDS)]
        save_entity_data(self.db_dir, "users", [_user("shared"), *obsolete])
        context = multiprocessing.get_context("spawn")
        barrier, results = context.Barrier(WORKERS), context.Queue()
        processes = [context.Process(target=_worker, args=(self.db_dir, w, barrier, results)) for w in range(WORKERS)]
        for process in processes:
            process.start()
        try:
            errors = [error for _ in range(WORKERS) for error in results.get(timeout=60)]
        finally:
            for process in processes:
                process.join(10)
                if process.is_alive():
                    process.terminate()

        self.assertEqual(errors, [])
        expected = {f"{writer}-{w}-{i}" for writer in ("auth", "cli", "api") for w in range(WORKERS) for i in range(ROUNDS)}
        self.assertEqual(self.usernames(), expected | {"shared"})
        shared = next(user for user in json.loads(self.users_file.read_text()) if user["username"] == "shared")
        self.assertEqual({key for key in shared if key.startswith("flag-")}, {f"flag-{w}-{i}" for w in range(WORKERS) for i in range(ROUNDS)})

    def test_every_writer_waits_for_the_lock_and_keeps_changes_made_meanwhile(self) -> None:
        for name, write in self.writers().items():
            with self.subTest(writer=name):
                self.reset()
                before = json.loads(self.users_file.read_text())
                thread = threading.Thread(target=write, daemon=True)
                with exclusive_file_lock(self.db_dir / "users.lock"):
                    thread.start()
                    thread.join(0.1)
                    self.assertTrue(thread.is_alive(), "the writer does not wait for the lock")
                    save_entity_data(self.db_dir, "users", [*before, _user("carol")])
                thread.join(10)
                self.assertFalse(thread.is_alive())
                after = json.loads(self.users_file.read_text())
                self.assertIn("carol", self.usernames())
                self.assertNotEqual(after, [*before, _user("carol")], "the writer changed nothing")


class TestUnreadableFile(UsersFileTestCase):
    """An unreadable users.json must not be replaced, since the accounts in it could still be recovered."""

    def test_no_writer_replaces_a_corrupt_file(self) -> None:
        contents = {"truncated": b'[{"username": "alice", "pas', "empty": b"", "not a list": b"null", "not UTF-8": b'[{"username": "\xff"}]'}
        for name, write in self.writers().items():
            for label, content in contents.items():
                with self.subTest(writer=name, content=label):
                    self.users_file.write_bytes(content)
                    with patch.object(users_router, "logger"), self.assertRaises((ValueError, HTTPException)) as ctx:
                        write()
                    if isinstance(ctx.exception, HTTPException):
                        self.assertEqual(ctx.exception.status_code, 500)
                    self.assertEqual(self.users_file.read_bytes(), content)

    def test_login_is_refused_and_the_error_logged(self) -> None:
        for content in (b'[{"username": "alice"', b"null", b"\xff"):
            with self.subTest(content=content):
                self.users_file.write_bytes(content)
                logger = MagicMock()
                self.assertIsNone(AuthManager(self.db_dir, logger).verify_password("alice", "secret"))
                logger.error.assert_called_once()
                self.assertEqual(self.users_file.read_bytes(), content)

    def test_a_failed_write_is_raised_and_keeps_the_file(self) -> None:
        for name, write in self.writers().items():
            with self.subTest(writer=name):
                self.reset()
                before = self.users_file.read_bytes()
                with patch("fastapi_app.lib.utils.data_utils.os.replace", side_effect=OSError("disk full")), \
                     patch.object(users_router, "logger"), self.assertRaises((OSError, HTTPException)):
                    write()
                self.assertEqual(self.users_file.read_bytes(), before)

    def test_reading_a_missing_file_does_not_create_it(self) -> None:
        # A reader that creates an empty file could replace one that another process has just written
        self.assertIsNone(AuthManager(self.db_dir).get_user_by_username("alice"))
        self.assertEqual(load_entity_data(self.db_dir, "users"), [])
        self.assertFalse(self.users_file.exists())

    def test_a_missing_file_is_created_by_a_change(self) -> None:
        self.assertTrue(AuthManager(self.db_dir).create_user("alice", "x"))
        self.assertEqual(self.usernames(), {"alice"})


if __name__ == "__main__":
    unittest.main()
