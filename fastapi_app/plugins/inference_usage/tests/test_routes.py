"""
Unit tests for the inference usage routes.

@testCovers fastapi_app/plugins/inference_usage/routes.py
@testCovers fastapi_app/lib/llm/usage_store.py
"""

import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import MagicMock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from fastapi_app.lib.core.dependencies import require_authenticated_user
from fastapi_app.lib.llm.usage import InferenceCall, InferenceContext, InferenceUsage
from fastapi_app.lib.llm.usage_store import get_usage_store, reset_usage_stores
from fastapi_app.plugins.inference_usage.routes import period_start, router


def call(username: str, model_id: str = "m1", headers: dict[str, str] | None = None) -> InferenceCall:
    usage = InferenceUsage(prompt_tokens=10, completion_tokens=5, total_tokens=15, rate_limit_headers=headers or {}, attempts=1)
    return InferenceCall(
        username=username, provider_id="kisski", model_id=model_id, mode="text", image_count=0, own_key=False,
        outcome="ok", duration_ms=5, usage=usage, context=InferenceContext(),
    )


class TestInferenceUsageRoutes(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        settings = MagicMock()
        settings.db_dir = Path(tmp.name)
        reset_usage_stores()
        self.addCleanup(reset_usage_stores)
        patcher = patch("fastapi_app.lib.llm.usage_store.get_settings", return_value=settings)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.store = get_usage_store()

        app = FastAPI()
        app.include_router(router)
        self.user = {"username": "alice", "roles": ["user"]}
        app.dependency_overrides[require_authenticated_user] = lambda: self.user
        self.client = TestClient(app)

    def test_summary(self):
        self.assertEqual(self.client.get("/api/plugins/inference-usage/summary").json(), {"has_usage": False, "is_admin": False})
        self.store.record(call("alice"))
        self.assertEqual(self.client.get("/api/plugins/inference-usage/summary").json(), {"has_usage": True, "is_admin": False})

    def test_user_sees_own_usage_and_limits_of_models_used(self):
        self.store.record(call("alice", headers={"x-ratelimit-remaining": "9"}))
        self.store.record(call("bob", model_id="m2", headers={"x-ratelimit-remaining": "3"}))
        report = self.client.get("/api/plugins/inference-usage/usage", params={"period": "total"}).json()
        self.assertEqual(report["user"], "alice")
        self.assertEqual(report["users"], [])
        self.assertEqual([(r["model_id"], r["requests"], r["total_tokens"]) for r in report["rows"]], [("m1", 1, 15)])
        self.assertEqual([r["model_id"] for r in report["rate_limits"]], ["m1"])
        self.assertEqual(report["rows"][0]["provider_label"], "kisski")

    def test_non_admin_cannot_see_others(self):
        response = self.client.get("/api/plugins/inference-usage/usage", params={"user": "bob"})
        self.assertEqual(response.status_code, 403)

    def test_admin_sees_all_users(self):
        self.user = {"username": "admin", "roles": ["admin"]}
        self.store.record(call("alice"))
        self.store.record(call("bob", model_id="m2", headers={"x-ratelimit-remaining": "3"}))
        report = self.client.get("/api/plugins/inference-usage/usage", params={"user": "*"}).json()
        self.assertEqual(report["user"], "*")
        self.assertEqual(report["users"], ["alice", "bob"])
        self.assertEqual(sum(r["requests"] for r in report["rows"]), 2)
        self.assertEqual(len(report["rate_limits"]), 1)
        bob = self.client.get("/api/plugins/inference-usage/usage", params={"user": "bob"}).json()
        self.assertEqual([r["model_id"] for r in bob["rows"]], ["m2"])

    def test_period_start(self):
        now = datetime(2026, 12, 5, 9, 30, tzinfo=timezone.utc)
        self.assertEqual(period_start("month", now), datetime(2026, 12, 1, tzinfo=timezone.utc))
        self.assertEqual(period_start("year", now), datetime(2026, 1, 1, tzinfo=timezone.utc))
        self.assertIsNone(period_start("total", now))


if __name__ == "__main__":
    unittest.main()
