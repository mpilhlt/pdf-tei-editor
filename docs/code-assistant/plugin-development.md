# Frontend Plugin Development Guide

Guide for creating and working with **frontend plugins** in the PDF-TEI Editor.

**Note**: This guide covers **frontend plugins** (JavaScript/TypeScript code running in the browser). For **backend plugins** (Python code running on the server), see [backend-plugins.md](./backend-plugins.md).

**Key Differences**:
- **Frontend plugins**: JavaScript classes in `app/src/plugins/<name>/plugin.js` that extend the UI and handle client-side logic
- **Backend plugins**: Python modules in `fastapi_app/plugins/` that provide server-side functionality and API endpoints

For detailed frontend plugin architecture, see [../development/plugin-system-frontend.md](../development/plugin-system-frontend.md).

## Creating New Plugin Classes

Every plugin has its own folder, named after the plugin (kebab-case):

```text
app/src/plugins/my-plugin/
  plugin.js                 entry point: default-exports the Plugin subclass
  *.html, *.types.js        templates of this plugin and their generated typedefs
  tests/
    *.test.js               unit tests (node:test)
    e2e/*.spec.js           Playwright tests
    e2e/helpers/            helpers only this plugin's specs use
```

Templates used by several plugins or by modules stay in `app/src/templates/`. Tests import the plugin with `../plugin.js` and the shared test helpers through the `#` aliases (see [testing-guide.md](testing-guide.md)).

```javascript
import Plugin from '../../modules/plugin-base.js';
import { registerTemplate, createSingleFromTemplate } from '../../ui.js';

// Register templates at module level; a template in the plugin folder is a module-relative URL
await registerTemplate('my-template', new URL('./my-template.html', import.meta.url));

class MyPlugin extends Plugin {
  constructor(context) {
    super(context, {
      name: 'my-plugin',
      deps: ['dependency1', 'dependency2']
    });
  }

  async install(state) {
    // Call parent to set initial state
    await super.install(state);

    const element = createSingleFromTemplate('my-template');
    document.body.appendChild(element);

    // Set up event handlers
    element.addEventListener('click', () => {
      this.handleClick();
    });
  }

  async onStateUpdate(changedKeys, state) {
    // React to specific state changes
    if (changedKeys.includes('user')) {
      this.updateUI();
    }
  }

  async handleClick() {
    // Dispatch state changes
    await this.dispatchStateChange({
      customProperty: 'new value'
    });
  }

  // Per-key state handler: called only when state.user changes
  // Named on<Key>Change where Key is the capitalized state property name
  async onUserChange(newUser, prevUser) {
    this.updateUI();
  }

  // Register a custom extension point via static declaration
  static extensionPoints = ['custom.action'];

  async action() { /* ... */ }
}

export default MyPlugin;
```

## Startup Phases

The application starts in phases, each invoked on all plugins in dependency order: `start` (own UI setup, before the login), the login gate, `authenticated` (`state.user` set: load data that needs a login), `documentsLoaded({ restored })` (the restored documents are loaded) and `ready` (deferred work). Implement a phase as a method of the same name. A handler that throws is logged and skipped. No plugin runs last: a step that needs another plugin's step goes into a later phase or declares a dependency. Startup behaviours that connect plugins use a phase as their trigger, never a first state change. See [Plugin System](../development/plugin-system-frontend.md#startup-lifecycle) and [Cross-Component Behaviours](../development/cross-component-behaviours.md#startup-behaviours-a-lifecycle-phase-is-the-trigger).

## Plugin Registration

Plugins are registered automatically. `npm run generate` (also run by `npm install`, `npm run start:dev` and `npm run build`) finds every `app/src/plugins/<name>/plugin.js` and writes `app/src/generated/plugins.js`, the list that `app.js` registers, sorted by name, and `app/src/generated/plugin-registry.js`, which types `getDependency()`. Both are generated and not under version control. After adding or removing a plugin while the dev server runs, run `npm run generate`.

The order of the list does not matter: plugins start in dependency order, and shared containers place contributions by `section` and `order`. A plugin that must not be registered automatically (experimental, test-only) sets `static autoRegister = false`. Enabling and disabling plugins at runtime is done in configuration.

Other code reaches a plugin through `getDependency()`, state or extension points, never by importing it (see [Plugin Isolation](../development/plugin-isolation.md)).

## State Management in Plugins

See [plugin-communication.md](./plugin-communication.md) for when to use state vs. other mechanisms.

The application uses **immutable state management**:

- **Dispatch changes**: `await this.dispatchStateChange({ key: value })` — never mutate `this.state` directly
- **React to changes**: `onStateUpdate(changedKeys, state)` or per-key handlers (see below)
- **Read current state**: `this.state` — read-only property
- **Plugin-specific state**: store in `state.ext[this.name]` to avoid key collisions
- **Never call `dispatchStateChange` inside `onStateUpdate`** — state propagation is locked during observer notification. Dispatches arriving while a cycle runs (e.g. a user click while a handler awaits the network) are queued until it ends; a handler that awaits its own nested dispatch blocks the cycle, so after `Application.stateUpdateWaitTimeout` (15 s) the dispatch throws. Use `scheduleStateChange` when async work triggered by `onStateUpdate` produces a result that must be written back to state (see below).

## Per-Key State Handlers

Instead of checking `changedKeys.includes(key)` inside `onStateUpdate`, declare a method named `on<Key>Change` where `Key` is the state property name with the first letter capitalized. The plugin base class auto-discovers these methods and registers them as `onStateUpdate.<key>` extension points.

```javascript
class MyPlugin extends Plugin {
  // Called only when state.xml changes — more efficient than a catch-all onStateUpdate
  async onXmlChange(newXml, prevXml) {
    if (newXml) this.loadDocument(newXml);
  }

  // Called only when state.user changes
  async onUserChange(newUser, prevUser) {
    this.updateUI(newUser);
  }

  // Called only when state.sessionId changes
  async onSessionIdChange(newId, prevId) {
    this.reconnect(newId);
  }
}
```

The naming convention: `on` + state key with first letter uppercased + `Change`.

- `state.xml` → `onXmlChange`
- `state.user` → `onUserChange`
- `state.sessionId` → `onSessionIdChange`
- `state.editorReadOnly` → `onEditorReadOnlyChange`

Per-key handlers receive `(newValue, prevValue)` — not `changedKeys` and the full state. Use `this.state` to access other state properties.

`onStateUpdate(changedKeys, state)` remains available as the catch-all and runs in parallel with per-key handlers. Both can coexist in the same class.

## Extension Points

See [plugin-communication.md](./plugin-communication.md) for the full extension point system, including when to use them vs. state or `getDependency()`.

Auto-discovered without any declaration:

- **Lifecycle methods**: `install`, `ready`, `start`, `shutdown`, `onStateUpdate` — just define the method
- **Per-key state handlers**: `on<Key>Change` — follow the naming convention (see below)

All other extension points: declare in `static extensionPoints` and implement a computed method that delegates to a named method:

```javascript
import ep from '../extension-points.js'

class MyPlugin extends Plugin {
  static extensionPoints = [ep.toolbar.contentItems];

  /**
   * Extension point handler for `ep.toolbar.contentItems`.
   * Called by ToolbarPlugin during start() to collect this plugin's toolbar contributions.
   * Delegates to {@link MyPlugin#getToolbarContentItems}.
   * @returns {PanelContribution[]}
   */
  [ep.toolbar.contentItems](...args) { return this.getToolbarContentItems(...args) }

  getToolbarContentItems() {
    return [{ element: this.#ui, priority: 5, position: 'center' }]
  }
}
```

Always document the computed handler method with JSDoc (see the CLAUDE.md rule).

## Accessing Dependencies

See [plugin-communication.md](./plugin-communication.md) for when to use `getDependency()` vs. state or extension points.

Use private getter properties — resolved lazily at call time, avoiding initialization-order and circular-dependency issues:

```javascript
class DocumentActionsPlugin extends Plugin {
  get #logger()    { return this.getDependency('logger') }
  get #xmlEditor() { return this.getDependency('xmleditor') }
  get #client()    { return this.getDependency('client') }

  async saveRevision() {
    this.#logger.debug('saving...')
    const xmlDoc = this.#xmlEditor.getXmlTree()
    await this.#client.saveXml(xmlDoc)
  }
}
```

Only add a plugin to `deps` when it must be fully installed before this plugin's own `install()` runs. Declare plugins only needed at action time in `lazyDeps`, and plugins used only if present in `optionalDeps`, see [Plugin Communication](plugin-communication.md).

Every `getDependency()` call needs a matching declaration, the lists must be literal arrays, and plugins must not import each other at runtime. `npm run generate` checks this (the `boundaries` step); see [Plugin Isolation](../development/plugin-isolation.md) for the full contract.

## Adding Buttons to the XML Editor

The `xmleditor` dependency adds widgets to the editor's bars: `addToolbarWidget(widget, priority, section, order)`, `addStatusbarWidget(widget, position, priority, order)` and `addHeaderbarWidget(widget, position, priority, order)`. The priority decides which widgets stay visible longest when the bar runs out of space; the order decides the position, so that it does not depend on the order in which plugins are installed. In the status bar and header bar, widgets are sorted by ascending order (the editor's own widgets have order 0); in the toolbar sections, the highest order is leftmost. Widgets added to a container that another plugin owns without such an API (e.g. `ui.xmlEditor.toolbar.headerGroup`) use `insertByOrder(container, element, order)` from `app/src/modules/contributions.js`.

The toolbar has a group of sections at its start and one on its right-hand side (ToolBar sections, see `app/src/modules/panels/README.md`), separated by separators that are only shown while both neighbouring sections have a visible button:

```text
[left] | [view options]  validate undo redo  ...spacer...  [document history & review] | [import & export] | [plugin additions]
```

- `section = 'left'` - plugin additions at the start of the toolbar (the `merge-view` plugin's diff navigation, reject/accept-all and strict-diff buttons, priorities and orders 97-103).
- The view options (line wrapping, TEI header group) belong to the `xmleditor` plugin itself (internal section `'view'`).
- `section = 'review'` - document history and review (`tei-tools` revision history at order 2, `unit-review` toggle at order 1).
- `section = 'import-export'` - upload and download, owned by the `xmleditor` plugin.
- `section = 'plugins'` (default) - everything else a plugin adds (TEI Wizard at 51.5, XSL viewer at 50.5).

Within a section, widgets are sorted by `order` (default: the priority), highest leftmost, independent of the order in which the plugins are installed. Pass an explicit `order` when the position and the overflow priority should differ, e.g. the revision history button sits leftmost but has priority 1 and is hidden first. The editor theme picker (at the far right of the statusbar) belongs to the `xmleditor` plugin itself.

```javascript
this.getDependency('xmleditor').addToolbarWidget(button, 51.5, 'plugins')
```

## Common Patterns

```javascript
// Per-key handler (preferred over onStateUpdate for single-key reactions)
async onUserChange(newUser, prevUser) {
  if (newUser) await this.setupUserUI();
}

// Catch-all for multiple keys or when you need changedKeys
async onStateUpdate(changedKeys, state) {
  if (changedKeys.includes('user') && this.state.user) {
    await this.setupUserUI();
  }
}

// Plugin-specific state
async savePreferences(prefs) {
  await this.dispatchStateChange({
    ext: {
      [this.name]: { preferences: prefs }
    }
  });
}

// Accessing plugin-specific state
get preferences() {
  return this.state?.ext?.[this.name]?.preferences || {};
}

```

## Plugin Objects

Plugin objects are plain JavaScript objects that can also serve as plugins. The class-based `Plugin` class is implemented on top of this primitive pattern. If you need to understand the lower-level mechanics or work with object-based plugins directly, see [Object-Based Plugin Pattern](../development/plugin-system-object-based.md).

```javascript
import { updateState } from '../app.js';

let currentState;

async function onStateUpdate(changedKeys, state) {
  currentState = state;
  if (changedKeys.includes('user')) {
    // React to user changes
  }
}

async function someAction() {
  // Use currentState, not installation-time state
  await updateState({ pdf: 'new.pdf' });
}

export default {
  name: 'my-plugin',
  deps: ['dependency1'],
  api: { someAction },
  install: async (state) => { /* setup */ },
  onStateUpdate
};
```

## Memory Management

- State history is automatically limited to 10 entries to prevent memory leaks
- Older states are garbage collected when the limit is exceeded
- The `previousState` chain is properly broken to allow garbage collection

## Anti-Patterns to Avoid

❌ **DO NOT** import global state:

```javascript
import { state } from '../app.js';  // WRONG
```

❌ **DO NOT** mutate state directly:

```javascript
this.state.user = newUser;  // WRONG
```

❌ **DO NOT** call `dispatchStateChange` inside `onStateUpdate`:

```javascript
async onStateUpdate(changedKeys) {
  await this.dispatchStateChange({ ... });  // WRONG — throws, propagation is locked
}
```

✅ **DO** dispatch state changes from event handlers:

```javascript
async handleButtonClick() {
  await this.dispatchStateChange({ user: newUser });  // CORRECT
}
```

✅ **DO** react to state changes in `onStateUpdate`:

```javascript
async onStateUpdate(changedKeys) {
  if (changedKeys.includes('user')) {
    this.updateUI();  // CORRECT — observe and react, no state mutation
  }
}
```

✅ **DO** use `scheduleStateChange` when async work inside `onStateUpdate` produces a result that must go back into state:

```javascript
async onXmlChange(newXml) {
  // Async API call triggered by a state change
  const permissions = await this.fetchPermissions(newXml);
  // dispatchStateChange would throw here — propagation may still be active.
  // scheduleStateChange flushes after the current cycle completes.
  await this.scheduleStateChange({ editorReadOnly: !permissions.canEdit });
}
```

`scheduleStateChange` is an explicit opt-in for this one legitimate pattern. It is **not** a general escape hatch from the observer rule — synchronous reactions must always remain pure observers.
