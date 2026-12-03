# Read-only diagnostics, sync select-all and export (#1016)

## Request

- A version whose text corrections were written into a new PDF stays attached to the old PDF and is frozen (read-only). Its differences from that PDF should be listed read-only: no fix buttons, no global actions except an export.
- Export the checked diagnostics as a JSON file.
- A "Select all" for the "Differences from the PDF" section.

## Decisions (Christian, 2026-12-03)

Concepts: `/mnt/project-files/superseded-diagnostics-export/concepts.png`.

- Export is a debugging aid: a small download icon in the drawer header (concept 1B), not a footer button.
- Read-only state: a "Read-only" pill in the drawer header, entries muted (concept 2B), no extra notice.
- The section checkbox checks all sync diagnostics and unchecks all other diagnostics, and Apply reverts them: it is the way to revert all changes at once, without applying other fixes by accident. The footer's "Select all" still leaves them out.

## Implementation

`app/src/plugins/diagnostics-drawer.js`, `app/src/templates/diagnostics-drawer.html`, `app/web/app.css`:

- Read-only mode follows `state.editorReadOnly`, so it covers every read-only document (frozen versions, documents locked by someone else, missing permissions). Hidden there: "Apply fix" / "Revert to PDF text", the section's "Write to PDF", and the footer's Apply, Dismiss and Delete. Actions contributed by the sources (`diagnostic.actions`, e.g. "Reply" on comments) stay, since their sources decide whether they work in read-only documents.
- `exportDiagnostics()` / `getExportData()`: checked diagnostics, or all listed ones if none is checked, with document and PDF stable ids, read-only flag, and per diagnostic source, severity, message, line, offsets, covered text, sync flag, page and replacement. File name `<doc_id>-diagnostics.json`.
- `syncSelectAll` checkbox in the section heading; both group checkboxes show checked / indeterminate / disabled for their own group only.

Test: `tests/e2e/tests/sync-prompt.spec.js` ("checks, reverts and exports all differences, and lists them read-only").
