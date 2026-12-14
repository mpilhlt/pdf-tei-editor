# Plugin pages without CDN dependencies (issue #1197)

Backend plugin pages loaded jQuery and DataTables from `code.jquery.com` and `cdn.datatables.net`. Without internet access (or behind a strict proxy or CSP) Annotation Progress threw `$ is not defined` and showed an unstyled table.

- npm dependencies `jquery` 3.7.1, `datatables.net` and `datatables.net-dt` 1.13.11, pinned to the versions the CDN URLs used (DataTables 1.13.7 → 1.13.11, last 1.x). jQuery 4 and DataTables 2/3 change APIs and CSS class names that plugin pages use (`.dataTables_wrapper`), so an upgrade is a separate change.
- The `vendor` build step (`scripts/build/copy-vendor.js`) copies them, with their licenses, to `app/dist/third-party/jquery/` and `app/dist/third-party/datatables/`. The dev server also serves `app/dist/`, so the paths work in both modes.
- `VENDOR_URLS` in `fastapi_app/lib/plugins/plugin_tools.py`, exported by `fastapi_app.plugin_api` (plugin API 1.23): version-independent URLs for plugins. `generate_datatable_page()` (annotation-progress, annotation-history, edit-history) and the active-sessions page use them.
- The Shoelace panels demo (`app/src/modules/panels/demo/index.html`, dev only) loads Shoelace from `/node_modules/`.
- `tests/unit/js/copy-vendor.test.js` checks that plugin pages reference vendored files and fails on CDN URLs in `app/src`, `app/public`, `fastapi_app` and `bin`.
- pte-plugins: iaa-analyzer ships `diff` 5.2.0 and Prism.js 1.30.0 (core + markup) in `static/third-party/`; `tests/test_packages.py` fails on CDN URLs in any plugin package (pte-plugins#14).

Checked with a local server and Playwright, all requests to other hosts aborted: active sessions, Annotation Progress (DataTables initialised) and the iaa-analyzer diff view (Diff and Prism loaded) work.
