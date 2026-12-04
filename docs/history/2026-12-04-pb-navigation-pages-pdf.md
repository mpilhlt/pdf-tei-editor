# PDF follows a `<pb/>` navigation (follow-up to #1007, PR #1070)

## Problem

Stepping through `//tei:text//tei:pb` with ‹ › or the arrow keys (e.g. in a `grobid.training.segmentation` document, focus mode on, "Locate in PDF" on) did not page the PDF.

Two causes:

1. `getPdfLookupNode()` returned null: after a navigation step, the cursor is in the element containing the `<pb/>` (e.g. `<body>`), and the #900 rule drops lookups from such containers.
2. `EditorSyncPlugin.#lookup()` searched the text of the node; a `<pb/>` has none, so only `pdfSearch.fallback` handlers could find a page.

## Fix

- `getPdfLookupNode()` returns a selected `<pb/>` even if the cursor is in its container.
- `#lookup()` resolves a `<pb/>` by `#goToPageOfPageBreak()`: candidate pages from its `n` / position (with learned offsets), the first one on which the text following the `<pb/>` is found; else the `pdfSearch.fallback` handlers; else the most likely candidate. The highlight is cleared.
- No loop: `goToPage()` is a programmatic navigation, so `pdfViewer.pageChanged` does not set the current node again.
- Developer page table and `editor-sync.js` header updated; unit test for `getPdfLookupNode`, E2E test that stepping through `<pb/>` pages the PDF.
