# Server-Sent Events (SSE) Developer Guide

This guide explains how to use the SSE mechanism for real-time communication from the server to the browser sessions.

## Architecture Overview

The SSE system consists of three main components:

1. **Backend Service** (`fastapi_app/lib/sse/sse_service.py`) - `SSEService`: one message queue per client (the client id is the session id)
2. **Backend Router** (`fastapi_app/routers/sse.py`) - `GET /api/v1/sse/subscribe` and test routes (`/test/echo`, `/test/broadcast`, `/test/progress`)
3. **Frontend Plugin** (`app/src/plugins/sse/plugin.js`) - Manages the EventSource connection with automatic reconnection

Helpers for sending events are in `fastapi_app/lib/sse/sse_utils.py`.

## Connection Flow

1. User authenticates and receives a `sessionId`
2. After the app is `ready`, the `sse` plugin gets a single-use stream token (`POST /api/v1/sse/token`) and opens `/api/v1/sse/subscribe?stream_token={token}`. EventSource cannot send headers; `StreamTokenMiddleware` (`fastapi_app/lib/sse/stream_token.py`) redeems the token and passes the request on with the session in `X-Session-ID`. The session id never appears in the URL. A token works once and expires after 60 s, so every reconnect gets a new one: on an error the plugin closes the EventSource instead of letting the browser reconnect with the used token
3. Backend creates a message queue for the session
4. Server puts events into the queue; the stream sends them, and a `ping` keepalive when idle
5. On logout or session change, the plugin closes the connection

## Backend: Sending Events

### Accessing the SSE Service

Use dependency injection to get the SSE service instance (`get_sse_service` is also exported by `fastapi_app.plugin_api`):

```python
import json

from fastapi import Depends
from fastapi_app.lib.core.dependencies import get_sse_service, require_session_id
from fastapi_app.lib.sse.sse_service import SSEService

@router.post("/my-endpoint")
async def my_endpoint(
    session_id: str = Depends(require_session_id),
    sse_service: SSEService = Depends(get_sse_service),
):
    # Send event to the caller's session
    sse_service.send_message(
        client_id=session_id,
        event_type="myEvent",
        data=json.dumps({"status": "done"}),
    )
```

`send_message(client_id, event_type, data)` is synchronous and returns `False` if the client has no queue (not connected). `data` is a string; encode structured data as JSON.

### Helpers

`fastapi_app/lib/sse/sse_utils.py`:

| Function | Purpose |
| --- | --- |
| `send_notification(sse_service, session_id, message, variant="info", icon=None)` | Event `notification`; the `sse` plugin shows it as a toast |
| `send_to_user_sessions(sse_service, session_manager, username, event_type, data)` | Event to all sessions of one user (e.g. several tabs) |
| `broadcast_to_all_sessions(sse_service, session_manager, event_type, data, logger=None)` | Event to all active sessions |
| `broadcast_to_other_sessions(sse_service, session_manager, current_session_id, event_type, data, logger=None)` | Event to all sessions except the caller's |
| `ProgressBar` | Deprecated progress widget events (`progress*`); new code uses [jobs](../code-assistant/jobs.md) |

`data` of these helpers is a dict and is JSON-serialized.

### Real-World Example: Bookmarks

`fastapi_app/routers/bookmarks.py` tells the user's other tabs to reload their bookmarks:

```python
send_to_user_sessions(sse_service, session_manager, user["username"], "bookmarksChanged", {})
```

and `app/src/plugins/bookmarks/plugin.js` listens:

```javascript
this.getDependency('sse').addEventListener('bookmarksChanged', () => {
  // reload the list
})
```

Other events sent by core: `messagesChanged`, `serverChanged` (plugin change applied, see [Backend Plugins - Runtime Install](../code-assistant/backend-plugins.md#runtime-install)), `job` and `jobsResync` (see [Long-Running Jobs](../code-assistant/jobs.md#event-delivery-to-the-browser)), `notification`, `updateStatus`.

## Frontend: Receiving Events

### Accessing the SSE API

Declare `sse` as a dependency of the plugin and get it with `getDependency('sse')`:

```javascript
/**
 * @import { PluginContext } from '../../modules/plugin-context.js'
 */
import { Plugin } from '../../modules/plugin-base.js'

class MyPlugin extends Plugin {
  /** @param {PluginContext} context */
  constructor(context) {
    super(context, { name: 'my-plugin', deps: ['sse'] })
  }

  async install(state) {
    await super.install(state)
    this.getDependency('sse').addEventListener('myEvent', (event) => {
      const data = JSON.parse(event.data)
      // update the UI
    })
  }
}
```

### Listener Registration Timing

Listeners can be registered **before or after** the SSE connection is established. The plugin keeps all registered listeners and attaches them to every new EventSource, including after a reconnection, so plugins can register them in `install()`.

### Removing Event Listeners

```javascript
this.getDependency('sse').removeEventListener('myEvent', handler)
```

## Connection Management

### Automatic Reconnection

After an error, the plugin reconnects with exponential backoff: 2 s, doubled per attempt, at most 30 s, up to 10 attempts (`RECONNECT_INTERVAL`, `MAX_RECONNECT_DELAY`, `MAX_RECONNECT_ATTEMPTS`). It does not reconnect while the page unloads.

### Connection State

```javascript
const sse = this.getDependency('sse')

sse.onConnectionChange((connected) => { /* true on open, false on every error */ })

if (sse.readyState !== EventSource.OPEN) {
  sse.reconnect()
}
console.log(`Connected to: ${sse.url}, reconnect attempts: ${sse.reconnectAttempts}`)
```

## Configuration

The config key `sse.enabled` (default `true`, `config/config.json`) disables the connection when set to `false`; the plugin checks it in `ready()`.

## Testing SSE Events

API tests in `tests/api/v1/sse.api.test.js` subscribe with `eventsource-client` and trigger events through the test routes:

```javascript
import { createEventSource } from 'eventsource-client';
import { login, authenticatedRequest } from '../helpers/test-auth.js';
```

The E2E test `app/src/plugins/progress/tests/e2e/sse-progress.spec.js` covers the progress widget events.

## Best Practices

- Send to the sessions that need the event (`send_to_user_sessions`, `broadcast_to_other_sessions`) instead of broadcasting to everyone
- Keep payloads small; send a "changed" event and let the client fetch the data through the API
- Use jobs, not SSE progress events, for long-running work

## Debugging

- The browser's network tab shows the event stream of `/api/v1/sse/subscribe`
- `SSEService.get_active_clients()` lists the connected client ids

## API Reference

### Backend API

- `SSEService.send_message(client_id: str, event_type: str, data: str) -> bool`
- `SSEService.get_active_clients() -> list[str]`
- Helpers in `sse_utils.py`, see [Helpers](#helpers)

### Frontend API

- `sse.addEventListener(type: string, listener: (event: MessageEvent) => void)`
- `sse.removeEventListener(type: string, listener: (event: MessageEvent) => void)`
- `sse.onConnectionChange(listener: (connected: boolean) => void)`
- `sse.reconnect()`
- `sse.readyState` - Connection state (0=CONNECTING, 1=OPEN, 2=CLOSED; CLOSED without connection)
- `sse.url` - Current connection URL
- `sse.reconnectAttempts` - Number of reconnection attempts
