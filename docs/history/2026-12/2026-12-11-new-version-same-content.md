# New versions with the content of an existing file (#1079), SQLite WAL errors (#305)

## #1079

`create_tei_version()` returned any non-deleted file whose content hash matched the new version and locked it: possibly a file of another document or variant, another user's file, gold or a frozen version. The user got no new version.

Changes:

- `create_tei_version()` always inserts a new file row. Rows can share a content hash since migration 008; files are addressed by `stable_id`. `TeiVersionResult.created` is gone, the save route answers `status: "new"`.
- `FileRepository.insert_file()` returns the inserted row by `stable_id` instead of the first row with the hash.
- `FileRepository.get_file_by_id_or_stable_id()` looks a stable_id up directly instead of resolving it to a hash and returning any row with that hash.
- The save route resolves the target/source file with `get_file_by_id_or_stable_id()` and updates only the row of the saved file (`update_file(..., stable_id=...)`). Before, saving over a file updated every row with the same content hash.

Test: `tests/api/v1/files_save.api.test.js`, "with new_version creates a new file even if the content exists".

## #305

The fix proposed in the issue is in place: `initialize_all_databases()` runs in the FastAPI `lifespan` before requests are served, and `sqlite_utils` sets the journal mode once per database and process under a lock. The logs of 80 unit/API/E2E jobs of the last 8 `Tests` runs (2026-12-10/11, including the failed ones) contain no `sqlite3.OperationalError`, `disk I/O error` or `database disk image is malformed`. No code change.
