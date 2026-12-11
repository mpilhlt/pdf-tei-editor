# Legacy `state.update` endpoint removed (issue #128)

All frontend plugins had been migrated to `onStateUpdate(changedKeys, state)` and the per-key handlers (`state.<key>` of object plugins, `on<Key>Change` of Plugin classes); no core plugin and no pte-plugins extension implemented `state.update` any more. The application still invoked it.

## Changes

- `ep.state.update` removed from `app/src/extension-points.js`.
- `Application.updateState()` no longer invokes `state.update`. Without changes it returns the current state without notifying any plugin (before, it notified only the `state.update` handlers).
- `Application.updateStateExt()` merges the extension changes into `ext` and dispatches them through `updateState()`. Before, it notified only `state.update` handlers, so no plugin saw changes made through it; now `onStateUpdate` receives `ext` among the changed keys and the per-key handlers run.
- Tests: `tests/unit/js/application.test.js` uses `onStateUpdate`; `tests/unit/js/plugin-manager.test.js` uses a neutral nested path (`custom.action`) for the generic endpoint resolution tests.
- Docs: `docs/development/state-management.md`, `plugin-system-frontend.md`, `plugin-system-object-based.md`, `docs/code-assistant/README.md`.
