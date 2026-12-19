# Project config overrides in the frontend

Bug: `variant-filter.include` set as a project config override did not filter the Model Variant selectbox, while the same global value did.

Cause: the config plugin loaded the global configuration at startup (`start.js` → `config.load()` without a project). Its `onProjectChange` handler reloaded the configuration with the project's overrides only when `state.project` changed. Since all state is persisted (`state.persistedVars: ["*"]`), the project is restored from the session on reload and does not change when the restored document is loaded, so the overrides were never applied. On an actual project change the reload ran in the per-key dispatch, after the deferred variant selectbox population had read the old values.

Fix (`app/src/plugins/config.js`):

- `load()` applies the overrides of `state.project`.
- The project-change reload moved to `onStateUpdate`, which runs before the per-key handlers, and starts the fetch synchronously; `get()` waits for a running load, so plugins reading values on the same state change get the new project's values. Only the result of the latest load is kept.
- The Model Variant selectbox and the file drawer's variant select repopulate on a `project` change.

Test: `tests/unit/js/config-project-overrides.test.js`.
