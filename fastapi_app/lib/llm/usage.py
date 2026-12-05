"""
Recording the usage of LLM inference: requests, tokens and rate limits, per user, model and document.

`LLMProviderRegistry.get_provider_for_user()` returns the provider wrapped in a `MeteredProvider`
(see metered_provider.py). Each of its `chat_completion*()` calls opens a usage record with
`metered_call()`. Inside the call, providers report what the service tells them:

- `post_completion()` reports the rate-limit headers and the number of requests it sent, and the
  token counts of an OpenAI-compatible or Anthropic response body (`report_usage_from_json()`).
- Providers making their requests otherwise (an SDK, httpx) call `report_usage()` and
  `report_rate_limit_headers()` themselves.

The record lives in a ContextVar, which `asyncio.to_thread()` carries into the worker thread, so a
provider that runs its request in a thread reports into the same record. When the call ends, the
record is logged at DEBUG level and stored in the usage store (usage_store.py).

The document and the feature that made the call are set by the caller with `inference_context()`.
Calls without a user (e.g. background jobs started without one) are stored under `SYSTEM_USER`.
"""

import logging
import time
from collections.abc import Iterator, Mapping
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass, field
from typing import Literal

logger = logging.getLogger(__name__)

#: The user under which calls without a user are stored
SYSTEM_USER = "(system)"

InferenceMode = Literal["text", "image", "pdf"]
"""What a call sent along with the prompt: nothing, images or a PDF."""

InferenceOutcome = Literal["ok", "rate_limited", "timeout", "error", "cancelled"]
"""How a call ended."""


@dataclass
class InferenceUsage:
    """What a provider reported for one call. Token counts are None if the service did not send them."""

    prompt_tokens: int | None = None
    completion_tokens: int | None = None
    total_tokens: int | None = None
    #: The rate-limit headers of the last response (see rate_limit.capture_rate_limit_headers())
    rate_limit_headers: dict[str, str] = field(default_factory=dict)
    #: The HTTP requests sent, including those repeated after a short rate-limit wait
    attempts: int = 0


@dataclass(frozen=True)
class InferenceContext:
    """What a call is made for, set by the caller with inference_context()."""

    stable_id: str | None = None
    feature: str | None = None


@dataclass(frozen=True)
class InferenceCall:
    """One finished call, as it is logged and stored."""

    username: str
    provider_id: str
    model_id: str
    mode: InferenceMode
    image_count: int
    own_key: bool
    outcome: InferenceOutcome
    duration_ms: int
    usage: InferenceUsage
    context: InferenceContext


_current_usage: ContextVar[InferenceUsage | None] = ContextVar("inference_usage", default=None)
_current_context: ContextVar[InferenceContext | None] = ContextVar("inference_context", default=None)


@contextmanager
def inference_context(stable_id: str | None = None, feature: str | None = None) -> Iterator[None]:
    """Attribute the calls made inside the block to a document (`stable_id`) and a feature (e.g. "annotation-review").

    Blocks may be nested: an inner block keeps the outer values it does not set.
    """
    outer = _current_context.get()
    merged = InferenceContext(
        stable_id=stable_id if stable_id is not None else (outer.stable_id if outer else None),
        feature=feature if feature is not None else (outer.feature if outer else None),
    )
    token = _current_context.set(merged)
    try:
        yield
    finally:
        _current_context.reset(token)


def current_usage() -> InferenceUsage | None:
    """The usage record of the call in progress, or None outside a metered call."""
    return _current_usage.get()


def _add(current: int | None, value: int | None) -> int | None:
    if value is None:
        return current
    return value if current is None else current + value


def report_usage(prompt_tokens: int | None = None, completion_tokens: int | None = None, total_tokens: int | None = None) -> None:
    """Add the token counts of a response to the call in progress. Several responses of one call add up.

    The total is computed from the prompt and completion tokens if the service does not send it.
    Outside a metered call, nothing happens.
    """
    usage = _current_usage.get()
    if usage is None:
        return
    if total_tokens is None and prompt_tokens is not None and completion_tokens is not None:
        total_tokens = prompt_tokens + completion_tokens
    usage.prompt_tokens = _add(usage.prompt_tokens, prompt_tokens)
    usage.completion_tokens = _add(usage.completion_tokens, completion_tokens)
    usage.total_tokens = _add(usage.total_tokens, total_tokens)


def report_rate_limit_headers(headers: Mapping[str, str]) -> None:
    """Keep the rate-limit headers of a response for the call in progress; only rate-limit headers are kept."""
    from .rate_limit import capture_rate_limit_headers

    usage = _current_usage.get()
    if usage is None:
        return
    captured = capture_rate_limit_headers(headers)
    if captured:
        usage.rate_limit_headers = captured


def report_attempt() -> None:
    """Count one HTTP request of the call in progress."""
    usage = _current_usage.get()
    if usage is not None:
        usage.attempts += 1


def _int_or_none(value: object) -> int | None:
    return value if isinstance(value, int) and not isinstance(value, bool) else None


def report_usage_from_json(body: object) -> None:
    """Report the `usage` of a response body: OpenAI (`prompt_tokens`, `completion_tokens`, `total_tokens`) or Anthropic (`input_tokens`, `output_tokens`) form."""
    if not isinstance(body, Mapping):
        return
    usage = body.get("usage")
    if not isinstance(usage, Mapping):
        return
    prompt = _int_or_none(usage.get("prompt_tokens", usage.get("input_tokens")))
    completion = _int_or_none(usage.get("completion_tokens", usage.get("output_tokens")))
    total = _int_or_none(usage.get("total_tokens"))
    if prompt is not None or completion is not None or total is not None:
        report_usage(prompt, completion, total)


def _outcome_of(error: BaseException) -> InferenceOutcome:
    import asyncio

    from .rate_limit import LLMRateLimitError

    if isinstance(error, LLMRateLimitError):
        return "rate_limited"
    if isinstance(error, asyncio.CancelledError):
        return "cancelled"
    if isinstance(error, TimeoutError) or "Timeout" in type(error).__name__:
        return "timeout"
    return "error"


def _log(call: InferenceCall) -> None:
    usage = call.usage
    parts = [
        f"provider={call.provider_id}",
        f"model={call.model_id}",
        f"mode={call.mode}",
    ]
    if call.image_count:
        parts.append(f"images={call.image_count}")
    parts += [
        f"user={call.username}",
        f"outcome={call.outcome}",
        f"tokens={usage.prompt_tokens}/{usage.completion_tokens}/{usage.total_tokens}",
        f"attempts={usage.attempts}",
        f"duration={call.duration_ms}ms",
    ]
    if call.own_key:
        parts.append("own_key")
    if call.context.stable_id:
        parts.append(f"document={call.context.stable_id}")
    if call.context.feature:
        parts.append(f"feature={call.context.feature}")
    remaining = {name: value for name, value in usage.rate_limit_headers.items() if "remaining" in name or name == "retry-after"}
    if remaining:
        parts.append(f"rate_limit={remaining}")
    logger.debug("Inference: " + " ".join(parts))


def _store(call: InferenceCall) -> None:
    from .usage_store import get_usage_store

    try:
        get_usage_store().record(call)
    except Exception as e:  # noqa: BLE001 - recording must never break an inference call
        logger.warning(f"Could not record the inference usage: {e}")


@contextmanager
def metered_call(
    *,
    username: str | None,
    provider_id: str,
    model_id: str,
    mode: InferenceMode = "text",
    image_count: int = 0,
    own_key: bool = False,
) -> Iterator[InferenceUsage]:
    """Record one inference call made inside the block: log it and store it when the block ends.

    Calls made inside another metered call (a provider calling one of its own methods) are counted
    once, by the outer call. Recording errors are logged and never raised.
    """
    if _current_usage.get() is not None:
        yield _current_usage.get()  # type: ignore[misc]
        return
    usage = InferenceUsage()
    token = _current_usage.set(usage)
    started = time.monotonic()
    outcome: InferenceOutcome = "ok"
    try:
        yield usage
    except BaseException as e:
        outcome = _outcome_of(e)
        raise
    finally:
        _current_usage.reset(token)
        call = InferenceCall(
            username=username or SYSTEM_USER,
            provider_id=provider_id,
            model_id=model_id,
            mode=mode,
            image_count=image_count,
            own_key=own_key,
            outcome=outcome,
            duration_ms=round((time.monotonic() - started) * 1000),
            usage=usage,
            context=_current_context.get() or InferenceContext(),
        )
        _log(call)
        _store(call)
