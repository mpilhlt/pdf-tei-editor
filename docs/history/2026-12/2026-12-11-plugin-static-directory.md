# Plugin `html/` directory renamed to `static/` (issue #255)

Backend plugins serve their static files at `/api/plugins/{plugin_id}/static/` from the plugin's `static/` directory, and `load_plugin_html()` loads page templates from there. The plugin discovery already used `static/`; `load_plugin_html()` still fell back to a deprecated `html/` directory.

## Changes

- `fastapi_app/plugins/document_search/html/` moved to `static/`, the last core plugin with an `html/` directory. The pte-plugins plugins all use `static/`.
- `load_plugin_html()` reads only `static/` and raises `FileNotFoundError` otherwise; the `html/` fallback and its `DeprecationWarning` are removed.
- READMEs of `log_viewer` and `xslt_export` and `docs/code-assistant/backend-plugins.md` name `static/`; the `xslt_export` README examples use `/api/plugins/xslt_export/static/<file>.xslt`.
- Test: `tests/unit/fastapi/test_plugin_tools_load_html.py`.

`PLUGIN_API_VERSION` is unchanged: no maintained plugin uses `html/`, and a major bump would stop the pte-plugins plugins (`^1.x`) from loading.
