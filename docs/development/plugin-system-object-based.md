# Object-Based Plugin Pattern

The frontend plugin system is built on a primitive object-based pattern. A plugin is a plain JavaScript object with a `name` and methods placed at extension point paths. The `Plugin` base class is implemented on top of this pattern: it auto-mounts class methods as extension points at registration time, translating between "class method" and "object property at a path".

This document describes the object-based pattern directly — useful when:

- Understanding how the class-based system works internally
- Writing a simple plugin that doesn't need the class infrastructure

All plugins in the repository are classes. An object-based plugin receives no plugin context: it cannot dispatch state changes, access other plugins through `getDependency()` or invoke extension points. A plugin that needs any of these must be a class.

For the class-based API, see [Frontend Plugin System](plugin-system-frontend.md).

## Plugin Descriptor Shape

An object-based plugin is a plain JavaScript object with the following fields:

```javascript
const plugin = {
  // Required
  name: 'my-plugin',          // Unique string identifier

  // Optional
  deps: ['config', 'dialog'], // Plugins this one depends on (load order), see also lazyDeps, optionalDeps
  api: { ... },               // Public API returned by getDependency('my-plugin')

  // Lifecycle methods
  install,          // async (initialState) => void
  start,            // async () => void, first startup phase
  authenticated,    // async () => void
  documentsLoaded,  // async ({ restored }) => void
  ready,            // async () => void
  shutdown,         // async () => void

  // State endpoint
  onStateUpdate,  // async (changedKeys, state) => void
};
```

All fields except `name` are optional.

## Lifecycle Methods

### `install(initialState)`

Called during application initialization, in dependency order. Use this to set up UI, register templates, and attach event listeners.

```javascript
// at module level
await registerTemplate('my-template', new URL('./my-template.html', import.meta.url));

async function install(initialState) {
  currentState = initialState;
  const el = createSingleFromTemplate('my-template');
  document.body.appendChild(el);
}
```

### Startup phases

`start`, `authenticated`, `documentsLoaded` and `ready` are the phases of the startup lifecycle, invoked after all plugins have been installed (see [Startup lifecycle](plugin-system-frontend.md#startup-lifecycle)).

### `shutdown()`

Called on `window.beforeunload`. Use to clean up resources.

```javascript
async function shutdown() {
  // cleanup
}
```

## State Update Handler

```javascript
async function onStateUpdate(changedKeys, state) {
  // changedKeys: string[] of state property names that changed
  // state: the new ApplicationState (immutable, do not mutate)
}
```

State tracking must be done manually. Store the current state in a module-level closure variable and update it in `onStateUpdate`:

```javascript
let currentState;

async function onStateUpdate(changedKeys, state) {
  currentState = state;
  if (changedKeys.includes('user')) {
    updateUserUI(state.user);
  }
}
```

Use `currentState` in event handlers — never capture state at install time, as it will become stale.

## Extension Point Path Mapping

Extension point paths map to nested properties on the plugin object. For example:

| Path | Property accessed |
| --- | --- |
| `onStateUpdate` | `plugin.onStateUpdate` |
| `state.update` | `plugin.state.update` |
| `custom.action` | `plugin.custom.action` |

The `PluginManager` resolves paths by splitting on `.` and traversing the object tree. So a plugin can expose multiple endpoints by nesting them:

```javascript
const plugin = {
  name: 'validation',
  validation: {
    validate: async (content) => { /* ... */ },
    configure: async (options) => { /* ... */ }
  }
};
```

These are then invokable as `manager.invoke('validation.validate', ...)`.

## The `api` Field and `getDependency()`

When another plugin calls `getDependency('my-plugin')`, it receives the value of `plugin.api`. This is how object-based plugins expose their public API:

```javascript
// In my-plugin.js
const api = {
  open,
  close,
  info,
  error
};

const plugin = {
  name: 'my-plugin',
  deps: ['config'],
  api,
  install,
  onStateUpdate
};

export { api, plugin };
export default plugin;
```

```javascript
// In a class-based plugin that declares 'my-plugin' in its dependencies
const myPluginApi = this.getDependency('my-plugin');
myPluginApi.open({ title: 'Hello' });
```

If `api` is omitted, `getDependency()` returns the descriptor itself.

For class-based plugins, `getDependency()` returns what `getApi()` returns: the instance, unless the class overrides it (e.g. `xmleditor`).

## Complete Example

```javascript
// app/src/plugins/my-plugin/plugin.js

import { registerTemplate, createSingleFromTemplate } from '../../ui.js';

await registerTemplate('my-plugin', new URL('./my-plugin.html', import.meta.url));

let currentState;
let buttonEl;
let clicks = 0;

async function install(initialState) {
  currentState = initialState;

  buttonEl = createSingleFromTemplate('my-plugin');
  document.body.appendChild(buttonEl);

  buttonEl.addEventListener('click', handleClick);
}

async function start() {
  // All plugins are installed
}

async function shutdown() {
  buttonEl.removeEventListener('click', handleClick);
}

async function onStateUpdate(changedKeys, state) {
  currentState = state;
  if (changedKeys.includes('user')) {
    buttonEl.disabled = !state.user;
  }
}

function handleClick() {
  clicks++;
}

const api = {
  getClicks: () => clicks
};

const plugin = {
  name: 'my-plugin',
  deps: ['config'],
  api,
  install,
  start,
  shutdown,
  onStateUpdate
};

export { api, plugin };
export default plugin;
```

Registration is automatic: the build adds a plugin folder whose `plugin.js` exports `plugin` (`export const plugin = { name: 'my-plugin', ... }`) to the generated plugin list `app/src/generated/plugins.js`.

## Choosing Between Object-Based and Class-Based

Use the **class-based pattern** for new plugins. It provides:

- Automatic `this.state` tracking
- `this.dispatchStateChange()` to change the state
- `this.getDependency()` and `this.hasDependency()`, extension points via `static extensionPoints`
- Singleton access via `MyPlugin.getInstance()`
- Auto-discovered `on<Key>Change()` handlers

Use the **object-based pattern** when:

- Writing a very small plugin that only reacts to state and needs no other plugin
- Working at the PluginManager level and needing to understand how endpoints resolve

## Related Documentation

- [Frontend Plugin System](plugin-system-frontend.md) - Full architecture with class-based examples
- [Plugin Development Guide](../code-assistant/plugin-development.md) - Practical development guide
