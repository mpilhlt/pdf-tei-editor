# Testing Rules

Rules specific to tests in `tests/`. The root [CLAUDE.md](../CLAUDE.md) applies here too.

## Test Filtering: --grep Behavior

The `--grep` parameter works **differently** for API vs E2E tests:

- **API tests** (`npm run test:api -- --grep "xxx"`): Matches **file paths**
  - Example: `--grep "files_save"` runs `tests/api/v1/files_save.api.test.js`
  - Example: `--grep "caching"` runs `tests/api/v1/files_serve_caching.api.test.js`
  - Implementation: backend-test-runner filters files before passing to Node.js

- **E2E tests** (`npm run test:e2e -- --grep "xxx"`): Matches **test names** (test descriptions)
  - Example: `--grep "should upload"` runs all tests with "upload" in the test name
  - Example: `--grep "new version"` runs tests like `test('should create new version', ...)`
  - Implementation: Playwright receives the grep pattern directly and matches against test descriptions
  - **To run specific test files**, pass file paths as positional arguments: `node tests/e2e-runner.js tests/e2e/tests/auth-workflow.spec.js`

Quick rule: `*.api.test.js` (API) → grep by **file path**; `*.spec.js` (E2E) → grep by **test name** OR pass file paths directly

The smart-test-runner handles this automatically: API tests use `--grep` with file path patterns, E2E tests pass file paths as positional arguments.

## Test Patterns

- **Check testing guide before writing/debugging tests** - ALWAYS consult [docs/code-assistant/testing-guide.md](../docs/code-assistant/testing-guide.md) before writing new tests or debugging test failures. It contains critical patterns, helper functions, and known issues (like Shoelace component testing). For Python unit tests of FastAPI routes, see the section on dependency overrides vs @patch decorators
- **Testing authenticated routes** - When writing tests for routes that authenticate with `Depends(require_authenticated_user)` (or `require_admin_user` etc.), ALWAYS use `app.dependency_overrides` in `setUp()` to mock `get_session_manager` and `get_auth_manager` with valid authentication by default, and send the session as `X-Session-ID` header in test requests. See [docs/code-assistant/testing-guide.md](../docs/code-assistant/testing-guide.md) Authentication Testing Pattern section
- **Test file names state the test type** - `*.test.js` JS unit test, `*.api.test.js` API test (in a `tests/api/` directory), `*.integration.test.js` manual test with its own `.env.test` (not run in CI), `*.spec.js` Playwright test, `test_*.py` Python unit test. The runners find tests by suffix in `tests/`, `app/src/plugins/<name>/tests/`, `fastapi_app/plugins/<name>/tests/` and `--plugin-tests` directories; `npm run check:test-names` (and `tests/unit/js/test-names.test.js`) fail on names outside the scheme. Tests outside `tests/` import shared helpers through the `#test-helpers/*`, `#api-helpers/*`, `#e2e-helpers/*`, `#e2e-fixtures/*` and `#unit-fixtures/*` aliases from `package.json`, never through `../../../tests/` paths. A test that needs a plugin it does not belong to declares it with `@requiresPlugins <name>, ...`; the runners skip the whole file when the plugin is missing. To skip a single E2E test instead, call `skipWithoutPlugins(page, ...names)` from `#e2e-helpers/plugin-helper.js`. See [docs/code-assistant/testing-guide.md](../docs/code-assistant/testing-guide.md#test-structure)
- **Backend plugin tests location** - Plugin tests MUST be placed in the plugin's `tests/` directory (e.g., `fastapi_app/plugins/<plugin-name>/tests/`). This keeps tests colocated with the plugin code. JS unit tests (`*.test.js`) run with the unit tests; API tests (`tests/api/*.api.test.js`) and E2E tests (`tests/e2e/*.spec.js`) are staged into the core suites; manual integration tests (`*.integration.test.js`) run via `node tests/backend-test-runner.js --test-dir fastapi_app/plugins/<plugin-name>/tests --env-file .../.env.test`; Python unit tests (`test_*.py`) run via `uv run python tests/unit-test-runner.py fastapi_app/plugins/<plugin-name>/tests`
- **Writing plugin integration tests** - ALWAYS consult the "Plugin Integration Tests" section in [docs/code-assistant/testing-guide.md](../docs/code-assistant/testing-guide.md) before writing integration tests for backend plugins. It covers: required `.env.test` configuration (DATA_ROOT, DB_DIR, LOG_DIR paths), authentication patterns (login returns object not string), testing custom routes, and working with fixtures
- **Suppress expected error output in tests** - When tests validate error handling that logs errors or warnings, ALWAYS use `assertLogs` context manager to suppress console output. This keeps test output clean and verifies the error is logged. Example: `with self.assertLogs('module.name', level='ERROR') as cm:` wrapping the code that produces expected errors. Never let expected errors pollute test output.
- **Shoelace dialog button clicks require delay** - ALWAYS add `await page.waitForTimeout(500)` before clicking buttons in Shoelace dialogs. Shoelace dialogs use Shadow DOM and animations, and clicking too quickly results in the click being ignored. See [docs/code-assistant/testing-guide.md](../docs/code-assistant/testing-guide.md) for the pattern
- **Stub layout methods in JSDOM tests** - jsdom has no layout. When a unit test sets up a JSDOM document in which a CodeMirror editor is created (directly or through the `xmleditor` plugin), ALWAYS stub `dom.window.Range.prototype.getClientRects = () => []` and `dom.window.Range.prototype.getBoundingClientRect = () => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 })` right after assigning `global.Range`. Without them, CodeMirror's measure cycle throws `TypeError: textRange(...).getClientRects is not a function` into the test output; the tests still pass, so the noise hides real errors. See `tests/unit/js/focus-mode-merge.test.js`
- **Debugging editor/CodeMirror issues** - When debugging issues in the XML editor (`xmlTagSync` or other CodeMirror extensions), prefer the isolated harness tests (`npm run test:e2e:xmleditor-browsers`) over full E2E tests. The harness isolates editor behaviour without a login sequence, fixture loading, or application state, and runs across all three browser engines. See [docs/code-assistant/testing-guide.md](../docs/code-assistant/testing-guide.md#isolated-component-harness-tests) for details.
- **Use testLog() for E2E test validation** - Don't rely on DOM queries
- **E2E tests: use client.apiClient, not fetch()** - In `page.evaluate()`, NEVER use manual `fetch()` calls to API endpoints. Always use `window.client.apiClient` which provides typed methods for all endpoints. Check `app/src/modules/api-client-v1.js` for available methods (hand-maintained, mirrors the FastAPI routers). See [docs/code-assistant/testing-guide.md](../docs/code-assistant/testing-guide.md#using-api-client-in-browser-context-e2e-tests)
