"""
Unit tests for resolve_inference_model(): model from options or default, capability and access checks.

@testCovers fastapi_app/lib/llm/resolve.py
"""

import unittest
from unittest.mock import MagicMock, patch

from fastapi_app.lib.llm import resolve as resolve_module
from fastapi_app.lib.llm.base import LLMModel, LLMProvider
from fastapi_app.lib.llm.model_access import ModelAccessDenied
from fastapi_app.lib.llm.resolve import resolve_inference_model


class FakeProvider(LLMProvider):
    def __init__(self, vision: bool = True) -> None:
        self.id = "fake"
        self.label = "Fake"
        self.vision = vision

    def list_models(self) -> list[LLMModel]:
        return [
            {"id": "m", "label": "M", "capabilities": frozenset({"chat", "vision"} if self.vision else {"chat"}), "status": None, "free": True},
            {"id": "tools", "label": "Tools", "capabilities": frozenset({"chat", "tools"}), "status": None, "free": True},
        ]

    async def chat_completion(self, model_id: str, system_prompt: str, user_prompt: str, temperature: float = 0.2) -> str:
        return ""

    def supports_image_input(self, model_id: str) -> bool:
        return self.vision


class TestResolveInferenceModel(unittest.TestCase):
    def setUp(self) -> None:
        self.provider = FakeProvider()
        self.default: tuple[str, str] | None = None
        self.requests: list[tuple[str, str | None]] = []
        self.access: list[tuple[str, dict[str, str] | None]] = []

        test = self

        class FakeRegistry:
            def get_provider_for_user(self, provider_id: str, username: str | None) -> LLMProvider:
                test.requests.append((provider_id, username))
                if provider_id != "fake":
                    raise KeyError(provider_id)
                return test.provider

        def check_access(provider: LLMProvider, model_id: str, user: dict[str, str] | None) -> None:
            self.access.append((model_id, user))
            if model_id == "denied":
                raise ModelAccessDenied("no")

        for p in (
            patch.object(resolve_module.LLMProviderRegistry, "get_instance", return_value=FakeRegistry()),
            patch.object(resolve_module, "get_default_model", lambda: self.default),
            patch.object(resolve_module, "get_auth_manager", return_value=MagicMock(get_user_by_username=lambda u: {"username": u})),
            patch.object(resolve_module, "check_model_access", check_access),
        ):
            p.start()
            self.addCleanup(p.stop)

    def test_options_win_and_user_is_checked(self) -> None:
        provider, model = resolve_inference_model({"provider_id": "fake", "model_id": "m", "username": "ann"}, ["chat", "vision"])
        self.assertIs(provider, self.provider)
        self.assertEqual(model, "m")
        self.assertEqual(self.requests, [("fake", "ann")])
        self.assertEqual(self.access, [("m", {"username": "ann"})])

    def test_default_model(self) -> None:
        self.default = ("fake", "m")
        self.assertEqual(resolve_inference_model({})[1], "m")
        self.assertEqual(self.access, [("m", None)])

    def test_no_model(self) -> None:
        with self.assertRaisesRegex(ValueError, "Pick one"):
            resolve_inference_model({}, no_model_message="Pick one")

    def test_unknown_provider(self) -> None:
        with self.assertRaisesRegex(ValueError, "'other' is not available"):
            resolve_inference_model({"provider_id": "other", "model_id": "m"})

    def test_capabilities(self) -> None:
        self.provider = FakeProvider(vision=False)
        with self.assertRaisesRegex(ValueError, "cannot read images"):
            resolve_inference_model({"provider_id": "fake", "model_id": "m"}, ["vision"])
        with self.assertRaisesRegex(ValueError, "does not offer tools"):
            resolve_inference_model({"provider_id": "fake", "model_id": "m"}, ["chat", "tools"])
        # a model the provider does not list passes the listed-capability check
        self.assertEqual(resolve_inference_model({"provider_id": "fake", "model_id": "unlisted"}, ["tools"])[1], "unlisted")

    def test_access_denied(self) -> None:
        with self.assertRaises(ModelAccessDenied):
            resolve_inference_model({"provider_id": "fake", "model_id": "denied"})


if __name__ == "__main__":
    unittest.main()
