# Hide the XML editor without a document

CodeMirror always keeps at least one line, so the empty XML editor showed line number 1 and the highlighted active line when no document was loaded (at startup, or after clearing Target XML).

`XMLEditor` now adds the class `cm-no-document` to the editor element through the `EditorView.editorAttributes` facet (CodeMirror owns the `class` attribute, so a direct `classList` change would be lost on the next update). A base theme hides `.cm-scroller` (gutters and content) while the class is set. It is set in the constructor and by `clear()`, and removed by `loadXml()`. `hasDocument()` reports the state. Hidden content cannot be focused, so no cursor can be placed in the empty editor.

Tests: `tests/unit/js/xmleditor-no-document.test.js`, assertions in `tests/e2e/tests/file-selection-unload.spec.js`.
