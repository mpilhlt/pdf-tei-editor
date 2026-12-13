# v1 migration baseline and removal of legacy data converters

Issue #1188, part of the v1 plan (#308).

## Changes

- Migrations m001-m015 removed. The schema code of each database creates the final schema: `db_schema.py` now has the `status`, `last_revision`, `created_by`, `parent_stable_id` and `pdf_stable_id` columns, their indexes and the document rules tables; `locking.py` creates `locks` with `file_id`; `sessions.py` creates the `idx_token_id` index in `SESSIONS_SCHEMA`.
- `fastapi_app/lib/core/migrations/baseline.py`: per-database requirements (tables, required columns, dropped columns, primary key). `check_baseline()` runs before the schema code on an existing database and raises `BaselineSchemaError` with the releases that still contain the migrations (v0.92.0 to v0.99.x).
- The check is schema-based, not based on `migration_history`: migrations skipped by `check_can_apply()` were never recorded (e.g. sessions.db created after m012/m013 has an empty history, a fresh metadata.db only got m015 on its second start), so the history does not tell whether a database is complete.
- Legacy SHA-256 password hashes: `verify_password()` accepts only scrypt hashes; `upgrade_stored_hashes()` and its startup call are removed; `config/users.json` and the test fixtures carry scrypt hashes of the same passwords.
- Legacy document rules override keys: `legacy_key_migration.py`, its startup thread and `DocumentRulesStore.list_overrides_of_kind()` / `rekey_override()` removed. `legacy_resource_key()` is renamed `line_range_resource_key()`, since it is still the fallback key.
- xpath-navigation no longer takes over `focusMode` and `xpath.<variant>` from the `xmleditor` UI storage namespace.
- Removed the per-migration tests and the `find_parents` tests (m010).

## Before deploying

Each instance must have been started with a release from v0.92.0 to v0.99.x, so that all migrations, the password hash upgrade and the override key move have run.
