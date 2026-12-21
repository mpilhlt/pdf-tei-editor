# Startup race between worker processes

Status: implemented, 2026-12-21.

## Problem

The demo image of 1.0.0-beta.1, started without a volume, sometimes exited at startup with `BaselineSchemaError: sessions.db was created by an older release ... (table launch_tokens is missing)`, although the database had just been created.

Production runs 4 workers, which start at the same time and each initialize the data directory in the lifespan. Nothing excluded them from each other:

1. `init_database()` commits each `CREATE TABLE` separately. A worker that ran `check_baseline()` between the creation of `sessions` and `launch_tokens` took the database for one of an older release. Uvicorn stops the server when a worker fails to start.
2. Concurrent creation of `metadata.db` failed with `database is locked`.
3. Each worker runs `migrate_groups_to_projects()`, and `save_json_file()` truncated `projects.json` before writing it, so another worker read an empty file (`Invalid JSON in data/db/projects.json`).

The existing `with_db_lock()` only excludes threads of one process. Slow starts, such as an amd64 image under emulation, probably make the races more likely.

## Decisions

- The initialization of the data directory moved from the lifespan to `initialize_data()` in `fastapi_app/lib/core/startup.py`, which holds a file lock on `<data root>/.startup.lock`. One lock around all steps was preferred to making each step safe on its own, since steps added later are covered too. The operating system releases the lock when a worker crashes.
- `save_json_file()` replaces the file atomically, since it is also used while other workers serve requests.
- `check_baseline()` stays strict. Recreating an outdated `sessions.db` automatically was rejected: it would have hidden the race and could have removed a database another worker was using.
- `tests/unit/fastapi/test_startup.py` starts four processes on empty data directories. Without the lock it fails with the errors above.
