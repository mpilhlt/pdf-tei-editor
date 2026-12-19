# Document status in "Updated document rules" changes (issue #1029)

## Problem

"Refresh document rules" (`fastapi_app/lib/doc_rules/rules_refresh.py`) appended a `<change>` with the description "Updated document rules" but no `@status`. Every reader took the status of the last `<change>`, so after a refresh the document had no status: the headerbar hid it, metadata extraction (file list status) found none, and a pending review request (in-review) ended.

## Rule

Every `<change>` in `teiHeader/revisionDesc` carries an explicit `@status`. Readers fall back to the last change that has one, so a change without a status keeps the status set before it.

## Changes

- `rules_refresh._add_revision_change()` writes the current status (`get_last_status()`, `draft` if none is set).
- `tei_utils.get_last_status()`: status of the last header change that has one. Used by `extract_tei_metadata()` and `extract_last_revision_status()`.
- `tei-utils.js` `getRevisionStatus()` falls back the same way; the Save revision dialog uses it for the preselected status.
- Message indexer: a status-less change no longer ends an open review request.
- User manual (editing workflow): the headerbar status is taken from the last revision that sets one.

## Tests

- `test_doc_rules_rules_refresh.py`: the refresh change keeps `in-review` from an earlier change; defaults to `draft`.
- `test_tei_utils.py`, `tei-utils.test.js`: status fallback.
- `test_messages_indexer.py`: a status-less change keeps the review request.
