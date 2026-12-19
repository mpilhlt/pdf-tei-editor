# Session ids out of URLs (issue #783, part 1)

Part of the security group of the v1 release plan (#308).

## Problem

Two core event streams still authenticated with `?sessionId=<id>`: the SSE subscription (`client.getEventStreamUrl()`, used by the `sse` plugin) and, in `JobClient`'s own EventSource mode, `/api/v1/jobs/events`. To support them, `get_session_id_from_request()` accepted the `sessionId` query parameter and a `sessionId` cookie on every route. Session ids in URLs end up in access logs, proxy logs and browser history; the cookie was never set by the frontend.

Export and import had already moved to the `X-Session-ID` header.

## Solution

- Single-use stream tokens, like the plugin launch tokens: `POST /api/v1/sse/token` returns a token valid for 60 s (`apiClient.sseToken()`). The token is stored hashed in the `launch_tokens` table with the purpose `stream`; `SessionManager.create_launch_token()`/`consume_launch_token()` take a `purpose`, and the purpose is part of the hash, so launch and stream tokens are not interchangeable. No schema change.
- `StreamTokenMiddleware` (`fastapi_app/lib/sse/stream_token.py`) redeems `?stream_token=` on `GET /api/v1/sse/subscribe` and `GET /api/v1/jobs/events` and passes the request on with the session in `X-Session-ID`. Unknown, used or expired tokens and tokens of ended sessions get 401. The routes themselves, including the job queue library's route, keep authenticating through the header.
- `get_session_id_from_request()` reads only the `X-Session-ID` header.
- Frontend: `client.getEventStreamUrl()` is async and takes no argument; `client.getJobEventsUrl(params)` does the same for job events. The `sse` plugin requests a new URL for every connection and closes the EventSource on error instead of letting the browser reconnect with the used token; a generation counter drops a token that arrives after logout or a session change. `JobClient` accepts a function as `eventsUrl` and calls it for every connection.

## Not changed

Part 2 of #783 (session binding, short-lived access tokens, re-authentication) is in group 3 of #308.
