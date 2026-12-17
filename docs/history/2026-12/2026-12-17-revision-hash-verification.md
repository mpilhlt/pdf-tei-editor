# Verify version ancestry and text integrity via the revision hash chain (#207)

Status: implemented, 2026-12-17. See [Implementation](#implementation) for what differs from the spec. Builds on [2026-10-24-version-freeze.md](../2026-10/2026-10-24-version-freeze.md).

## Problem

Since d555077255256668ffde0fae132d5711edc76ccf, the app shows how versions derive from each other. The first implementation worked by convention: it compared the `when`, `who` and `status` attributes of the `<change>` elements and did not check the actual history of the text.

## Already implemented (2c4c147c, see `docs/history/2026-10/2026-10-24-version-freeze.md`)

- **Hash chain:** the server stamps each new `teiHeader/revisionDesc/change` with `xml:id="h-<hash>"`, where `h(n) = sha256(h(n-1) + "\n" + canon(TEI/text))[:16]` (`fastapi_app/lib/utils/revision_hash.py`, called from `files_save.py` and `ocr.py`). The hash covers only `TEI/text`, because the header and `standOff` change for legitimate reasons after a revision (reviews, comments, respStmt). It does not use the whole-file content hash this issue originally proposed.
- **Recorded lineage:** `files.parent_stable_id` is set when a version is saved from another version of the same document. Migration m010 derived it for existing files from the change-signature heuristic.
- **Frozen versions:** a version that has a descendant cannot be changed (save 409, lock 403). The version menus group versions by lineage.
- The fossil schema allows `@xml:id` on `change`.

**Not done:** nothing reads the chain. `head_hash()` and `has_unrevised_edits()` exist but nothing calls them. Lineage comes from the save request, not from the chain, and diverged or tampered files are not reported. Legacy files have no hashes on their older changes.

## Goal

Use the hash chain to **verify** the recorded history: each version's text, each parent–child link, and the stored files of frozen versions. Show the result where versions are listed.

## Spec

### Decisions (2026-12-15)

- Implementation: cache the hashes in `metadata.db` (alternative B below).
- A broken parent link only produces a warning. It never blocks a save or "save to new version".
- One-off migration: stamp the last change of frozen versions and backfill the new columns.

### 1. Storage: new columns in `files` (TEI only)

| Column | Content |
| --- | --- |
| `revision_hashes` | JSON array with one entry per `teiHeader/revisionDesc/change`, in document order: the hash without its `h-` prefix, or `null` for a change without a hash |
| `text_hash` | `chain_hash(previous, canon(TEI/text))` of the current text, where `previous` is the last non-null entry before the last change. NULL if the last change has no hash |

The head hash is the last entry of `revision_hashes`. Both columns are written in `FileRepository` whenever a TEI file's content is stored: save, new version, import, sync, OCR, rules refresh, restore. They are computed from the stored bytes after stamping, by one helper in `revision_hash.py` (for example `compute_hash_columns(xml) -> tuple[list[str | None], str | None]`). Write paths must not compute them separately.

A new database migration (016 or later) adds the columns and backfills them for all non-deleted TEI files. The migration also updates the schema code in `db_schema.py`.

### 2. Verification status per version

The status is derived from the columns. It is not stored. Each TEI version has one of these states, computed by one backend function (`verify_version()` in `revision_hash.py`), in this order of precedence:

| State | Condition |
| --- | --- |
| `unverifiable` | The last change has no hash (`text_hash` is NULL) |
| `unrevised_edits` | `text_hash != head hash`: the text changed after the last revision. Normal for a leaf version, an integrity error for a frozen one |
| `broken_link` | The parent link check (3) fails |
| `verified` | None of the above |

### 3. Parent link check

For child `c` with `parent_stable_id = p`, and `n = len(p.revision_hashes)`:

- `c.revision_hashes` has more than `n` entries, and
- `c.revision_hashes[n-1] == p.revision_hashes[n-1]`.

If `p.revision_hashes[n-1]` is `null`, the link is not checked and the state of `c` is decided by the other rows. A version without `parent_stable_id` has no link to check.

### 4. Frozen-file integrity

A frozen version must not be `unrevised_edits`. If it is, it was changed outside the app (sync, import, manual edit, restore). The app reports this and does not repair it.

### 5. Where it runs

- **On save:** when a new version is created from a source, check the source and the new link. On `broken_link`, or a frozen source with `unrevised_edits`, save anyway, log a warning, and return the warning in the save response, so that the frontend can show a notification.
- **File list:** `files_list.py` returns `verification` (the state from 2) per artifact. The state is computed from the cached columns, without reading files.
- **UI:** an indicator in the lineage view of the "Target XML" and "Compare with version" menus and in the annotation-progress view, with the state in the tooltip. `unrevised_edits` on a leaf and `unverifiable` show no warning.
- **Maintenance report:** an admin CLI command in `bin/` lists every version that is `broken_link`, or frozen with `unrevised_edits`, grouped by document. With `--recompute` it computes the columns from the stored files instead of trusting the cache, and reports versions whose cache is stale. It does not change any TEI file. With `--fix-cache` it rewrites stale columns.

### 6. Migration of legacy files

A one-off migration in `bin/migrations/` stamps the **last** header change of every frozen version that lacks a hash. The previous value of the chain is the nearest hashed earlier change, or `""`, as in `stamp_revision_hashes()`. Older changes stay without a hash: their text states cannot be reconstructed.

- **Why only frozen versions:** a frozen file cannot be edited, so its current text is the text its descendants were copied from. A leaf may have unrevised edits, so stamping it now would record the wrong state. Leaves get their hash with their next revision.
- **Order:** process versions from the root of each lineage to its leaves. A parent then has its hash before its descendants are stamped.
- **Descendants:** each descendant contains a copy of the parent's last change. If that copy has no hash, give it the parent's new hash (matched by `who`, `when` and `status`), so that the parent link check (3) works on legacy lineages. If the descendant's own last change is unstamped and it is a leaf, leave it unstamped.
- **Text that changed after the copy:** if a frozen version's text differs from the text in its descendant's copy of the same change, the version was edited after the copy. Stamp the version from its own text. The check will then show the link as broken, which is correct. The migration lists these cases.
- **Storage:** stamping changes the file bytes and therefore the content hash. The migration stores the new content through `FileRepository`, keeps `stable_id`, bypasses the frozen-file write guard, updates the hash columns, and does not change `updated_at`, so that "most recently edited" orderings stay the same.
- Run it after the database migration in (1). It is idempotent and supports `--dry-run`, which lists what would change.

### 7. Cleanup

Remove `extract_change_signatures()` / `build_version_ancestry_chains()` from `tei_utils.py` if they have no callers left apart from m010 and tests.

### Out of scope

- Protection against deliberate falsification. The unkeyed chain can be recomputed by anyone; a keyed HMAC was rejected (decision 2026-10-24).
- Automatic repair of broken lineages.
- Deriving `parent_stable_id` from the chain (alternative D).

## Alternative implementations considered

**A. Compute on read (no storage).** Verify in `files_list.py` each time versions are listed. No schema change and always current, but it parses and canonicalises every version on every file-list request. Acceptable only for the per-document version menus, not for collection-wide lists or dashboards.

**B. Cache in `metadata.db` (chosen).** See above. Risk: a write path that bypasses `FileRepository` leaves a stale cache. The `--recompute` mode of the maintenance report finds such entries.

**C. Store the parent's file content hash instead of a text chain.** Since frozen files are fully immutable (standOff included), the child could record the parent's **whole-file content hash** (the storage hash, as this issue first proposed). A frozen parent whose content hash differs from the recorded one has then been altered. This is simpler and needs no canonicalisation. But it does not detect unrevised edits within a version, and it breaks when a frozen file is legitimately rewritten (re-serialisation, a schema migration of all files, or the stamping migration in 6).

**D. Derive lineage from the chain instead of the save request.** Rebuild `parent_stable_id` from hashes: the parent of `g` is the version whose head hash equals `g`'s second-to-last hash. Lineage would then also work for files that entered through import or sync. The drawback is ambiguity: siblings with the same text share a hash. Possible later, to fill only `parent_stable_id` values that are NULL.

**E. Server-side history log.** Record each revision (stable_id, change signature, text hash, parent) in a separate table, so the XML carries no hashes. Cannot be changed by editing the XML, but the TEI file no longer carries its own history and cannot be checked outside the server. It would also duplicate what 2c4c147c already writes into the files.

## Implementation

- `fastapi_app/lib/utils/revision_hash.py`: `compute_hash_columns()`, `link_is_broken()`, `verify_version()`; `stamp_revision_hashes()` got `stamp_last`, so that the migration can copy hashes from the parent without stamping a leaf.
- `fastapi_app/lib/services/revision_verification.py`: `verification_states()` (file list, report), `check_new_version()` (save), `find_problems()` and `find_stale_hash_columns()` (report), `stamp_frozen_versions()` (data migration).
- Migration 016 (`m016_add_revision_hash_columns.py`) adds and backfills the columns. `FileRepository.hash_columns()` computes them from the stored file wherever the content hash of a row is set.
- `create_tei_version()` returns the warnings, `POST /files/save` passes them on as `warnings`, and the frontend shows each one as a notification (save, XML upload). Versions created by the OCR correction route only log them.
- `files_list` returns `verification` per artifact. The version menus mark `broken_link` and `altered` with a warning sign and tooltip (`VERIFICATION_WARNINGS` in `version-options.js`).
- `bin/verify-revision-hashes.py` is the report, `bin/migrations/stamp-frozen-revision-hashes.py` the data migration.
- `extract_change_signatures()` and `build_version_ancestry_chains()` are removed.

Differences from the spec:

- **A third column, `frozen_text_hash`, and the state `altered`.** The spec treated a frozen version with `unrevised_edits` as an integrity error. But a version that was edited after its last revision and then copied with "Save to a new personal version" is frozen with unrevised edits, which is normal. `frozen_text_hash` records the text hash when a file becomes frozen (a child is inserted or restored and the file had no other child); a frozen file whose text no longer matches it is `altered`. A frozen version with unrevised edits is just `unrevised_edits`.
- **Precedence:** `altered`, `broken_link`, `unverifiable`, `unrevised_edits`, `verified`. The link check works on `revision_hashes` alone, so a broken link is reported even for a version whose own last change has no hash.
- **Link check:** every inherited change is compared, not only the one at the parent's last position: wherever both the parent and the child have a hash for one of the parent's changes, they must be equal. A child with as many changes as its parent is valid (a copy without a new revision, e.g. an XML upload); a shorter child is broken. Changes without a hash on either side are not compared.
- **Migration:** whether a frozen version was edited after the copy cannot be seen in legacy files, because neither the version nor its descendants have a hash for that state. The script stamps from the current text and lists the versions whose parent link does not verify afterwards.
- **UI:** the annotation-progress view is not part of this repository, so only the version menus show the state.
