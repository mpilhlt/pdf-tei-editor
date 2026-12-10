"""
The provider wrapper that records the usage of every completion call (see usage.py).
"""

from contextlib import AbstractContextManager
from typing import Any

from .base import LLMImage, LLMModel, LLMProvider
from .usage import InferenceMode, InferenceUsage, metered_call


class MeteredProvider(LLMProvider):
    """A provider bound to the user it is used for, recording each `chat_completion*()` call.

    Returned by `LLMProviderRegistry.get_provider_for_user()`. Every other method and attribute
    is the wrapped provider's.
    """

    def __init__(self, inner: LLMProvider, username: str | None):
        self._inner = inner
        self._username = username
        self.id = inner.id
        self.label = inner.label
        self.secret_service = inner.secret_service
        self.uses_user_key = inner.uses_user_key
        self.uses_user_api_key = inner.uses_user_api_key

    @property
    def inner(self) -> LLMProvider:
        """The wrapped provider."""
        return self._inner

    def __getattr__(self, name: str) -> Any:
        # Only called for attributes this class does not define: provider-specific ones
        if name == "_inner":
            raise AttributeError(name)
        return getattr(self._inner, name)

    def _meter(self, model_id: str, mode: InferenceMode = "text", image_count: int = 0) -> AbstractContextManager[InferenceUsage]:
        return metered_call(
            username=self._username,
            provider_id=self.id,
            model_id=model_id,
            mode=mode,
            image_count=image_count,
            own_key=self.uses_user_key,
        )

    def for_user(self, username: str | None) -> LLMProvider | None:
        return self._inner.for_user(username)

    def is_available(self) -> bool:
        return self._inner.is_available()

    def has_shared_key(self) -> bool:
        return self._inner.has_shared_key()

    def with_api_key(self, api_key: str) -> LLMProvider:
        return self._inner.with_api_key(api_key)

    def list_models(self) -> list[LLMModel]:
        return self._inner.list_models()

    def supports_pdf_input(self, model_id: str) -> bool:
        return self._inner.supports_pdf_input(model_id)

    def supports_image_input(self, model_id: str) -> bool:
        return self._inner.supports_image_input(model_id)

    async def chat_completion(self, model_id: str, system_prompt: str, user_prompt: str, temperature: float = 0.2) -> str:
        with self._meter(model_id):
            return await self._inner.chat_completion(model_id, system_prompt, user_prompt, temperature)

    async def chat_completion_with_pdf(self, model_id: str, system_prompt: str, user_prompt: str, pdf_path: str, temperature: float = 0.2) -> str:
        with self._meter(model_id, "pdf"):
            return await self._inner.chat_completion_with_pdf(model_id, system_prompt, user_prompt, pdf_path, temperature)

    async def chat_completion_with_images(
        self, model_id: str, system_prompt: str, user_prompt: str, images: list[LLMImage], temperature: float = 0.2
    ) -> str:
        with self._meter(model_id, "image", len(images)):
            return await self._inner.chat_completion_with_images(model_id, system_prompt, user_prompt, images, temperature)


def unwrap_provider(provider: LLMProvider) -> LLMProvider:
    """The provider a MeteredProvider wraps, or the provider itself."""
    return provider.inner if isinstance(provider, MeteredProvider) else provider
