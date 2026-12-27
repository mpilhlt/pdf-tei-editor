"""
LLM provider registry package, see docs/development/llm-registry.md.

What does not depend on the editor is in the library `inference-kit` (https://github.com/mpilhlt/pte-plugins/tree/main/packages/inference-kit).
Its modules keep their names here: `base`, `json_response`, `metered_provider`, `openai_compatible`, `rate_limit`, `review_call` and `usage`.
"""

from .base import LLMImage, LLMModel, LLMProvider, LLMProviderError, ModelStatus, ProviderNotAvailableError
from .default_model import get_default_model, is_default_model, set_default_model
from .model_filter import has_model_filter, is_model_allowed
from .openai_compatible import OpenAICompatibleProvider, chat_completion_sync, get_completion_session
from .rate_limit import LLMRateLimitError, RateLimitTracker, get_rate_limit_tracker, post_completion
from .metered_provider import MeteredProvider
from .registry import LLMProviderRegistry
from .usage import (
    SYSTEM_USER,
    InferenceCall,
    InferenceUsage,
    inference_context,
    metered_call,
    report_attempt,
    report_rate_limit_headers,
    report_usage,
    report_usage_from_json,
    set_recorder,
)
from .http_errors import rate_limit_http_error


def _record(call: InferenceCall) -> None:
    from .usage_store import get_usage_store

    get_usage_store().record(call)


set_recorder(_record)

__all__ = [
    "LLMImage",
    "LLMModel",
    "LLMProvider",
    "LLMProviderError",
    "LLMRateLimitError",
    "RateLimitTracker",
    "get_rate_limit_tracker",
    "post_completion",
    "rate_limit_http_error",
    "ModelStatus",
    "ProviderNotAvailableError",
    "OpenAICompatibleProvider",
    "chat_completion_sync",
    "get_completion_session",
    "LLMProviderRegistry",
    "MeteredProvider",
    "SYSTEM_USER",
    "InferenceUsage",
    "inference_context",
    "metered_call",
    "report_attempt",
    "report_rate_limit_headers",
    "report_usage",
    "report_usage_from_json",
    "get_default_model",
    "has_model_filter",
    "is_default_model",
    "is_model_allowed",
    "set_default_model",
]
