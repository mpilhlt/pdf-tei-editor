# Architecture Overview

Comprehensive architecture documentation for the PDF-TEI Editor.

For quick reference, see [../code-assistant/architecture.md](../code-assistant/architecture.md).

## Table of Contents

- [System Overview](#system-overview)
- [Backend Architecture](#backend-architecture)
- [Frontend Architecture](#frontend-architecture)
- [Plugin System](#plugin-system)
- [State Management](#state-management)
- [Data Flow](#data-flow)
- [Build System](#build-system)

## System Overview

The PDF-TEI Editor uses a **plugin-based architecture** with:

- **Backend**: FastAPI (Python 3.13+) serving RESTful API and static files
- **Frontend**: ES6 modules with plugin-based functionality
- **State**: Immutable state management with reactive updates
- **UI**: Shoelace web components with typed hierarchical navigation
- **Data**: SQLite for metadata, filesystem for PDF/TEI files

### Key Technologies

| Layer | Technology | Purpose |
| --- | --- | --- |
| **Backend** | FastAPI | RESTful API, authentication, file management |
| **Database** | SQLite | File metadata, user sessions, locks |
| **Frontend** | ES6 Modules | Plugin system, state management |
| **UI Components** | Shoelace | Web components (dialogs, buttons, menus) |
| **Editor** | CodeMirror 6 | XML/TEI editing with autocomplete |
| **PDF Viewer** | PDF.js | PDF rendering and navigation |
| **Validation** | RelaxNG | TEI schema validation |
| **Build** | Rollup | Production bundling |
| **Dev Mode** | importmap | Source file loading without build |
| **Dependency Mgmt** | uv (Python), npm (JavaScript) | Package management |

## Backend Architecture

The backend is built with FastAPI and follows a modular router-based architecture.

### Directory Structure

```text
fastapi_app/
├── main.py         # FastAPI app, router and plugin registration, lifespan
├── config.py       # Settings via pydantic-settings
├── plugin_api.py   # API for backend plugins
├── routers/        # The /api/v1/* routers (auth.py, config.py, files_*.py, users.py, ...)
├── lib/            # Business logic by domain: core/, models/, repository/, storage/,
│                   # permissions/, extraction/, llm/, jobs/, sse/, sync/, plugins/, ...
└── plugins/        # Backend plugins
```

See [Backend Architecture](../code-assistant/architecture-backend.md) for the modules of `lib/`.

### Application Lifecycle

The FastAPI application uses an async context manager for startup/shutdown:

```python
@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup
    # 1. Setup logging
    # 2. Initialize database from config defaults
    # 3. Sync application mode (env vs config)
    # 4. Create data directories
    # 5. Initialize SQLite databases (metadata, locks)

    yield

    # Shutdown
    # Cleanup resources
```

### Router Organization

Routes are organized by versioning and functionality:

All routes are mounted below `/api/v1` (`api_v1` router in `main.py`):

- Type-safe with Pydantic models
- Auto-generated OpenAPI documentation
- The frontend client `app/src/modules/api-client-v1.js` is hand-maintained and mirrors the routers

### Database Architecture

The application uses SQLite for structured data:

**metadata.db**:

- File metadata (document_id, hash, type, timestamps)
- Document collections (many-to-many)
- Document metadata (title, author, DOI)
- File relationships (PDFs and their TEI variants)

**locks.db** (`fastapi_app/lib/core/locking.py`):

- File locks (document_id, locked_by, locked_at)
- Heartbeat tracking for lock staleness detection

**data/db/\*.json**:

- User accounts (`users.json`: username, password hash, roles)
- Groups (`groups.json`), roles (`roles.json`), projects (`projects.json`)
- Collections (`collections.json`)
- Application config (`config.json`, key-value pairs)

Defaults are copied from `config/` on startup.

See [database.md](./database.md) for schema details.

### Authentication & Authorization

**Authentication**:

- Session-based (sessions stored in `data/db/sessions.db`, `fastapi_app/lib/core/sessions.py`)
- Passwords stored as salted scrypt hashes (`fastapi_app/lib/utils/password_hash.py`)
- Session ID transmitted via the `X-Session-Id` header only, never in URLs or a session cookie. `EventSource` streams and backend plugin pages use single-use tokens that the server exchanges for the header (`fastapi_app/lib/sse/stream_token.py`, `fastapi_app/lib/plugins/plugin_window_auth.py`)

**Authorization** (RBAC):

- Role-Based Access Control
- Permissions: read, write, create_doc, delete_doc, manage_users, etc.
- Roles defined in `data/db/roles.json`
- User-role mapping in `data/db/users.json`
- Group-based permissions in `data/db/groups.json`

See [access-control.md](./access-control.md) for RBAC implementation details.

### File Storage

**Physical Storage**:

```text
data/files/
└── <hash[:2]>/
    ├── <hash>.pdf         # PDF files by content hash
    ├── <hash>.tei.xml     # TEI files by content hash
    └── ...
```

See `fastapi_app/lib/storage/file_storage.py`.

**Metadata Storage**:

- SQLite `metadata.db` tracks all file metadata
- `document_id` is stable identifier across versions
- `file_hash` is content-addressable storage key
- Multiple TEI variants per PDF (via `variant` field)

**File Repository**:

- `lib/repository/file_repository.py` provides high-level file operations
- Handles metadata updates, collection management, versioning
- Ensures referential integrity between metadata and storage

## Frontend Architecture

The frontend uses a plugin-based architecture with ES6 modules. The generated [Frontend Layout](frontend-layout.md) reference lists the directories, every plugin with its dependents and the build step that writes each generated file; [Frontend Architecture (quick reference)](../code-assistant/architecture-frontend.md) summarizes the rules.

### Directory Structure

```text
app/
├── public/                 # Committed static files served at `/`: index.html, bootstrap.js, css/, favicons
├── dist/                   # Production build (`npm run build`), gitignored, served over app/public/
└── src/
    ├── app.js              # Application bootstrap
    ├── extension-points.js # Extension point definitions (endpoints.js is a deprecated re-export)
    ├── state.js            # ApplicationState typedef and initial state
    ├── ui.js               # The global `ui` tree, typing only the core containers
    ├── css/                # Stylesheets of UI shared by several plugins
    ├── generated/          # Written by `npm run generate`, gitignored
    ├── modules/            # Library code, never imports plugins
    │   ├── application.js  # Application class: plugin registration, state, startup lifecycle
    │   ├── plugin-base.js  # Plugin base class
    │   ├── plugin-manager.js
    │   ├── state-manager.js
    │   ├── api-client-v1.js # Hand-maintained client of the /api/v1 endpoints
    │   └── ...
    ├── plugins/            # One folder per plugin
    │   ├── xmleditor/
    │   │   ├── plugin.js   # Entry point
    │   │   ├── *.html      # Templates, with generated *.types.js
    │   │   ├── *.js        # Modules private to the plugin
    │   │   ├── *.css       # Plugin stylesheets
    │   │   └── tests/      # Unit tests; E2E tests in tests/e2e/
    │   └── ...
    └── templates/          # Templates shared by several plugins or used by modules
```

### Application Bootstrap

`app/public/bootstrap.js` loads the app stylesheet, highlight.js and, in development mode, the import map, then the entry module (`app/src/app.js` or the bundle `app/dist/app.js`). `app.js` then:

1. **Registers plugins**: creates `PluginManager`, `StateManager` and `Application`, and registers the generated plugin list (`app/src/generated/plugins.js`) with `app.registerPlugins()`
2. **Registers modules and extensions**: `@registerModule` modules (`generated/module-registry.js`) and the frontend extensions of backend plugins (`loadExtensionsFromServer()`)
3. **Composes the initial state** from the server state (`apiClient.configState()`), `sessionStorage` and the URL hash (keys allowed by the `state.allowSetFromUrl` config)
4. **Reports missing dependencies**: plugins whose `deps` or `lazyDeps` are missing are not loaded; in the `testing` application mode this is an error
5. **Installs plugins**: `app.installPlugins(state)` calls `install()` on each plugin in dependency order
6. **Runs the startup lifecycle**: `app.start(startupPhases)` invokes the phases that `app.js` defines, `start`, the login gate (`authentication.loginGate`), `authenticated`, `documentsLoaded({ restored })` and `ready`, on all plugins (see `app/src/extension-points.js`), then marks the app ready

Plugins reach each other through `getDependency()`, state and extension points, not through exported instances (see [Plugin Communication](../code-assistant/plugin-communication.md)).

### Module vs Plugin Distinction

**Modules** (`app/src/modules/`):

- Library code with a self-contained API
- Never import plugins at runtime
- Use dependency injection if plugin interaction is needed

**Plugins** (`app/src/plugins/<name>/`):

- Implement specific features
- Declare their dependencies on other plugins (`deps`, `lazyDeps`, `optionalDeps`)
- Have access to the plugin context
- React to state changes
- Keep modules that only they use in their folder

The rules that keep plugins removable are in [Plugin Isolation](plugin-isolation.md).

## Plugin System

The application uses two independent plugin systems - one for frontend (JavaScript) and one for backend (Python).

**See**: [Plugin System Overview](plugin-system.md) for comparison and architecture details.

### Frontend Plugins

Frontend plugins (`app/src/plugins/`) extend the browser UI with:

- Dependency resolution via topological sorting
- Immutable state management integration
- Lifecycle hooks (install, start, shutdown)
- Plugin classes with automatic state tracking

The plugin list `app/src/generated/plugins.js` and `app/src/generated/plugin-registry.js` are generated from the plugin folders by `npm run generate` (also run by `npm install`, `npm run start:dev` and `npm run build`) and not under version control.

**See**: [Frontend Plugin System](plugin-system-frontend.md) for detailed architecture.

### Backend Plugins

Backend plugins (`fastapi_app/plugins/`) provide server-side functionality with:

- Runtime plugin discovery
- Role-based access control
- Custom FastAPI routes
- Plugin endpoints for frontend integration

**See**: [Backend Plugin System](plugin-system-backend.md) for detailed architecture.

## State Management

The application uses immutable state management with functional programming principles.

For comprehensive state management details, see [state-management.md](./state-management.md).

### Core Principles

1. **Immutability**: State never mutated in place; new objects created
2. **Single Source of Truth**: Application holds canonical state
3. **Reactive Updates**: Plugins notified of state changes
4. **Change Detection**: Only the changed keys are passed to the handlers
5. **State History**: Each state is linked to its predecessor in a `WeakMap` (`getPreviousState()`)

### State Object Structure

`app/src/state.js` defines the `ApplicationState` typedef. Document properties hold identifiers, not content:

```javascript
{
  sessionId: string | null,
  user: UserData | null,
  pdf: string | null,         // ID of the PDF in the viewer
  xml: string | null,         // ID of the XML file in the editor
  diff: string | null,        // ID of the XML file compared with
  xpath: string | null,
  variant: string | null,
  collection: string | null,
  fileData: DocumentItem[] | null,
  collections: CollectionInfo[] | null,
  editorReadOnly: boolean,
  // ... see state.js
  ext: {
    // Plugin-specific state
    [pluginName]: { ... }
  }
}
```

### State Update Flow

1. **Event occurs** (user click, API response, etc.)
2. **Plugin dispatches change**: `await this.dispatchStateChange({ key: newValue })`
3. **StateManager creates new state**: Merges changes into a new object
4. **Application notifies plugins**: Calls `onStateUpdate(changedKeys, newState)` and the per-key handlers `on<Key>Change(newValue, prevValue)`
5. **Plugins react**: Update UI, trigger side effects

**Critical Rules**:

- Never dispatch state changes in `onStateUpdate` or `on<Key>Change`; for results of async work started there, use `await this.scheduleStateChange({ ... })`
- Only dispatch state changes from event handlers or async operations
- Use `this.state` (read-only) to access current state in Plugin classes

## Data Flow

### File Loading Workflow

1. **filedata plugin** loads the file list into `state.fileData`
2. **User selects a document** in the file selection (`file-selection` or `file-selection-drawer` plugin)
3. **services plugin** (`load()`) loads the files and updates `state.pdf` and `state.xml` with their IDs
4. **pdfviewer plugin** shows the PDF, **xmleditor plugin** the TEI document
5. **Other plugins** react (validation, extraction UI, etc.)

### File Saving Workflow

1. **A plugin calls** `filedata.saveXml()` (e.g. on editor changes, or the save-revision action of `document-actions`)
2. **API call** to `/api/v1/files/save` with the TEI content (`apiClient.filesSave()`)
3. **Backend** saves the file and updates the metadata database
4. **Response** contains the status and the stable ID of the saved file

### Authentication Flow

1. **User enters credentials** in login dialog
2. **API call** to `/api/v1/auth/login` with username and plain text password (protected in transit by HTTPS)
3. **Backend** checks the password against the salted scrypt hash in `users.json` (`fastapi_app/lib/utils/password_hash.py`) and creates a session
4. Scripts can log in with a personal access token at `/api/v1/auth/token-login` instead
5. **Session ID** returned and stored
6. **State updated** with user object
7. **All plugins** react to user state change (show/hide UI, enable features)

## Build System

The application supports both development and production modes.

### Development Mode

**Activated by**: `?dev` URL parameter

**Behavior**:

- **importmap** (`app/src/generated/importmap.json`) loads source files directly from `app/src/`
- Needs only the generated files of `npm run generate` (run by `npm install` and `npm run start:dev`); rerun it after adding or removing a plugin, a `@registerModule` module, a CSS file or an npm dependency
- Fast iteration: edit→refresh
- Templates loaded dynamically via fetch
- Stylesheet: `app/src/generated/styles.css`, which `@import`s the sources

**Entry point**: `app/src/app.js`

### Production Mode

**Activated by**: Default (no `?dev` parameter)

**Behavior**:

- Bundled code loaded from `app/dist/`, which the server serves over the committed static files in `app/public/` at `/`
- Templates bundled into `templates.json`
- No runtime template loading

**Build process**:

```bash
npm run build
```

**Build steps** (`scripts/build/build.js`; `npm run generate` runs only the steps marked *generate*, which write to `app/src/generated/`):

1. `clean`: delete `app/dist/` and `app/src/generated/`
2. `plugins` (*generate*): plugin registry and `plugin-deps.json`
3. `boundaries` (*generate*): check the plugin isolation contract
4. `modules` (*generate*): module registry
5. `importmap` (*generate*): importmap for development mode
6. `highlight` (*generate*): highlight.js bundle, copied to `app/dist/` by the build
7. `css` (*generate*): `app/src/generated/styles.css`, the stylesheets in cascade layers; the build also writes `app/dist/app.css` (see [Plugin Isolation - Stylesheets](plugin-isolation.md#stylesheets))
8. `icons`: the complete Shoelace icon set to `app/dist/assets/icons/` (`scripts/build/copy-icons.js`)
9. `templates`: `app/dist/templates.json`
10. `version`: `app/dist/version.js`
11. `vendor`: third-party files from `node_modules` to `app/dist/third-party/` (PDF.js, Shoelace light theme, highlight.js and GitHub Markdown CSS; jQuery and DataTables for backend plugin pages, see `VENDOR_URLS` in [backend-plugins.md](../code-assistant/backend-plugins.md#utility-functions))
12. `bundle`: Rollup bundles `app/dist/app.js`, `manual.js` and `guide.js`
13. `layout`: writes [Frontend Layout](frontend-layout.md)

`--steps=a,b` runs only the given steps, `--skip=a,b` skips steps.

### Template System

Templates are HTML files in the folder of the plugin that registers them (`app/src/plugins/<name>/`), or in `app/src/templates/` when several plugins or modules use them.

**Development**:

- Loaded dynamically via fetch
- Can edit and refresh without rebuild

**Production**:

- Bundled into `templates.json` by `scripts/build/bundle-templates.js`
- Analyzer finds `registerTemplate()` calls in code, with a file name in `app/src/templates/`, a module-relative URL (`new URL('./popup.html', import.meta.url)`, for templates in plugin folders) or literal HTML
- Only used templates included in bundle; a template ID registered twice fails the build

**Usage**:

```javascript
import { registerTemplate, createSingleFromTemplate } from '../../ui.js';

// Register at module level, in the plugin folder
await registerTemplate('my-dialog', new URL('./my-dialog.html', import.meta.url));

// Create element synchronously, e.g. in install()
const dialog = createSingleFromTemplate('my-dialog', document.body, { title: 'Save' });
```

`npm run build:ui-types` writes the `*.types.js` next to each template.

### Asset Management

**Shoelace**:

- In development mode, components, icons and the theme are loaded from `/node_modules/`
- In production, the `icons` step copies all Shoelace icons to `app/dist/assets/icons/`, because backend plugins, frontend extensions and plugins installed at runtime name icons the build cannot know; the browser fetches only the icons it displays; the theme is copied to `app/dist/third-party/light.css`

**PDF.js**:

- Loaded from `/node_modules/pdfjs-dist/` in development mode and from `/third-party/pdfjs/` in production (`app/src/modules/pdfviewer.js`)
- The `vendor` step copies the library, worker, viewer and the assets the worker loads to `app/dist/third-party/pdfjs/`

**Other third-party CSS**: the app stylesheet (`generated/styles.css` or `dist/app.css`) imports it into the `vendor` cascade layer, from `/node_modules/...` or `/third-party/...`.

## Related Documentation

- [Plugin System Overview](./plugin-system.md) - Frontend and backend plugin comparison
- [Frontend Plugin System](./plugin-system-frontend.md) - Frontend plugin architecture
- [Plugin Isolation](./plugin-isolation.md) - Dependency kinds, isolation contract, stylesheets
- [Frontend Layout](./frontend-layout.md) - Generated directory and plugin reference
- [Backend Plugin System](./plugin-system-backend.md) - Backend plugin architecture
- [LLM Provider Registry](./llm-registry.md) - Pluggable LLM inference providers, model filter, access control
- [State Management](./state-management.md) - State patterns and best practices
- [Database](./database.md) - SQLite schema and migrations
- [Access Control](./access-control.md) - RBAC implementation
- [Collections](./collections.md) - Collection management
- [API Reference](./api-reference.md) - FastAPI endpoint documentation
- [Validation](./validation.md) - XML/TEI validation system
