# Replace native dialogs (issue #312)

The browser's blocking `alert()`, `confirm()` and `prompt()` are replaced.

- Core frontend plugins (`document-actions`, `file-selection-drawer`, `pdfviewer`, `xmleditor`, `move-files`, `rbac-manager`, `xpath-navigation`) use the `dialog` plugin's `confirm()`/`prompt()`. `pdfviewer`, `xmleditor`, `rbac-manager` and `xpath-navigation` now depend on `dialog`. Its message keeps line breaks (`white-space: pre-line`).
- `prompt()` of the `dialog` plugin returns null for an empty input, so emptying a label or ID cancels the edit instead of saving an empty value.
- A forced logout (`forceLogout` SSE event) shows its message in the login dialog instead of an `alert()`.
- Backend plugin pages get `window.pteDialog` (`alert`, `confirm`, `prompt`, native `<dialog>`) from the sandbox client script, shown in the plugin page rather than in the application window, which may be behind it. `wrap_html_with_sandbox_client()` is exported by `fastapi_app.plugin_api`. Plugin API 1.20.0.
- The `active-sessions` page uses `pteDialog`; the pte-plugins pages are migrated in a separate PR that requires plugin API 1.20.
