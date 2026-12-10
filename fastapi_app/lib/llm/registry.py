"""
Registry for LLM provider connectors.

Provider plugins register an already-configured LLMProvider instance here
during their `initialize()` lifecycle hook (not `__init__` - see the
two-phase load in fastapi_app/lib/plugins/plugin_registry.py). Consumers
query it lazily (e.g. inside a route handler), never via a plugin
`dependencies` declaration - HTTP routes only start receiving requests
after every plugin has finished `initialize()`, so registration order
between provider and consumer plugins never matters.
"""

import logging

from fastapi_app.lib.secrets import MissingSecretError, require_user_secret

from .base import LLMProvider, ProviderNotAvailableError
from .metered_provider import MeteredProvider

logger = logging.getLogger(__name__)


class LLMProviderRegistry:
    """Singleton registry of LLM provider connectors, mirroring ExtractorRegistry."""

    _instance: "LLMProviderRegistry | None" = None

    def __init__(self) -> None:
        self._providers: dict[str, LLMProvider] = {}

    @classmethod
    def get_instance(cls) -> "LLMProviderRegistry":
        """Get the singleton registry instance."""
        if cls._instance is None:
            cls._instance = cls()
        return cls._instance

    @classmethod
    def reset_instance(cls) -> None:
        """Reset the singleton instance. Used for testing."""
        cls._instance = None

    def register(self, provider: LLMProvider) -> None:
        """Register a provider instance. Called by plugins during initialize()."""
        self._providers[provider.id] = provider
        logger.debug(f"Registered LLM provider: {provider.id}")

    def unregister(self, provider_id: str) -> None:
        """Unregister a provider. Called by plugins during cleanup(). No-op if absent."""
        if provider_id in self._providers:
            del self._providers[provider_id]

    def list_providers(self, available_only: bool = True) -> list[LLMProvider]:
        """List registered providers, optionally filtered to available ones."""
        providers = []
        for provider in self._providers.values():
            if available_only and not provider.is_available():
                continue
            providers.append(provider)
        return providers

    def get_provider_for_user(self, provider_id: str, username: str | None) -> LLMProvider:
        """Get a provider that is ready to be used on behalf of `username`.

        The registered provider is first bound to the user with its for_user() hook.
        Then, if the provider supports per-user keys and the user has stored one, a copy
        using that key is returned, marked with `uses_user_key` (it takes
        precedence over a shared key, since usage is then billed to the user).
        Otherwise the registered provider is returned if it carries a shared key
        (or needs none). The provider comes wrapped in a MeteredProvider, which records the
        usage of its completion calls on behalf of `username` (see usage.py).

        Raises:
            KeyError: If no provider with that id is registered.
            ProviderNotAvailableError: (a KeyError) If the provider offers nothing to that user.
            MissingSecretError: If the provider has no shared key and the user has not stored one.
            SecretsError: If the user's stored key cannot be decrypted.
        """
        registered = self.get_provider(provider_id)
        provider = registered.for_user(username)
        if provider is None:
            raise ProviderNotAvailableError(f"LLM provider '{registered.label}' is not available to you")
        if not provider.secret_service:
            return MeteredProvider(provider, username)
        try:
            user_key = require_user_secret(username, provider.secret_service)
        except MissingSecretError:
            if provider.has_shared_key():
                return MeteredProvider(provider, username)
            raise
        user_provider = provider.with_api_key(user_key)
        user_provider.uses_user_key = True
        user_provider.uses_user_api_key = True
        return MeteredProvider(user_provider, username)

    def get_provider(self, provider_id: str) -> LLMProvider:
        """Get a registered provider by id.

        Raises:
            KeyError: If no provider with that id is registered.
        """
        if provider_id not in self._providers:
            raise KeyError(f"LLM provider '{provider_id}' not found")
        return self._providers[provider_id]
