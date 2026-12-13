"""
Unit tests for event stream tokens and the session id lookup of requests.

@testCovers fastapi_app/lib/sse/stream_token.py
@testCovers fastapi_app/lib/core/sessions.py
@testCovers fastapi_app/lib/utils/server_utils.py
@testCovers fastapi_app/routers/sse.py
"""

import gc
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).parent.parent.parent.parent))

from fastapi import Depends, FastAPI, Header
from fastapi.testclient import TestClient

from fastapi_app.lib.core.db_utils import close_all_connections
from fastapi_app.lib.core.dependencies import get_session_id, get_session_manager
from fastapi_app.lib.core.sessions import TOKEN_PURPOSE_STREAM, SessionManager
from fastapi_app.lib.sse.stream_token import StreamTokenMiddleware
from fastapi_app.routers import sse as sse_router


def _build_app() -> FastAPI:
    """App whose stream routes report the session they were authenticated with."""
    app = FastAPI()
    app.add_middleware(StreamTokenMiddleware)

    @app.get("/api/v1/jobs/events")
    async def job_events(x_session_id: str | None = Header(None, alias="X-Session-ID")) -> dict[str, str | None]:
        return {"session": x_session_id}

    @app.get("/api/v1/other")
    async def other(session_id: str | None = Depends(get_session_id)) -> dict[str, str | None]:
        return {"session": session_id}

    app.include_router(sse_router.router, prefix="/api/v1")
    return app


class TestStreamTokens(unittest.TestCase):
    """Stream token endpoint, middleware and the header-only session lookup."""

    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.session_mgr = SessionManager(Path(self.temp_dir.name))
        self.session_id = self.session_mgr.create_session("alice")
        self.patcher = patch("fastapi_app.lib.core.dependencies.get_session_manager", return_value=self.session_mgr)
        self.patcher.start()
        app = _build_app()
        app.dependency_overrides[get_session_manager] = lambda: self.session_mgr
        self.client = TestClient(app)

    def tearDown(self) -> None:
        self.patcher.stop()
        close_all_connections()
        gc.collect()
        self.temp_dir.cleanup()

    def _token(self) -> str:
        response = self.client.post("/api/v1/sse/token", headers={"X-Session-ID": self.session_id})
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertGreater(body["expires_in"], 0)
        return body["token"]

    def test_token_endpoint_requires_valid_session(self) -> None:
        self.assertEqual(self.client.post("/api/v1/sse/token").status_code, 401)
        self.assertEqual(self.client.post("/api/v1/sse/token", headers={"X-Session-ID": "invalid"}).status_code, 401)

    def test_token_authenticates_stream_once(self) -> None:
        token = self._token()
        response = self.client.get(f"/api/v1/jobs/events?mine=true&stream_token={token}")
        self.assertEqual(response.json(), {"session": self.session_id})
        self.assertEqual(self.client.get(f"/api/v1/jobs/events?stream_token={token}").status_code, 401)

    def test_unknown_token_is_rejected(self) -> None:
        self.assertEqual(self.client.get("/api/v1/jobs/events?stream_token=nope").status_code, 401)

    def test_token_of_ended_session_is_rejected(self) -> None:
        token = self._token()
        self.session_mgr.delete_session(self.session_id)
        self.assertEqual(self.client.get(f"/api/v1/jobs/events?stream_token={token}").status_code, 401)

    def test_token_replaces_a_forged_header(self) -> None:
        token = self._token()
        response = self.client.get(f"/api/v1/jobs/events?stream_token={token}", headers={"X-Session-ID": "other"})
        self.assertEqual(response.json(), {"session": self.session_id})

    def test_token_is_ignored_outside_stream_routes(self) -> None:
        token = self._token()
        self.assertEqual(self.client.get(f"/api/v1/other?stream_token={token}").json(), {"session": None})
        # still unused
        self.assertEqual(self.client.get(f"/api/v1/jobs/events?stream_token={token}").json(), {"session": self.session_id})

    def test_launch_and_stream_tokens_are_not_interchangeable(self) -> None:
        launch = self.session_mgr.create_launch_token(self.session_id)
        self.assertEqual(self.client.get(f"/api/v1/jobs/events?stream_token={launch}").status_code, 401)
        stream = self.session_mgr.create_launch_token(self.session_id, purpose=TOKEN_PURPOSE_STREAM)
        self.assertIsNone(self.session_mgr.consume_launch_token(stream))

    def test_session_id_is_read_from_header_only(self) -> None:
        self.assertEqual(self.client.get(f"/api/v1/other?sessionId={self.session_id}").json(), {"session": None})
        self.client.cookies.set("sessionId", self.session_id)
        self.assertEqual(self.client.get("/api/v1/other").json(), {"session": None})
        self.client.cookies.clear()
        self.assertEqual(
            self.client.get("/api/v1/other", headers={"X-Session-ID": self.session_id}).json(),
            {"session": self.session_id},
        )


if __name__ == "__main__":
    unittest.main()
