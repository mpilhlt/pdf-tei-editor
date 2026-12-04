# Flaky unit-review E2E tests: 403/423 on acquire_lock

## Symptom

In CI (mostly the `core-without-plugins` job), `tests/e2e/tests/unit-review.spec.js` failed from "marks a unit OK when a reviewer applies an LLM fix to it" onward: the first test with `POST /files/acquire_lock → 403`, the following ones with `LockedError: Failed to acquire lock` (423) from `filesSave`. Tests with their own `<text>` passed. A re-run usually passed. Examples: PR #1077 (run 47403466672, attempt 1), PR #1031, pte-plugins#98.

## Cause

`loadReviewDocument()` saves the first document with the test `<text>` and stand-off as a new version of the document `unit-review-probe`. Many tests use the same text and stand-off, so they save byte-identical XML. `create_tei_version()` (`fastapi_app/lib/services/tei_versions.py`) looks up a file with the same content hash and, if one exists, locks and returns it instead of creating a version.

When an earlier test left its copy unchanged on the server (its edits were not saved before the test ended), the next test got that copy:

- created by `testannotator`, so `testreviewer` may not edit it in owner-based mode: `acquire_lock` → 403;
- the save itself had locked it for the reviewer's session, which then kept the lock, so the following tests' saves got 423.

Whether the earlier copy was still unchanged depended on the timing of its autosave, hence the flakiness.

Reproduced deterministically with two tests that only call `loadReviewDocument(page, STAND_OFF)`, first as annotator, then as reviewer: the second fails with the CI error.

## Fix

`loadReviewDocument()` puts a comment with a timestamp and a random string after the `teiHeader`, so each copy has its own content and becomes a new version. The testing guide documents the behaviour of `new_version` saves.

## Open question

The server behaviour itself can surprise users: saving a new version whose content equals any existing file (in any document, by any user) returns that file and locks it without checking edit permission or whether it is frozen. Not changed here.
