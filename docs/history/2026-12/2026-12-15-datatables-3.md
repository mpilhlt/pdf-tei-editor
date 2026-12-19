# DataTables 3 and jQuery 4 for plugin pages

Follow-up to [2026-12-13-vendor-plugin-page-dependencies.md](2026-12-13-vendor-plugin-page-dependencies.md), replacing dependabot PRs #1208–#1210.

- `jquery` 3.7.1 → 4.1.0, `datatables.net` and `datatables.net-dt` 1.13.11 → 3.1.8.
- DataTables 3 no longer depends on jQuery and renamed its dist files (`js/dataTables.min.js`, `css/dataTables.dataTables.min.css`). `scripts/build/copy-vendor.js` copies them to the old served paths, so `VENDOR_URLS` and static pages keep their URLs.
- Loaded after jQuery, DataTables 3 still registers `$.fn.DataTable` and `$.fn.dataTable.ext`, so `$('#id').DataTable({...})` in `generate_datatable_page()`, its `custom_js` and the active-sessions page work unchanged.
- The generated markup changed: `.dt-container` (was `.dataTables_wrapper`), `.dt-search` without an ID (was `#<id>_filter`), `.dt-paging .dt-paging-button` (was `.dataTables_paginate .paginate_button`), `dt-orderable-*`/`dt-ordering-*` on header cells (was `sorting*`). The paging CSS in `plugin_tools.py` and `active_sessions/static/view.html` uses the new names; annotation-progress in pte-plugins selects both.
