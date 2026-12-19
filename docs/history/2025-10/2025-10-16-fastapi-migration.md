# FastAPI Migration (Flask to FastAPI)

Historical record of the migration from the Flask backend (`server/`, JSON-cached file metadata) to the FastAPI backend (`fastapi_app/`, SQLite-backed file metadata), carried out from October 2025. The per-phase planning and completion documents were condensed into this page; the Flask server has since been removed.

The package is named `fastapi_app` (not `fastapi`) to avoid import conflicts with the FastAPI library.

## Goals

1. API equivalence with the Flask API
2. Type safety through Pydantic models
3. Auto-generated OpenAPI specification, used to generate the frontend client
4. Framework-agnostic core library (`fastapi_app/lib/`) with dependency injection
5. SQLite metadata with hash-sharded file storage

## Design decisions

- **Versioned API**: all endpoints live under `/api/v1/`. No unversioned Flask-compatible routes were kept, because the frontend reaches the server only through a client shim.
- **Document-centric schema**: `doc_id` (DOI or custom ID) organizes files. One document has many files (PDF, TEI versions, gold standard). Document metadata (`doc_collections`, `doc_metadata`) is stored only on the PDF file; TEI files carry `label`, `variant`, `version`, `is_gold_standard`, `file_metadata`. Documents can belong to several collections.
- **File types and extensions**: `file_type` determines the extension (`pdf` → `.pdf`, `tei` → `.tei.xml`, `rng` → `.rng`).
- **Hash-sharded storage**: `{hash[:2]}/{hash}{extension}`, git-style, to avoid large flat directories.
- **Stable IDs**: clients address files by short stable nanoid-based IDs, not content hashes, so URLs survive content changes. Abbreviated hashes are not needed on the client.
- **Reference counting** for stored content: identical content is stored once and removed when the last reference is deleted.

## Phases

| Phase | Content |
| --- | --- |
| 0 | Foundation: clean slate, dependencies, basic app, logging, test infrastructure, API versioning |
| 1 | Core library port: XML/TEI/config utilities, auth and sessions, server utilities with dependency injection, hashing |
| 2 | SQLite metadata: schema, database manager and transactions, file repository, hash-based storage |
| 3 | Authentication and configuration APIs, first OpenAPI client prototype |
| 4 | File management: list, upload, serve, delete, move, copy, save, locks, heartbeat, stable IDs, reference counting, import CLI (`bin/import_files.py`) with DOI resolution |
| 5 | Validation (XSD, RelaxNG, CodeMirror autocomplete data) and extraction APIs |
| 6 | Sync and SSE: database-driven two-tier sync (local + remote `metadata.db`), O(1) change detection, SSE progress, database-driven deletion (no `.deleted` marker files), WebDAV locking |
| 7 | Generated API client integrated into the frontend and the build |
| 8 | Unified test infrastructure with pluggable local and container server managers |
| 9 | Test consolidation: reorganized `tests/` (unit, api, e2e), fixtures vs runtime data, test runners, API equivalence validation |

Migration pattern per endpoint: read the Flask implementation, port library dependencies with dependency injection, define Pydantic models, implement the router, write E2E tests, run them, regenerate the client.

Server-side data model changes that came with the migration:

- Files list endpoint returns a flat structure keyed by stable `id` instead of the Flask shape (nested variants, content hashes), simplifying gold/version/variant handling in the frontend.
- Auth responses return a `roles` array instead of a singular `role`.
- Passwords are stored as bcrypt hashes; Flask-era SHA256 hashes do not work.

## Lessons learned

**Data and identifiers**

- Do not use `Path(filename).stem` to strip extensions from DOI-derived filenames: it drops everything after the first period. Strip only known extensions (`.pdf`, `.xml`, `.tei.xml`).
- DOI-to-filename encoding needs a legacy decoder (Flask used `$1$` for `/`) next to the new one (`/` → `__`). Match PDFs and TEI files with several strategies in order: exact filename, normalized filename, TEI `fileref`, both decoding to the same DOI.
- Clients must send stable IDs, not paths. Early tests sent paths to endpoints that expected hashes and failed.
- Keep content hash out of client-facing data unless needed.

**Reference counting**

- Count references in exactly one layer. Incrementing both in `FileStorage.save_file()` and when the database row was created gave a count of 2 for one file. The fix was to make the repository (`FileRepository` insert/update/delete) the only owner of reference counting.
- Deleting a file must also remove `storage_refs` rows that reach a count of 0; a cleanup bug left orphaned rows.

**FastAPI specifics**

- Route registration order matters. A catch-all file-serving route registered before `/files/locks` and heartbeat routes swallowed them (404). Register specific routers first and comment the requirement in `main.py`.
- Optional native libraries (`libmagic`) must not crash startup; fall back to extension-based MIME detection and log a warning.
- Auto-generated OpenAPI plus a generated client removes most hand-written API glue, but uploads (multipart) and SSE endpoints need manual handling and are excluded from generation. (The client was later hand-maintained; see `app/src/modules/api-client-v1.js`.)

**Sync and SSE**

- Parse JSON TEXT columns into Python objects when reading from the remote metadata DB; use the same field names in models, services and tests (`uploaded`, `downloaded`, `deleted_local`, `deleted_remote`, `metadata_synced`); several bugs were plain renames.
- Create the remote root directory before acquiring the WebDAV lock, and write the remote `version.txt` after each sync.
- Sync endpoints must degrade gracefully when WebDAV is not configured.
- SSE queues are session-based. Tests simulating independent clients must create separate sessions, otherwise connections share one queue. Allow ~1s for EventSource connection setup before publishing, to avoid races.

**Testing**

- Fixture loading has two phases: copy JSON configs before the server starts, import files into the database after it starts. A loader that only copied files to disk produced an empty database.
- Fixtures need bcrypt password hashes; plain SHA256 hashes copied from Flask fixtures made logins fail and caused misleading UI test timeouts.
- Use unique per-run content (e.g. a random run ID) in tests that create files, since identical content collides on UNIQUE constraints across repeated runs.
- Give test users the role that has the needed permissions (reviewer can create all file types; annotator cannot).
- Use context managers for `sqlite3.connect()` in tests to avoid ResourceWarnings from leaked connections.
- Dedicated runners that handle server lifecycle (kill old servers, wipe the test database, start the server, verify `/health` and logs, run tests, stop the server) made tests reliable across platforms. Add a timeout to catch stalled tests and make sure child processes (the server) are killed on timeout.
- Separate `fixtures/` (static config) from `runtime/` (ephemeral data) so test runs never modify committed files.
- Running the existing Flask backend tests unchanged against FastAPI was an effective way to prove API equivalence; failures pointed directly at incompatibilities.

**Process**

- One endpoint at a time, with tests run before it counted as done, and regenerating the client after each API change kept the migration stable.
- Development databases created from an older schema are the usual cause of startup failures after schema changes: delete the database directory and restart.
