# Text corrections dialog closes before writing

The dialog of "Write text corrections to PDF" used to stay open, with the Write button in loading state, until the backend had written the corrections and updated the document. A whole-document write can take a minute, so the modal dialog blocked the window for that time.

## Change

- `#showDialog()` in `app/src/plugins/text-corrections.js` now only asks: it resolves with `{ skipUnwritable }` when the user clicks Write and closes the dialog, or with `null` when the user closes it.
- `run()` and `writePages()` then call `#write()` themselves. The write runs as before as an `ocr.text-corrections` job, so the job's progress widget shows its progress and its Cancel button stops it. The progress widget changes of PR #984 (Run in background, minimized rings) and the progress phases of PR #983 apply without further changes.
- `#busy` stays set until the write and the loading of the result are finished, so choosing the action again meanwhile shows the busy message.
- The E2E test checks that the dialog is closed while the delayed write request is still running.
- User manual (`extraction-workflow.md`) describes the background write.
