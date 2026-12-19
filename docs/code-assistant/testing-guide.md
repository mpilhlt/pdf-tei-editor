# Testing Guide

Essential testing information for code assistants. For comprehensive testing documentation, see [../development/testing.md](../development/testing.md).

## Test Structure

The file name suffix states the type of a test, independent of its directory (`tests/lib/test-discovery.js`):

| Suffix | Type | Runner |
| --- | --- | --- |
| `*.test.js` | JS unit test (node:test, no server) | `tests/unit-test-runner.js` |
| `*.api.test.js` | API test, needs a running backend; always in a `tests/api/` directory | `tests/backend-test-runner.js` |
| `*.integration.test.js` | Manual test with its own `.env.test`, not run in CI | none |
| `*.spec.js` | Playwright E2E test | `tests/e2e-runner.js` |
| `test_*.py` | Python unit test | `tests/unit-test-runner.py` |

The runners find tests by suffix in all test locations:

```text
tests/
├── unit/{js,fastapi}/          # Core unit tests
├── api/v1/                     # Core API tests (*.api.test.js)
├── e2e/tests/                  # Core E2E tests (*.spec.js)
├── lib/                        # Runner libraries (test discovery, import graph, plugin test staging)
├── backend-test-runner.js      # API test runner
├── e2e-runner.js               # E2E test runner
└── smart-test-runner.js        # Selects the tests affected by a change
app/src/plugins/<name>/tests/   # Frontend plugin tests (*.test.js, e2e/*.spec.js)
fastapi_app/plugins/<name>/tests/  # Backend plugin tests, see below
```

`npm run check:test-names` fails on test files whose names break the scheme, e.g. a plain `*.test.js` in a `tests/api/` directory or a `foo_test.js` that no runner picks up; `tests/unit/js/test-names.test.js` runs the check in CI. Pass `--plugin-tests <dir>` to check an external plugin directory too.

**Shared helpers without relative paths.** Tests outside `tests/` import shared helpers and fixtures through the Node subpath imports declared in `package.json`, which Node and Playwright resolve:

| Alias | Directory |
| --- | --- |
| `#test-helpers/*` | `tests/lib/*` |
| `#api-helpers/*` | `tests/api/helpers/*` |
| `#e2e-helpers/*` | `tests/e2e/tests/helpers/*` |
| `#e2e-fixtures/*` | `tests/e2e/fixtures/*` |
| `#unit-fixtures/*` | `tests/unit/fixtures/*` |

```javascript
// app/src/plugins/inference-settings/tests/e2e/inference-settings.spec.js
import { test, expect } from '#e2e-fixtures/debug-on-failure.js';
import { navigateAndLogin } from '#e2e-helpers/login-helper.js';
```

The code under test is imported with a short relative path (`../plugin.js` from `tests/`, `../../plugin.js` from `tests/e2e/`).

**Which tests go where.** A test of one frontend plugin goes into `app/src/plugins/<name>/tests/` (unit) or `tests/e2e/` below it (Playwright), with helpers only its specs use in `tests/e2e/helpers/`. A test of plugin `A` together with plugins that `A` depends on belongs to `A`. Tests of modules and core code, and tests that need several plugins without a dependency between them, stay in `tests/` (the latter with `@requiresPlugins`). The boundary check (rule 4 in [plugin-isolation.md](../development/plugin-isolation.md#the-isolation-contract)) fails on a test outside a plugin folder that imports a plugin without `@requiresPlugins`.

**`@requiresPlugins`.** A test that needs plugins it does not belong to lists them in a JSDoc comment (JS) or the module docstring (Python): `@requiresPlugins bookmarks, dashboard`. The runners skip the test, and report it as skipped, when one of the plugins does not exist (`app/src/plugins/<name>.js`, `app/src/plugins/<name>/plugin.js`, `fastapi_app/plugins/<name>/plugin.py` or a plugin in a `--plugin-tests` directory). The `isolation` CI job runs the core E2E specs without the removable frontend plugins, so a core spec that uses a removable plugin needs the annotation, or, for the single test that needs it, a call to `skipWithoutPlugins(page, ...names)` from `#e2e-helpers/plugin-helper.js` (see [Verifying isolation](../development/plugin-isolation.md#verifying-isolation)).

## Quick Commands

```bash
# Before pushing: run the tests for the branch's changes against devel (CI runs all tests)
npm run test:changed -- $(git diff --name-only origin/devel...HEAD)

# Run tests for uncommitted changes only
npm run test:changed

# Check which tests would run without executing them
npm run test:changed -- --dry-run
npm run test:changed -- --names-only  # Output only test file names

# Unit tests
npm run test:unit:js          # JavaScript units
node tests/unit-test-runner.js tests/unit/js/foo.test.js  # some JS unit test files
# running a file with node --test directly needs the runner's options:
# node --test --experimental-test-module-mocks --import ./tests/lib/english-catalogs.js <file>
npm run test:unit:fastapi     # Python units (4 parallel processes)
uv run python tests/unit-test-runner.py --jobs 4 tests/unit/fastapi  # same, any number of processes

# API tests (local FastAPI server, no containers)
npm run test:api              # All API tests
npm run test:api -- --grep "save"    # Filter by file path pattern
npm run test:api -- --grep "files_serve_caching"  # Run specific test file

# E2E tests (Playwright)
npm run test:e2e              # All E2E tests with local server
npm run test:e2e:headed       # Show browser
npm run test:e2e:debug        # Step-through debugging
npm run test:e2e:debug-failure # Capture debug artifacts on failure (headless)
npm run test:e2e -- --grep "should upload"  # Filter by test name pattern
npm run test:e2e -- --shard 2/4   # Second of four shards, split by file (as in CI)

# Select suites of the smart runner (CI runs unit/API and the E2E shards in separate jobs)
node tests/smart-test-runner.js --all --suites js,py,api
node tests/smart-test-runner.js --all --suites e2e --shard 2/4

# Cross-browser E2E tests (real browser engines, no login required)
npm run test:e2e:xmleditor-browsers  # xmlTagSync tests in chromium, firefox, webkit

# Container tests (runs all tests inside container)
npm run test:container                                  # Run with cache
npm run test:container -- --no-cache                    # Rebuild all layers
npm run test:container -- path/to/file.js               # Test specific files
npm run test:container -- --browser firefox             # Use specific browser
npm run test:container -- --browser chromium,firefox,webkit  # Test multiple browsers
```

## Test Types

### Unit Tests

- **Location**: `tests/unit/{js,fastapi}/`, `app/src/plugins/<name>/tests/`, `fastapi_app/plugins/<name>/tests/`
- **Naming**: `*.test.js`, `test_*.py`
- **Purpose**: Test isolated functions/classes
- **Run**: `npm run test:unit`

#### Python Unit Tests with FastAPI Routes

Python unit tests for backend plugins and custom routes use a combination of dependency injection overrides and mocking.

##### Pattern: Testing FastAPI Routes with Mixed Dependencies

Routes often mix FastAPI dependency injection with direct function calls. Test both using:

1. **Dependency Overrides** (in setUp) - for consistent mocks across all tests
2. **@patch decorators** - for functions called inside routes

**Example:**

```python
import unittest
from unittest.mock import MagicMock, patch
from fastapi import FastAPI
from fastapi.testclient import TestClient

class TestMyRoute(unittest.IsolatedAsyncioTestCase):
    """Test my custom route."""

    def setUp(self):
        """Set up test fixtures."""
        from myapp.routes import router
        from myapp.dependencies import get_auth_manager, get_session_manager

        self.app = FastAPI()
        self.app.include_router(router)

        # Create mocks for injected dependencies
        self.mock_session_manager = MagicMock()
        self.mock_auth_manager = MagicMock()

        # Override dependencies - these work for all tests
        self.app.dependency_overrides[get_session_manager] = lambda: self.mock_session_manager
        self.app.dependency_overrides[get_auth_manager] = lambda: self.mock_auth_manager

        self.client = TestClient(self.app)

    @patch("myapp.config.get_settings")  # Patch functions called inside route
    @patch("myapp.routes.get_db")        # Not dependency-injected, called directly
    def test_my_endpoint(self, mock_get_db, mock_settings):
        """Test endpoint with authentication."""
        # Mock settings (called inside route via import)
        mock_settings_obj = MagicMock()
        mock_settings_obj.session_timeout = 3600
        mock_settings.return_value = mock_settings_obj

        # Configure dependency override mocks (set in setUp)
        self.mock_session_manager.is_session_valid.return_value = True
        mock_user = MagicMock()
        self.mock_auth_manager.get_user_by_session_id.return_value = mock_user

        # Mock direct function calls
        mock_get_db.return_value = MagicMock()

        # Make request
        response = self.client.get(
            "/api/my-endpoint",
            headers={"X-Session-ID": "valid-session"}
        )

        self.assertEqual(response.status_code, 200)
```

**Key Points:**

- **Dependency overrides** (`self.app.dependency_overrides`) handle FastAPI `Depends()` parameters
- **@patch decorators** handle functions imported and called inside routes (`get_settings()`, `get_db()`)
- **Mock at import location**: Patch where the function is used, not where it's defined
  - Route imports `from fastapi_app.config import get_settings` → patch `"myapp.routes.get_settings"`
  - Route imports function from another module → patch at that import path
- **Order matters**: `@patch` decorators apply bottom-to-top, parameters passed in reverse order

**Common Mistakes:**

- Trying to patch dependency-injected functions with `@patch` instead of using `dependency_overrides`
- Patching at definition location instead of import location
- Forgetting to mock functions called inside routes that aren't dependency-injected
- **Calling functions directly instead of using dependency injection** - Routes should use `Depends(get_db)` and `Depends(get_file_storage)` as parameters, not call `db = get_db()` inside the function body. This ensures proper mocking via `dependency_overrides` and prevents database access failures in CI environments where databases may not exist

**Best Practice - Always Use Dependency Injection:**

Routes should declare all dependencies as parameters using `Depends()`:

```python
# ✅ CORRECT - Use dependency injection
@router.get("/export")
async def export_csv(
    pdf: str = Query(...),
    db=Depends(get_db),
    file_storage=Depends(get_file_storage)
):
    file_repo = FileRepository(db)
    # ... use db and file_storage ...

# ❌ WRONG - Direct function calls
@router.get("/export")
async def export_csv(
    pdf: str = Query(...)
):
    db = get_db()  # Can't be mocked via dependency_overrides
    file_storage = get_file_storage()  # Fails in CI if database doesn't exist
```

This pattern:

- Enables proper mocking via `app.dependency_overrides` in tests
- Prevents CI failures when databases/resources don't exist
- Aligns with FastAPI best practices
- Matches patterns in existing routes (edit_history plugin)

**Authentication Testing Pattern:**

When testing routes that require authentication (`Depends(require_authenticated_user)` and the other authentication dependencies, which read the `X-Session-ID` header), set up default authentication in `setUp()`:

```python
def setUp(self):
    """Set up test fixtures."""
    from fastapi import FastAPI
    from myapp.routes import router
    from fastapi_app.lib.core.dependencies import (
        get_auth_manager,
        get_session_manager,
        get_db,
        get_file_storage,
    )

    self.app = FastAPI()
    self.app.include_router(router)

    # Create mocks for dependencies
    self.mock_session_manager = MagicMock()
    self.mock_auth_manager = MagicMock()
    self.mock_db = MagicMock()
    self.mock_storage = MagicMock()

    # Mock valid authentication by default
    self.mock_session_manager.is_session_valid.return_value = True
    self.mock_auth_manager.get_user_by_session_id.return_value = MagicMock(
        username="testuser",
        groups=["*"]  # Wildcard access
    )

    # Override dependencies
    self.app.dependency_overrides[get_session_manager] = lambda: self.mock_session_manager
    self.app.dependency_overrides[get_auth_manager] = lambda: self.mock_auth_manager
    self.app.dependency_overrides[get_db] = lambda: self.mock_db
    self.app.dependency_overrides[get_file_storage] = lambda: self.mock_storage

    self.client = TestClient(self.app)
```

Then send the session header in test requests:

```python
response = self.client.get(
    "/api/my-endpoint",
    params={"other_param": "value"},
    headers={"X-Session-ID": "test-session"},
)
```

**Why This Pattern:**

- The authentication dependencies use `get_session_manager` and `get_auth_manager`, which the overrides replace
- Setting up valid authentication in `setUp()` makes all tests pass authentication by default
- Individual tests can override these defaults to test authentication failures
- Requests must send the `X-Session-ID` header, since a request without a session is rejected before the mocks are consulted

**See Also:**

- [pte-plugins/plugins/edit-history/src/pte_plugin_edit_history/tests/test_edit_history_export.py](https://github.com/mpilhlt/pte-plugins/tree/main/plugins/edit-history/src/pte_plugin_edit_history/tests/test_edit_history_export.py) - Complete example with authentication, authorization, and data mocking
- [pte-plugins/plugins/annotation-history/src/pte_plugin_annotation_history/tests/test_annotation_history.py](https://github.com/mpilhlt/pte-plugins/tree/main/plugins/annotation-history/src/pte_plugin_annotation_history/tests/test_annotation_history.py) - Routes requiring authentication via dependency injection

### API Integration Tests

- **Location**: `tests/api/v1/`, `fastapi_app/plugins/<name>/tests/api/`
- **Naming**: `*.api.test.js`
- **Purpose**: Test backend endpoints without browser
- **Run**: `npm run test:api`
- **Features**: Local server, auto-cleanup, fixtures from `tests/api/fixtures/`

#### SSE (Server-Sent Events) Tests

SSE tests require special handling due to long-lived HTTP connections. When tests maintain multiple SSE connections and need to make additional HTTP requests, the Node.js HTTP connection pool can become exhausted.

**HTTP Connection Pool Configuration:**

SSE test files must increase the HTTP agent's max sockets at the top of the file:

```javascript
import http from 'node:http';

// Increase connection pool to handle SSE connections + regular requests
http.globalAgent.maxSockets = 50;
```

**Why This Is Needed:**

- Node.js HTTP agent defaults to ~5-10 concurrent connections per host
- Each SSE connection holds a connection slot for its entire lifetime
- When multiple tests create SSE connections, these accumulate
- Additional HTTP requests (like POST to trigger events) can timeout if no connections are available
- Increasing `maxSockets` to 50 prevents connection pool exhaustion

**Symptoms of Connection Pool Exhaustion:**

- Tests pass in isolation but hang/timeout in full test suite
- HTTP requests timeout after SSE connections are established
- Error: "Broadcast request timed out after 5s" or similar

**Example Pattern:**

```javascript
import { test, describe } from 'node:test';
import http from 'node:http';
import { createEventSource } from 'eventsource-client';

// CRITICAL: Increase connection pool for SSE tests
http.globalAgent.maxSockets = 50;

describe('SSE Tests', () => {
  test('Broadcast to multiple sessions', async () => {
    // Create SSE connections (long-lived)
    const conn1 = createEventSource({ url: '/sse/subscribe' });
    const conn2 = createEventSource({ url: '/sse/subscribe' });

    // Wait for connections to establish
    await new Promise(resolve => setTimeout(resolve, 2000));

    // Make additional HTTP request - would fail without increased maxSockets
    const response = await fetch('/sse/test/broadcast', { method: 'POST' });

    // Clean up
    conn1.close();
    conn2.close();
  });
});
```

**See Also:** [tests/api/v1/sse.api.test.js](../../tests/api/v1/sse.api.test.js) for complete SSE testing patterns.

#### Fixture System

API tests use a two-phase fixture loading system:

**Phase 1: Config Loading** (before server starts)

- Copies JSON config files from `tests/api/fixtures/{fixture-name}/config/` to `tests/api/runtime/config/`
- Config files: `users.json`, `groups.json`, `roles.json`, `collections.json`
- Server reads these during initialization to set up RBAC

**Phase 2: File Import** (after server starts)

- Imports PDF/XML files from `tests/api/fixtures/{fixture-name}/files/` using `bin/import_files.py`
- Files are imported into the `default` collection (matches default group access)
- Creates database entries and stores files in content-addressable hash-sharded structure
- TEI files in the fixture directory are detected as gold standard files and linked to their PDFs

**Available Fixtures**:

- `minimal`: Basic config with minimal users/groups (no files)
- `standard`: Standard config + sample PDF/TEI files for testing

**Access Control Considerations**:

- Fixture files are imported into the `default` collection
- Test users need appropriate group membership to access fixture files
- Standard fixture users (`reviewer`, `annotator`, `user`) are in the `default` group with access to `_inbox` and `default` collections
- `admin` user has wildcard access (`*`) to all collections

**CRITICAL:** Do not alter fixtures

- Tests should NOT permanently modify fixture files or delete them in cleanup - they're shared across tests and automatically cleaned up when the runtime directory is wiped.
- Ideally, make a copy of the fixture file or add new files to alter/delete, at a minimun restore altered files after the test.

### E2E Tests

- **Location**: `tests/e2e/tests/`, `app/src/plugins/<name>/tests/e2e/`, `fastapi_app/plugins/<name>/tests/e2e/`
- **Naming**: `*.spec.js`
- **Purpose**: Test full workflows in browser
- **Run**: `npm run test:e2e`
- **Features**: Playwright, `window.ui` navigation, `testLog()` for state verification
- **Login**: `performLogin()` / `navigateAndLogin()` (`tests/e2e/tests/helpers/login-helper.js`) return once the application marks itself ready (`data-app-ready` on `<body>`, set by `setAppReady()` in `app/src/modules/test-log.js` after startup and after a re-login, removed on logout). Use `waitForAppReady(page)` after other ways of logging in or reloading. Do not add fixed sleeps after a login.
- **Independence**: CI runs the suite in 4 shards, split by file, each on its own server. Tests within a file run in order, but a spec file must not depend on another spec file having run before it. A test that creates versions of a fixture document must delete them, or the fixture stays frozen (read-only) for later spec files: take `listVersionIds(page)` before and call `deleteVersionsCreatedSince(page, before)` in `finally` (`app/src/plugins/sync-prompt/tests/e2e/helpers/version-cleanup.js`), which also deletes versions the application created during the test, copies first.
- **Plugin order**: `#shufflePlugins=<seed>` in the URL registers the plugins and frontend extensions in a shuffled order (dependency order kept). `tests/e2e/tests/plugin-order.spec.js` loads the application with several seeds and compares the order of the contributions in all shared containers with an unshuffled load; startup errors that only occur in another start order (e.g. a state handler running before the plugin's own `start()`) fail it as well. Use the parameter to reproduce such failures by hand.

#### Isolated Component Harness Tests

Some specs test individual components in isolation using a standalone HTML harness page rather than the full application. The harness is served by the dev server and loads only the dependencies needed for the component under test (via the importmap from `app/src/generated/importmap.json`, rebased to absolute paths). No login, no fixture loading, no application state required.

Use this approach when:

- The component has browser-engine-specific behavior (e.g. Lezer parser eagerness differences between Chromium and Firefox)
- You need to reproduce or rule out an editor bug without the overhead of the full application
- Fast cross-browser iteration is needed

**Available harnesses:**

| Harness HTML | Spec | Tests |
| --- | --- | --- |
| `tests/e2e/harness/xmleditor-harness.html` | `app/src/plugins/xmleditor/tests/e2e/xmleditor-cross-browser.spec.js` | `xmlTagSync` CodeMirror extension |

**Running:**

```bash
# All three browsers
npm run test:e2e:xmleditor-browsers

# Single browser for fast iteration
node tests/e2e-runner.js app/src/plugins/xmleditor/tests/e2e/xmleditor-cross-browser.spec.js --browser firefox

# Headed to observe behaviour
node tests/e2e-runner.js app/src/plugins/xmleditor/tests/e2e/xmleditor-cross-browser.spec.js --browser chromium --headed
```

**Adding a new harness:**

1. Create `tests/e2e/harness/<name>-harness.html` — use `xmleditor-harness.html` as the template (contains the importmap rebasing logic).
2. Create `tests/e2e/harness/<name>-harness.js` — import the component under test, expose helpers on `window`, and emit `window.testLog('HARNESS_READY', {})` when ready.
3. Create `tests/e2e/tests/<name>-cross-browser.spec.js` (or, for a plugin component, `app/src/plugins/<name>/tests/e2e/`) — call `setupTestConsoleCapture` + `waitForTestMessage(logs, 'HARNESS_READY')` before each test.
4. Add an npm script in `package.json` following the `test:e2e:xmleditor-browsers` pattern.

#### Container Testing

**Run Tests Inside Container** (`npm run test:container`):

- **Purpose**: Run all tests in an isolated container environment (same as CI)
- **What it does**:
  - Builds the `ci` container image with all dependencies and test code
  - Runs tests inside the container (not against it)
  - Streams output in real-time to your terminal
  - Uses smart test runner with dependency analysis
  - Supports all test runner options (browsers, grep, specific files)
- **Use when**:
  - Testing changes that require a clean environment
  - Validating behavior in production-like container
  - Reproducing CI failures locally
  - Testing Dockerfile or dependency changes

**Examples:**

```bash
# Run all tests with caching (fastest for iterative testing)
npm run test:container

# Force rebuild (use after Dockerfile or dependency changes)
npm run test:container -- --no-cache

# Test specific files
npm run test:container -- app/src/plugins/authentication/plugin.js

# Run E2E tests with specific browser
npm run test:container -- --browser firefox

# Test multiple browsers
npm run test:container -- --browser chromium,firefox,webkit

# Run all tests (skip smart selection)
npm run test:container -- --all
```

**Technical Details:**

- Tests run inside container using `docker/entrypoint-ci.sh`
- All fixtures and test code baked into image at build time
- Real-time streaming via `PYTHONUNBUFFERED=1` and `stdio: 'inherit'`
- Playwright browsers are installed in a layer that depends only on the Playwright version, before the other dependencies
- The dependency layers see `package.json`/`package-lock.json` with `"version"` neutralized (`deps-manifest` stage in the `Dockerfile`), so semantic-release version bumps do not invalidate them; only real dependency changes do
- Exit code matches test results (0 = success, non-zero = failure)

## Test Filtering with --grep

**IMPORTANT:** The `--grep` parameter works differently for API vs E2E tests:

### API Tests (backend-test-runner.js)

`--grep` matches **file paths** (test file names):

```bash
# Matches files containing "save" in the path
npm run test:api -- --grep "save"
# → Runs: tests/api/v1/files_save.api.test.js

# Matches specific test file
npm run test:api -- --grep "files_serve_caching"
# → Runs: tests/api/v1/files_serve_caching.api.test.js

# Matches multiple files with common pattern
npm run test:api -- --grep "files_"
# → Runs: all files starting with "files_"
```

**Why:** The backend test runner filters test files before passing them to Node.js test runner.

### E2E Tests (e2e-runner.js / Playwright)

`--grep` matches **test names** (test titles in your code):

```bash
# Matches test titles containing "upload"
npm run test:e2e -- --grep "upload"
# → Runs: test('should upload file', ...), test('upload validation', ...), etc.

# Matches specific test case
npm run test:e2e -- --grep "should create new version"
# → Runs: test('should create new version', ...)

# Case-insensitive regex pattern
npm run test:e2e -- --grep "save.*revision"
# → Runs: test('should save current revision', ...), etc.
```

**Alternative: Run specific test files directly**

Instead of using `--grep` with test names, you can pass test file paths as positional arguments:

```bash
# Run single test file
node tests/e2e-runner.js tests/e2e/tests/app-loading.spec.js

# Run multiple test files
node tests/e2e-runner.js tests/e2e/tests/auth-workflow.spec.js tests/e2e/tests/export-workflow.spec.js

# Combine with options
node tests/e2e-runner.js --headed tests/e2e/tests/auth-workflow.spec.js
```

**Why:** Playwright's `--grep` matches `test()` descriptions, not file paths. The smart-test-runner automatically uses file paths when selecting specific tests.

### Rule of Thumb for Code Assistants

- **Debugging API tests**: Use file name patterns → `--grep "files_save"`
- **Debugging E2E tests**: Use test name patterns → `--grep "should upload"` OR pass file paths directly
- **When in doubt**: Check test file extension:
  - `*.api.test.js` → API test → grep by file path
  - `*.spec.js` → E2E test → grep by test name OR pass file paths

### Smart Test Runner Behavior

The `smart-test-runner.js` automatically uses the correct approach:

- **API tests**: Constructs `--grep` patterns with file paths
- **E2E tests**: Passes test file paths as positional arguments (NOT via --grep)

It selects a test when a changed file is the test itself, a file named by one of its `@testCovers` annotations, or a file the test imports, directly or indirectly. The import graph (`tests/lib/import-graph.js`) covers `app/src`, `tests/` and the JavaScript of the backend plugins, and resolves `#` aliases, so a change to a shared helper selects every test that uses it. `@testCovers` targets are exact file paths, directories (trailing `/`), prefixes (trailing `-`) or patterns with `*` (any characters, including `/`).

A change of a frontend plugin (its file, or a file in `app/src/plugins/<name>/`) also counts as a change of every plugin and backend plugin extension that lists it in `deps`, `lazyDeps` or `optionalDeps`, so their tests are selected too: a dependent can break without importing the plugin's files. The declarations come from `scripts/build/lib/plugin-deps.js` (see [Plugin Isolation](../development/plugin-isolation.md)).

## Writing Tests

### Always Add Coverage Annotations

```javascript
/**
 * @testCovers fastapi_app/routers/files_save.py
 * @testCovers app/src/plugins/filedata/plugin.js
 */
test('should save file', async () => {
  // Test code
});
```

### Never Mutate the Real Repository's Git State

**NEVER** have a test create, check out, or delete branches - or otherwise change `HEAD` - on the actual working repository (`execSync('git checkout ...')`, `git branch -b/-D`, etc. against `process.cwd()`). This applies even as a "safety" measure to isolate temp files the test creates.

**Why:** `tests/unit/js/smart-test-runner.test.js` used to do exactly this - create a throwaway branch in `before()`, delete it and check back out to the branch that was current when the suite started, in `after()`/on-error cleanup. On 2026-09-12, a `node --test --watch` instance of that file was left running for four days. Every watch cycle repeated the same branch dance against the real repo, and it kept forcing the working copy back to whatever branch was checked out when the watcher first started - overwriting unrelated work in progress elsewhere in the same repo, including a feature branch that had just been checked out for manual testing. It also left orphaned `test-smart-runner-<timestamp>` branches behind from cycles that didn't clean up.

The branch-per-test-run wasn't actually protecting anything a simpler, non-destructive approach couldn't: track every temp file a test creates in an array and delete just those files in cleanup; if a test needs to modify a real source file, read and save its original content first and restore it in a `finally` block. Neither needs a dedicated git branch.

**If a test genuinely needs to exercise git-branch-dependent behavior** (not just "isolate my temp files"), give it its own throwaway clone or `git worktree` in a scratch directory - never the actual working repository, and never assume `--watch` mode won't be used to run it.

### Suppressing Expected Log Output

When testing code that produces expected warnings or log messages, use `assertLogs` to suppress output and verify the messages:

**Python Tests:**

```python
import logging

def test_expected_warning(self):
    """Test that verifies expected warning is logged."""
    # Suppress and capture expected warnings
    with self.assertLogs('module.name', level='WARNING') as cm:
        result = function_that_warns()

    # Verify expected warning was logged
    self.assertTrue(any('expected message' in msg for msg in cm.output))

    # Continue with assertions
    self.assertEqual(result, expected_value)
```

This pattern:

- Suppresses console output during test runs (keeps test output clean)
- Captures log messages for verification
- Ensures expected warnings/errors are actually being logged
- Prevents test pollution when warnings are intentional

**When to use:**

- Testing error handling that logs warnings
- Testing validation that produces expected errors
- Testing deprecated functionality that warns
- Any scenario where log output is part of the expected behavior

### Ignoring Auto-Generated Files

`app/src/modules/api-client-v1.js` is hand-maintained, not generated (see [docs/code-assistant/api-client.md](api-client.md)), so the smart test runner no longer ignores it by default: a hand-edit to it now triggers the same dependent tests as any other source change.

If a future build step introduces a genuinely auto-generated file whose timestamp-only changes should not trigger test runs, configure it explicitly:

```javascript
const runner = new SmartTestRunner({
  ignoreChanges: [
    'path/to/generated-file.js',  // Exact file path
    /.*-generated\.js$/           // Regex pattern
  ]
});
```

This enables smart test selection via `npm run test:changed`.

### Plugin API and E2E Tests in the Core Suites

Tests that belong to a plugin live in the plugin's directory, never in `tests/`: core tests must pass with `fastapi_app/plugins/` emptied (CI jobs `core-unit-api` and `core-e2e`), and `tests/unit/fastapi/test_core_plugin_independence.py` fails if anything outside the plugin directories imports a plugin, calls its routes or names its files. Core tests that need a plugin use the fixture plugins in `tests/fixtures/plugins/` (`test-plugin` with the mock extractor, `test-base-plugin` and `test-dependent-plugin` for dependency cascades), which the API and E2E environments load through `FASTAPI_PLUGIN_PATHS=tests/fixtures/plugins`.

Plugin tests that need the shared server setup go into two subdirectories, which the runners pick up automatically:

```text
fastapi_app/plugins/my_plugin/tests/
├── test_*.py               # Python unit tests, run by tests/unit-test-runner.py
├── *.test.js               # JS unit tests, run by tests/unit-test-runner.js
├── *.integration.test.js   # Manual tests, see below
├── api/*.api.test.js       # API tests, run by tests/backend-test-runner.js
└── e2e/*.spec.js           # Playwright tests, run by tests/e2e-runner.js
```

Files in `api/` and `e2e/` are written as if they were located in `tests/api/v1/` resp. `tests/e2e/tests/` (same relative imports of helpers and fixtures). The runners copy them there as `plugin--<plugin>--<file>` before a run and delete the copies afterwards (`tests/lib/plugin-tests.js`; the copies are git-ignored). `--plugin-tests <dir>` adds the plugins below another directory, e.g. a checkout of the plugin monorepo. A plugin test file passed as argument (`node tests/e2e-runner.js fastapi_app/plugins/dashboard/tests/e2e/dashboard.spec.js`) runs from its staged copy.

### Plugin Integration Tests

Plugin integration tests verify backend plugin functionality by testing custom routes and plugin endpoints with a live server. These tests are located in the plugin's `tests/` directory.

#### Location and Structure

```text
fastapi_app/plugins/
└── my-plugin/
    ├── __init__.py
    ├── plugin.py
    ├── routes.py
    └── tests/
        ├── .env.test                  # Plugin-specific environment config
        └── *.integration.test.js      # Integration tests
```

#### Running Plugin Tests

```bash
# Run plugin tests with test-specific environment
node tests/backend-test-runner.js \
  --test-dir fastapi_app/plugins/my-plugin/tests \
  --env-file fastapi_app/plugins/my-plugin/tests/.env.test
```

#### Plugin Test Environment Configuration

Plugin tests require a `.env.test` file to configure the test environment. This file must include:

**Required Settings:**

```bash
# Test Paths - runtime data is ephemeral
DATA_ROOT=tests/api/runtime
DB_DIR=tests/api/runtime/db
LOG_DIR=tests/api/runtime/logs

# Plugin Configuration
PLUGIN_MY_PLUGIN_ENABLED=true
PLUGIN_MY_PLUGIN_OPTION=value
```

**Why These Are Required:**

- `DATA_ROOT`, `DB_DIR`, `LOG_DIR` - Tell the server to use test directories instead of production paths
- Plugin config vars - Enable and configure the plugin for testing

Without these paths, the server will try to use production directories (`data/files`, `data/db`, etc.) which may not exist in the test environment.

#### Authentication in Plugin Tests

Plugin routes often require authentication. The `login()` helper returns an **object** with `sessionId` and `user` properties:

```javascript
import { login, authenticatedApiCall } from '#api-helpers/test-auth.js';

// CORRECT - Destructure the session ID
const { sessionId } = await login('admin', 'admin', BASE_URL);

// WRONG - login() returns an object, not a string
const sessionId = await login('admin', 'admin', BASE_URL); // sessionId will be an object!
```

Pass session ID in requests via header or query parameter:

```javascript
// Via header (preferred)
const response = await fetch(`${BASE_URL}/api/plugins/my-plugin/route`, {
  headers: { 'X-Session-Id': sessionId }
});

// Via query parameter
const response = await authenticatedApiCall(
  sessionId,
  '/api/plugins/my-plugin/route',
  'GET',
  null,
  BASE_URL
);
```

#### Testing Custom Plugin Routes

Backend plugins typically expose custom routes (not just plugin endpoints). Test these routes directly:

```javascript
import { test, describe } from 'node:test';
import assert from 'node:assert';
import { login, authenticatedApiCall } from '#api-helpers/test-auth.js';
import { logger } from '#api-helpers/test-logger.js';

const BASE_URL = process.env.E2E_BASE_URL || 'http://localhost:8000';

describe('My Plugin API Tests', () => {
  let sessionId = null;

  test('Setup: login to get session ID', async () => {
    const loginResult = await login('admin', 'admin', BASE_URL);
    sessionId = loginResult.sessionId;
    assert.ok(sessionId, 'Should have session ID');
    logger.success('Logged in successfully');
  });

  test('Plugin availability check', async () => {
    const response = await authenticatedApiCall(
      sessionId,
      '/plugins',
      'GET',
      null,
      BASE_URL
    );

    const myPlugin = response.plugins.find(p => p.id === 'my-plugin');
    assert.ok(myPlugin, 'Plugin should be available');
    logger.success('Plugin is available');
  });

  test('Preview route returns HTML', async () => {
    const previewUrl = `/api/plugins/my-plugin/preview?param=value`;

    const response = await fetch(`${BASE_URL}${previewUrl}`, {
      headers: { 'X-Session-Id': sessionId }
    });

    assert.strictEqual(response.status, 200);
    const html = await response.text();
    assert.ok(html.includes('expected content'));
    logger.success('Preview route works');
  });

  test('Execute route (GET request)', async () => {
    // Note: Check route definition - some use GET, others POST
    const executeUrl = `/api/plugins/my-plugin/execute?param=value`;

    const response = await fetch(`${BASE_URL}${executeUrl}`, {
      headers: { 'X-Session-Id': sessionId }
    });

    assert.strictEqual(response.status, 200);
    logger.success('Execute route completes');
  });
});
```

#### Common Patterns

**Check HTTP Method:**

Custom routes may use GET or POST. Check the route definition:

```python
@router.get("/execute")  # GET request
@router.post("/execute") # POST request
```

**Test with Fixtures:**

Plugin tests run after fixture import. Use fixture data:

```javascript
test('Works with fixture data', async () => {
  // Fixture files are already imported at this point
  const response = await authenticatedApiCall(
    sessionId,
    '/files/list',
    'GET',
    null,
    BASE_URL
  );

  // Use fixture document IDs in your tests
  const fixtureDoc = response.files.find(f => f.doc_id === 'known-fixture-id');
  assert.ok(fixtureDoc, 'Fixture document should exist');
});
```

**Temporary Test Files:**

Create temporary files for tests that need filesystem data:

```javascript
import { mkdir, writeFile, rm } from 'fs/promises';
import { join } from 'path';

const testDir = '/tmp/my-plugin-test';

test('Setup: create test files', async () => {
  await mkdir(testDir, { recursive: true });
  await writeFile(join(testDir, 'test.xml'), '<root>test</root>');
});

test('Cleanup: remove test files', async () => {
  await rm(testDir, { recursive: true, force: true });
});
```

#### Debugging Plugin Tests

```bash
# Verbose output
node tests/backend-test-runner.js \
  --test-dir fastapi_app/plugins/my-plugin/tests \
  --env-file fastapi_app/plugins/my-plugin/tests/.env.test \
  --verbose

# Keep server running
node tests/backend-test-runner.js \
  --test-dir fastapi_app/plugins/my-plugin/tests \
  --env-file fastapi_app/plugins/my-plugin/tests/.env.test \
  --no-cleanup

# Keep database for inspection
node tests/backend-test-runner.js \
  --test-dir fastapi_app/plugins/my-plugin/tests \
  --env-file fastapi_app/plugins/my-plugin/tests/.env.test \
  --keep-db
```

#### Complete Example

See `pte-plugins/plugins/local-sync/src/pte_plugin_local_sync/tests/integration/test_sync_api.test.js` for a complete working example that includes:

- Environment configuration via `.env.test`
- Authentication setup
- Plugin availability verification
- Testing custom routes (preview and execute)
- Temporary file creation and cleanup
- Fixture data integration

### API Test Template

```javascript
import { test, describe } from 'node:test';
import assert from 'node:assert';
import { login, authenticatedApiCall } from '../helpers/test-auth.js';

const BASE_URL = process.env.E2E_BASE_URL || 'http://localhost:8000';

describe('Feature Name', () => {
  let sessionId;

  test('Setup: login', async () => {
    const { sessionId: sid } = await login('reviewer', 'reviewer', BASE_URL);
    sessionId = sid;
  });

  test('should do something', async () => {
    const result = await authenticatedApiCall(
      sessionId,
      '/api/endpoint',
      'POST',
      { data: 'value' },
      BASE_URL
    );
    assert.strictEqual(result.status, 'success');
  });

  test('Cleanup: release locks', async () => {
    // Clean up resources
  });
});
```

### E2E Fixture Documents

The files in `tests/e2e/fixtures/standard/files/` are imported into the `default` collection before the E2E run; a PDF and a TEI document are paired by their file name stem, which becomes the `doc_id`. Tests that need a particular document look it up by `doc_id` via `client.apiClient.filesList()` and load it with `services.load({pdf, xml})` (see `loadFixture()` in `tests/e2e/tests/editor-sync-pagebreaks.spec.js`). `selectFirstDocuments()` loads the first document in the document selectbox, which is sorted by label: give new fixture documents titles that sort after the example document's label (which starts with "(").

| Fixture | Content |
| --- | --- |
| `example/10.5771__2699-1284-2024-3-149` | A real article (PDF and TEI) |
| `document-rules/*` | TEI documents without PDF for the document rules tests |
| `pagebreaks/pagebreaks-n` | 4-page text PDF; the TEI marks pages 2-4 with `<pb n="2"/>` .. `<pb n="4"/>` (page 1 is a cover page without `<pb/>`) |
| `pagebreaks/pagebreaks-ordinal` | 3-page text PDF; the TEI marks every page with a `<pb/>` without `n` |

The page break fixtures are generated by `tests/e2e/fixtures/make-pagebreak-fixtures.js`; change the script and re-run it instead of editing them by hand.

### E2E Test Template

```javascript
/** @import { namedElementsTree } from '../../../app/src/ui.js' */
import { test, expect } from '../fixtures/debug-on-failure.js';

test('should do something', async ({ page }) => {
  await page.goto('http://localhost:8000');

  // Use window.ui for interactions
  await page.evaluate(() => {
    /** @type {namedElementsTree} */
    const ui = /** @type {any} */(window).ui;
    ui.someButton.click();
  });

  // Use testLog() for state verification (preferred over DOM queries)
  const result = await page.evaluate(() => window.someGlobalState);
  expect(result).toBeTruthy();
});
```

### Using API Client in Browser Context (E2E Tests)

**CRITICAL:** Never use manual `fetch()` calls to the API backend in `page.evaluate()`. Always use the `client` object:

```javascript
/**
 * @import ClientPlugin from '../../../app/src/plugins/client/plugin.js'
 */

const result = await page.evaluate(async () => {
  /** @type {ClientPlugin} */
  const client = /** @type {any} */(window).client;

  // Use typed API methods
  return await client.apiClient.sseTestProgress({
    steps: 3,
    delay_ms: 500,
    label_prefix: 'Test step'
  });
});
```

- Check `app/src/modules/api-client-v1.js` for all available API methods (hand-maintained, mirrors the FastAPI routers)
- See [../development/testing.md](../development/testing.md#using-the-api-client-in-browser-context) for full documentation

## Key Principles

1. **Use `@testCovers` annotations** - Enables smart test selection
2. **Clean up after tests** - Release locks, delete test files
3. **API tests run locally** - Fast iteration with `backend-test-runner.js`
4. **E2E tests use local server by default** - Isolation and speed
5. **ALWAYS use helper functions** - Never reimplement auth or API utilities

## Common Patterns

### Authentication in API Tests

```javascript
import { login, authenticatedApiCall, createAdminSession } from '../helpers/test-auth.js';

// Regular user login
const session = await login('reviewer', 'reviewer', BASE_URL);

// Admin session
const adminSession = await createAdminSession(BASE_URL);

// Authenticated API call
const result = await authenticatedApiCall(
  session.sessionId,
  '/api/endpoint',
  'POST',
  data,
  BASE_URL
);
```

### UI Navigation in E2E Tests

```javascript
await page.evaluate(() => {
  /** @type {namedElementsTree} */
  const ui = /** @type {any} */(window).ui;
  ui.loginDialog.username.value = 'testuser';
  ui.loginDialog.submit.click();
});
```

### Test Logging for State Verification

```javascript
import { setupTestConsoleCapture, waitForTestMessage } from './helpers/test-logging.js';

const consoleLogs = setupTestConsoleCapture(page);
// ... perform action ...
const log = await waitForTestMessage(consoleLogs, 'FILE_SAVED');
expect(log.value.file_id).toBeTruthy();
```

**Enhanced Error Reporting:**

`setupTestConsoleCapture()` now includes automatic network request tracking. When a console error occurs, the error message will include:

- The console error message
- Recent failed network requests (within 5 seconds of the error)
- Recent network activity (last 2 seconds)

Example enhanced error output:

```text
Error: Unexpected console error detected: Failed to load resource: the server responded with a status of 404 (Not Found)

Recent failed network requests:
  GET http://localhost:8010/api/v1/files/nonexistent → 404 Not Found

Recent network activity (last 2 seconds):
  GET http://localhost:8010/api/v1/files/list → 200
  POST http://localhost:8010/api/v1/files/save → 200
  GET http://localhost:8010/api/v1/files/nonexistent → 404
```

This eliminates the need to access server logs or trace files when debugging network-related errors in CI.

### Checking State for Shoelace Components

Playwright's accessibility-based matchers don't work properly with Shoelace web components. Always check attributes directly:

**Disabled State:**

```javascript
// ❌ WRONG - May fail for Shoelace components
await expect(button).toBeDisabled();
await expect(button).toBeEnabled();

// ✅ CORRECT - Check disabled attribute directly
await expect(button).toHaveAttribute('disabled', '');  // Disabled
await expect(button).not.toHaveAttribute('disabled'); // Enabled
```

**Checked State:**

```javascript
// ❌ WRONG - Fails with "Not a checkbox or radio button"
await expect(checkbox).toBeChecked();
await expect(checkbox).not.toBeChecked();

// ✅ CORRECT - Check checked attribute directly
await expect(checkbox).toHaveAttribute('checked', '');  // Checked
await expect(checkbox).not.toHaveAttribute('checked'); // Unchecked
```

**Dialog Button Clicks:**

Shoelace dialogs require a short delay before button clicks to ensure the dialog is fully rendered and interactive:

```javascript
// Wait for dialog to open
await page.waitForSelector('sl-dialog[name="myDialog"][open]', { timeout: 5000 });

// Fill in form fields
await page.evaluate(() => {
  const ui = window.ui;
  ui.myDialog.inputField.value = 'test value';
});

// CRITICAL: Add 500ms delay before clicking submit
await page.waitForTimeout(500);

await page.evaluate(() => {
  const ui = window.ui;
  ui.myDialog.submit.click();
});
```

**Why this is needed:**

- Shoelace dialogs use Shadow DOM and animation
- Clicking too quickly can result in the click being ignored
- 500ms ensures the dialog is fully interactive

This applies to all Shoelace dialog buttons (`<sl-button>` inside `<sl-dialog>`).

## Critical: Always Use Helper Functions

**Never reimplement authentication, API calls, or common test utilities.** This causes maintenance burden and bugs.

❌ **WRONG** - Reimplementing login:

```javascript
async function loginAsAdmin() {
  const response = await fetch(`${API_BASE}/api/v1/auth/login`, {
    method: 'POST',
    body: JSON.stringify({
      username: 'admin',
      password: 'admin'  // Wrong! Duplicates the login flow; missing Content-Type header
    })
  });
}
```

✅ **CORRECT** - Use existing helper:

```javascript
import { createAdminSession } from '../helpers/test-auth.js';

async function loginAsAdmin() {
  const { sessionId } = await createAdminSession(API_BASE);
  return sessionId;
}
```

### Common Helper Locations

```javascript
// Authentication and API calls
import {
  login,
  logout,
  createAdminSession,
  authenticatedApiCall,
  authenticatedRequest
} from '../helpers/test-auth.js';

// Role-based login helpers (use standard fixture users)
import {
  loginAsAdmin,      // Returns {sessionId, user} for admin user
  loginAsReviewer,   // Returns {sessionId, user} for reviewer user
  loginAsAnnotator,  // Returns {sessionId, user} for annotator user
  loginAsBasicUser   // Returns {sessionId, user} for basic user (no special roles)
} from '../helpers/test-auth.js';

// Lock management helpers
import {
  tryAcquireLock,  // Returns Response object (check .status)
  acquireLock,     // Throws on failure
  releaseLock,     // Release a held lock
  checkLock        // Check lock status: {is_locked, locked_by}
} from '../helpers/test-auth.js';

// Test logging and state verification
import {
  setupTestConsoleCapture,
  waitForTestMessage
} from './helpers/test-logging.js';
```

### Lock Management in Tests

When testing file operations that require locks:

```javascript
import { loginAsReviewer, tryAcquireLock, releaseLock } from '../helpers/test-auth.js';

const session = await loginAsReviewer(BASE_URL);

// Try to acquire lock (returns Response for status checking)
const response = await tryAcquireLock(session.sessionId, fileId, BASE_URL);
if (response.status === 200) {
  // Lock acquired - perform operations
  // ...

  // Always release lock in cleanup
  await releaseLock(session.sessionId, fileId, BASE_URL);
} else if (response.status === 403) {
  // Access denied (permission issue)
} else if (response.status === 409) {
  // Conflict (already locked by another user)
}
```

**Role-based login helpers** use standard fixture users:

- `loginAsAdmin()` - User with wildcard (`*`) access
- `loginAsReviewer()` - User with `reviewer` role (can edit gold files)
- `loginAsAnnotator()` - User with `annotator` role (can edit version files)
- `loginAsBasicUser()` - User with no special roles (limited permissions)

**Saving test copies as new versions**: `POST /files/save` with `new_version: true` returns an existing file instead of creating one when a file with the same content exists, in any document and owned by any user, and locks it for the session. Tests that save the same probe content in several tests, as different users, then get a file of an earlier test: owned by another user (403 on `acquire_lock` in owner-based mode), frozen, or still locked (423). Make the content of each copy unique, e.g. with a comment holding a timestamp (see `loadReviewDocument()` in `tests/e2e/tests/unit-review.spec.js`).

## Troubleshooting

### Missing Dependencies

If tests fail with "test failed" or module import errors, ensure all dependencies are installed:

```bash
npm install
```

This is particularly important for SSE tests which require the `eventsource-client` package.

### E2E Tests in the Claude Code Cloud Sandbox

The cloud sandbox (`CLAUDE_CODE_REMOTE=true`) ships an older Chromium at `/opt/pw-browsers/chromium` than the pinned Playwright expects, and cannot download browsers. `tests/lib/cloud-sandbox.js` handles this, and only takes effect there:

- `playwright.config.js` launches the sandbox Chromium via `executablePath`.
- The `debug-on-failure.js` fixture polyfills `Map`/`WeakMap.prototype.getOrInsertComputed`, which the bundled PDF.js needs, as an init script and prepended to `pdf.worker.mjs` (init scripts do not reach workers). It covers the default `context` and contexts created with `browser.newContext()`. Specs must import `test` from `../fixtures/debug-on-failure.js` to get it.

Run `npm install` first (`node_modules` is not preinstalled), then `npm run test:e2e` as usual.

## Debugging

### API Tests

```bash
# Verbose output
npm run test:api -- --verbose --grep "save"

# Keep server running for manual testing
npm run test:api -- --no-cleanup

# Keep database for inspection
npm run test:api -- --keep-db
```

### E2E Tests

```bash
# Show browser
npm run test:e2e:headed

# Step-through debugging (Playwright inspector)
npm run test:e2e:debug

# Post-mortem debugging (capture artifacts on failure, headless)
npm run test:e2e:debug-failure
npm run test:e2e:debug-failure -- --grep "new version"

# Combine with headed mode to watch test execution
npm run test:e2e -- --debug-on-failure --headed

# Add breakpoints in test code
await page.pause();
```

#### Debug-on-Failure Mode

When using `--debug-on-failure`, tests run in **headless mode** (faster) and capture comprehensive debug information on failure:

**Captured Artifacts:**

- Console messages → `console-messages.json`
- Page errors → `page-errors.json`
- **Network traffic → `network-log.json`** (all HTTP requests/responses with bodies)
- Screenshots (automatically via Playwright)
- Video recording of test execution

**Behavior:**

- Stops on first failure (`--max-failures=1`)
- Runs headless by default (use `--headed` flag to watch execution)
- All artifacts saved to `tests/e2e/test-results/<test-name>/`

**Network Log Format:**

```json
[
  {
    "type": "request",
    "timestamp": "2025-01-15T10:30:00.000Z",
    "method": "GET",
    "url": "http://localhost:8000/api/v1/files",
    "headers": {...},
    "postData": null
  },
  {
    "type": "response",
    "timestamp": "2025-01-15T10:30:00.100Z",
    "method": "GET",
    "url": "http://localhost:8000/api/v1/files",
    "status": 200,
    "statusText": "OK",
    "headers": {...},
    "body": "{\"files\": [...]}"
  }
]
```

**Note**: All E2E tests should import from the debug-on-failure fixture by default:

```javascript
import { test, expect } from '../fixtures/debug-on-failure.js';
```

This has no effect during normal test runs - it only activates when `--debug-on-failure` is used.

## JSDOM Limitations for Browser-Targeted Code

When testing JavaScript code designed for the browser using Node.js with JSDOM, be aware of these limitations:

### XPath Namespace Support

JSDOM has incomplete XPath support, particularly for namespace resolvers:

```javascript
// This works in browsers but may fail in JSDOM:
const result = xmlDoc.evaluate(
  "//tei:bibl",
  xmlDoc,
  (prefix) => prefix === "tei" ? "http://www.tei-c.org/ns/1.0" : null,
  XPathResult.FIRST_ORDERED_NODE_TYPE,
  null
);
```

**Workaround:** Export helper functions that accept elements directly, bypassing XPath:

```javascript
// In the enhancement module:
export function execute(xmlDoc, currentState, configMap) {
  const targetNode = xmlDoc.evaluate(xpath, ...);  // Uses XPath
  processElement(targetNode, xmlDoc);
}

export function processElement(element, xmlDoc) {
  // Core logic - testable without XPath
}

// In tests:
import { processElement } from './enhancement.js';
const bibl = xmlDoc.getElementsByTagNameNS(TEI_NS, 'bibl')[0];
processElement(bibl, xmlDoc);  // Direct element reference
```

### Other JSDOM Limitations

- **No `XPathResult` constants** - Must expose via `global.XPathResult = dom.window.XPathResult`
- **Limited `Range` and `Selection` APIs** - May not behave identically to browsers
- **No layout engine** - Properties like `offsetWidth`, `getBoundingClientRect()` return 0
- **Partial Web Component support** - Shadow DOM works but custom elements have limitations

### JSDOM Setup Pattern

```javascript
import { JSDOM } from 'jsdom';

const dom = new JSDOM();
global.window = dom.window;
global.document = dom.window.document;
global.Node = dom.window.Node;
global.Document = dom.window.Document;
global.DOMParser = dom.window.DOMParser;
global.XPathResult = dom.window.XPathResult;  // For XPath-using code
```

### When to Use E2E Tests Instead

For code that heavily depends on browser-specific APIs, consider E2E tests with Playwright instead of Node.js unit tests:

- Complex XPath expressions
- Web Component interactions
- Layout-dependent behavior
- CSS styling logic

## Important Notes

- **API tests run against local server** - No containers needed, faster iteration
- **E2E tests start their own local server** - `--container` runs it in a container instead
- **Use `--keep-db`** - When debugging to preserve state between runs
- **Clean up locks** - Always release locks in test cleanup
- **Fixtures auto-load** - Defined in `tests/api/fixtures/` and `tests/e2e/fixtures/`
- **Check helpers first** - Look in `tests/api/helpers/`, `tests/e2e/tests/helpers/` and `tests/lib/` before implementing utilities

## Backend Authentication Requirements

Endpoints that require authentication use the dependencies in `fastapi_app/lib/core/dependencies.py`:

```python
from fastapi import APIRouter, Depends
from fastapi_app.lib.core.dependencies import require_admin_user, require_authenticated_user

router = APIRouter()

@router.get("/endpoint")
def endpoint(current_user: dict = Depends(require_authenticated_user)):
    ...

@router.post("/admin-endpoint")
def admin_endpoint(current_user: dict = Depends(require_admin_user)):
    ...
```

**Key Points**:

- `require_authenticated_user` raises 401 without a valid session; `require_admin_user`, `require_reviewer_or_admin` and `require_annotator_reviewer_or_admin` also check the role. `get_current_user` returns `None` instead of raising
- The session ID is read from the `X-Session-Id` header only (HTTP header names are case-insensitive); query parameters and cookies named `sessionId` are ignored
- `FASTAPI_ALLOW_ANONYMOUS_ACCESS=true` makes `require_authenticated_user` return an anonymous admin user

## PDF Text Lookup Pipeline (pdf-match)

The PDF text matcher (`app/src/modules/pdf-text-matcher.js`) — behind the PDF
Viewer's "Locate in PDF" toggle button — has a dedicated offline pipeline in
`tests/pdf-match/` that runs it against real-PDF fixtures with
human-confirmed gold locations. **Read
[tests/pdf-match/README.md](../../tests/pdf-match/README.md) before touching
this feature** for the fetch → prepare → run → review → confirm workflow and
the npm scripts (`pdf-match:fetch`, `pdf-match:prepare`, `pdf-match:run`,
`pdf-match:review`). For the general pattern this pipeline follows (DOM-free
algorithm design, Node-side PDF.js gotchas, fixture-based testing), see
[Testing PDF Viewer Code with Node](../development/testing-pdf-viewer.md).

The gold cases run as part of `npm run test:unit:js` via
`tests/unit/js/pdf-match-regression.test.js`; algorithm changes must keep the
printed page-accuracy and region-hit metrics from regressing. Gold cases run
at the matcher's most permissive threshold (0) — the suite asserts region
*correctness*, not whether a case's score clears the production runtime
threshold (a case can be confirmed-correct with a score below the runtime
cutoff; that is tracked separately in the printed metrics, not a test
failure).

Reliability: on the current gold set (68 real bibliography entries from 6
documents), page accuracy and region hit rate are both 100%. In practice,
match quality tracks the PDF's text-extraction quality — scanned pages, OCR
artifacts, and unusual layouts are where it degrades.
