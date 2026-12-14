# Upload split button and "Document from images" dialog after the concept

Christian (2026-12-10): the caret of the upload split button looked like a separate button, unlike the task menus of the Tools group, and the "Document from images" dialog (core PR #1150) looked unstyled and did not follow the visual concept of the archival upload (pte-plugins PR #115, `docs/history/2026-12-09-archival-image-upload.md`: concept A, one page like the paper form, with the photographs table and the last step "Check & create" of concept C).

## Cause

The stylesheet of the dialog was loaded. The dialog and its components were built as a single column: `<pte-photographs>` and `<pte-metadata-form>` came from standalone plugin pages and styled their native controls only minimally (native file button, `<fieldset>`/`<legend>`, underlined links for the sections), and the dialog had no sidebar and no check step.

## Changes

- Split button: no border between the upload button and the caret, narrow caret half (`extraction.css`); behaviour unchanged.
- Dialog layout after concept A: sidebar with the photographs, the sections of the form and "Check & create", each with its status ("3 ✓", "2 missing", "optional", "—" for parts that do not apply), which scrolls to the part and follows the scrolling; cards for the photographs and the sections; labels above the inputs and help texts below, two columns.
- Photographs as a table after concept C: grip, number, thumbnail, file, pixel and file size, page label, move/rotate/remove; label schemes as a button group; skipped ZIP entries as a warning box.
- "Check and create" step after concept C: the pages of the PDF with their labels, a summary with the warnings of the fields' checks, the collection (and document ID if the variant has no ID field) and what happens next. Missing ID, collection or images disable Create; the second click that overrode warnings is gone.
- The components style their native controls with the Shoelace theme properties (`--sl-input-*` etc.), so they match the editor's controls; `<pte-metadata-form>` lost the `toc` attribute and gained `sections` and `showSection(id)`.

Not taken from the concepts: description pages in the PDF (dropped on 2026-12-09, the PDF is a facsimile), author chips, the "file names" label scheme, transcription and model choice in the check step (they stay in the extraction dialog that opens next).
