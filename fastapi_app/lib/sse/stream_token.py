"""
Authentication of server-sent event streams without the session id in the URL.

An ``EventSource`` cannot send the ``X-Session-ID`` header. The client therefore asks for a
single-use stream token (``POST /api/v1/sse/token``) and opens the stream with
``?stream_token=<token>``. :class:`StreamTokenMiddleware` redeems the token for the event stream
routes in :data:`STREAM_PATHS` and passes the request on with the token's session id in the
``X-Session-ID`` header, so the routes authenticate through the header only.

A token is redeemed once. An ``EventSource`` that reconnects with the same URL is refused, and the
client opens a new stream with a new token.
"""

from __future__ import annotations

import logging
from urllib.parse import parse_qsl

from starlette.types import ASGIApp, Receive, Scope, Send

logger = logging.getLogger(__name__)

STREAM_TOKEN_PARAM = "stream_token"
"""Query parameter that carries a stream token"""

STREAM_PATHS = frozenset({"/api/v1/sse/subscribe", "/api/v1/jobs/events"})
"""Paths of the event streams that accept a stream token"""


async def _send_unauthorized(send: Send) -> None:
    """Send a 401 response for a stream token that is unknown, used or expired."""
    body = b'{"detail":"Stream token invalid or expired"}'
    await send({
        "type": "http.response.start",
        "status": 401,
        "headers": [
            (b"content-type", b"application/json"),
            (b"content-length", str(len(body)).encode("latin-1")),
            (b"cache-control", b"no-store"),
        ],
    })
    await send({"type": "http.response.body", "body": body})


class StreamTokenMiddleware:
    """ASGI middleware that redeems stream tokens of event stream requests for the session id header."""

    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["method"] != "GET" or scope["path"] not in STREAM_PATHS:
            await self.app(scope, receive, send)
            return

        query = parse_qsl(scope.get("query_string", b"").decode("latin-1"), keep_blank_values=True)
        token = next((value for key, value in query if key == STREAM_TOKEN_PARAM), None)
        if token is None:
            await self.app(scope, receive, send)
            return

        from fastapi_app.config import get_settings
        from fastapi_app.lib.core.dependencies import get_session_manager
        from fastapi_app.lib.core.sessions import TOKEN_PURPOSE_STREAM

        session_manager = get_session_manager()
        session_id = session_manager.consume_launch_token(token, TOKEN_PURPOSE_STREAM)
        if not session_id or not session_manager.is_session_valid(session_id, get_settings().session_timeout):
            await _send_unauthorized(send)
            return

        scope = dict(scope)
        scope["headers"] = [
            (name, value) for name, value in scope.get("headers", []) if name.lower() != b"x-session-id"
        ] + [(b"x-session-id", session_id.encode("latin-1"))]
        await self.app(scope, receive, send)
