"""
Base classes for the backend plugin system.

This module provides the abstract base class for plugins and the context object
that plugins receive for interacting with the application.
"""

from abc import ABC, abstractmethod
from typing import Any, Callable, Type, TypeVar
from fastapi_app.lib.services.service_registry import BaseService, get_service_registry

# Type variable for generic service retrieval
S = TypeVar('S', bound=BaseService)


class PluginContext:
    """
    Context object providing controlled access to application services for plugins.

    This facade pattern prevents tight coupling between plugins and the application.
    Plugins should only interact with the application through this context.
    """

    def __init__(
        self,
        app: Any = None,
        user: dict | None = None,
        plugin_id: str | None = None,
        registry: Any = None,
    ):
        """
        Initialize plugin context.

        Args:
            app: FastAPI application instance
            user: Current user dict with roles, if authenticated
            plugin_id: ID of the plugin this context belongs to
            registry: Plugin registry for accessing dependencies
        """
        self._app = app
        self._user = user
        self._plugin_id = plugin_id
        self._registry = registry

    @property
    def app(self) -> Any:
        """Get the FastAPI application instance."""
        return self._app

    @property
    def user(self) -> dict | None:
        """Get the current user."""
        return self._user

    def get_dependency(self, dependency_id: str) -> "Plugin | None":
        """
        Get a declared dependency plugin instance.

        Args:
            dependency_id: ID of the dependency plugin to retrieve

        Returns:
            Plugin instance or None if not a declared dependency
        """
        if not self._registry or not self._plugin_id:
            return None
        return self._registry.get_dependency(self._plugin_id, dependency_id)

    def get_service(self, capability: str, service_type: Type[S]) -> S | None:
        """
        Get a service by capability with type safety.

        Args:
            capability: The capability to look for
            service_type: The expected service type for type safety

        Returns:
            Service instance or None if no service provides this capability
        """
        service_registry = get_service_registry()
        return service_registry.get_service(capability, service_type)


class Plugin(ABC):
    """
    Abstract base class for all backend plugins.

    Plugins must implement the metadata property and get_endpoints method.
    Lifecycle hooks (initialize, cleanup) are optional.
    """

    @property
    @abstractmethod
    def metadata(self) -> dict[str, Any]:
        """
        Return plugin metadata.

        Required fields:
            - id (str): Unique plugin identifier (alphanumeric + hyphens)
            - name (str): Human-readable plugin name
            - description (str): Brief description of plugin functionality
            - category (str): Plugin category (e.g., "document", "exporter")
            - version (str): Plugin version (semver recommended)
            - required_roles (list[str]): Roles required to access plugin (empty = all users)

        Optional fields:
            - dependencies (list[str]): Plugin IDs this plugin depends on. Dependencies
              are loaded before this plugin and can be accessed via context.get_dependency().
            - endpoints (list[dict]): Menu endpoint definitions for multi-endpoint plugins
              Each endpoint definition contains:
                - name (str): Endpoint method name (must match key in get_endpoints())
                - label (str): Display label for menu item
                - description (str): Optional description shown as tooltip
                - state_params (list[str]): Required frontend state fields to pass as parameters
                - icon (str): Optional Shoelace/Bootstrap icon name (e.g. "clock-history")
                  shown as the menu item's prefix icon. If omitted, no icon is shown.
                - url_openable (bool): If True, the endpoint can be opened from a link to the app
                  with `#plugin=<plugin-id>/<name>` in the URL hash; the state_params are taken
                  from the hash as well (e.g. `&collection=...&variant=...`). Only set this for
                  endpoints without side effects, since a link opens them without user interaction.

              If not specified, defaults to single menu item calling 'execute' endpoint.
              If empty list, plugin appears in list but adds no menu items.
            - hidden (bool): If True, the plugin is left out of the plugin manager's list
              (``GET /api/v1/plugins/admin``). For test fixtures only; the plugin is still
              loaded and active.

        Returns:
            dict: Plugin metadata
        """
        pass

    @abstractmethod
    def get_endpoints(self) -> dict[str, Callable]:
        """
        Return mapping of endpoint names to callable methods.

        Example:
            {
                "execute": self.execute,
                "validate": self.validate
            }

        Returns:
            dict: Mapping of endpoint names to bound methods
        """
        pass

    @classmethod
    def is_available(cls) -> bool:
        """
        Check if the plugin is available for use.

        This allows plugins to depend on runtime conditions such as:
        - Environment variables (e.g., application mode)
        - External dependencies
        - Configuration settings
        - System capabilities

        Returns:
            bool: True if plugin is available, False otherwise
        """
        return True

    @classmethod
    def unavailable_reason(cls) -> str | None:
        """
        Human-readable reason shown in the plugin manager when is_available() is False.

        Returns:
            str | None: Reason text, or None for a generic message
        """
        return None

    @classmethod
    def unavailable_reason_code(cls) -> str | None:
        """
        Message code of unavailable_reason(), which the plugin manager shows in the user's language:
        ``plugin.<id>:<key>``, a key of the plugin's catalog (``<plugin dir>/locales/<locale>.json``).

        Returns:
            str | None: Message code, or None to show unavailable_reason() as it is
        """
        return None

    async def initialize(self, context: PluginContext) -> None:
        """
        Optional initialization hook called when plugin is loaded.

        Args:
            context: Plugin context for accessing application services
        """
        pass

    async def cleanup(self) -> None:
        """
        Optional cleanup hook called on application shutdown.
        """
        pass
