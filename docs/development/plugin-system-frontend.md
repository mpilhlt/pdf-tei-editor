# Frontend Plugin System Architecture

This document provides a comprehensive technical overview of the frontend plugin system architecture in the PDF-TEI Editor. For practical plugin development guidance, see the [Plugin Development Guide](../code-assistant/plugin-development.md) in the code-assistant documentation.

## Overview

The PDF-TEI Editor uses a plugin-based architecture that supports both class-based plugins and object-based plugins. The system provides:

- **Dependency resolution** - Automatic topological sorting ensures plugins load in correct order
- **Dual architecture** - Supports both Plugin classes and object-based plugin descriptors (all plugins in the repository are classes)
- **Endpoint system** - Flexible extension points for plugin communication
- **Centralized management** - `PluginManager` handles registration and invocation
- **State orchestration** - `Application` class coordinates plugins with immutable state management

## Core Components

### PluginManager

The `PluginManager` ([app/src/modules/plugin-manager.js](../../app/src/modules/plugin-manager.js)) is responsible for:

- **Plugin registration** - Maintains registry of all plugins and their dependencies
- **Dependency resolution** - Uses topological sorting to determine load order (`deps` and present `optionalDeps`; `lazyDeps` do not affect the order, see [Plugin Isolation](plugin-isolation.md#dependency-kinds))
- **Missing dependencies** - Plugins whose `deps` or `lazyDeps` are missing are not loaded (`getMissingDependencies()`)
- **Endpoint invocation** - Orchestrates calls to plugin extension points
- **Cache management** - Optimizes endpoint lookups via caching

#### Key Features

**Dependency Resolution:**

```javascript
const manager = new PluginManager();

manager.register({
  name: 'logger',
  install() { /* ... */ }
});

manager.register({
  name: 'database',
  deps: ['logger'],  // Will load after logger
  install() { /* ... */ }
});

// Plugins invoked in dependency order: logger → database
await manager.invoke('install');
```

**Endpoint Invocation Modes:**

The manager supports flexible invocation patterns through flags and options:

- **No-Call Flag** (`!` prefix): Retrieve values without calling functions

  ```javascript
  const configs = await manager.invoke('!config.timeout');  // [undefined, 5000]
  ```

- **Throw Flag** (`!` suffix): Fail fast on errors

  ```javascript
  await manager.invoke('install!');  // Throws on first error
  ```

- **Execution Modes:**
  - `parallel` (default): All plugins execute concurrently
  - `sequential`: Plugins execute in dependency order, one at a time

- **Result Formats:**
  - `first`: Return first fulfilled value
  - `values`: Array of all fulfilled values
  - `full`: Complete `{status, value/reason}` objects

**Plugin Class Conversion:**

The manager converts Plugin class instances into plugin configuration objects using their `getExtensionPoints()` method (`convertPluginInstance()`), allowing both patterns to coexist.

### Plugin Base Class

The `Plugin` base class ([app/src/modules/plugin-base.js](../../app/src/modules/plugin-base.js)) is implemented on top of the object-based plugin pattern. It converts a class instance into a plugin descriptor object by auto-mounting class methods as extension points via `getExtensionPoints()`.

**Auto-mounted extension points** — methods recognized by name convention, no declaration needed:

- Lifecycle methods: `install`, `start`, `authenticated`, `documentsLoaded`, `ready`, `shutdown`, `updateInternalState`, `onStateUpdate`
- Per-key state handlers: any method matching `on<Key>Change` (e.g. `onXmlChange` → `onStateUpdate.xml`)

**Manually mounted extension points** — require explicit registration:

- `static extensionPoints = [ep.path]` with `[ep.path](...args) { return this.method(...args) }` — computed method delegating to a named method; key is the full EP path string, conflict-free

See [plugin-communication.md](../code-assistant/plugin-communication.md) for when and how to use each mechanism.

Additional features:

- **Singleton pattern** — `createInstance()` and `getInstance()` ensure one instance per class
- **State management** — `this.state` (read-only), `this.dispatchStateChange()`, `this.hasStateChanged()`
- **Context access** — `PluginContext` provides controlled access to application services
- **Dependency injection** — `getDependency(name)` returns another plugin's public API, `hasDependency(name)` tells whether it is present
- **UI preferences** — `this.uiStorage` (see [UI Storage](../code-assistant/ui-storage.md))

Use private getter properties to access dependencies lazily rather than assigning them in the constructor. Every plugin reached through `getDependency()` must be declared (rule 5 of the [isolation contract](plugin-isolation.md#the-isolation-contract)):

```javascript
class MyPlugin extends Plugin {
  constructor(context) {
    // logger is used in install(), xmleditor only later in handlers
    super(context, { name: 'my-plugin', deps: ['logger'], lazyDeps: ['xmleditor'] })
  }

  get #logger()    { return this.getDependency('logger') }
  get #xmlEditor() { return this.getDependency('xmleditor') }

  async someAction() {
    this.#logger.debug('action triggered')
    const tree = this.#xmlEditor.getXmlTree()
  }
}
```

Use `deps` when the dependency must be installed before this plugin's `install()` or `start()` runs, `lazyDeps` when it is used only later, and `optionalDeps` when the plugin works without it.

#### Lifecycle Methods

```javascript
class MyPlugin extends Plugin {
  async initialize() {
    // Called synchronously by PluginManager.register(), before install
    // Optional initialization logic
  }

  async install(initialState) {
    await super.install(initialState)
    // Called once, in dependency order: create the UI from templates
  }

  async start() {
    // Startup phase 1: own UI setup, before the login
  }

  async authenticated() {
    // Startup phase 2: state.user is set, load data that needs a login
  }

  async documentsLoaded({ restored }) {
    // Startup phase 3: the documents restored at startup are loaded
  }

  async ready() {
    // Startup phase 4: deferred, non-critical work
  }

  async shutdown() {
    // Called on window.beforeunload
    // Cleanup resources
  }
}
```

#### Startup lifecycle

`app.js` defines the startup phases and passes them to `app.start(startupPhases)`; `Application` itself knows no phase names. Each phase is an extension point invoked on all plugins sequentially in dependency order. A handler that throws is logged and skipped; the phase goes on with the next plugin.

| Phase | Runs after | Guarantees to handlers | Typical handlers |
| --- | --- | --- | --- |
| `start` | `install` | DOM and templates ready, no server data that needs a login | own UI setup, collecting contributions |
| login gate | `start` | none | `authentication.loginGate`: shows the login dialog if needed; its failure aborts the startup |
| `authenticated` | the login gate | `state.user` set | `config` loads, `filedata` loads the file list, `services` restores the documents |
| `documentsLoaded`, with `{ restored }` | `authenticated` | restored documents are loaded | merge view, validation timing, background sync, heartbeat |
| `ready` | `documentsLoaded` | startup complete | deferred, non-critical work; afterwards the core calls `setAppReady()` |

No plugin needs to run last. A step that needs another plugin's step goes into a later phase, or its plugin declares a dependency on the other plugin. Startup steps that connect plugins are [cross-component behaviours](cross-component-behaviours.md) with a phase as their trigger. Frontend extensions take part in the phases like other plugins.

#### State Management in Plugin Classes

Plugin classes get automatic state management through the base class:

```javascript
class MyPlugin extends Plugin {
  async onStateUpdate(changedKeys, state) {
    // Catch-all: called on every state change
    if (changedKeys.includes('user')) {
      this.updateUI();
    }
  }

  async handleAction() {
    await this.dispatchStateChange({ customProperty: 'value' });
  }

  get currentUser() {
    return this.state.user;  // read-only
  }
}
```

#### Per-Key State Handlers (`on<Key>Change`)

Instead of a catch-all `onStateUpdate`, declare methods named `on<Key>Change` where `Key` is the state property name with the first letter capitalized. The base class auto-discovers these and registers them as `onStateUpdate.<key>` extension points, so they are called only when that specific key changes.

```javascript
class MyPlugin extends Plugin {
  // Called only when state.xml changes
  async onXmlChange(newXml, prevXml) { ... }

  // Called only when state.user changes
  async onUserChange(newUser, prevUser) { ... }

  // Called only when state.sessionId changes
  async onSessionIdChange(newId, prevId) { ... }
}
```

Naming: `on` + state key with first letter uppercased + `Change` (e.g. `state.editorReadOnly` → `onEditorReadOnlyChange`).

Per-key handlers receive `(newValue, prevValue)`. Use `this.state` to access other state properties. Both `on<Key>Change` methods and `onStateUpdate` can coexist in the same class.

#### Custom Extension Points

Declare `static extensionPoints` and implement a computed method that delegates to a named method:

```javascript
import ep from '../../extension-points.js'
/** @import { Contribution } from '../../modules/contributions.js' */

class MyPlugin extends Plugin {
  static extensionPoints = [ep.toolbar.contentItems];

  /**
   * Extension point handler for `ep.toolbar.contentItems`.
   * Called by ToolbarPlugin during start() to collect this plugin's toolbar contributions.
   * Delegates to {@link MyPlugin#getToolbarContentItems}.
   * @returns {Contribution[]}
   */
  [ep.toolbar.contentItems](...args) { return this.getToolbarContentItems(...args) }

  getToolbarContentItems() {
    return [{ element: this.#ui, section: 'center', order: 95 }]
  }
}
```

See [plugin-communication.md](../code-assistant/plugin-communication.md) for the full pattern, including how the host plugin invokes contributions.

### PluginContext

The `PluginContext` ([app/src/modules/plugin-context.js](../../app/src/modules/plugin-context.js)) provides Plugin classes with controlled access to application services:

- `updateState(changes)`, `scheduleStateChange(changes)` - Dispatch state changes
- `hasStateChanged(state, ...keys)`, `getChangedStateKeys(state)`, `getPreviousState(state)` - Inspect changes
- `getDependency(name)`, `hasDependency(name)` - Access other plugins
- `invokePluginEndpoint(endpoint, args, options)` - Invoke an extension point on all plugins
- `getUIStorage(namespace)` - UI preference storage

This abstraction prevents direct access to the Application instance and enforces proper encapsulation.

### Application Orchestrator

The `Application` class ([app/src/modules/application.js](../../app/src/modules/application.js)) coordinates between plugins and state management. `app/src/app.js` creates one instance and runs the bootstrap (see [Architecture - Application Bootstrap](architecture.md#application-bootstrap)):

- **Plugin registration** - `registerPlugins()` instantiates Plugin classes via `createInstance()` and registers them with the PluginManager
- **Installation and startup** - `installPlugins(state)` and `start()`
- **State updates** - `updateState(changes)` creates the new state through the StateManager; dispatches arriving during a notification cycle wait for it to end
- **Plugin notifications** - invokes `updateInternalState`, `onStateUpdate` and the per-key handlers with the new state
- **Dependency access** - `getDependency()`, `hasDependency()`

## Plugin Types

### Plugin Classes

Plugin classes extend the `Plugin` base class and receive automatic state management:

```javascript
import Plugin from '../../modules/plugin-base.js';
import ep from '../../extension-points.js';

class MyPlugin extends Plugin {
  static extensionPoints = [ep.validation.validate];

  constructor(context) {
    super(context, {
      name: 'my-plugin',
      deps: ['dependency1']
    });
  }

  /**
   * @param {ApplicationState} state
   */
  async install(state) {
    await super.install(state);
    // Setup UI
  }

  /**
   * @param {(keyof ApplicationState)[]} changedKeys
   * @param {ApplicationState} state
   */
  async onStateUpdate(changedKeys, state) {
    if (changedKeys.includes('user')) {
      this.updateUI();
    }
  }

  async handleClick() {
    await this.dispatchStateChange({
      customProperty: 'new value'
    });
  }

  /**
   * Extension point handler for `ep.validation.validate`.
   * Called when a validation is triggered.
   * Delegates to {@link MyPlugin#validate}.
   * @param {{type: string, text: string}} options
   * @returns {Promise<Diagnostic[]>}
   */
  [ep.validation.validate](...args) { return this.validate(...args) }
}

export default MyPlugin;
```

**Features:**

- Automatic state management via `this.state`
- Built-in lifecycle methods
- Singleton pattern: `MyPlugin.getInstance()`
- Auto-discovered change handlers: `onXmlChange(newVal, prevVal)` for any state key
- `getDependency(name)` for runtime access to other plugins' APIs

### Plugin Objects

Plugin objects are plain JavaScript descriptors that the system uses directly. The class-based `Plugin` class is implemented on top of this primitive pattern. No plugin in the repository uses it any more; for the lower-level mechanics, see [Object-Based Plugin Pattern](plugin-system-object-based.md).

```javascript
let currentState;

/**
 * @param {String[]} changedKeys
 * @param {ApplicationState} state
 */
async function onStateUpdate(changedKeys, state) {
  currentState = state;
  if (changedKeys.includes('user')) {
    // React to changes
  }
}

export const api = { handleAction };

export const plugin = {
  name: 'my-plugin',
  deps: ['dependency1'],
  api,
  install: async (state) => { /* setup */ },
  onStateUpdate
};

export default plugin;
```

**Characteristics:**

- Manual state management — track state in a closure variable
- The `api` field is what `getDependency('my-plugin')` returns in other plugins
- Extension point paths map to nested object properties (`state.update` → `plugin.state.update`)

## Endpoint System

Endpoints are extension points where plugins can provide functionality. Defined in [app/src/extension-points.js](../../app/src/extension-points.js) (`app/src/endpoints.js` is a deprecated re-export).

### Standard Lifecycle Endpoints

- `install` - Plugin initialization, receives initial state
- `start`, `authenticated`, `documentsLoaded`, `ready` - The [startup lifecycle](#startup-lifecycle) phases
- `authentication.loginGate` - The login gate between `start` and `authenticated`
- `shutdown` - Cleanup on application exit

### State Management Endpoints

- `updateInternalState` - Silent state sync for Plugin classes
- `onStateUpdate` - Reactive notifications with changed keys

### Custom Endpoints

Plugins can define custom endpoints for specialized functionality:

```javascript
// extension-points.js
const extensionPoints = {
  validation: {
    validate: "validation.validate",
    configure: "validation.configure",
    result: "validation.result"
  },
  log: {
    debug: "log.debug",
    info: "log.info",
    warn: "log.warn"
  }
}
```

Plugins implement endpoints with `static extensionPoints` and computed methods (see [Custom Extension Points](#custom-extension-points)). Other plugins invoke them through the plugin context:

```javascript
// Invoke validation on all plugins that implement it
await this.context.invokePluginEndpoint(ep.validation.validate, [{ type: 'xml', text: xmlContent }]);
```

## Plugin Registration and Loading

### Registration Flow

`npm run generate` (also run by `npm install`, `npm run start:dev` and `npm run build`) writes the plugin list `app/src/generated/plugins.js` from the plugin folders (`scripts/build/generate-plugins.js`). `app.js` registers it:

```javascript
// app/src/generated/plugins.js (generated, not under version control)
import { AccessControlPlugin, /* ... */ XslViewerPlugin } from './plugin-registry.js'

const plugins = [
  AccessControlPlugin,
  // ... all plugins, sorted by name
  XslViewerPlugin,
]

export default plugins
```

The list is sorted by name; its order does not matter, because plugins start in dependency order and shared containers place contributions by `section` and `order`. A plugin class with `static autoRegister = false` is left out (experimental or test-only plugins). Object-based plugins are listed by their `plugin` export.

To add a new plugin:

1. Create `app/src/plugins/my-plugin/plugin.js` with the class; its templates and tests go into the same folder (see [plugin-development.md](../code-assistant/plugin-development.md#creating-new-plugin-classes))
2. Run `npm run generate` if the dev server is running

### Loading Process

1. **Registration** - Plugins registered with PluginManager
2. **Dependency resolution** - Topological sort determines load order
3. **Instantiation** - Plugin classes instantiated via `createInstance()`
4. **Installation** - `install` endpoint invoked sequentially in dependency order
5. **Startup** - the [startup lifecycle](#startup-lifecycle) phases `start`, login gate, `authenticated`, `documentsLoaded` and `ready`

### Dependency Order Example

```javascript
// deps of some plugins:
// logger:         []
// client:         ['logger']
// dialog:         ['logger']
// config:         ['client', 'logger']
// url-hash-state: ['config', 'logger']

// Resolved order:
// logger → client, dialog → config → url-hash-state → ...
```

## State Management Integration

The plugin system is tightly integrated with immutable state management. See [state-management.md](state-management.md) for comprehensive state details, and [plugin-communication.md](../code-assistant/plugin-communication.md) for when to use state propagation vs. other inter-plugin mechanisms.

### Key Principles

- `onStateUpdate` and `on<Key>Change` handlers are **observers** — they react to state but never call `dispatchStateChange` themselves (creates infinite loops)
- State changes only from event handlers or async operations (API responses, timers)
- Use `dispatchStateChange()` in Plugin classes
- Store plugin-specific data in `state.ext[this.name]` to avoid key collisions

### State Update Flow

```text
Event Handler → dispatchStateChange()
                      ↓
              Application.updateState()
                      ↓
              New immutable state created
                      ↓
              Plugins notified via onStateUpdate / on<Key>Change
                      ↓
              Plugins update UI
```

## Template Registration System

Plugins use a template registration system supporting both development and production modes. See [architecture.md](architecture.md#template-system) for details.

### Usage in Plugins

```javascript
import { registerTemplate, createSingleFromTemplate } from '../../ui.js';

// Register the template (async, done once), from the plugin folder
await registerTemplate('my-template', new URL('./my-template.html', import.meta.url));

class MyPlugin extends Plugin {
  async install(state) {
    await super.install(state);

    // Create elements (synchronous)
    const element = createSingleFromTemplate('my-template');
    document.body.appendChild(element);
  }
}
```

**Key Points:**

- `registerTemplate()` is async, called at module level
- `createSingleFromTemplate()` is synchronous, fast
- Templates support parameter substitution via `${param}` syntax
- Development mode loads from files, production from bundled JSON

## Memory Management

The plugin system implements several memory management strategies:

- **State history** - StateManager links each state to its predecessor in a `WeakMap`
- **Endpoint cache** - PluginManager caches endpoint lookups, cleared on registration changes
- **Singleton instances** - `createInstance()` keeps one instance per Plugin class
- **Proper cleanup** - `shutdown` endpoint allows plugins to clean up resources

## Best Practices

### Plugin Design

- **Single responsibility** - Each plugin handles one feature or concern
- **Minimal dependencies** - Only depend on truly required plugins
- **Explicit endpoints** - Declare implemented extension points in `static extensionPoints`
- **State extensions** - Use `state.ext[pluginName]` for plugin-specific state

### State Management

See [plugin-communication.md](../code-assistant/plugin-communication.md) for the full state propagation pattern and decision guide.

- Never mutate — use `dispatchStateChange()`
- Never call state updates inside `onStateUpdate` — use `on<Key>Change` handlers for reactive UI updates
- Use `changedKeys.includes()` in catch-all `onStateUpdate` to avoid unnecessary work

### Performance

- **Template registration** - Register templates at module level, create elements in `install`
- **Conditional updates** - Only update UI for relevant state changes
- **Endpoint caching** - Trust the PluginManager's cache
- **Parallel invocation** - Default parallel mode is fastest for independent operations

## Migrating Object-Based Plugins to Class-Based

To convert an object-based plugin to a Plugin class:

1. **Create class extending Plugin**

   ```javascript
   class MyPlugin extends Plugin {
     constructor(context) {
       super(context, { name: 'my-plugin', deps: [] });
     }
   }
   ```

2. **Move endpoint functions to methods**

   ```javascript
   async install(state) {
     await super.install(state);
     // Original install code
   }
   ```

3. **Replace manual state tracking**

   ```javascript
   // Before: let currentState;
   // After: this.state (automatic)
   ```

4. **Update state changes**

   ```javascript
   // Before: await context.updateState({ ... });
   // After: await this.dispatchStateChange({ ... });
   ```

5. **Declare custom extension points**

   ```javascript
   static extensionPoints = [ep.myPlugin.action];

   [ep.myPlugin.action](...args) { return this.handleAction(...args) }
   ```

6. **Export the class**

   ```javascript
   // plugins/my-plugin/plugin.js
   export default MyPlugin;
   ```

   `npm run generate` adds it to the generated plugin list.

## Related Documentation

- [Plugin System Overview](plugin-system.md) - Overview of frontend and backend plugin systems
- [Object-Based Plugin Pattern](plugin-system-object-based.md) - Underlying primitive pattern
- [Backend Plugin System](plugin-system-backend.md) - Backend plugin architecture
- [Architecture Overview](architecture.md) - Complete system architecture
- [Plugin Isolation](plugin-isolation.md) - Dependency kinds, isolation contract, plugin folders
- [Plugin Development Guide](../code-assistant/plugin-development.md) - Practical plugin development
- [Inter-Plugin Communication](../code-assistant/plugin-communication.md) - State, extension points, getDependency — when to use each
- [State Management](state-management.md) - Immutable state architecture
- [Coding Standards](../code-assistant/coding-standards.md) - Code quality requirements
