# Deprecated contribution fields removed (issue #1162)

Follow-up of #1113 (frontend plugin isolation). The contribution shapes from before `section`/`order` were still read and logged a warning through `warnDeprecatedField()`.

## Checked before removal

- All core contributions (`app/src/plugins/*`, `fastapi_app/plugins/*/extensions`) use `section` and `order`.
- pte-plugins: only `revision-feed` returned a user menu item without `section`; it gets `section: 'user', order: 30` in pte-plugins (separate PR). No pte-plugins extension uses `position`, `after`, `prepend` or `row`.

## Changes

- Panels (`app/src/modules/panels/base-panel.js`): `normalizeLegacyContribution()` removed; `resolveContributions(contributions)` sorts by `section` (default `center`), `order`, name. `position` and `priority` as order are not read.
- Toolbar user menu (`app/src/plugins/toolbar/plugin.js`): `after` is not read; items without a section are placed last, behind a divider, sorted by `order` and name.
- PDF viewer statusbar: `position` is not read; `section` defaults to `left`.
- XML editor context menu: `row` and `prepend` are not read; `section` defaults to `bottom`.
- `warnDeprecatedField()` removed from `app/src/modules/contributions.js`.
- JSDoc `@returns` of the access-tokens, bookmarks, unit-comments and unit-review contributions describe `section`/`order`.
- `PLUGIN_API_VERSION` 1.18.0, noted in `docs/code-assistant/backend-plugins.md` (Plugin API). Not a major bump: no maintained plugin depends on the removed fields, and a major bump would stop all `^1.x` plugins from loading.
- Docs: `extension-points.js`, `app/src/modules/panels/README.md`, `docs/code-assistant/plugin-communication.md`.

## Not done

- Nightly isolation workflow: first run in the night to 2026-12-12, checked separately.
- Lightning CSS in the `css` build step and a stylelint rule for cascade layers: left open in #1162 for a decision.
