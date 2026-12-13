# Header metadata editor in read-only documents

Issue [#1164](https://github.com/mpilhlt/pdf-tei-editor/issues/1164): the toolbar button of the header metadata editor was disabled whenever the XML editor was read-only, so the metadata of a read-only document could not be looked at in the form.

## Change

- `tei-header-editor` enables the button whenever a document is loaded. Its tooltip reads "View header metadata" in read-only documents, "Edit header metadata" otherwise. Pure annotators still don't see it.
- Opened in a read-only document, the dialog is titled "Header metadata (read-only)", hides Save and labels Cancel "Close". Inputs get `readonly` instead of `disabled`, so values stay legible and can be selected and copied. Add/remove buttons and "Use PDF value" are not rendered; "Show source" still selects the element in the XML editor.
- In editable documents, fields that cannot be written in the form (structured markup, `read_only` fields) stay `disabled` as before.
- `#onSave()` keeps its read-only guard.

## Tests

E2E `tei-header-editor.spec.js`: "read-only document: the dialog opens for reading, without Save".

## Documentation

`docs/user-manual/editing-workflow.md` (header metadata section) and `docs/code-assistant/document-metadata.md`. The screenshot `header-editor.png` shows the editable form and is unchanged.
