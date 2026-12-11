# API Client Usage Guide

Guide for using the hand-maintained, typed FastAPI client.

## Overview

The frontend calls the FastAPI backend through a hand-maintained JavaScript client with JSDoc type annotations for API endpoints. One method per `/api/v1/...` operation, mirroring the router's path, request body, and response model.

**Client File**: `app/src/modules/api-client-v1.js`

## Quick Start

The `client` plugin (`app/src/plugins/client/plugin.js`) creates the instance (`new ApiClientV1(callApi)`) and exposes it as `apiClient`. In a plugin:

```javascript
const apiClient = this.getDependency('client').apiClient;

// Use typed methods
const files = await apiClient.filesList({ variant: 'grobid' });
const status = await apiClient.authStatus();
```

## Maintaining the Client

There is no generator and no regeneration command. When you add, remove, or change a route in `fastapi_app/routers/*.py`, add or update the matching method in `api-client-v1.js` by hand, in the same change — read the route and its Pydantic models directly, do not guess at the shape. See [Adding New Endpoints](#adding-new-endpoints).

## Architecture

### Dependency Injection Pattern

The client uses dependency injection for transport:

```javascript
export class ApiClientV1 {
  constructor(callApiFn) {
    this.callApi = callApiFn;  // Injected transport function
  }

  async authLogin(requestBody) {
    const endpoint = `/auth/login`
    return this.callApi(endpoint, 'POST', requestBody);
  }
}
```

Endpoints are relative to `/api/v1`; `callApi` in the `client` plugin adds the prefix.

**Benefits:**

- Framework-agnostic (no fetch/axios dependency)
- Transport handles retries, authentication, errors
- Easy to mock for testing
- Client focuses on API method signatures

### Type Safety

Every method includes complete JSDoc annotations:

```javascript
/**
 * List files
 * @param {Object=} params - Query parameters
 * @param {(string | null)=} params.variant
 * @param {boolean=} params.refresh
 * @returns {Promise<FileListResponseModel>}
 */
async filesList(params) {
  const endpoint = `/files/list`
  return this.callApi(endpoint, 'GET', params);
}
```

## Key Method Categories

### Authentication

```javascript
await apiClient.authLogin({ username: 'user', password: 'secret' });
await apiClient.authLogout();
await apiClient.authStatus();
```

### Files

```javascript
// List and retrieve
await apiClient.filesList({ variant: 'grobid' });
await apiClient.filesGetMetadata(stableId);

// Save TEI content
await apiClient.filesSave({
  xml_string: '<TEI>...</TEI>',
  file_id: stableId,
  new_version: false
});

// File operations
await apiClient.filesDelete({ files: [stableId1, stableId2] });
await apiClient.filesMove({ pdf_id: pdfStableId, destination_collection: 'archive' });
await apiClient.filesCopy({ pdf_id: pdfStableId, destination_collection: 'backup' });

// Lock management
await apiClient.filesAcquireLock({ file_id: stableId });
await apiClient.filesReleaseLock({ file_id: stableId });
await apiClient.filesCheckLock({ file_id: stableId });
await apiClient.filesHeartbeat({ file_id: stableId });
```

### Configuration

```javascript
await apiClient.configList();
await apiClient.configGet('some_key');
await apiClient.configSet({ key: 'some_key', value: 'value' });
await apiClient.configDelete('some_key');
```

### Validation

```javascript
await apiClient.validate({ xml_string: '<TEI>...</TEI>' });

await apiClient.validateAutocompleteData({ xml_string: '<TEI>...</TEI>', invalidate_cache: false });
```

## URLs, Raw Content and Downloads

The client is the only place where REST routes are written out. Plugins never build `/api/v1/...` URLs or call `fetch()` on them. `callApi` parses every response as JSON, so routes that return files, binary data or event streams have helpers in the `client` plugin (`app/src/plugins/client/plugin.js`):

| Helper | Use |
| --- | --- |
| `getFileUrl(stableId)` | URL of a file's content, for consumers that load from a URL themselves: the PDF viewer (PDF.js uses range requests), the XML editor |
| `downloadFile(stableId, {print})` | Content of a file as a `Blob` for a download (`URL.createObjectURL()` + `<a download>`); `print` gets the copy of a PDF for printing. Links to `getFileUrl()` cannot be downloaded: navigations send no `X-Session-ID` header |
| `getFileContent(stableId)` | Text content of a file, bypassing the HTTP cache |
| `downloadExport(params)` | Zip archive of `GET /export` as a `Blob`; `apiClient.export(params)` returns the statistics |
| `getEventStreamUrl()` | Promise of a URL of `/sse/subscribe` for `EventSource` (which cannot send headers), with a single-use stream token; call it for every connection |
| `getJobEventsUrl(params)` | Same for `/jobs/events`, e.g. `getJobEventsUrl({ mine: 'true' })` |

```javascript
const client = this.getDependency('client');
await pdfViewer.load(client.getFileUrl(stableId));
const xml = await client.getFileContent(stableId);
```

When a route has no method yet, add it: a JSON route to `api-client-v1.js`, a URL, raw-content or binary helper to the `client` plugin.

## Excluded Endpoints (Manual Implementation Required)

### File Uploads

Upload endpoints use `multipart/form-data` and are handled by `uploadFile()` in `app/src/plugins/client/plugin.js`, not by a client method.

**Excluded upload endpoints:**

- `POST /api/v1/files/upload`

`POST /api/v1/import` (zip archive) is `apiClient.import(file, params)`: `callApi` sends `FormData` bodies as they are.

### Server-Sent Events

SSE endpoints use `text/event-stream` and require EventSource:

The `sse` plugin (`app/src/plugins/sse/plugin.js`) opens the stream. EventSource cannot send headers, so the URL that `getEventStreamUrl()` returns carries a single-use stream token (`apiClient.sseToken()`, `POST /api/v1/sse/token`) instead of the session id. The server accepts a token once, so a reconnect needs a new URL: close the EventSource in `onerror` and open a new one instead of relying on the browser's automatic reconnect:

```javascript
const eventSource = new EventSource(await client.getEventStreamUrl());
eventSource.addEventListener('syncProgress', (event) => {
  // Handle SSE message
});
```

**Excluded SSE endpoints:**

- `GET /api/v1/sse/subscribe`
- `GET /api/v1/jobs/events`

### Server-Supplied Dynamic URLs

Some backend plugins report progress over SSE and include a `cancelUrl` chosen by that plugin (e.g. `/api/plugins/grobid/cancel/{progress_id}`, `/api/plugins/update-metadata/cancel/{progress_id}`). This is not one fixed OpenAPI operation — the URL varies per plugin and per run — so it cannot be a generated method. The consumer (`app/src/plugins/progress/plugin.js`) calls `callApi(cancelUrl, 'POST')` directly. Do not try to replace this with a named client method; there is no single route to name.

## Key Type Definitions

The typedefs at the top of `app/src/modules/api-client-v1.js` mirror the Pydantic models of the routers (e.g. `FileListResponseModel`, `SaveFileResponse`). Read them there; do not copy them into documentation.

## Adding New Endpoints

When you add new FastAPI endpoints:

1. **Define router endpoint** in `fastapi_app/routers/*.py`
2. **Add Pydantic models** for request/response validation
3. **Add the matching method** to `api-client-v1.js` by hand, in the same change: JSDoc typedefs for any new request/response models, path/query/body handling matching an existing method's pattern (see [Common Patterns](#common-patterns)), and skip it entirely for upload/SSE endpoints (see [Excluded Endpoints](#excluded-endpoints-manual-implementation-required))
4. **Call it as `apiClient.<method>()`**: the `client` plugin has no wrappers of JSON routes. It only has helpers for what `callApi` cannot do (URLs, raw or binary responses, uploads), see [URLs, Raw Content and Downloads](#urls-raw-content-and-downloads)

## Common Patterns

### Error Handling

The `callApi` function handles errors:

```javascript
try {
  await apiClient.filesSave({ ... });
} catch (error) {
  if (error.status === 401) {
    // Handle authentication error
  }
}
```

### Query Parameters (GET requests)

GET requests with parameters become query strings:

```javascript
await apiClient.filesList({ variant: 'grobid' });
// → GET /api/v1/files/list?variant=grobid
```

### Request Bodies (POST/PUT/PATCH)

Request bodies are sent as JSON:

```javascript
await apiClient.filesSave({
  xml_string: '<TEI>...</TEI>',
  file_id: stableId
});
// → POST /api/v1/files/save
// → Content-Type: application/json
```

## Testing the Client

Mock the `callApi` function for tests:

```javascript
import { ApiClientV1 } from './app/src/modules/api-client-v1.js';
import { test } from 'node:test';
import assert from 'node:assert';

test('auth login calls correct endpoint', async () => {
  const mockCallApi = async (endpoint, method, body) => {
    assert.strictEqual(endpoint, '/auth/login');
    assert.strictEqual(method, 'POST');
    return { session_id: 'abc', message: 'ok' };
  };

  const client = new ApiClientV1(mockCallApi);
  const result = await client.authLogin({
    username: 'test',
    password: 'secret'
  });

  assert.strictEqual(result.session_id, 'abc');
});
```

## Programmatic API Access (CLI Scripts)

### Environment Variables for HTTP API Access

When creating CLI scripts or external tools that access the HTTP API programmatically, support these standard environment variables:

```bash
# Personal access token (see docs/user-manual/access-tokens.md)
API_TOKEN=pte_...

# API base URL (default: http://localhost:8000)
API_BASE_URL=http://localhost:8000
```

**Standard pattern for CLI scripts:** use the shared login helper in [bin/lib/api-auth.js](../../bin/lib/api-auth.js), which exchanges the token for a session (`POST /api/v1/auth/token-login` with `Authorization: Bearer`). CLI scripts do not log in with a username and password:

```javascript
import dotenv from 'dotenv';
import { loginWithToken, resolveToken } from './lib/api-auth.js'; // from bin/

// Load .env file
dotenv.config({ path: envPath });

// --token overrides API_TOKEN
const token = resolveToken(cliToken);
if (!token) throw new Error('Provide a personal access token via --token or API_TOKEN');
const baseUrl = cliBaseUrl || process.env.API_BASE_URL || 'http://localhost:8000';
const sessionId = await loginWithToken(baseUrl, token);

// Make authenticated requests with X-Session-ID header
await fetch(`${baseUrl}/api/v1/files/list`, {
  headers: { 'X-Session-ID': sessionId }
});
```

**CLI parameter conventions:**

- `--env <path>` - Path to .env file (default: `./.env`)
- `--token <token>` - Override API_TOKEN from env
- `--base-url <url>` - Override API_BASE_URL from env

**Example implementations:**

- [bin/batch-extract.js](../../bin/batch-extract.js) - Batch PDF metadata extraction

## Best Practices

### Do

- **Update the client in the same change as the router**: add/edit the matching method by hand when you touch `fastapi_app/routers/*.py`
- **Use typed parameters**: Let IDE autocomplete guide you
- **Handle errors at transport layer**: Let `callApi` manage retries
- **Support standard env vars in CLI scripts**: Use API_TOKEN and API_BASE_URL (via `bin/lib/api-auth.js`); never add username/password login

### Don't

- **Don't bypass the client**: Use `apiClient.<method>()` instead of raw `callApi` for any fixed `/api/v1/...` route — raw `callApi` is only for uploads, SSE, and server-supplied dynamic URLs (see [Excluded Endpoints](#excluded-endpoints-manual-implementation-required))
- **Don't hand-write uploads/SSE as client methods**: keep those manual implementations
- **Don't add wrappers of JSON routes to the `client` plugin**: callers shape the request and pick fields of the response themselves (e.g. `(await apiClient.validate({ xml_string })).errors`)

## Troubleshooting

### Type Errors in IDE

1. Check the method's JSDoc against the router's actual path/Pydantic models in `fastapi_app/routers/*.py`
2. Fix the method by hand and restart the IDE/TypeScript server
