# Cross-Component Behaviours

A cross-component behaviour is a rule of the form "when *this* happens, and the application is in *that* state, do *something*", where the event, the state and the effect belong to different plugins. Example: when the user pages through the PDF, the "Locate in PDF" toggle is on and the node navigation steps through `<pb/>` elements, the `<pb/>` of the new page becomes the current node.

Such rules need no framework of their own. They are built from the three mechanisms of the plugin system (see [Inter-Plugin Communication](../code-assistant/plugin-communication.md)): application state propagation, extension points and `getDependency()` for plugins that many others already depend on (each use declared in `deps`, `lazyDeps` or `optionalDeps`, see [Plugin Isolation](plugin-isolation.md)). This page describes how to combine them so that the plugins involved stay decoupled and every rule can be found.

## Anatomy of a behaviour

Every behaviour has three parts, and each part has exactly one mechanism.

| Part | Question | Mechanism |
| --- | --- | --- |
| Trigger | What happened? | An extension point that the source plugin invokes (an event), or a change of a state key (`on<Key>Change`, `onStateUpdate`) |
| Conditions | Does the rule apply right now? | Read from `this.state` only: the top-level keys of `ApplicationState` (`app/src/state.js`) and `state.ext[<plugin name>]` |
| Effect | What changes? | `dispatchStateChange()` / `scheduleStateChange()`, or invoking an extension point that the target plugin handles |

### Triggers: events vs. state

Use an extension point for something that happens without leaving a value behind: the PDF page was scrolled (`pdfViewer.pageChanged`), a node is to be looked up in the PDF (`pdfSearch.searchNode`). Use a state key for a value that persists and that other plugins may want to read later: the current document (`xml`), the current node (`xpath`), whether the editor is read-only (`editorReadOnly`).

If a plugin has an event that a behaviour needs and no extension point for it yet, add one: invoke it from the plugin, document it in `app/src/extension-points.js` with its caller, handlers and signature. The source plugin does not learn which plugins react to it.

### Startup behaviours: a lifecycle phase is the trigger

A behaviour that runs once when the application starts uses a startup phase as its trigger (`authenticated` or `documentsLoaded`, see `app/src/extension-points.js` and [Plugin System](plugin-system-frontend.md#startup-lifecycle)). It implements the phase as a method of its plugin and reads its conditions from the state like any other behaviour. It must not detect the startup from a state change such as "the first change of `xml`": that trigger fires again on later loads.

### Conditions: publish what others depend on

A behaviour decides only on what is in the application state. It never asks another plugin for its settings via `getDependency()`, and never reads widgets via the `ui` object.

A setting that only one plugin needs stays private to that plugin. As soon as a behaviour in another plugin depends on it, the owning plugin publishes it under its own namespace in `state.ext`, whenever it changes:

```javascript
// in the owning plugin, e.g. when the user switches the setting
await this.dispatchStateChange({ ext: { [this.name]: { someSetting: true } } })
```

and documents the shape of its `ext` slice with a typedef. Readers access it as `this.state?.ext?.['plugin-name']?.someSetting`. See [State Management](state-management.md#plugin-specific-state).

### Effects: change state, or ask through an extension point

The behaviour changes the state that the target plugin already observes, or invokes an extension point that the target handles. It does not call the API of a non-core plugin. The target reacts to the change in the same way as to any other source, so it needs no code for the behaviour.

- From an extension point handler, a UI callback or a timer: `await this.dispatchStateChange({ ... })`. Extension point handlers do not run inside state propagation.
- From `onStateUpdate` or an `on<Key>Change` handler: `await this.scheduleStateChange({ ... })`. These handlers are observers; a direct dispatch from them throws.

## Where a behaviour lives

- In the plugin that owns the **feature** the behaviour is part of. The synchronisation of the PDF viewer and the XML editor is `EditorSyncPlugin` (`app/src/plugins/editor-sync/plugin.js`), so behaviours that connect the two live there.
- In a small plugin of its own if it belongs to no existing feature. It can then be removed without touching anything else.
- Never in one of the components it connects. `PdfViewerPlugin` does not know about the node navigation, and `XpathNavigationPlugin` does not know about the PDF.

## Avoiding feedback loops

An effect can trigger other behaviours, and through them its own trigger. Two rules prevent loops:

1. **React to the user, not to yourself.** Events that can be caused both by the user and by the application say so (`pdfViewer.pageChanged` passes `{userInitiated}`). A behaviour that causes the event it reacts to acts on user-initiated events only.
2. **Be idempotent.** Compare the effect with the current state and dispatch nothing if it already holds.

## Documenting a behaviour

Describe every behaviour in the JSDoc header of the plugin that implements it, as a row of a table with trigger, conditions and effect:

```javascript
/**
 * Cross-component behaviours (see docs/development/cross-component-behaviours.md):
 *
 * | Trigger | Conditions | Effect |
 * | --- | --- | --- |
 * | `pdfViewer.pageChanged`, user-initiated | toggle on, navigation xpath selects the `<pb/>` of the page | `xpath` state set to that `<pb/>` |
 */
```

and add it to the [list of behaviours](#behaviours) below.

## Example: paging the PDF selects the page in the XML editor

Trigger, conditions and effect of the example from the beginning of the page (issue #1007):

| Part | Implementation |
| --- | --- |
| Trigger | `pdfViewer.pageChanged`, invoked by `PdfViewerPlugin` after the page stopped changing, handled by `EditorSyncPlugin.onPdfPageChanged()` |
| Conditions | The event is user-initiated, the "Locate in PDF" toggle is on (owned by `EditorSyncPlugin` itself, so not published), the `xpath` state is a navigation xpath `(path)[n]` whose `path` selects the `<pb/>` of the page |
| Effect | `dispatchStateChange({ xpath: '(path)[m]' })` with the position `m` of that `<pb/>` |

```javascript
// app/src/plugins/editor-sync/plugin.js
async onPdfPageChanged(page, { userInitiated }) {
  if (!userInitiated || !this.isEnabled()) return        // loop guard, own condition
  const pb = await this.#findPageBreakForPage(this.#xmlEditor.getXmlTree(), page)
  if (!pb) return
  if (await this.selectPageBreak(pb)) return              // the behaviour
  this.#xmlEditor.scrollToNode(pb)                        // otherwise: only scroll
}

async selectPageBreak(pb) {
  const current = parseNavigationXpath(this.state?.xpath) // condition from the state
  if (!current) return false
  const index = this.#xmlEditor.getDomNodesByXpath(current.path).indexOf(pb) + 1
  if (index === 0) return false                           // the navigation does not step through <pb/>
  if (index !== current.index) {                          // idempotent
    await this.dispatchStateChange({ xpath: navigationXpath(current.path, index) })
  }
  return true
}
```

Nothing else is needed, because the other plugins react to the state change as usual:

1. `XpathNavigationPlugin.onStateUpdate()` sees the new `xpath`, updates the node counter and selects the node, which focus mode also focuses.
2. The changed selection reaches `EditorSyncPlugin`, which shows the page of the `<pb/>` in the PDF. That is the page already shown, and the navigation is not user-initiated, so the behaviour does not run again.

The opposite direction is the same mechanism without a state change: when the user steps through the `<pb/>` elements with ‹ › or the arrow keys, the selection changes, and `EditorSyncPlugin` shows the page of the selected `<pb/>`. The resulting `pdfViewer.pageChanged` is not user-initiated, so it does not change the current node again.

No plugin gains a dependency: `EditorSyncPlugin` already depends on `xmleditor` and `pdfviewer` (`deps`).

## Behaviours

| Trigger | Conditions | Effect | Plugin |
| --- | --- | --- | --- |
| XML editor selection changed | "Locate in PDF" on, selected node is not a `<pb/>` | Node looked up and highlighted in the PDF | `EditorSyncPlugin` |
| XML editor selection changed, e.g. stepping through a `<pb/>` navigation with ‹ › or the arrow keys | "Locate in PDF" on, selected node is a `<pb/>` | PDF shows the page of the `<pb/>` (by its `n` or position, verified by the text that follows it) | `EditorSyncPlugin` |
| `pdfViewer.pageChanged`, user-initiated | "Locate in PDF" on, `xpath` selects the `<pb/>` of the page | `xpath` set to that `<pb/>` | `EditorSyncPlugin` |
| `pdfViewer.pageChanged`, user-initiated | "Locate in PDF" on, otherwise | XML editor scrolled to the `<pb/>` of the page | `EditorSyncPlugin` |
| Startup phase `authenticated` | `state.pdf` or `state.xml` set (session or URL hash) | Documents loaded, with the node of `state.xpath` or the `xpath` URL hash parameter selected | `ServicesPlugin` |
| Startup phase `documentsLoaded` | `state.diff` set and different from `state.xml` | Merge view shown | `MergeViewPlugin` |
| Startup phase `start`, then `documentsLoaded` | No merge view at startup (`state.diff` unset or equal to `state.xml`) | Validation off during the load; then the document is validated, and validation stays off if that took longer than 3 seconds | `TeiValidationPlugin` |
| Startup phase `documentsLoaded` | No merge view at startup | Files synchronized in the background (`ep.sync.syncFiles`), file list refreshed if the sync changed files | `FiledataPlugin` |
