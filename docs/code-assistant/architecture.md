# Application Architecture

Quick reference for understanding the application structure.

For comprehensive architecture details, see [development/architecture.md](../development/architecture.md). Quick references by layer: [Frontend Architecture](architecture-frontend.md), [Backend Architecture](architecture-backend.md).

## Backend (Python/FastAPI)

- **Main application**: `fastapi_app/main.py` - FastAPI application with router registration
- **API routes**: `fastapi_app/routers/` - Each file defines route handlers (files_*.py, users.py, etc.)
- **Business logic**: `fastapi_app/lib/` - Server-side logic, organized by domain (`core/`, `repository/`, `storage/`, `permissions/`, ...)
- **Plugins**: `fastapi_app/plugins/` - Backend plugins
- **Data storage**: `data/` directory for PDFs and TEI/XML files
- **Configuration**: `config/` (defaults) and `data/db/` (runtime) for app settings and user data
- **Database**: `data/db/metadata.db` - SQLite database for file metadata

## Frontend (JavaScript/ES Modules)

- **Plugin architecture**: All functionality implemented as plugins, one folder per plugin: `app/src/plugins/<name>/plugin.js` with its templates, private modules, CSS and tests
- **Core files**:
  - `app/src/app.js` - Application bootstrap: registers the generated plugin list, installs the plugins and runs the startup lifecycle
  - `app/src/extension-points.js` - Defines plugin extension points (`app/src/endpoints.js` is a deprecated re-export)
  - `app/src/ui.js` - The global `ui` tree, typing only the core containers
  - `app/src/state.js` - Application state object definition
- **Templates**: in the plugin folder of the plugin that registers them (`app/src/plugins/<name>/*.html`); `app/src/templates/` holds templates shared by several plugins or used by modules
- **Static files**: `app/public/` - committed files served at `/`
- **Build output**: `app/dist/` - written by `npm run build`, served over `app/public/`
- **Generated files**: `app/src/generated/` - written by `npm run generate`, gitignored (plugin list, registries, importmap, `styles.css`)
- **Stylesheets**: `app/src/css/` and `app/src/plugins/<name>/*.css`, assembled in cascade layers by the `css` build step (see [Stylesheets](../development/plugin-isolation.md#stylesheets))

## Plugin System

The application uses two independent plugin systems - one for frontend (JavaScript) and one for backend (Python). See [../development/plugin-system.md](../development/plugin-system.md) for overview.

### Frontend Plugins

Frontend plugins extend the browser UI using a class or object-based architecture with dependency resolution, state management, and lifecycle hooks. See [Plugin Isolation](../development/plugin-isolation.md) for dependency kinds and the isolation contract.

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

- UI parts are defined in the plugin that uses/creates them, typed from the `*.types.js` of its templates, and local to it: the plugin keeps a reference (e.g. `this.#ui = this.createUi(element)`)
- The global `ui` tree (`app/src/ui.js`) types only the core containers: `toolbar`, the `pdfViewer` and `xmlEditor` panels, `spinner`
- Each part documents the named element hierarchy from its HTML templates
- UI parts use the `UIPart<T, N>` generic type that combines DOM element type `T` with navigation properties type `N`

### Type Usage Rules

- When a UI part property is a pure HTMLElement with no navigation properties, use the DOM element type directly
- When a UI part has child navigation properties, use `UIPart<DOMElementType, NavigationPropertiesType>`
- Elements serve as both DOM elements and navigation objects - no `self` property needed
- Access DOM methods directly: `this.#ui.show()` instead of `this.#ui.self.show()`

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
