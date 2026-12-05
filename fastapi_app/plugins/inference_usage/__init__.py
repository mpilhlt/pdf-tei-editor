from .plugin import InferenceUsagePlugin
from .routes import router

plugin = InferenceUsagePlugin()

__all__ = ["InferenceUsagePlugin", "router"]
