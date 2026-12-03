# Statusbar message while "Locate in PDF" searches

Issue: [#1015](https://github.com/mpilhlt/pdf-tei-editor/issues/1015)

## Problem

The first lookup of a selected node in a document took a few seconds without any feedback: `PDFJSViewer._getPageModels()` extracts the text of every PDF page (`page.getTextContent()`) and builds the matcher page models before the first search. Later lookups use the cached models and are fast.

## Change

- `EditorSyncPlugin.searchNode()` starts a 300 ms timer. If the lookup is still running when it fires, the PDF viewer statusbar shows "Searching for the selection in the PDF, please wait..." (variant `default`, no timeout). When the lookup ends, the message is removed, or replaced by the no-match warning.
- Each lookup gets a sequence number; only the latest lookup updates the statusbar, so a slow earlier lookup finishing late does not remove the message of a newer one.
- The lookup itself moved to `#lookup()`, which returns `'found'`, `'not-found'` or `'no-text'`.
- `PdfViewerPlugin.showStatusMessage()` accepts `timeout: 0` for a message that stays until it is replaced or cleared.

## Tests

`tests/e2e/tests/pdfviewer-no-match-message.spec.js`: new test that holds back the page model extraction, checks the message, releases it, and checks that the message is removed after the match.
