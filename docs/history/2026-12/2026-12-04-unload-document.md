# Unload a document from the file selection (#1056)

Before this change, a document could only be closed (and its lock released) by loading another one.

## Change

- `app/src/templates/file-selection.html`: the **Source File** and **Target XML** selectboxes are `clearable`. Shoelace shows its clear (X) button before the caret while the select has a value.
- `app/src/plugins/file-selection.js`: `sl-clear` of the source selectbox calls `services.unload({ pdf: true })`, of the target selectbox `services.unload()`. The existing `sl-change` handlers ignore the change that clearing fires, because the dropdown was not opened by the user.
- `app/src/plugins/services.js`: new `unload({ pdf })`. It saves pending edits (`xmleditor.saveIfDirty()`), ends a merge view, sets `xml`, `diff`, `xpath` (and `pdf`) to `null`, and releases the lock of the document unless it was open read-only. It invalidates a load still in progress (`#xmlLoadCount`). When only the XML goes and the viewer showed the archived original PDF of the version (#924), it shows the document's PDF again. Logs `DOCUMENT_UNLOADED` for tests.

## Fix: PDF stayed in the viewer

Clearing **Source File** set `state.pdf` to `null`, but the PDF stayed in the viewer. `PDFJSViewer.close()` (`app/src/modules/pdfviewer.js`) awaited `pdfDoc.destroy()` before taking the document out of the viewer, and with PDF.js 6.5 that promise does not resolve: the state handler of the PDF viewer plugin ran into the plugin timeout (2 s) and the viewer kept the document. Before, every `pdf: null` was followed by loading another PDF, which hid the problem. `close()` now resets the viewer first and destroys the document without awaiting it.

## Fix: toolbars stayed enabled without a document

After unloading, the buttons of the PDF viewer and XML editor toolbars stayed enabled (the PDF page counter kept the old page), as did menu entries that act on the open document.

- `app/src/plugins/xmleditor.js`, `app/src/plugins/pdfviewer.js`: the toolbar is `inert` while `state.xml` / `state.pdf` is empty, which covers the buttons other plugins add (merge view, unit review, TEI wizard, etc.). `app/web/app.css` dims an inert `tool-bar`. The PDF page counter shows `0 / 0`.
- `app/src/plugins/backend-plugins.js`: entries of endpoints that list `pdf` or `xml` in their `state_params` are disabled while that document is not loaded.
- `app/src/plugins/document-rules.js`: "Refresh document rules" is disabled without an XML document.
- The main toolbar is unchanged: "Extract New" works without a document, "Extract Current" and the Document buttons were already disabled.

## Tests

- `tests/e2e/tests/file-selection-unload.spec.js`: clearing the target unloads the XML and releases its lock while the PDF stays; clearing the source unloads the PDF too, and the viewer no longer has a document (`pdfDoc`). A second test clears the source directly. Both check that the toolbars are inert and the document menu entries disabled.

## Screenshots

The 21 manual screenshots that show a selected Source File or Target XML were patched with a script instead of being retaken: it finds the selectboxes by their labels and carets (template matching, 1x and 2x, also under modal overlays), cuts the text before the caret and draws the clear icon (`x-circle-fill`, `#71717a`) 26 px left of the caret, where Shoelace places it. Selectboxes without a value are left as they are.
