"""Custom routes for the Inference Usage plugin."""

import asyncio
import logging
from datetime import datetime, timezone
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from fastapi_app.lib.core.dependencies import require_authenticated_user
from fastapi_app.lib.llm.registry import LLMProviderRegistry
from fastapi_app.lib.llm.usage_store import RateLimitState, UsageTotal, get_usage_store
from fastapi_app.lib.permissions.acl_utils import user_is_admin

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/plugins/inference-usage", tags=["inference-usage"])

#: The `user` value that selects the total of all users (admins only)
ALL_USERS = "*"

Period = Literal["month", "year", "total"]


class UsageSummary(BaseModel):
    """Whether the user has recorded calls, and whether they may see those of other users."""

    has_usage: bool
    is_admin: bool


class UsageRow(BaseModel):
    """The calls of one provider, model and mode in the period."""

    provider_id: str
    provider_label: str
    model_id: str
    mode: str
    requests: int
    failed: int
    images: int
    prompt_tokens: int
    completion_tokens: int
    total_tokens: int
    without_tokens: int


class RateLimitRow(BaseModel):
    """The last rate-limit headers of a provider and model, of a shared key or of the user's own key."""

    provider_id: str
    provider_label: str
    model_id: str
    own_key: bool
    headers: dict[str, str]
    updated_at: str


class UsageReport(BaseModel):
    """The usage of a user (or of all users) in a period."""

    period: Period
    since: str | None
    user: str
    users: list[str]
    rows: list[UsageRow]
    rate_limits: list[RateLimitRow]


def period_start(period: Period, now: datetime) -> datetime | None:
    """The start of the current month or year in UTC, or None for the total."""
    if period == "month":
        return now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    if period == "year":
        return now.replace(month=1, day=1, hour=0, minute=0, second=0, microsecond=0)
    return None


def _provider_labels() -> dict[str, str]:
    return {provider.id: provider.label for provider in LLMProviderRegistry.get_instance().list_providers(available_only=False)}


def _rows(totals: list[UsageTotal], labels: dict[str, str]) -> list[UsageRow]:
    return [UsageRow(provider_label=labels.get(t.provider_id, t.provider_id), **t.__dict__) for t in totals]


def _rate_limit_rows(states: list[RateLimitState], labels: dict[str, str]) -> list[RateLimitRow]:
    return [RateLimitRow(provider_label=labels.get(s.provider_id, s.provider_id), **s.__dict__) for s in states]


def _report(username: str | None, period: Period, show_users: bool) -> UsageReport:
    store = get_usage_store()
    since = period_start(period, datetime.now(timezone.utc))
    totals = store.totals(username, since)
    states = store.rate_limits(username)
    if username is not None:
        # a user sees the limits of the models they used in the period
        used = {(t.provider_id, t.model_id) for t in totals}
        states = [s for s in states if (s.provider_id, s.model_id) in used]
    labels = _provider_labels()
    return UsageReport(
        period=period,
        since=since.isoformat() if since else None,
        user=username if username is not None else ALL_USERS,
        users=store.usernames() if show_users else [],
        rows=_rows(totals, labels),
        rate_limits=_rate_limit_rows(states, labels),
    )


@router.get("/summary", response_model=UsageSummary)
async def usage_summary(user: dict[str, Any] = Depends(require_authenticated_user)) -> UsageSummary:
    """Whether the current user has recorded inference calls (the user menu shows its entry then)."""
    has_usage = await asyncio.to_thread(get_usage_store().has_calls, user["username"])
    return UsageSummary(has_usage=has_usage, is_admin=user_is_admin(user))


@router.get("/usage", response_model=UsageReport)
async def usage_report(
    period: Period = Query("month", description="month, year or total"),
    user_param: str | None = Query(None, alias="user", description="Username, or * for all users; admins only. Default: the current user"),
    user: dict[str, Any] = Depends(require_authenticated_user),
) -> UsageReport:
    """The inference usage per provider, model and mode in the period, and the last rate-limit information.

    Rate limits of shared keys are kept per provider and model, since they are the same for every
    user; those of a user's own key are the user's. A user sees the limits of the models they used
    in the period. Admins may select another user or all users (`user=*`) and get the list of users
    with recorded calls.
    """
    is_admin = user_is_admin(user)
    target = user_param or user["username"]
    if target != user["username"] and not is_admin:
        raise HTTPException(status_code=403, detail="Only admins can see the usage of other users")
    username = None if target == ALL_USERS else target
    return await asyncio.to_thread(_report, username, period, is_admin)
