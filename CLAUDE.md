# CLAUDE.md

This file provides guidance to code assistants when working with code in this repository.

Domain-specific rules are in subdirectory CLAUDE.md files: [app/CLAUDE.md](app/CLAUDE.md) (frontend), [fastapi_app/CLAUDE.md](fastapi_app/CLAUDE.md) (backend), [tests/CLAUDE.md](tests/CLAUDE.md) (testing).

## General rules

- ALWAYS be concise. Only include information that is relevant to the implementation. Omit any kind of motivational or congratulatory language. Do NOT use vocabulary such as "excellent", "brilliant", "great", etc.
- **Python string literals** - Write long strings as single contiguous string literals (readable in soft-wrap mode), not as multiple adjacent string literals implicitly concatenated across lines.
- If you think there might be a problem with the user's idea, push back. Don't assume the user's ideas are necessarily correct. Ask if you should go with their idea, but also suggest alternatives.
- Your effort is precious, and you know how to write shell scripts. If you identify a repetitive workflow that requires you to parse text with a low signal-to-noise ratio, take the time to write helper scripts to automate or filter what can be automated or filtered.
- **Markdown linting** — ignore all markdown linter warnings in files under `dev/` or `.claude/plans/`. These are working documents, not published documentation.
- **Specs and history documents** — save design specs and other history documents (what was built and why) in monthly folders, `docs/history/YYYY-MM/YYYY-MM-DD-<topic>.md`, and commit them. This overrides the default locations of skills such as superpowers (`docs/superpowers/specs/`). Save implementation plans in a temporary or non-committed location (`.claude/plans/`, `dev/` or the scratchpad), never under `docs/`. Never create `docs/superpowers/`.

## Detailed Documentation

For comprehensive guides, see the documentation in the `docs/code-assistant/` directory:

- **[Frontend Architecture](docs/code-assistant/architecture-frontend.md)** - Frontend plugin system, UI components, templates
- **[UI Storage](docs/code-assistant/ui-storage.md)** - Persisting UI preferences with UIStorage (localStorage wrapper, DOM binding, testing)
- **[Backend Architecture](docs/code-assistant/architecture-backend.md)** - FastAPI structure, lib/ modules, import patterns
- **[Coding Standards](docs/code-assistant/coding-standards.md)** - JSDoc requirements, best practices, conventions
- **[API Reference](docs/development/api-reference.md)** - Existing API documentation for JavaScript, Python and HTTP backend API, including on machine-readable API schemas
- **[Class Dependencies](docs/development/class-dependencies.md)** - FastAPI dependency injection system, available dependencies
- **[Development Commands](docs/code-assistant/development-commands.md)** - Setup, testing, build system, user management
- **[Plugin Development](docs/code-assistant/plugin-development.md)** - Creating frontend plugins, state management, common patterns
- **[Plugin Communication](docs/code-assistant/plugin-communication.md)** - Inter-plugin communication: state propagation, extension points, getDependency
- **[Cross-Component Behaviours](docs/development/cross-component-behaviours.md)** - Rules that depend on the state of several plugins: trigger, conditions from state, effect; where they live, loop guards, documentation
- **[Plugin Isolation](docs/development/plugin-isolation.md)** - Dependency kinds (`deps`, `lazyDeps`, `optionalDeps`), the isolation contract, plugin-local UI parts, the `boundaries` build step, the `isolation` CI job (`scripts/build/remove-plugins.js`)
- **[Frontend Layout](docs/development/frontend-layout.md)** - Generated reference: directory tree, plugins with kind and dependents, the build step of each generated file
- **[Object-Based Plugin Pattern](docs/development/plugin-system-object-based.md)** - The plain-object plugin descriptor that the `Plugin` base class is built on
- **[CI/CD Pipeline](docs/development/ci-cd-pipeline.md)** - GitHub Actions workflows, test execution, release process
- **[Backend Plugins](docs/code-assistant/backend-plugins.md)** - Creating backend plugins, role-based access, custom routes
- **[Testing Guide](docs/code-assistant/testing-guide.md)** - E2E tests, backend tests, debugging, test logging
- **[Database Connections](docs/code-assistant/database-connections.md)** - SQLite connection pooling, WAL mode, and transaction handling
- **[Internationalization](docs/code-assistant/i18n.md)** - Translating user-facing strings: `t()`, catalogs per plugin in `locales/`, `data-i18n` markers in templates, locale choice
- **[Document Metadata](docs/code-assistant/document-metadata.md)** - Metadata fields per variant: TEI paths, XMP properties, registering plugin fields, PDF/TEI sync
- **[PDFs from Images](docs/code-assistant/pdf-from-images.md)** - Images-to-PDF service and job, upload methods (split button, `category: "upload"`), `<pte-photographs>`, `<pte-metadata-form>`, copies for printing
- **[Long-Running Jobs](docs/code-assistant/jobs.md)** - Background jobs on fastapi-jobqueue: job types, handlers, progress, cancel, file locks, job output files
- **[CLI](docs/user-manual/cli.md)** - Command Line Interface reference
- **[API Client](docs/code-assistant/api-client.md)** - FastAPI client usage, type safety, patterns

### Key Directories

Read [docs/code-assistant/architecture-frontend.md](docs/code-assistant/architecture-frontend.md) for frontend and [docs/code-assistant/architecture-backend.md](docs/code-assistant/architecture-backend.md) for backend when you need to understand the system design.

- `app` - frontend code
  - `app/src` - the source files which are bundles for production, but get served in development mode.
  - `app/src/modules` - library files which should never directly depend on plugin files - use dependency injection if necessary
  - `app/src/plugins` - one folder per plugin: `<name>/plugin.js`, its templates (`*.html`, `*.types.js`), its translation catalogs (`<name>/locales/<locale>.json`) and its tests (`<name>/tests/`) (Read [docs/code-assistant/plugin-development.md](docs/code-assistant/plugin-development.md) when creating new plugins)
  - `app/src/templates` - html templates shared by several plugins or used by modules
  - `app/src/generated` - files written by `npm run generate` (registries, `plugin-deps.json`, importmap), gitignored
  - `app/public` - committed static files served at `/` (`index.html`, `bootstrap.js`, favicons, own stylesheets in `css/`)
  - `app/dist` - production build written by `npm run build`, gitignored, served over `app/public`
- `bin` - scripts shipped in the production image (server start, admin CLIs, import/export); `bin/migrations` - one-off migrations for live instances
- `scripts` - never shipped: `scripts/build` (build pipeline, generators), `scripts/dev` (developer helpers such as `debug-api.js`), `scripts/deploy` (container/deployment tooling)
- `config` - the default content of files in `data/db`
- `data` - file data
- `data/db` - application data stored in subject-specific json files and SQLite databases
  - `data/db/metadata.db` - Main file metadata database (SQLite) - ALWAYS use this for file queries, NOT files.db
- `fastapi_app` - the python backend based on FastAPI
- `tests` - JavaScript and Python unit tests and E2E tests (Read [docs/code-assistant/testing-guide.md](docs/code-assistant/testing-guide.md) when creating or debugging tests)

### Key Files (Frontend)

- Entry point: `app/src/app.js`
- UI elements definitions via `@typedef`: `app/src/ui.js` - crucial when accessing particular elements in the UI without navigating the DOM
- Plugin registration: automatic, `npm run generate` writes `app/src/generated/plugins.js` from `app/src/plugins/<name>/plugin.js` (see [plugin-development.md](docs/code-assistant/plugin-development.md#plugin-registration))
- Plugin invocation endpoints/ extension points definition: `app/src/endpoints.js`
- Application state object definition: `app/src/state.js`
- `app/src/modules/api-client-v1.js` is **hand-maintained**: it provides typed methods for all `/api/v1/` endpoints, mirroring the FastAPI routers. When you add, remove or change a route or its Pydantic models, update the matching method and typedefs in the same change

### API Verification

Before using any method on a class or module:

1. Check the class definition or module exports first
2. Consult generated API docs in `docs/api/` for signatures
3. Machine-readable JSON available at `docs/api/backend-api.json` for Python class/function APIs

### Debugging Live Application

When debugging, you can also use a running instance of the application and use `scripts/dev/debug-api.js` to test API endpoints directly. If it is not running, ask the user to start it.

```bash
# Authenticate and call any endpoint
node scripts/dev/debug-api.js <method> <path> [json-params]

# Examples:
node scripts/dev/debug-api.js GET /api/v1/plugins
node scripts/dev/debug-api.js POST /api/v1/extract '{"extractor":"grobid","file_id":"abc123"}'
node scripts/dev/debug-api.js GET /api/v1/collections/test/files
```

The script:

- Authenticates with a personal access token (`API_TOKEN`) from the `.env` file
- Handles GET requests with query parameters
- Handles POST/PUT/DELETE requests with JSON body
- Returns formatted JSON responses with status codes

See the OpenAPI specification at `http://localhost:8000/openapi.json` for all available endpoints and their parameters.

## Important Reminders

### Development Workflow

1. Backend changes: Server auto-reloads automatically (FastAPI dev server detects changes)
2. Schema updates: cached schema files (`data/schema/cache/`) auto-refresh after 1 hour (see `SCHEMA_CACHE_TTL_SECONDS` in `fastapi_app/lib/core/schema_validator.py`). For an immediate refresh, delete `data/schema/cache/`, or pass `invalidate_cache: true` to `/api/v1/validate/autocomplete-data`
3. `npm run generate` vs. `npm run build`. `generate` creates the files needed to load the frontend from source (`?dev` URL parameter) and writes them only to `app/src/generated/`: `plugins.js`, `plugin-registry.js`, `plugin-deps.json`, `module-registry.js`, `importmap.json`, `highlight.js`, `styles.css` (the app stylesheet as `@import`s in cascade layers, see [plugin-isolation.md](docs/development/plugin-isolation.md#stylesheets)). `npm run start:dev` and `npm install` (`prepare` hook) run it. After adding or removing a frontend plugin, a `@registerModule` module or an npm dependency while the dev server runs, run `npm run generate`. `build` deletes `app/dist/` and `app/src/generated/`, runs these steps and writes the production build to `app/dist/` (templates, version file, third-party files in `app/dist/third-party/`, Rollup bundle `app/dist/app.js`, stylesheet `app/dist/app.css`, icons), records which step wrote which file in `app/src/generated/build-manifest.json` and regenerates `docs/development/frontend-layout.md` (`layout` step; commit it when it changes, CI checks it). Both directories are gitignored. The server serves `app/dist/` over the committed static files in `app/public/` (`index.html`, `bootstrap.js`, CSS, favicons) at `/`. Without `?dev`, even the dev server serves this bundle, so `npm install` also runs `build` (`postinstall` hook) to make a fresh checkout usable; the bundle is then only updated by running `npm run build` again (the E2E runner rebuilds it when sources are newer). The Docker image installs with `--ignore-scripts` and runs `build` itself.

### Critical Rules

- **Command Execution**: ALWAYS use `uv run python` for Python commands and `node` for Node.js commands
- **Suggest Prompt Updates**: if something in the documentation does not align with the consistent code patterns, suggest to update the documentation
- **NEVER start, restart, or suggest restarting the dev server** - It auto-restarts on changes, tests should use the test runners
- **ALWAYS add comprehensive JSDoc headers** - Use specific types instead of generic "object"
- **JSDoc type imports** - ALWAYS use separate `@import` tag blocks at the top of the file for type imports (e.g., `@import { SlMenuItem } from '../ui.js'`), NEVER use inline `import()` expressions inside type annotations anywhere in the file (e.g., `@param {import('../ui.js').SlMenuItem}`). This applies to all JavaScript files including frontend extension files (`fastapi_app/plugins/*/extensions/*.js`). Inline imports are stripped by the extension bundler comment-stripping and lose IDE support.
- **Check generated documentation before adding new code** - Before implementing new functionality, ALWAYS check available documentation to prevent reinventing existing APIs: (1) For backend Python: check `docs/api/backend-api.json` for class/function signatures, or read the source module directly; (2) For frontend JavaScript: read the module exports directly; (3) For REST endpoints: check FastAPI docs at `/docs` or the OpenAPI schema. See [docs/development/api-reference.md](docs/development/api-reference.md) for complete documentation overview. If functionality already exists, use it instead of creating duplicates
- **NEVER make up non-existing APIs** - Before using any method on a class or module instance, ALWAYS verify that the method exists with the exact signature you're using. Read the class definition or module exports first. If a needed API doesn't exist, implement it rather than assuming it exists
- **No hard-coded REST routes outside the client** - NEVER write `/api/v1/...` paths in plugin code (frontend plugins, modules, backend plugin extensions). The client is the only place where routes are written out: call `apiClient.<method>()` or a helper of the `client` plugin (`getDependency('client')`), e.g. `getFileUrl()` for consumers that need a URL (PDF.js, `<a download>`), `getFileContent()` for raw text, `downloadExport()` for binary responses, `getEventStreamUrl()` for `EventSource`. If a route has no method yet, add one to `app/src/modules/api-client-v1.js` (JSON) or the `client` plugin (URLs, raw or binary responses). Exceptions: a backend plugin calling its own `/api/plugins/<id>/...` routes through `callPluginApi()`, and URLs the server supplies at runtime (e.g. `cancelUrl`). See [docs/code-assistant/api-client.md](docs/code-assistant/api-client.md#urls-raw-content-and-downloads)
- **Regular expressions and untrusted input (CodeQL)** - CodeQL fails PRs on regex denial of service and regex injection. (1) NEVER compile input from requests, uploaded documents, files or the command line into a regular expression (`new RegExp(arg)`, `re.compile(arg)`): match it as a substring, or escape it (`re.escape()`). (2) NEVER search request or document data (XML, TEI, uploaded text) with a regex whose repetitions can match the same characters in more than one way, e.g. `\s+[^>]*`, `<\w+[^>]*xmlns=`, `\s+attr=` in an unanchored `re.search()`/`re.sub()`: each start position rescans the run, which is quadratic. Instead bound the span with `str.find()`/`indexOf()` first and use a regex that starts with a single character (`\sname="([^"]*)"`), or parse the XML with lxml. Test such code with a long adversarial input and a time limit.
- **Python type annotations** - ALWAYS use precise types in function signatures: never use `Any` when the actual type is known, never use unparameterized `tuple` or `dict` (use `tuple[X, ...]` / `dict[str, X]`), and annotate all FastAPI dependency parameters (e.g. `session_manager: SessionManager = Depends(get_session_manager)`). Resolve all type errors before finishing a task.
- **CI/CD Workflow Changes** - ALWAYS consult [docs/development/ci-cd-pipeline.md](docs/development/ci-cd-pipeline.md) before modifying GitHub Actions workflows. The document describes the test execution strategy, release process, and dependencies between workflows. Releases are automated by `semantic-release` on merge to `main`; the release/changelog/version logic lives in `.releaserc.json`, not in shell.
- **Releases are automated** - `semantic-release` runs on merge to `main` and owns versioning. NEVER hand-edit the `version` in `package.json`, hand-edit `CHANGELOG.md`, or create `v*` git tags. `devel -> main` PRs MUST be merged as merge commits, never squashed, or version inference breaks. To preview a release: `GH_TOKEN=$(gh auth token) npx semantic-release --dry-run --no-ci --branches "$(git branch --show-current)"`.
- **PDF text lookup / "Locate in PDF" changes** - ALWAYS read [tests/pdf-match/README.md](tests/pdf-match/README.md) before touching the PDF text matcher (`app/src/modules/pdf-text-matcher.js`) or the "Locate in PDF" toggle button in the PDF Viewer. It documents the offline fetch → prepare → run → review → confirm pipeline and gold-case regression suite that any algorithm change must go through
- **Run only the tests for changed code before pushing** - The full unit + E2E suites take about 20 minutes, so do not run them locally; CI runs them. Before pushing to a PR branch, run the tests the smart runner selects for the branch's changes against `devel`: `npm run test:changed -- $(git diff --name-only origin/devel...HEAD)` (check the selection with `--names-only` first). Without file arguments, `test:changed` only sees uncommitted changes. Run `npm run test:unit` or `npm run test:e2e` locally only when the user asks for it.
- **Watch the PR for test failures** - After pushing, follow the PR's checks (`pr-tests.yml`) until they finish, and fix failures on the branch. Every PR runs the whole unit, API and E2E suites, with all plugins (`unit-api`, `e2e` shards) and without (`core-unit-api`, `core-e2e` shards), plus the JS unit tests and core E2E specs without the removable frontend plugins (`isolation`); the `test` job collects their results. Before blaming a change, check whether the failing test is a known flaky one.
- **Visually check targeted UI changes** - After a targeted UI change, run `node scripts/dev/ui-screenshot.js --out <scratchpad>/x.png [--click '<selector>']... [--mock '<url glob>=<json>']...` and view the PNG with the Read tool. It builds the demo container from the current checkout (`docker/demo-data`), logs in as `admin`/`admin`, performs the clicks, takes the screenshot and removes the container and image again. Use `--mock` for backend features the demo lacks (e.g. `'**/api/v1/llm/providers={"json":[...]}'` to simulate a configured LLM provider), `--base-url` to use an already running instance, `--no-build` to reuse the image. Run `--help` for all options. Keep screenshots in the scratchpad, not the repo.
- **Always work in a worktree** - Make every change that will be committed, including small fixes and documentation changes, in a git worktree on its own branch, never in the main checkout. Several sessions work in the main checkout concurrently, so branch switches and commits there collide.
- **Prefer empirical debugging over theoretical analysis** - When analysis of a problem starts to take longer than roughly two minutes, stop and consider whether adding debug statements would be faster. If so, add the debug output, ask the user to run the program, and use the actual output to guide the fix. Do not reconstruct program behavior theoretically when empirical data is available.
- **Verify system behavior with unit tests, not theoretical tracing** - When unsure how a system works (e.g., how a plugin framework discovers methods, how a state manager dispatches events), write a focused unit test and run it to get ground truth. Theoretically tracing through multiple layers of code wastes tokens and is error-prone. A test gives definitive answers in seconds.
- **When inserting temporary debug logging commands, ALWAYS include `DEBUG` in the message** so that these commands can be found and removed later.
- If during debugging you learn something that is not contained in the code assistant documentation, add it to the respective file!
- When asked to create a github issue or other github maintenance issues, use the `gh` tool and ask the user to install it if it is not available
- **Markdown formatting** — follow these rules in all `.md` files: (1) Table cells must have spaces around the content: `| value |`, not `|value|`; separator rows must be `| --- |`, not `|---|`. (2) Fenced code blocks must always specify a language identifier (bash, python, text, etc.) — never use a bare triple-backtick fence. (3) Anchor links must exactly match a heading in the file after lowercasing and replacing spaces/punctuation with hyphens; verify the target heading exists before writing the link.
- **GitHub issue closure** - When working on a fix for a GitHub issue, do NOT close the issue manually using `gh issue close`. Instead, include the issue reference in the commit message (e.g., "Fixes #123" or "Closes #157") so that GitHub automatically closes it when the commit is pushed to the default branch. Only use `gh issue comment` to add summary comments if needed.
- **Secret handling (`.env`, `.env.*`, and other credential files)** - NEVER read or print the raw contents of `.env`, `.env.*`, or other secret-bearing files (no `Read` tool, no `cat`/`head`/`tail`/etc.). This is enforced as a technical backstop by a `permissions.deny` rule in `.claude/settings.json` (denying `Read(.env)`/`Read(.env.*)` and direct-read shell commands), so agents don't need to be told this every session. Shell commands that source secrets into a subprocess's environment (e.g. `set -a && source .env && set +a && <command using $SOME_VAR>`) remain allowed and are the correct way to use secrets for live calls, tests, etc. To verify a credential's presence or validity without ever exposing its value, use indirect checks: compare lengths, compare hashes, do a redacted grep that only proves a key exists (e.g. `source .env && env | grep -c '^SOME_VAR='`), or make a live API call and report only status/success - never echo the secret itself into command output or into conversation context.

## Missing or incorrect documentation

**IMPORTANT** If during a session you notice that information that the user gives you is missing or outdated in the documentation, suggest to update it.
