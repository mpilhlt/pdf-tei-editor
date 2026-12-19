# Concurrent annotator saves and reviewer contributions

Status: implemented, 2026-12-15 (#1214, #1215, follow-up for the text check).

## Problem

An annotator writes the body of a document, a reviewer or commenter writes its standOff (`PUT /files/{id}/standoff`, replies, people). Both read the stored file and write it back.

1. `POST /files/save` read the stored file, awaited the `document.save` handlers and wrote the merged result without the lock the contribution endpoints use, so a contribution that landed in between was lost.
2. The contribution lock was an in-process `asyncio.Lock`; production runs 4 workers.
3. A reviewer's marks refer to units of the text by fingerprint. A reviewer whose editor still showed the old text could save marks for units that changed.

## Decisions

- One content lock for every read-modify-write of a stored file (`fastapi_app/lib/core/content_lock.py`): an in-process lock plus a file lock shared by all workers, striped over 64 lock files in `db_dir/content-locks`, 30 s timeout, 503 on timeout.
- The save holds the lock only for the write, not during the `document.save` handlers. If the stored hash changed since the save read it, it reads the stored file again and merges again from the annotator's text before merging.
- The standOff `PUT` is refused with 409 `document_text_changed` if the canonical `TEI/text` of the editor's text differs from the stored text (`text_fingerprint()` in `revision_hash.py`, the canonical form of the revision hash chain, so formatting differences do not count). The server computes both sides, so no hash algorithm is duplicated in the client. The client reloads the text (`StaleDocumentError` in `filedata`, handled in `xmleditor`) and tells the user that marks made just before were not saved. Rejecting was preferred to saving marks flagged as stale, since otherwise the reviewer is not told that marks may point at changed units.

## Not covered

- Admin saves skip the standOff merge, so an admin save can still overwrite a concurrent contribution.
- `now_iso()` has one-second resolution; two edits of one annotation within a second compare equal in the merge.
