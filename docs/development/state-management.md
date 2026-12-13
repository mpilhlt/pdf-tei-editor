# State Management Architecture

This document provides a comprehensive technical overview of the state management system in the PDF-TEI Editor. For practical state usage in plugins, see the [Plugin Development Guide](../code-assistant/plugin-development.md) in the code-assistant documentation.

## Overview

The PDF-TEI Editor uses an **immutable state management** architecture with functional programming principles. This approach provides:

- **Immutable updates** - Each state change creates a new state object
- **State history** - Automatic tracking of previous states for debugging and comparison
- **Change detection** - Efficient tracking of which properties changed
- **Reactive updates** - Plugins automatically notified of relevant changes
- **Memory safety** - WeakMap-based history prevents memory leaks

## Core Concepts

### Immutability

Every state update creates a completely new state object. The previous state is never modified:

```javascript
// WRONG - Mutating state directly
state.user = newUser;

// CORRECT - Creating new state (in a Plugin class)
await this.dispatchStateChange({ user: newUser });
```

**Benefits:**

- **Predictability** - State changes are explicit and trackable
- **Debugging** - Complete history of states available
- **Time travel** - Can inspect previous states
- **No side effects** - Functions can safely receive state without mutation concerns

### State History

Each state maintains a link to its previous state using a WeakMap. This provides:

- **Automatic tracking** - No manual history management needed
- **Memory safety** - Garbage collection works normally
- **Change detection** - Easy comparison with previous values
- **Debugging support** - Can trace state evolution

```javascript
// Access previous state (in a Plugin class)
const previousState = this.context.getPreviousState(this.state);

// Check if property changed
if (this.hasStateChanged('user')) {
  // User changed
}
```

The `previousState` property of `ApplicationState` is not set by the StateManager (it stays `null`); use `getPreviousState()`.

### Change Detection

The StateManager tracks which properties changed in each update:

```javascript
// Update triggers change detection
const { newState, changedKeys } = stateManager.applyStateChanges(
  currentState,
  { user: newUser, pdf: 'doc.pdf' }
);

// changedKeys = ['user', 'pdf']
```

Plugins receive the changed keys for efficient reactive updates:

```javascript
/**
 * @param {(keyof ApplicationState)[]} changedKeys
 * @param {ApplicationState} state
 */
async onStateUpdate(changedKeys) {
  if (changedKeys.includes('user')) {
    this.updateUserUI();
  }
  if (changedKeys.includes('pdf')) {
    this.loadPDF();
  }
}
```

## Architecture Components

### StateManager

The `StateManager` class ([app/src/modules/state-manager.js](../../app/src/modules/state-manager.js)) handles pure state operations without plugin dependencies.

#### Key Methods

**`applyStateChanges(currentState, changes)`**

Creates a new state with changes applied. Returns `{newState, changedKeys}`.

```javascript
const { newState, changedKeys } = stateManager.applyStateChanges(
  currentState,
  { pdf: 'document.pdf', xml: 'document.xml' }
);
// newState is a new object
// changedKeys = ['pdf', 'xml']
```

**`applyExtensionChanges(currentState, extChanges)`**

Updates plugin-specific state in `state.ext`:

```javascript
const { newState, changedKeys } = stateManager.applyExtensionChanges(
  currentState,
  { 'my-plugin': { customData: 'value' } }
);
// newState.ext['my-plugin'] = { customData: 'value' }
// changedKeys = ['ext']
```

**`hasStateChanged(state, ...propertyNames)`**

Checks if specific properties changed from previous state:

```javascript
if (stateManager.hasStateChanged(state, 'user', 'collection')) {
  // User or collection changed
}
```

**`getChangedStateKeys(state)`**

Returns all properties that changed:

```javascript
const changedKeys = stateManager.getChangedStateKeys(state);
// ['user', 'pdf']
```

**`getPreviousState(state)`**

Retrieves the previous state:

```javascript
const previousState = stateManager.getPreviousState(state);
const previousUser = previousState?.user;
```

**`getPreviousStateValue(state, propertyName)`**

Gets the previous value of a property:

```javascript
const previousPdf = stateManager.getPreviousStateValue(state, 'pdf');
```

### Application Orchestrator

The `Application` class ([app/src/modules/application.js](../../app/src/modules/application.js)) coordinates state updates with plugin notifications. `updateState(changes)`:

1. Waits if another notification cycle is running (`Application.stateUpdateWaitTimeout`)
2. Applies the changes with `StateManager.applyStateChanges()`; without changes, it returns the current state without notifying any plugin
3. Invokes `updateInternalState` (silent sync of Plugin instances) and `onStateUpdate(changedKeys, newState)`
4. Invokes the per-key handlers for each changed key: `state.<key>(newValue, prevValue, state)` of object plugins and `onStateUpdate.<key>(newValue, prevValue)`, i.e. the `on<Key>Change` methods of Plugin classes
5. Stores the new state, then flushes the changes queued with `scheduleStateChange()`

Plugin classes call it through `this.dispatchStateChange(changes)`.

### State Definition

The ApplicationState type is defined in [app/src/state.js](../../app/src/state.js):

```javascript
/**
 * @typedef {object} ApplicationState
 * @property {string|null} sessionId - Session ID for this browser tab
 * @property {string|null} pdf - Document identifier for PDF file
 * @property {string|null} xml - Document identifier for XML file
 * @property {string|null} diff - XML file for diff comparison
 * @property {string|null} xpath - Current node of the navigation
 * @property {string|null} variant - Variant filter for file display
 * @property {boolean} editorReadOnly - Whether XML editor is read-only
 * @property {boolean} offline - Whether backend disconnected
 * @property {UserData|null} user - Currently logged-in user
 * @property {string|null} collection - Current collection ID
 * @property {DocumentItem[]|null} fileData - File list from server
 * @property {CollectionInfo[]|null} collections - Accessible collections
 * @property {boolean} hasInternet - Whether backend has internet
 * @property {Record<string, any>} ext - Plugin-specific state extensions
 * ...
 */
```

See `state.js` for the complete list.

## State Update Flow

### Complete Update Lifecycle

```text
1. User Action (button click, etc.)
         ↓
2. Event Handler calls dispatchStateChange()
         ↓
3. Application.updateState(changes)
         ↓
4. StateManager.applyStateChanges(currentState, changes)
   - Creates new state object
   - Tracks changed keys
   - Links to previous state via WeakMap
         ↓
5. PluginManager.invoke('updateInternalState', newState)
   - Plugin class instances update internal state
   - Silent update, no reactions
         ↓
6. PluginManager.invoke('onStateUpdate', [changedKeys, newState])
   and the per-key handlers on<Key>Change(newValue, prevValue)
   - Plugins update UI reactively
         ↓
7. Application updates its current state reference,
   then flushes changes queued with scheduleStateChange()
```

### Update Patterns

**Plugin Class State Updates:**

```javascript
class MyPlugin extends Plugin {
  async handleButtonClick() {
    // Dispatch state change
    await this.dispatchStateChange({
      pdf: 'new-document.pdf',
      xml: 'new-document.xml'
    });
  }

  /**
   * @param {(keyof ApplicationState)[]} changedKeys
   * @param {ApplicationState} state
   */
  async onStateUpdate(changedKeys) {
    // React to changes
    if (changedKeys.includes('pdf')) {
      await this.loadPDF();
    }
  }
}
```

## Critical Rules

### 1. Endpoints Are Observers, Not Mutators

State handlers (`onStateUpdate`, `on<Key>Change`) are **observers**. They react to state but never dispatch changes themselves:

```javascript
// WRONG - Updating state inside observer
async onStateUpdate(changedKeys) {
  await this.dispatchStateChange({ ... });  // Creates infinite loop!
}

// CORRECT - Only react to state
async onStateUpdate(changedKeys) {
  if (changedKeys.includes('user')) {
    this.updateUI();  // Side effect, not state mutation
  }
}
```

**Why?** State propagation is locked during a notification cycle: a dispatch from a handler waits for the cycle it is part of to end, so it hangs until `Application.stateUpdateWaitTimeout` and then throws. If async work started in a handler produces a result that must go into the state, use `await this.scheduleStateChange({ ... })`, which is applied after the current cycle.

### 2. State Updates Only in Event Handlers

State changes should only occur in response to:

- **User events** (clicks, form submissions, keyboard input)
- **Async operations** (API responses, timers, promises resolving)
- **External events** (SSE messages, WebSocket events)

```javascript
// CORRECT - State update in event handler
button.addEventListener('click', async () => {
  await this.dispatchStateChange({ pdf: 'doc.pdf' });
});

// CORRECT - State update after API call
const response = await api.saveFile(data);
await this.dispatchStateChange({ xml: response.id });

// WRONG - State update in observer
async onStateUpdate(changedKeys) {
  await this.dispatchStateChange({ ... });  // NEVER do this
}
```

### 3. Never Mutate State Directly

Always use `dispatchStateChange()`:

```javascript
// WRONG
this.state.user = newUser;
this.state.pdf = 'doc.pdf';

// CORRECT
await this.dispatchStateChange({
  user: newUser,
  pdf: 'doc.pdf'
});
```

### 4. Use Current State, Not Stale References

**Plugin Classes** - State automatically managed:

```javascript
class MyPlugin extends Plugin {
  async someAction() {
    // Always current - automatically updated
    const currentUser = this.state.user;
  }
}
```

## Plugin-Specific State

Plugins store custom state in `state.ext` to avoid naming conflicts:

### Using Extensions in Plugin Classes

```javascript
class MyPlugin extends Plugin {
  async savePreferences(preferences) {
    await this.dispatchStateChange({
      ext: {
        [this.name]: { preferences }
      }
    });
  }

  get preferences() {
    return this.state?.ext?.[this.name]?.preferences || {};
  }

  async onStateUpdate(changedKeys) {
    // ext changed
    if (changedKeys.includes('ext')) {
      const prefs = this.preferences;
      this.applyPreferences(prefs);
    }
  }
}
```

### Merging Extension State

When updating extensions, merge with existing ext:

```javascript
// WRONG - Replaces all extensions
await this.dispatchStateChange({
  ext: { 'my-plugin': { data: 'value' } }
});

// CORRECT - Merge with existing
await this.dispatchStateChange({
  ext: {
    ...this.state.ext,
    'my-plugin': { data: 'value' }
  }
});
```

Or use the plugin context's helper, which merges into the existing `ext` and dispatches it through `updateState()`, so plugins see `ext` among the changed keys:

```javascript
await this.context.updateStateExt({ 'my-plugin': { data: 'value' } });
```

## State Persistence

### Session Storage

The StateManager writes the application state to the `sessionStorage` key `pdf-tei-editor.state` on every change, so that a reload of the tab restores it:

```javascript
// app.js: persist the keys of the `state.persistedVars` config, and the session ID
stateManager.preserveState(true, [...persistedStateVars, 'sessionId'])

// On reload, app.js composes the initial state from the saved state
let sessionState = stateManager.getStateFromSessionStorage();
```

The config key `state.persistedVars` lists the persisted state keys (`["*"]`, the default, persists all keys with a value). On load, the saved state replaces the server's initial state, the server's `hasInternet` overrides the saved one, and URL hash parameters allowed by `state.allowSetFromUrl` override both.

**Limitations:**

- Only JSON-serializable data persists
- sessionStorage limited to ~5-10MB
- Cleared when the tab closes; each tab has its own copy

For per-document values outside the application state (PDF page and zoom), plugins use the `SessionStorage` class, see [UI Storage](../code-assistant/ui-storage.md#session-storage).

## Memory Management

### History Tracking

State history uses WeakMap for automatic garbage collection:

```javascript
// WeakMap stores history
const stateHistory = new WeakMap();

// Link to previous state
stateHistory.set(newState, currentState);

// When no references to old states exist, they're garbage collected
```

**Benefits:**

- No memory leaks from history chain
- Previous states collected when no longer referenced
- No manual cleanup needed

### State Lifecycle

```text
State Created
    ↓
Referenced by currentState in Application
Referenced by this.state in Plugin instances
    ↓
New State Created
    ↓
Old state reference removed from currentState
Old state still in WeakMap (previousState chain)
    ↓
Old state no longer referenced by plugins
    ↓
Garbage collector removes old state
WeakMap entry automatically cleared
```

## Change Detection Patterns

### Basic Change Detection

```javascript
/**
 * @param {(keyof ApplicationState)[]} changedKeys
 */
async onStateUpdate(changedKeys) {
  if (changedKeys.includes('user')) {
    this.handleUserChange();
  }
}
```

### Multiple Properties

```javascript
/**
 * @param {(keyof ApplicationState)[]} changedKeys
 * @param {ApplicationState} state
 */
async onStateUpdate(changedKeys, state) {
  const userChanged = changedKeys.includes('user');
  const collectionChanged = changedKeys.includes('collection');

  if (userChanged || collectionChanged) {
    console.log(`User ${state.user} has switched to collection ${state.collection}`)
    await this.reloadFileList();
  }
}
```

### Nested Property Changes

```javascript
// Check if ext.my-plugin changed
async onStateUpdate(changedKeys) {
  if (changedKeys.includes('ext')) {
    const previousExt = this.context.getPreviousState(this.state)?.ext?.[this.name];
    const currentExt = this.state.ext?.[this.name];

    if (previousExt !== currentExt) {
      this.handleExtensionChange(currentExt);
    }
  }
}
```

### Using hasStateChanged Helper

```javascript
// In Plugin classes
if (this.hasStateChanged('user', 'collection')) {
  // Either user or collection changed
}

// With an explicit state object
if (this.context.hasStateChanged(state, 'user', 'collection')) {
  // Either user or collection changed
}
```

## Debugging State

### Accessing State History

```javascript
// Current state
console.log('Current:', this.state);

// Previous state
const previous = this.context.getPreviousState(this.state);
console.log('Previous:', previous);

// Compare values
console.log('User changed:', this.state.user !== previous?.user);
```

### Logging State Changes

```javascript
/**
 * @param {(keyof ApplicationState)[]} changedKeys
 */
async onStateUpdate(changedKeys) {
  console.log('State changed:', changedKeys);
  console.log('New values:', changedKeys.map(key => ({
    key,
    value: this.state[key]
  })));
}
```

### Tracking State Evolution

```javascript
// Walk back through state history
let currentState = this.state;
let depth = 0;

while (currentState && depth < 5) {
  console.log(`State ${depth}:`, currentState);
  currentState = this.context.getPreviousState(currentState);
  depth++;
}
```

## Performance Considerations

### Conditional Updates

Only react to relevant changes:

```javascript
// BAD - Updates on every state change
async onStateUpdate(changedKeys) {
  this.updateUI();  // Called even when irrelevant properties change
}

// GOOD - Selective updates
/**
 * @param {(keyof ApplicationState)[]} changedKeys
 */
async onStateUpdate(changedKeys) {
  if (changedKeys.includes('pdf')) {
    this.updatePDFViewer();
  }
  if (changedKeys.includes('xml')) {
    this.updateXMLEditor();
  }
}
```

### Batching Updates

Batch multiple changes into single update:

```javascript
// BAD - Multiple updates
await this.dispatchStateChange({ pdf: 'doc.pdf' });
await this.dispatchStateChange({ xml: 'doc.xml' });
await this.dispatchStateChange({ collection: 'col1' });

// GOOD - Single batched update
await this.dispatchStateChange({
  pdf: 'doc.pdf',
  xml: 'doc.xml',
  collection: 'col1'
});
```

### Avoiding Unnecessary Work

Use change detection to skip work:

```javascript
/**
 * @param {(keyof ApplicationState)[]} changedKeys
 */
async onStateUpdate(changedKeys) {
  // Don't reload if user didn't change
  if (!changedKeys.includes('user')) {
    return;
  }

  // Expensive operation only when needed
  await this.reloadUserData();
}
```

## Testing State Management

### Unit Testing State Changes

```javascript
// tests/unit/js/state-manager.test.js
import StateManager from '../../../app/src/modules/state-manager.js';

test('state update creates new object', () => {
  const manager = new StateManager();
  const state1 = { user: 'alice', pdf: null };

  const { newState } = manager.applyStateChanges(state1, { pdf: 'doc.pdf' });

  assert(newState !== state1);  // New object
  assert(newState.user === 'alice');  // Preserved
  assert(newState.pdf === 'doc.pdf');  // Updated
});
```

### Testing Plugin State Handling

```javascript
test('plugin reacts to state changes', async () => {
  const plugin = new MyPlugin(context);
  await plugin.install(initialState);

  const updateCalled = { count: 0 };
  plugin.updateUI = () => { updateCalled.count++; };

  await plugin.onStateUpdate(['user'], { ...initialState, user: 'bob' });

  assert(updateCalled.count === 1);
});
```

## Best Practices

### State Management

1. **Always use immutable updates** via `dispatchStateChange()`
2. **Never dispatch state changes in observers** like `onStateUpdate` or `on<Key>Change`; use `scheduleStateChange()` for results of async work
3. **Batch related changes** into single update for performance
4. **Use ext for plugin state** to avoid naming conflicts
5. **Check changedKeys** before doing expensive work

### Plugin Development

1. **Plugin classes** - Use for all plugins, automatic state management
2. **Current state access** - Use `this.state`
3. **Change detection** - Use `changedKeys.includes()` for reactive updates
4. **Event handlers** - Only place to trigger state updates
5. **State comparison** - Use `hasStateChanged()` or `getPreviousState()` for comparing values

### Debugging

1. **Log changed keys** to understand update patterns
2. **Inspect the previous state** (`getPreviousState()`) to compare values
3. **Check state history** to trace evolution
4. **Verify immutability** - states should never mutate
5. **Monitor update frequency** to identify performance issues

## Related Documentation

- [Plugin System Architecture](plugin-system.md) - Plugin architecture and endpoints
- [Architecture Overview](architecture.md) - Complete system architecture
- [Plugin Development Guide](../code-assistant/plugin-development.md) - Practical state usage
- [Coding Standards](../code-assistant/coding-standards.md) - Code quality requirements
