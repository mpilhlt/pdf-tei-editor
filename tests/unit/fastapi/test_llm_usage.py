"""
Unit tests for recording the usage of LLM inference.

@testCovers fastapi_app/lib/llm/usage.py
@testCovers fastapi_app/lib/llm/usage_store.py
@testCovers fastapi_app/lib/llm/metered_provider.py
@testCovers fastapi_app/lib/llm/registry.py
@testCovers fastapi_app/lib/llm/rate_limit.py
"""

import asyncio
import sqlite3
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import MagicMock, patch

from fastapi_app.lib.llm.base import LLMImage, LLMModel, LLMProvider
from fastapi_app.lib.llm.metered_provider import MeteredProvider
from fastapi_app.lib.llm.rate_limit import LLMRateLimitError, RateLimitTracker, post_completion
from fastapi_app.lib.llm.registry import LLMProviderRegistry
from fastapi_app.lib.llm.usage import (
    SYSTEM_USER,
    InferenceCall,
    InferenceContext,
    InferenceUsage,
    inference_context,
    metered_call,
    report_usage,
    report_usage_from_json,
)
from fastapi_app.lib.llm.usage_store import InferenceUsageStore, get_usage_store, reset_usage_stores


class FakeProvider(LLMProvider):
    """A provider that reports fixed token counts, or raises the given error."""

    def __init__(self, error: BaseException | None = None):
        self.id = "fake"
        self.label = "Fake"
        self.error = error
        self.custom_attribute = "custom"

    def list_models(self) -> list[LLMModel]:
        return []

    async def chat_completion(self, model_id: str, system_prompt: str, user_prompt: str, temperature: float = 0.2) -> str:
        if self.error is not None:
            raise self.error
        # like a provider that makes its request in a thread
        await asyncio.to_thread(report_usage, 10, 5)
        return "answer"

    async def chat_completion_with_images(self, model_id: str, system_prompt: str, user_prompt: str, images: list[LLMImage], temperature: float = 0.2) -> str:
        # a provider calling one of its own methods is counted once
        return await self.chat_completion(model_id, system_prompt, user_prompt, temperature)


class StoreTestCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.db_dir = Path(self.tmp.name)
        reset_usage_stores()
        self.addCleanup(reset_usage_stores)
        settings = MagicMock()
        settings.db_dir = self.db_dir
        patcher = patch("fastapi_app.lib.llm.usage_store.get_settings", return_value=settings)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.store = get_usage_store()


def call(username: str = "alice", outcome: str = "ok", own_key: bool = False, headers: dict[str, str] | None = None, tokens: tuple[int, int] | None = (10, 5), mode: str = "text", images: int = 0) -> InferenceCall:
    usage = InferenceUsage(rate_limit_headers=headers or {}, attempts=1)
    if tokens is not None:
        usage.prompt_tokens, usage.completion_tokens, usage.total_tokens = tokens[0], tokens[1], sum(tokens)
    return InferenceCall(
        username=username, provider_id="fake", model_id="m1", mode=mode, image_count=images,  # type: ignore[arg-type]
        own_key=own_key, outcome=outcome, duration_ms=12, usage=usage, context=InferenceContext(stable_id="doc1", feature="test"),  # type: ignore[arg-type]
    )


class TestReportUsage(unittest.TestCase):
    def test_reports_nothing_outside_a_metered_call(self):
        report_usage(1, 2)  # no error

    def test_reads_openai_and_anthropic_usage(self):
        with patch("fastapi_app.lib.llm.usage._store"):
            with metered_call(username="alice", provider_id="p", model_id="m") as usage:
                report_usage_from_json({"usage": {"prompt_tokens": 120, "completion_tokens": 45, "total_tokens": 165}})
                report_usage_from_json({"usage": {"input_tokens": 10, "output_tokens": 5}})
                report_usage_from_json({"choices": []})
                report_usage_from_json("not json")
        self.assertEqual((usage.prompt_tokens, usage.completion_tokens, usage.total_tokens), (130, 50, 180))

    def test_nested_context_keeps_outer_values(self):
        stored: list[InferenceCall] = []
        with patch("fastapi_app.lib.llm.usage._store", side_effect=stored.append):
            with inference_context(stable_id="doc1", feature="outer"):
                with inference_context(feature="inner"):
                    with metered_call(username=None, provider_id="p", model_id="m"):
                        pass
        self.assertEqual(stored[0].context, InferenceContext(stable_id="doc1", feature="inner"))
        self.assertEqual(stored[0].username, SYSTEM_USER)

    def test_outcome_of_errors(self):
        stored: list[InferenceCall] = []
        with patch("fastapi_app.lib.llm.usage._store", side_effect=stored.append):
            for error in (LLMRateLimitError("limited"), TimeoutError(), ValueError("bad"), asyncio.CancelledError()):
                with self.assertRaises(type(error)):
                    with metered_call(username="alice", provider_id="p", model_id="m"):
                        raise error
        self.assertEqual([c.outcome for c in stored], ["rate_limited", "timeout", "error", "cancelled"])

    def test_store_errors_do_not_break_the_call(self):
        with patch("fastapi_app.lib.llm.usage_store.get_usage_store", side_effect=OSError("disk full")):
            with metered_call(username="alice", provider_id="p", model_id="m"):
                pass


class TestPostCompletionReports(unittest.TestCase):
    def test_reports_attempts_headers_and_tokens(self):
        limited = MagicMock(status_code=429, headers={"retry-after": "0"})
        ok = MagicMock(status_code=200, ok=True, headers={"x-ratelimit-remaining-requests": "99", "Authorization": "secret"})
        ok.json.return_value = {"usage": {"prompt_tokens": 7, "completion_tokens": 3}}
        session = MagicMock()
        session.post.side_effect = [limited, ok]
        with patch("fastapi_app.lib.llm.usage._store"), patch("fastapi_app.lib.llm.rate_limit.time.sleep"):
            with metered_call(username="alice", provider_id="p", model_id="m") as usage:
                post_completion(session, "https://example.com/chat", endpoint="https://example.com", api_key="k", model_id="m", tracker=RateLimitTracker())
        self.assertEqual(usage.attempts, 2)
        self.assertEqual(usage.rate_limit_headers, {"x-ratelimit-remaining-requests": "99"})
        self.assertEqual((usage.prompt_tokens, usage.completion_tokens, usage.total_tokens), (7, 3, 10))


class TestMeteredProvider(StoreTestCase):
    def setUp(self):
        super().setUp()
        LLMProviderRegistry.reset_instance()
        self.addCleanup(LLMProviderRegistry.reset_instance)

    def test_registry_returns_metered_provider_that_delegates(self):
        registry = LLMProviderRegistry.get_instance()
        registry.register(FakeProvider())
        provider = registry.get_provider_for_user("fake", "alice")
        self.assertIsInstance(provider, MeteredProvider)
        self.assertEqual((provider.id, provider.label, provider.uses_user_key), ("fake", "Fake", False))
        self.assertEqual(provider.custom_attribute, "custom")  # type: ignore[attr-defined]

    def test_records_calls_with_user_mode_and_context(self):
        provider = MeteredProvider(FakeProvider(), "alice")
        image: LLMImage = {"data": b"x", "media_type": "image/png"}

        async def run() -> None:
            with inference_context(stable_id="doc1", feature="review"):
                await provider.chat_completion("m1", "s", "u")
                await provider.chat_completion_with_images("m1", "s", "u", [image, image])

        asyncio.run(run())
        totals = {t.mode: t for t in self.store.totals("alice", None)}
        self.assertEqual(totals["text"].requests, 1)
        self.assertEqual(totals["text"].total_tokens, 15)
        self.assertEqual((totals["image"].requests, totals["image"].images, totals["image"].prompt_tokens), (1, 2, 10))
        with sqlite3.connect(self.store.db_path) as conn:
            row = conn.execute("SELECT stable_id, feature FROM inference_call LIMIT 1").fetchone()
        self.assertEqual(row, ("doc1", "review"))

    def test_records_failed_calls(self):
        provider = MeteredProvider(FakeProvider(error=LLMRateLimitError("limited")), None)
        with self.assertRaises(LLMRateLimitError):
            asyncio.run(provider.chat_completion("m1", "s", "u"))
        [total] = self.store.totals(SYSTEM_USER, None)
        self.assertEqual((total.requests, total.failed, total.without_tokens), (1, 1, 1))


class TestUsageStore(StoreTestCase):
    def test_totals_per_user_and_period(self):
        self.store.record(call("alice"))
        self.store.record(call("alice", outcome="error", tokens=None))
        self.store.record(call("bob", mode="image", images=3))
        [alice] = self.store.totals("alice", None)
        self.assertEqual((alice.requests, alice.failed, alice.total_tokens, alice.without_tokens), (2, 1, 15, 1))
        self.assertEqual(sum(t.requests for t in self.store.totals(None, None)), 3)
        self.assertEqual(self.store.totals("alice", datetime.now(timezone.utc) + timedelta(days=1)), [])
        self.assertEqual(self.store.usernames(), ["alice", "bob"])
        self.assertTrue(self.store.has_calls("bob"))
        self.assertFalse(self.store.has_calls("carol"))

    def test_rate_limits_shared_per_provider_and_own_per_user(self):
        self.store.record(call("alice", headers={"x-ratelimit-remaining": "5"}))
        self.store.record(call("bob", headers={"x-ratelimit-remaining": "4"}))
        self.store.record(call("carol", own_key=True, headers={"x-ratelimit-remaining": "100"}))
        [shared] = self.store.rate_limits("alice")
        self.assertEqual((shared.own_key, shared.headers), (False, {"x-ratelimit-remaining": "4"}))
        carol = self.store.rate_limits("carol")
        self.assertEqual(sorted((r.own_key, r.headers["x-ratelimit-remaining"]) for r in carol), [(False, "4"), (True, "100")])
        self.assertEqual(len(self.store.rate_limits(None)), 2)

    def test_prune_and_rename(self):
        self.store.record(call("alice", headers={"x-ratelimit-remaining": "5"}))
        self.assertEqual(self.store.prune(datetime.now(timezone.utc) - timedelta(days=1)), 0)
        self.assertEqual(self.store.rename_user("alice", "alicia"), 1)
        self.assertEqual(self.store.usernames(), ["alicia"])
        self.assertEqual(self.store.prune(datetime.now(timezone.utc) + timedelta(seconds=1)), 1)
        self.assertEqual(self.store.usernames(), [])
        self.assertEqual(self.store.rate_limits(None), [])

    def test_prune_expired_uses_retention_config(self):
        config = MagicMock()
        config.get.side_effect = lambda key, default=None: 0
        with patch("fastapi_app.lib.utils.config_utils.get_config", return_value=config):
            self.store.record(call("alice"))
            self.assertEqual(self.store.prune_expired(), 0)
        self.assertEqual(self.store.usernames(), ["alice"])

    def test_separate_db_dirs(self):
        other = InferenceUsageStore(self.db_dir / "other")
        self.assertEqual(other.usernames(), [])


if __name__ == "__main__":
    unittest.main()
