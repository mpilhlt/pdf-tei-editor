"""
Custom routes for Active Sessions admin plugin.
"""

import json
import logging
from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends
from fastapi.responses import HTMLResponse
from pydantic import BaseModel

from fastapi_app.lib.core.dependencies import (
    get_auth_manager,
    get_session_manager,
    get_sse_service,
    require_admin_user,
    require_session_id,
)
from fastapi_app.lib.core.access_tokens import AccessTokenStore, get_access_token_store
from fastapi_app.lib.utils.auth import AuthManager
from fastapi_app.lib.core.sessions import SessionManager
from fastapi_app.lib.i18n.messages import user_error, user_message
from fastapi_app.lib.sse.sse_service import SSEService

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/plugins/active-sessions", tags=["active-sessions"])

FORCE_LOGOUT_CODE = "plugin.active-sessions:force_logout"
"""Message code of the default message to the users whose session is ended"""


class RemoveSessionRequest(BaseModel):
    target_session_id: str
    message: str | None = None  # message to the user; the default message in the user's language if empty


class RemoveAllSessionsRequest(BaseModel):
    message: str | None = None  # message to the users; the default message in each user's language if empty


def force_logout_data(message: str | None) -> str:
    """
    The data of the forceLogout SSE event: the message the admin wrote, or the default message as
    code, parameters and English text, which the browser shows in the user's language.
    """
    if message and message.strip():
        return json.dumps({"message": message.strip()})
    return json.dumps(user_message(FORCE_LOGOUT_CODE).model_dump())


def _format_age(created_at: float) -> str:
    """Format session age as a human-readable string."""
    delta = datetime.now() - datetime.fromtimestamp(created_at)
    total_seconds = int(delta.total_seconds())
    hours, remainder = divmod(total_seconds, 3600)
    minutes, seconds = divmod(remainder, 60)
    if hours > 0:
        return f"{hours}h {minutes}m"
    if minutes > 0:
        return f"{minutes}m {seconds}s"
    return f"{seconds}s"


def _format_last_access(last_access: float) -> str:
    """Format last access time as a human-readable string."""
    delta = datetime.now() - datetime.fromtimestamp(last_access)
    total_seconds = int(delta.total_seconds())
    hours, remainder = divmod(total_seconds, 3600)
    minutes, seconds = divmod(remainder, 60)
    if hours > 0:
        return f"{hours}h {minutes}m"
    if minutes > 0:
        return f"{minutes}m {seconds}s"
    return f"{seconds}s"



@router.get("/view", response_class=HTMLResponse)
async def view_sessions(
    user: dict[str, Any] = Depends(require_admin_user),
) -> HTMLResponse:
    """
    Serve the active sessions HTML page (sandbox client injected automatically).
    """
    from fastapi_app.lib.plugins.plugin_tools import load_plugin_html

    html = load_plugin_html(__file__, "view.html")
    return HTMLResponse(content=html)


@router.get("/data")
async def get_sessions_data(
    session_id: str = Depends(require_session_id),
    _user: dict = Depends(require_admin_user),
    session_manager: SessionManager = Depends(get_session_manager),
    auth_manager: AuthManager = Depends(get_auth_manager),
    token_store: AccessTokenStore = Depends(get_access_token_store),
) -> dict[str, list[list[str | dict[str, str | int | bool | None]]]]:
    """
    Return sessions as a DataTables-compatible JSON object. The page renders the owner and the
    action button from the structured cells, in the user's language.
    """
    sessions = session_manager.get_all_sessions()
    rows = []

    for s in sessions:
        sid = s["session_id"]
        abbrev = sid[:8] + "..."
        age_seconds = int((datetime.now() - datetime.fromtimestamp(s["created_at"])).total_seconds())
        last_access_seconds = int((datetime.now() - datetime.fromtimestamp(s["last_access"])).total_seconds())
        age = {"display": _format_age(s["created_at"]), "sort": age_seconds}
        last_access = {"display": _format_last_access(s["last_access"]), "sort": last_access_seconds}

        user_data = auth_manager.get_user_by_username(s["username"]) or {}
        fullname = user_data.get("fullname") or s["username"]
        token_label: str | None = None
        if s["token_id"]:
            token = token_store.get(s["token_id"])
            token_label = token["label"] if token else s["token_id"]
        owner: dict[str, str | int | bool | None] = {"fullname": fullname, "username": s["username"], "token": token_label}
        action: dict[str, str | int | bool | None] = {"session_id": sid, "current": sid == session_id}

        rows.append([abbrev, age, last_access, owner, action])

    return {"data": rows}


@router.post("/remove")
async def remove_session(
    body: RemoveSessionRequest,
    session_id: str = Depends(require_session_id),
    _user: dict = Depends(require_admin_user),
    session_manager: SessionManager = Depends(get_session_manager),
    sse_service: SSEService = Depends(get_sse_service),
) -> dict[str, str]:
    """
    Remove a single session. Sends a forceLogout SSE event before deleting.
    """
    target = body.target_session_id

    if target == session_id:
        raise user_error(400, "plugin.active-sessions:own_session")

    sse_service.send_message(target, "forceLogout", force_logout_data(body.message))
    session_manager.delete_session(target)

    logger.info(f"Admin removed session {target[:8]}...")
    return {"status": "removed"}


@router.post("/remove-all")
async def remove_all_sessions(
    body: RemoveAllSessionsRequest | None = None,
    session_id: str = Depends(require_session_id),
    _user: dict = Depends(require_admin_user),
    session_manager: SessionManager = Depends(get_session_manager),
    sse_service: SSEService = Depends(get_sse_service),
) -> dict[str, str | int]:
    """
    Remove all sessions except the current one. Sends forceLogout SSE to each before deleting.
    """
    sessions = session_manager.get_all_sessions()
    count = 0
    data = force_logout_data(body.message if body else None)

    for s in sessions:
        if s["session_id"] == session_id:
            continue
        sse_service.send_message(s["session_id"], "forceLogout", data)
        session_manager.delete_session(s["session_id"])
        count += 1

    logger.info(f"Admin ended {count} session(s) via remove-all")
    return {"status": "removed", "count": count}
