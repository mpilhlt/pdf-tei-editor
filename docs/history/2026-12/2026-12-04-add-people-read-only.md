# Reviewers add people to read-only documents (issue #1055)

## Problem

The People dialog disabled "Add a person" whenever the document was read-only for the reviewer, which is the usual case during a review (the annotator owns or edits the document). Saving from a read-only editor goes through `PUT /files/{stable_id}/standoff`, which only takes the user's own review marks and comments, so a respStmt added in the editor would have been dropped.

## Solution

- `POST /api/v1/files/{stable_id}/people` (`fastapi_app/routers/files_comments.py`) with `{username, role}`: reviewers and admins with read access to a non-frozen TEI file give a user a responsibility. The server checks the user's roles (annotator, reviewer; commenter needs none), writes the `resp`/`respStmt` as a text edit (`add_person_role()` in `fastapi_app/lib/messages/comment_edit.py`) and returns the stored text.
- The People dialog (`app/src/plugins/document-people.js`) uses the endpoint when the document is read-only and takes contributions (`standOffContributions().reviews`); it saves pending own contributions first and applies the returned text with `applyRemoteContent()`, so the editor stays clean.
- SSE `fileDataChanged` (reason `people`) lets other read-only viewers follow the save (`FOLLOWED_SAVES` in the XML editor plugin); `documentPersonAdded` makes a session that edits the document add the person to its editor and save, so its next save keeps the person.

## Tests

- `tests/unit/fastapi/test_messages_comment_edit.py`: `add_person_role()`.
- `tests/api/v1/files_people.test.js`: endpoint, role checks, unchanged on repeat.
- `tests/e2e/tests/document-people.spec.js`: reviewer adds a person to a document the annotator edits.
