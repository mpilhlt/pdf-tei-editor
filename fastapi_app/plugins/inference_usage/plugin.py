"""
Inference Usage Plugin.

Shows each user the usage of LLM inference recorded by core (`fastapi_app/lib/llm/usage.py`):
requests and tokens per provider, model and mode for the current month, year or in total, and the
last rate-limit information. Admins can select a user or see the total of all users. The page is
opened from the "Inference usage" entry of the user menu, shown once the user has sent requests.
"""

import logging
from pathlib import Path
from typing import Any, Callable

from fastapi_app.lib.plugins.frontend_extension_registry import FrontendExtensionRegistry
from fastapi_app.lib.plugins.plugin_base import Plugin, PluginContext

logger = logging.getLogger(__name__)


class InferenceUsagePlugin(Plugin):
    """Plugin showing the recorded LLM inference usage."""

    @property
    def metadata(self) -> dict[str, Any]:
        return {
            "id": "inference-usage",
            "name": "Inference Usage",
            "description": "Requests, tokens and rate limits of LLM inference, per user",
            "category": "inference",
            "version": "1.0.0",
            "required_roles": ["*"],
            # opened from the user menu, not from the plugins menu
            "endpoints": [],
        }

    def get_endpoints(self) -> dict[str, Callable]:
        return {"show": self.show}

    async def initialize(self, context: PluginContext) -> None:
        """Register the frontend extension that adds the user menu entry."""
        extension_file = Path(__file__).parent / "extensions" / "inference-usage.js"
        if extension_file.exists():
            FrontendExtensionRegistry.get_instance().register_extension(extension_file, self.metadata["id"])

    async def show(self, context: PluginContext, params: dict[str, Any]) -> dict[str, Any]:
        """Open the usage page."""
        return {"outputUrl": "/api/plugins/inference-usage/static/view.html"}
