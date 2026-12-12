# Frontend Architecture

Quick reference for understanding the frontend application structure.

For backend architecture, see [architecture-backend.md](./architecture-backend.md).
For comprehensive architecture details, see [development/architecture.md](../development/architecture.md). The generated [Frontend Layout](../development/frontend-layout.md) lists the directories, the plugins with their dependents and the build step of each generated file; the rules that keep plugins removable are in [Plugin Isolation](../development/plugin-isolation.md).

## Frontend (JavaScript/ES Modules)

- **Plugin architecture**: All functionality implemented as plugins, one folder per plugin: `app/src/plugins/<name>/plugin.js` with its templates, private modules, CSS and tests (`tests/`, E2E specs in `tests/e2e/`)
- **Core files**:
  - `app/src/app.js` - Application bootstrap: registers the generated plugin list, composes the initial state, installs the plugins and runs the startup lifecycle
  - `app/src/extension-points.js` - Defines plugin extension points (`app/src/endpoints.js` is a deprecated re-export)
  - `app/src/ui.js` - The global `ui` tree; types only the core containers, re-exports the template functions and Shoelace classes
  - `app/src/state.js` - Application state object definition
  - `app/src/modules/application.js`, `plugin-manager.js`, `plugin-base.js`, `state-manager.js` - Plugin and state orchestration
- **Templates**: in the plugin folder of the plugin that registers them (`app/src/plugins/<name>/*.html`); `app/src/templates/` holds templates shared by several plugins or used by modules
- **Static files**: `app/public/` - committed files served as they are: `index.html`, `manual.html`, `guide.html`, `bootstrap.js`, favicons, `empty.pdf` and stylesheets in `css/` (`pdfjs-viewer.css` is imported into the `vendor` layer, the others are linked by the pages, unlayered). The app stylesheet is assembled from `app/src/css/` and `app/src/plugins/<name>/*.css` by the `css` build step (see [Stylesheets](../development/plugin-isolation.md#stylesheets))
- **Generated files**: `app/src/generated/` - written by `npm run generate`, gitignored: plugin list `plugins.js`, plugin and module registries, `plugin-deps.json`, importmap, highlight.js bundle, `styles.css`
- **Build output**: `app/dist/` - written by `npm run build`, gitignored: bundles, `templates.json`, `version.js`, icons, third-party files in `third-party/`. The server serves it over `app/public/` at `/`

`app/public/bootstrap.js` decides between development (`?dev`) and production mode and chooses the URLs: sources from `/src/`, generated files from `/src/generated/` and third-party files from `/node_modules/` in development; bundles from `/` and third-party files from `/third-party/` in production. Pages declare the app stylesheet as `<link rel="stylesheet" data-stylesheet="app">`; `bootstrap.js` sets its URL to `/src/generated/styles.css` in development and `/app.css` in production. Both import the third-party CSS into the `vendor` cascade layer.

### Splash screen

On the first load of the application in a browser session, a splash screen (`#splash` in `app/public/index.html`, styled inline so that it shows at the first paint) covers the window until the application is ready for the user. `bootstrap.js` hides it before the first paint when `sessionStorage` has the key `pdf-tei-editor.splashShown` (reloads, duplicated tabs), sets its logo to the favicon of the mode, fills in the version from `version.js` (the `version` build step; "Development version" with `?dev` and no build) and shows uncaught startup errors on it with a Reload button, and a notice after 60 s. `app/src/modules/splash.js` closes it: `hideSplash()` waits until 1 s after the navigation start, fades it out, removes it and sets the key. The authentication plugin awaits it before the login dialog opens, `app.js` after the startup phases for a session that is still valid. In `application.mode: testing`, `app.js` configures it to close without delays (`configureSplash()`).

## Long-Running Jobs

Long-running server work is shown and controlled by the `jobs` plugin (`app/src/plugins/jobs/plugin.js`), which wraps `JobClient` (`app/src/modules/job-client.js`), receives job events as SSE event `job` and shows one progress widget per unfinished job. Plugins submit jobs through it and resume client jobs after a reload through the `jobs.resume` extension point; they do not create progress widgets for jobs. The `jobs-admin` plugin adds the admin dialog. See [Long-Running Jobs](jobs.md).

## LLM Findings Display

`app/src/modules/llm-findings.js` is the editor-side display of LLM findings `{id, old, new, rationale}`, shared by the `annotation-review` plugin extension and `app/src/plugins/ocr-review/plugin.js`. `FindingsDisplay` shows the findings as CodeMirror diagnostics via `lint-utils` (with "Propose fix"/Apply actions), caches them per document in the session (`FindingsCache`) and restores them when a document is reopened. `locateFinding()` finds the exact, unique place of `old` in the document text; `buildModifiedText()` applies a finding. Pass the source name, `getXmleditor`, `getLintUtils`, a `proposeFix` callback and `getDocId` to the constructor.

## Plugin System

The application uses two independent plugin systems - one for frontend (JavaScript) and one for backend (Python). See [../development/plugin-system.md](../development/plugin-system.md) for overview.

### Frontend Plugins

Frontend plugins extend the browser UI using a class or object-based architecture with dependency resolution, state management, and lifecycle hooks.

For detailed information:

- [Frontend Plugin System Architecture](../development/plugin-system-frontend.md)
- [Frontend Plugin Development Guide](./plugin-development.md)

### Backend Plugins

Backend plugins provide server-side functionality and API endpoints with role-based access control.

For detailed information:

- [Backend Plugin System Architecture](../development/plugin-system-backend.md)
- [Backend Plugin Development Guide](./backend-plugins.md)

## UI Component System

The application uses a typed UI hierarchy system:

### UI Part Naming Convention

- Each UI part typedef is called a "part" and follows camelCase naming
- Part names always end with "Part" (e.g., `toolbarPart`, `dialogPart`)
- Since UI parts represent singletons in the UI, they use lowercase naming

### UI Part Location and Documentation

- UI parts are defined in the plugin that uses/creates them, and are local to it: the plugin types them from the `*.types.js` of its templates and keeps references to them (e.g. the return value of `createSingleFromTemplate()` in a private field)
- The global `ui` tree in `app/src/ui.js` types only the core containers (`toolbar`, the `pdfViewer` and `xmlEditor` panels with their bars, `spinner`). A container's typedef lists only its own widgets, not those that other plugins add
- A plugin does not navigate into another plugin's parts through the global `ui` tree unless it declares a dependency on that plugin. A plugin that has to give access to part of its UI exposes a method or an extension point. The boundary check fails on such accesses (rule 6 in [Plugin Isolation](../development/plugin-isolation.md))
- Each part documents the named element hierarchy from its HTML templates
- UI parts use the `UIPart<T, N>` generic type that combines DOM element type `T` with navigation properties type `N`

### Type Usage Rules

- When a UI part property is a pure HTMLElement with no navigation properties, use the DOM element type directly
- When a UI part has child navigation properties, use `UIPart<DOMElementType, NavigationPropertiesType>`
- Elements serve as both DOM elements and navigation objects - no `self` property needed
- Access DOM methods directly: `ui.dialog.show()` instead of `ui.dialog.self.show()`

### Example

```javascript
// UI part definition
/**
 * @typedef {object} dialogPart
 * @property {HTMLSpanElement} message - Direct DOM element (no navigation)
 * @property {SlButton} closeBtn - Direct DOM element (no navigation)
 */

// Reference kept by the plugin that creates the part
/** @type {UIPart<SlDialog, dialogPart>} */
#ui = null

async install(state) {
  await super.install(state)
  this.#ui = this.createUi(createSingleFromTemplate('dialog-template', document.body))
}

// Usage in code
this.#ui.show()                    // Call DOM method directly
this.#ui.message.innerHTML = text  // Access child element
```

## Template Registration System

The application uses a modern template registration system supporting both development and production modes:

### Overview

- **Development Mode** (`?dev` parameter): Templates loaded dynamically from files for fast iteration
- **Production Mode**: Templates bundled into `templates.json` for optimal performance
- **Synchronous Creation**: Templates pre-loaded during registration, creation is fast and synchronous
- **Parameter Substitution**: Support for `${param}` syntax in templates

### Basic Usage

```javascript
// In app/src/plugins/<name>/plugin.js - register templates at module level
import { registerTemplate, createFromTemplate, createSingleFromTemplate } from '../../modules/ui-system.js';

// Register templates (async, happens at module load)
await registerTemplate('dialog-template', new URL('./dialog.html', import.meta.url));
await registerTemplate('button-template', new URL('./button.html', import.meta.url));

// Create elements in the plugin's install() method (synchronous)
async install(state) {
  // Create multiple elements
  const elements = createFromTemplate('dialog-template', document.body);

  // Create single element (no [0] suffix needed)
  const button = createSingleFromTemplate('button-template');

  // Parameter substitution
  const customButton = createSingleFromTemplate('button-template', null, {
    text: 'Save Document',
    variant: 'primary'
  });
}
```

### Template Registration Rules

1. **Import**: Import the template functions from `app/src/modules/ui-system.js` (most plugins) or `app/src/ui.js`, which re-exports them
2. **Register at module level**: Use `await registerTemplate()` at the top level of plugin files
3. **Synchronous creation**: Use `createFromTemplate()` or `createSingleFromTemplate()` in `install()`
4. **Call updateUi() when needed**: If elements aren't automatically added to DOM with parent node

### Template Locations

The second argument of `registerTemplate()` is one of:

- a file name, resolved in `app/src/templates/`: `registerTemplate('dialog-template', 'dialog.html')`
- a URL relative to the registering module, for templates in a plugin folder (`app/src/plugins/<name>/`): `registerTemplate('my-popup', new URL('./popup.html', import.meta.url))`
- literal HTML, starting with `<`

Template IDs are global and must be unique; the build fails on a duplicate. The arguments must be literals, because the build finds the calls by static analysis.

### Build System Integration

- **Development**: Templates loaded via fetch: a file name from `/src/templates/`, a URL by its path (e.g. `/src/plugins/<name>/popup.html`)
- **Production**: `scripts/build/bundle-templates.js` analyzes the code in `app/src` (without `app/src/generated` and the `tests/` folders of plugins) and generates `templates.json`; templates are looked up there by ID, so the URL is not used
- **Build process**: Template bundling runs automatically during `npm run build`
- **Types**: `npm run build:ui-types` writes a `<template>.types.js` next to each template in `app/src/templates/` and `app/src/plugins/<name>/`; `--check` fails when one is out of date

## Links to the User Manual

To link to a section of the user manual from a description, dialog or rendered Markdown, use the GitHub blob URL of the docs file with the heading anchor, e.g. `https://github.com/mpilhlt/pdf-tei-editor/blob/main/docs/development/api-reference.md#programmatic-api-access`. Outside the app, the link opens the page on GitHub. Inside the app, the `info` plugin intercepts clicks on such links anywhere in the DOM (including shadow roots) and opens the section in the user manual drawer; the ref in the URL is ignored, since the drawer always shows the docs of the running version. A link inside an open `sl-dialog` hides the dialog until the drawer is closed. Clicks with a modifier key keep the browser's default behaviour.

- Only Markdown files under `docs/` are intercepted (`parseManualUrl()` in `app/src/modules/manual-links.js`); other files of the repository, such as `README.md`, open on GitHub. Same-origin manual window URLs (`/manual/...`) are intercepted as well.
- In code, open a section with `InfoPlugin.open('<path>#<anchor>')` or `InfoPlugin.openUrl(url)`, and build a link with `manualUrl(path, anchor, ref)`. Links written into code and docs stay GitHub blob URLs, since they must not depend on an installation.
- Users get the link of a section from the "Copy link" button shown when hovering a heading in the manual; it copies the manual window URL of the section (`manualWindowUrl()`), which only works on the installation it was copied from.

Manual pages can contain slots (`<!-- plugin-docs: <slot> -->`) that the drawer fills with links to pages contributed by plugins; see [Backend Plugins - Manual Pages](backend-plugins.md#manual-pages).

## User Manual Window and Search

The manual is rendered by `ManualViewer` (`app/src/modules/manual-viewer.js`, a subclass of `MarkdownPageViewer` in `app/src/modules/markdown-page-viewer.js`), which the drawer (`app/src/plugins/info/plugin.js`) and the standalone manual window share. The viewer fetches core pages from `docs/` (the drawer also from GitHub with `docs.from-github`) and plugin pages from `/api/v1/manual/plugins/...`, renders them, fills the slots and turns links to other manual pages into `onNavigate` calls.

- **Window**: the backend serves `app/public/manual.html` for every path below `/manual/` (`fastapi_app/main.py`), without authentication. `app/public/bootstrap.js` loads the entry point named by `data-entry="manual"`: `app/src/manual.js` (`?dev`) or the bundle `app/dist/manual.js` (second input in `rollup.config.js`; `manual.js` is also an entry point of the importmap generator). The window does not start the application. URLs: `/manual/<path below docs/ without .md>#<anchor>`, `/manual/plugins/<plugin id>/<file without .md>`, `?lang=<code>` for the language of plugin pages (`manualWindowUrl()` / `parseManualWindowUrl()`). Navigation uses `history.pushState`. The window lists plugin pages with `GET /api/v1/manual/contributions?all_roles=true`: roles only keep the drawer free of pages that do not concern the user.
- **Search**: `app/src/modules/manual-search.js` builds a full-text index with one entry per section (heading and text up to the next heading) and ranks matches by field: page title 8, heading 5, plugin page description 3, body 1 per query word, plus bonuses for exact words and phrases. `app/src/modules/manual-search-box.js` has the search field and result list (`ManualSearchBox`), loads the index on first use (`loadManualIndex()`: core pages from `GET /api/v1/manual/pages`, plugin pages from the contributions, fetched through the viewer) and highlights the query words in the opened section (`markSectionMatches()`). The core page list (`fastapi_app/lib/utils/manual_pages.py`) is `index.md`, `about.md` and `user-manual/**`, in link order from `index.md`; developer documentation is not searched.

`attachDrawerSearch()` in `manual-search-box.js` connects a drawer's search button, `Ctrl+K` and `Esc` to its search field; both the manual and the annotation guide drawer use it.

## Annotation Guide Window and Search

The annotation guide drawer (`app/src/plugins/annotation-guide/plugin.js`) and the standalone guide window (`app/src/guide.js`, `app/public/guide.html`, third Rollup bundle and importmap entry point, `data-entry="guide"`) render the guide with `GuideViewer` (`app/src/modules/guide-viewer.js`, also a `MarkdownPageViewer`). The viewer fetches the guide as raw text (`blobUrlToRawUrl()`), resolves images against the raw URL, sanitizes the HTML with DOMPurify (`sanitizeHtml()`; the guide comes from another site, and a document's editorialDecl can point anywhere) and opens links to other files on the forge.

- **Window**: the backend serves `app/public/guide.html` for every path below `/guide/`, without authentication. URLs: `/guide/<guide id>?ref=<commit>#<anchor>` (`guideWindowUrl()` / `parseGuideWindowUrl()` in `app/src/modules/guide-links.js`); `/guide/` lists the guides. The window renders only the Markdown guide files that the extractors declare, listed by `GET /api/v1/annotation-guides` (`fastapi_app/lib/utils/annotation_guides.py`): one entry per file with a readable id (repository and file name, e.g. `fossil-guidelines`) and a `url_template` with `{ref}` in place of the branch. `ref` must be a commit SHA, since documents pin their guide refs to commits; `findGuide()` maps a document's ref URL to the guide and commit. The window shows no personal versions (overrides need a session); the drawer does.
- **Search**: the drawer and the window build the index from the one guide shown (`buildIndex()` with a single page) and use `ManualSearchBox` with `groupByPage: false` and `subject: 'the guide'`.

The table of contents drop-up and the heading link buttons of the user manual and the annotation guide drawers come from `app/src/modules/markdown-toc.js`.
