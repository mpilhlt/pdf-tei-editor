# Deprecated frontend module exports removed (issue #1177)

Part of the removal of deprecated APIs before v1 (see also PRs #1172–#1174, #1176).

## Removed

- `file-data-utils.js`: `createHashLookupIndex`, `getFileDataByHash`, `findCollectionByHash`, `findFileByPdfHash`, `findCorrespondingPdf`. Replacements: `createIdLookupIndex`, `getFileDataById`, `findCollectionById`, `findFileBySourceId`, `findCorrespondingSource`. No callers were left in core or pte-plugins.
- `export const plugin = <Class>` in 20 class-based plugins (`xpath-navigation` and others; nine carried `@deprecated`). `scripts/build/generate-plugins.js` finds class plugins through `class X extends Plugin` and imports the default export, so the aliases were unused. Object-based plugins still export `plugin`, which is their descriptor.
- `addEdition()` in `tei-utils.js`, a no-op since `editionStmt` is no longer written.
- `createHtmlElements()` in `ui-system.js` and its re-export from `ui.js`. The last call built the collection headings of the PDF selectbox from an HTML string; the heading is now a `<small>` element whose `textContent` is the collection name, so the name is no longer parsed as HTML.

## Plugin API version

`addEdition()` was reachable by extensions through `getDependency('tei-utils')`. No version bump here: PR #1176 (issue #320) changes the same module and raises `PLUGIN_API_VERSION` to 1.19.0, which covers this removal too. `createHtmlElements()` was a named export of `ui.js`; extensions only get its default export (`getDependency('ui')`).
