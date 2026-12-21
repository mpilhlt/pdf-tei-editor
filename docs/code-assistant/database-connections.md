# SQLite Connection Management

## Overview

The application uses a robust SQLite connection management strategy designed to handle high concurrency and prevent "database is locked" errors.

## Journal Mode Selection

The application uses different journal modes depending on database characteristics:

### WAL Mode (Write-Ahead Logging)

Used for databases with high concurrency and frequent reads:

- `metadata.db` - Main file metadata database
- `sessions.db` - User session data

**Benefits**: Allows concurrent reads during writes, better performance for read-heavy workloads.

**Drawback**: WAL files can become corrupted under rapid concurrent access during initialization.

### DELETE Mode

Used for simple databases with infrequent writes:

- `locks.db` - File locking database

**Benefits**: Simpler, no WAL file corruption issues, sufficient for low-concurrency use cases.

**When to use DELETE mode**:

- Small databases with infrequent writes
- Short-lived data (like locks)
- Databases that don't benefit from WAL's read concurrency
- When rapid concurrent access during tests causes WAL corruption

See `fastapi_app/lib/core/locking.py` for an example of DELETE mode implementation.

## Key Components

### 1. DatabaseManager (`fastapi_app/lib/core/database.py`)

The core class for database interaction. It implements:

- **Connection Pooling**: Uses `queue.Queue` to reuse connections, reducing the overhead of opening/closing files and avoiding file descriptor exhaustion.
- **WAL Mode Initialization**: Ensures WAL mode is enabled safely using a raw connection and file locking during startup (`_ensure_db_exists`).
- **Transaction Management**: Provides a `transaction()` context manager that explicitly handles `BEGIN`, `COMMIT`, and `ROLLBACK`.
- **Autocommit Mode**: Connections are opened with `isolation_level=None` (autocommit) to allow manual transaction control and prevent implicit transactions from locking the database unexpectedly.

### 2. Singleton Pattern (`fastapi_app/lib/core/dependencies.py`)

- `_DatabaseManagerSingleton` ensures only one `DatabaseManager` instance exists per database file.
- This allows the connection pool to be shared across the application, preventing multiple pools from competing for the same database file.

### 3. Locking (`fastapi_app/lib/core/sqlite_utils.py`)

- `with_db_lock(db_path)`: Uses a reentrant lock (`threading.RLock`) to serialize schema initialization and WAL mode setup per database file, between the threads of one process.
- `initialize_data(settings)` (`fastapi_app/lib/core/startup.py`): Production runs 4 worker processes that start at the same time, and each one initializes the data directory in its lifespan. They do this one after the other, under a file lock on `<data root>/.startup.lock`. Without it, a worker can see a database another one has only half created, and `check_baseline()` then reports it as created by an older release. Code that creates or migrates files or databases at startup belongs in this function, not in the lifespan in `main.py`.

### 4. Busy Timeout

Connections wait for locks instead of failing immediately with "database is locked" errors: `DatabaseManager` opens its connections with `sqlite3.connect(..., timeout=60.0)`; the helpers in `sqlite_utils.py` and the locks database in `locking.py` set `PRAGMA busy_timeout = 30000` (30 seconds).

## Connection Lifecycle

1. **Acquisition**: `get_connection()` attempts to retrieve a connection from the pool. If empty, it creates a new `sqlite3.Connection` with `timeout=60.0` and `isolation_level=None`.
2. **Usage**: The connection is yielded to the caller.
3. **Release**:
    - `conn.rollback()` is called to ensure no uncommitted state leaks to the next user.
    - The connection is put back into the pool.

## Recovery from "disk I/O error"

If the `-wal` file of a WAL-mode database is removed or replaced while a process has connections open, every connection of that process fails with `sqlite3.OperationalError: disk I/O error`, including newly opened ones. SQLite keeps the stale WAL index mapped until the last connection of the process to that database is closed. A pooled connection never closes, so before issue #589 the error persisted until the server restarted.

`DatabaseManager.get_connection()` therefore treats SQLite I/O and corruption errors (`is_connection_broken()`) as fatal for the pool: it closes the failing connection and all idle pooled ones, retires connections still in use (they are closed on release), runs `gc.collect()` before the next connection is opened (a failed request leaves its cursor and connection in a reference cycle, and a connection with unfinalized statements stays open in SQLite), and logs a warning with the size and inode of the database files and the free disk space. The request that hit the error still fails, later ones work.

Never delete or replace a database file or its `-wal`/`-shm` files while a server uses it. Test runners must stop the server before wiping `runtime/db`. They also import the fixture files before the server starts (`beforeStart` option of `LocalServerManager.start()`): in CI, the importer, a separate process, deleted the `-wal` and `-shm` files of `metadata.db` when it closed its connection right after the server had started, and the server's queries then failed with "disk I/O error" for the rest of the run.

## Best Practices for Code Assistants

- **Always use `DatabaseManager`**: Do not create raw `sqlite3.connect()` calls in business logic.
- **Use `transaction()` for writes**: Ensure atomicity for INSERT/UPDATE/DELETE operations.
- **Pass `DatabaseManager` instances**: When classes need database access (e.g., `StorageReferenceManager`), pass the initialized manager instance, not the file path, to utilize the pool.
- **Choose the right journal mode**: Use WAL for high-concurrency databases, DELETE for simple low-write databases.
- **Always set a busy timeout** on connections opened outside `DatabaseManager`: `conn.execute("PRAGMA busy_timeout = 30000")` or the `timeout` argument of `sqlite3.connect()`.
