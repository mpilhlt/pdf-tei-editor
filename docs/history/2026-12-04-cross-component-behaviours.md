# Cross-component behaviours (#1064, #1007)

## Task

Issue #1007: when the user pages through the PDF with "Locate in PDF" on and the node navigation steps through `//tei:text//tei:pb`, the `<pb/>` of the new page should become the current node, so that focus mode and the PDF highlight follow. The issue also asked for a systematic way to define such behaviours without coupling the plugins involved; #1064 proposed a pattern built only from existing machinery.

## Decisions

- No new framework. A behaviour is trigger (extension point or state key) + conditions (read only from `this.state`, settings other plugins need are published under `state.ext[<plugin>]`) + effect (state change or extension point). It lives in the plugin that owns the feature.
- "Focus mode is on" was dropped as a condition (Christian, 2026-12-04): the deciding fact is that the navigation steps through `<pb/>`; focus mode only changes the display. Nothing had to be published to state for #1007.
- Loop guard: the behaviour reacts only to user-initiated `pdfViewer.pageChanged`; the lookup that follows the selection change navigates programmatically. Dispatching is skipped if the `<pb/>` already is the current node.

## Implementation

- `EditorSyncPlugin.onPdfPageChanged()` calls the new `selectPageBreak(pb)` before falling back to scrolling. `selectPageBreak()` evaluates the path of the `xpath` state and dispatches `(path)[m]` if it selects the `<pb/>`.
- Developer page `docs/development/cross-component-behaviours.md`, linked from the developer index, `plugin-communication.md`, `CLAUDE.md` and `app/CLAUDE.md`.
- E2E test in `tests/e2e/tests/editor-sync-pagebreaks.spec.js`.
