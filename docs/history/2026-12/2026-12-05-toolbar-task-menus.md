# Toolbar task menus and Admin menu

The Tools group of the toolbar had two split buttons: a wrench menu filled by frontend plugins (administration tools first, then mostly AI-centered entries) and a plug menu with the endpoints of backend plugins (admin tools again, then reports, GROBID, sync). The split followed the plugin kind, not the task, and the admin tools were spread over both menus.

Concepts A–F with mockups were discussed in the project thread (2026-12-05); Christian chose D (own Admin group) and E (task menus), and asked to keep the entries of the GROBID plugin together.

## Result

- The Tools group holds three task menus: **AI tools** (`stars`; sections Model, Annotation, OCR), **Tools** (`tools`; Document rules, PDF text layer, GROBID, Schema, Sync) and **Reports** (`graph-up-arrow`; This document, Collections). Each button has a Shoelace tooltip, disabled while its menu is open.
- A separate **Admin** button group (`shield-lock`; sections Users & access, System, Data) holds all admin tools of core and plugins. It is hidden when the user sees none of its entries.
- `tools.addMenuItems(items, section, {menu, label, order})`: the section key decides the menu (`SECTIONS` in `app/src/plugins/tools.js`, aliases `administration`/`admin` → `admin-system`, `converter` → `schema`); unknown keys open a section at the end of the Tools menu. `removeMenuItems()` and `getMenu(id)` are new; `addButton()`/`removeButton()` are gone.
- `backend-plugins` no longer has its own dropdown: it adds each endpoint to the section named by the endpoint's `category` (falling back to the plugin's), with `order: 100`, so that backend entries follow frontend entries in a section whatever the plugin start order.
- A menu without visible entries is taken out of its button group (not hidden), so that the group's first/last button corners stay right. Its items are then not in the document; E2E tests that check a hidden admin entry accept a missing element.
- Core admin endpoints got `admin-access` (Active Sessions), `admin-system` (Show Logs) and `admin-data` (Backup & Restore). The OCR entries lost "(LLM)", "Write text corrections to PDF" moved to Tools > PDF text layer, and messages now point to "AI tools > Model" instead of "Tools > Inference".
- pte-plugins: admin-only endpoints got `admin-*` categories, report/sync/GROBID labels sentence case without "Show"/"Compute", "Sync Now" became "Sync with WebDAV server", icons for the sync and inference-endpoints entries.
