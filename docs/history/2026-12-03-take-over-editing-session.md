# Take over the editing of a document from another session

Issue #1022.

## Problem

When a user opened a document that they had open for editing in another window or session (another tab, browser, computer, or after logging in again), it opened read-only with the toast "You have this document open for editing in another window or session, so it opens read-only here". The only way to edit it was to create a new copy.

The issue also reports that diagnostics were not shown after the read-only window became editable because the other window released the lock.

## Solution

- `POST /api/v1/files/acquire_lock` takes `take_over: true`. If the lock is held by another session of the same user (`LockedDetail.holder == "own_session"`), `take_over_lock()` in `fastapi_app/lib/core/locking.py` transfers it atomically to the requesting session, and the previous session receives the SSE event `lockTakenOver` with the `stable_id`. Locks of other users or of processes (background jobs) cannot be taken over.
- `services.load()` asks "You have this document open for editing in another window or session. Edit here instead?" (`dialog.confirm`) instead of showing the toast when it gets a 423 with `holder == "own_session"`. On confirm, it acquires the lock with `takeOver`; on cancel, the document opens read-only.
- The services plugin handles `lockTakenOver`: the open document becomes read-only, with a toast, or with an error dialog if the editor had unsaved changes, which can no longer be saved to this version.

## Diagnostics after the lock was released

The E2E test `tests/e2e/tests/document-lock-take-over.spec.js` checks both paths (take-over by dialog, and automatic take-over after `lockReleased`) with a document that has a schema declaration and an invalid element: the validation diagnostic is shown in the editor and listed in the expanded diagnostics drawer in both cases. The missing diagnostics could not be reproduced with the core validation; plugin diagnostics (e.g. GROBID sync) are not covered by the core test suite.

## Tests

- `tests/unit/fastapi/test_session_locks.py`: `take_over_lock()`
- `tests/api/v1/files_locks.test.js`: `take_over` only works for sessions of the same user
- `tests/e2e/tests/document-lock-take-over.spec.js`
