# API Documentation Reference

This document provides an overview of all available API documentation.

## Documentation Types

The project maintains multiple types of API documentation:

1. **FastAPI REST Endpoints** - HTTP API for client-server communication
2. **Frontend JavaScript Modules** - Client-side application code
3. **Backend Python Modules** - Server-side business logic and utilities
4. **Hand-maintained API Client** - Typed JavaScript client for the REST endpoints

## 1. FastAPI REST API

### Live Documentation

When the development server is running, interactive API documentation is available at:

- **Swagger UI**: [http://localhost:8000/docs](http://localhost:8000/docs)
- **ReDoc**: [http://localhost:8000/redoc](http://localhost:8000/redoc)

These provide:

- Interactive endpoint testing
- Request/response schemas
- Authentication requirements
- Parameter validation rules

### OpenAPI Schema

The complete OpenAPI 3.0 schema is available at:

- **JSON**: [http://localhost:8000/openapi.json](http://localhost:8000/openapi.json)

### REST Endpoint Categories

Core routers are in `fastapi_app/routers/` (plus `fastapi_app/api/auth.py` and `fastapi_app/api/config.py`) and are mounted under `/api/v1` in `fastapi_app/main.py`. Backend plugins add routes under `/api/plugins/<plugin id>/`; synchronization (e.g. WebDAV) is provided by plugins, not by core routes. The list below is an overview; the OpenAPI schema is complete.

**Authentication**

- `/api/v1/auth/login` - User login
- `/api/v1/auth/token-login` - Exchange a personal access token (`Authorization: Bearer pte_...`) for a session
- `/api/v1/auth/tokens` - List, create (`POST`) and revoke (`DELETE /{token_id}`) personal access tokens; `/eligible-users` lists the users the caller may create tokens for
- `/api/v1/auth/logout` - User logout
- `/api/v1/auth/status` - Session status and current user

**Collections and Projects**

- `/api/v1/collections` - List, create collections
- `/api/v1/collections/{id}` - Get, update, delete a collection; `/rename`, `/files`
- `/api/v1/projects` - Project management

**Files**

- `/api/v1/files/list` - List accessible files
- `/api/v1/files/{document_id}` - Serve file content (PDF/XML)
- `/api/v1/files/save` - Save TEI XML content
- `/api/v1/files/upload` - Upload new PDF
- `/api/v1/files/copy` - Copy files between collections
- `/api/v1/files/move` - Move files between collections
- `/api/v1/files/delete` - Soft-delete files
- `/api/v1/files/garbage_collect` - Run the registered garbage-collection tasks

**File Locks**

- `/api/v1/files/locks` - Get current locks
- `/api/v1/files/check_lock` - Check lock status
- `/api/v1/files/acquire_lock` - Acquire editing lock
- `/api/v1/files/release_lock` - Release editing lock
- `/api/v1/files/heartbeat` - Extend lock expiration

**Extraction and OCR**

- `/api/v1/extract/list` - List available extractors
- `/api/v1/extract/check` - Check whether an extraction can run now
- `/api/v1/extract` - Extract TEI from PDF or XML (synchronous)
- `/api/v1/extract/job` - Extract as a job (type `extract`, optionally with text recognition first)
- `/api/v1/ocr/...` - Text recognition, text quality, text corrections, LLM review

**Validation**

- `/api/v1/validate` - Validate TEI XML
- `/api/v1/validate/autocomplete-data` - Get autocomplete data
- `/api/v1/validate/teiheader-structure` - teiHeader structure

**Jobs**

- `/api/v1/jobs/...` - Job queue (`fastapi_app/lib/jobs/routes.py`, see [Long-Running Jobs](../code-assistant/jobs.md))

**SSE (Server-Sent Events)**

- `/api/v1/sse/subscribe` - Subscribe to real-time events
- `/api/v1/sse/test/echo`, `/test/broadcast`, `/test/progress` - Test routes

**Users & RBAC**

- `/api/v1/users` - User management
- `/api/v1/groups` - Group management
- `/api/v1/roles` - Role management

**Other**

- `/api/v1/config/...` - Configuration (see [Configuration](configuration.md))
- `/api/v1/plugins/...` - Backend plugins and plugin administration
- `/api/v1/llm/...` - LLM providers and default model (see [LLM Provider Registry](llm-registry.md))
- `/api/v1/document-rules/...`, `/api/v1/messages/...`, `/api/v1/bookmarks`, `/api/v1/secrets`, `/api/v1/navigation-xpath`, `/api/v1/maintenance/...`, `/api/v1/manual/...`

## 2. Frontend JavaScript API

### Generated HTML Documentation

Frontend module documentation is auto-generated from JSDoc comments using the `jsdoc` tool with its default template.

**Generate frontend docs:**

```bash
npm run docs:frontend
```

**View frontend docs:**

```bash
npm run docs:serve
# Open http://localhost:8080/frontend
```

**Location:** `docs/api/frontend/` (git-ignored)

### Module Categories

**Plugin System**

- `plugin-base.js` - Base plugin class with lifecycle hooks
- `plugin-manager.js` - Plugin registration and lifecycle management
- `plugin-context.js` - Plugin API context for state/events

**State Management**

- `state-manager.js` - Application state with change detection
- `application.js` - Main application controller

**UI System**

- `ui-system.js` - UI element registration and navigation
- `panels/*.js` - Panel management

**RBAC**

- `rbac/entity-schemas.js` - Schemas of the RBAC entities
- `acl-utils.js` - Access control utilities

**Editors**

- `xmleditor.js` - CodeMirror-based XML editor
- `navigatable-xmleditor.js` - XML editor with navigation
- `pdfviewer.js` - PDF.js viewer integration

**Utilities**

- `utils.js` - General utilities
- `sl-utils.js` - Shoelace component helpers
- `browser-utils.js` - Browser compatibility utilities

**API Client**

- `api-client-v1.js` - Hand-maintained FastAPI client (see [API Client](../code-assistant/api-client.md))

## 3. Backend Python API

### Generated HTML Documentation

Backend module documentation is auto-generated from Google-style docstrings using `pdoc`.

**Generate backend docs:**

```bash
npm run docs:backend
```

**View backend docs:**

```bash
npm run docs:serve
# Open http://localhost:8080/backend
```

**Location:** `docs/api/backend/` (git-ignored)

### Generated JSON Documentation

Machine-readable JSON documentation for AI code assistants.

**Generate backend JSON:**

```bash
npm run docs:backend:json
```

**Location:** `docs/api/backend-api.json` (git-ignored)

**Usage:** This JSON file contains complete class/function signatures with type annotations and docstrings. Use it to verify API existence and signatures before writing code that calls backend methods.

### Module Categories

**Core Libraries (`fastapi_app/lib/`)** — see [Backend Architecture](../code-assistant/architecture-backend.md) for the full list

- `permissions/access_control.py` - Document permission checking
- `utils/auth.py` - User authentication
- `core/database.py` - SQLite database operations
- `repository/file_repository.py` - File metadata CRUD
- `storage/file_storage.py` - Physical file storage
- `core/locking.py` - File editing locks
- `core/sessions.py` - Session management
- `utils/tei_utils.py` - TEI XML processing utilities
- `permissions/user_utils.py` - User and collection access utilities
- `utils/xml_utils.py` - XML processing
- `core/migrations/` - Database migration infrastructure

**Built-in Plugins (`fastapi_app/plugins/`)**

`active_sessions`, `backup_restore`, `dashboard`, `document_search`, `inference_usage`, `log_viewer`, `ocrmypdf`, `recent_documents`, `review_queue`, `tei_wizard`, `xslt_export`. The first-party plugins (GROBID, edit history, IAA analyzer, ...) are packages in [pte-plugins](https://github.com/mpilhlt/pte-plugins).

**API Routes**

- `fastapi_app/api/auth.py`, `fastapi_app/api/config.py` - Authentication and configuration endpoints
- `fastapi_app/routers/collections.py`, `projects.py` - Collection and project management
- `fastapi_app/routers/files_*.py` - File operations (list, serve, save, upload, locks, ...)
- `fastapi_app/routers/extraction.py`, `ocr.py` - TEI extraction, text recognition
- `fastapi_app/routers/validation.py` - XML validation
- `fastapi_app/routers/sse.py` - Server-sent events
- `fastapi_app/lib/jobs/routes.py` - Job queue routes under `/api/v1/jobs` (see [Long-Running Jobs](../code-assistant/jobs.md))
- `fastapi_app/routers/users.py`, `groups.py`, `roles.py` - RBAC management

## 4. Hand-maintained API Client

### Maintenance

The frontend API client mirrors the FastAPI routes by hand; see [docs/code-assistant/api-client.md](../code-assistant/api-client.md) for the maintenance workflow.

**Location:** `app/src/modules/api-client-v1.js` — update the matching method here in the same change whenever you add, remove, or change a route in `fastapi_app/routers/*.py`.

### Usage

The `client` plugin creates the instance with its transport function (`new ApiClientV1(callApi)`); plugins use it through `getDependency('client').apiClient`:

```javascript
const apiClient = this.getDependency('client').apiClient;

const files = await apiClient.filesList({ variant: 'grobid' });
await apiClient.filesSave({ xml_string: '<TEI>...</TEI>', file_id: stableId });
```

Methods carry JSDoc types that mirror the Pydantic models of the routes.

## Documentation Commands

### Generate All Documentation

```bash
npm run docs:generate
```

Generates:

- Frontend HTML docs
- Backend HTML docs
- Backend JSON docs

### Generate Specific Documentation

```bash
npm run docs:frontend        # Frontend HTML only
npm run docs:backend         # Backend HTML only
npm run docs:backend:json    # Backend JSON only
```

### Serve Documentation Locally

```bash
npm run docs:serve
```

Starts HTTP server at [http://localhost:8080](http://localhost:8080) serving:

- `frontend/` - Frontend module docs
- `backend/` - Backend module docs
- `backend-api.json` - Machine-readable backend API

### Clean Generated Documentation

```bash
npm run docs:clean
```

Removes all generated documentation files.

## Programmatic API Access

Scripts and other programs call the same HTTP API as the web interface. They authenticate with a [personal access token](../user-manual/access-tokens.md) (`pte_...`), which they exchange for a session at `POST /api/v1/auth/token-login` (sending the token as `Authorization: Bearer <token>`), and then send the session ID in the `X-Session-ID` header of every request. The REST endpoints are listed in the Swagger UI at `/docs` of a running instance (see [FastAPI REST API](#1-fastapi-rest-api)).

### Calling the API with an access token

The examples below read the token from the `API_TOKEN` environment variable, list the collections the token's user can access and end the session. Run them with `API_TOKEN=pte_... API_BASE_URL=https://pdf-tei-editor.example.org` set.

**Node.js** (18 or later, no dependencies; save as `list-collections.mjs` and run `node list-collections.mjs`):

```javascript
const baseUrl = process.env.API_BASE_URL || 'http://localhost:8000';
const token = process.env.API_TOKEN;

// Exchange the token for a session
const login = await fetch(`${baseUrl}/api/v1/auth/token-login`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}` },
});
if (!login.ok) {
  throw new Error(`Login failed: ${login.status} ${await login.text()}`);
}
const { username, sessionId } = await login.json();
const headers = { 'X-Session-ID': sessionId };

try {
  // Call any endpoint with the session ID
  const response = await fetch(`${baseUrl}/api/v1/collections`, { headers });
  if (!response.ok) {
    throw new Error(`Request failed: ${response.status} ${await response.text()}`);
  }
  const collections = await response.json();
  console.log(`Collections of ${username}:`, collections.map(c => c.id).join(', '));
} finally {
  // End the session
  await fetch(`${baseUrl}/api/v1/auth/logout`, { method: 'POST', headers });
}
```

**Python** (3.9 or later, with [requests](https://pypi.org/project/requests/); run `python list_collections.py`):

```python
import os

import requests

base_url = os.environ.get("API_BASE_URL", "http://localhost:8000")
token = os.environ["API_TOKEN"]

with requests.Session() as http:
    # Exchange the token for a session
    login = http.post(f"{base_url}/api/v1/auth/token-login", headers={"Authorization": f"Bearer {token}"})
    login.raise_for_status()
    user = login.json()
    http.headers["X-Session-ID"] = user["sessionId"]

    try:
        # Call any endpoint with the session ID
        response = http.get(f"{base_url}/api/v1/collections")
        response.raise_for_status()
        print(f"Collections of {user['username']}:", ", ".join(c["id"] for c in response.json()))
    finally:
        # End the session
        http.post(f"{base_url}/api/v1/auth/logout")
```

A session created from a token ends when the token is revoked or expires, or after the usual inactivity timeout, so long-running scripts should log in again on a `401` response.

### Environment Variables for CLI Scripts

All CLI scripts and external tools that access the HTTP API should support these environment variables (from `.env` file):

```bash
# Personal access token (see docs/user-manual/access-tokens.md)
API_TOKEN=pte_...

# API base URL (default: http://localhost:8000)
API_BASE_URL=http://localhost:8000
```

**Example usage:**

```bash
# Create .env file with a personal access token (see docs/user-manual/access-tokens.md)
cat > .env << EOF
API_TOKEN=pte_...
API_BASE_URL=http://localhost:8000
EOF

# Run CLI script (will read credentials from .env)
node bin/batch-extract.js /path/to/pdfs --collection my_collection --extractor mock-extractor

# Or override via CLI parameters
node bin/batch-extract.js /path/to/pdfs \
  --token pte_... \
  --base-url http://localhost:8000 \
  --collection my_collection \
  --extractor mock-extractor
```

**CLI scripts should:**

- Accept optional `--env <path>` parameter (default: `./.env`)
- Support `--token` and `--base-url` CLI parameters that override env vars
- Log in with the shared helper in `bin/lib/api-auth.js`, which exchanges the token for a session at `/api/v1/auth/token-login`; CLI scripts do not support username/password login
- Make authenticated requests with `X-Session-ID` header

**Example implementations:**

- [bin/batch-extract.js](../../bin/batch-extract.js) - Batch PDF metadata extraction

## Best Practices

### For Developers

**Before adding new code:**

1. Check generated documentation to verify APIs don't already exist
2. Use backend JSON (`docs/api/backend-api.json`) to verify method signatures
3. Consult frontend HTML docs to understand existing patterns
4. Review FastAPI docs at `/docs` for endpoint requirements

**After adding new code:**

1. Add comprehensive JSDoc comments (frontend)
2. Add Google-style docstrings (backend)
3. Regenerate documentation: `npm run docs:generate`
4. Verify documentation renders correctly: `npm run docs:serve`

**When creating new endpoints:**

1. Add endpoint to appropriate router in `fastapi_app/routers/`
2. Add the matching method by hand to `app/src/modules/api-client-v1.js`
3. Check the method's JSDoc matches the route and Pydantic models
4. Update integration tests

### For AI Code Assistants

**Before suggesting new APIs:**

1. Read class definition or module exports
2. Check `docs/api/backend-api.json` for Python signatures
3. Check frontend HTML docs for JavaScript exports
4. Verify in FastAPI docs at `/docs`

**Never:**

- Assume a method exists without verification
- Use generic "object" types when specific types exist in docs
- Skip documentation generation after adding new code

## Related Documentation

- [Architecture Overview](architecture.md) - System design and components
- [Database Schema](database.md) - Database structure and migrations
- [Access Control](access-control.md) - RBAC and permissions
- [Plugin System](plugin-system.md) - Creating plugins
- [Testing Guide](testing.md) - API testing patterns
- [Contributing](contributing.md) - Development workflow
