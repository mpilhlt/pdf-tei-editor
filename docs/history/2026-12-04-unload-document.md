# Unload a document from the file selection (#1056)

Before this change, a document could only be closed (and its lock released) by loading another one.

## Change

- `app/src/templates/file-selection.html`: the **Source File** and **Target XML** selectboxes are `clearable`. Shoelace shows its clear (X) button before the caret while the select has a value.
- `app/src/plugins/file-selection.js`: `sl-clear` of the source selectbox calls `services.unload({ pdf: true })`, of the target selectbox `services.unload()`. The existing `sl-change` handlers ignore the change that clearing fires, because the dropdown was not opened by the user.
- `app/src/plugins/services.js`: new `unload({ pdf })`. It saves pending edits (`xmleditor.saveIfDirty()`), ends a merge view, sets `xml`, `diff`, `xpath` (and `pdf`) to `null`, and releases the lock of the document unless it was open read-only. It invalidates a load still in progress (`#xmlLoadCount`). When only the XML goes and the viewer showed the archived original PDF of the version (#924), it shows the document's PDF again. Logs `DOCUMENT_UNLOADED` for tests.

## Tests

- `tests/e2e/tests/file-selection-unload.spec.js`: clearing the target unloads the XML and releases its lock while the PDF stays; clearing the source unloads the PDF too.

## Screenshots

The 21 manual screenshots that show a selected Source File or Target XML were patched with a script instead of being retaken: it finds the selectboxes by their labels and carets (template matching, 1x and 2x, also under modal overlays), cuts the text before the caret and draws the clear icon (`x-circle-fill`, `#71717a`) 26 px left of the caret, where Shoelace places it. Selectboxes without a value are left as they are.
