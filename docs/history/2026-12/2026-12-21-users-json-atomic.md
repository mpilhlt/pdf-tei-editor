# Loss of accounts in users.json

Status: implemented, 2026-12-21.

## Problem

Production runs 4 worker processes that all read and change `data/db/users.json`, and `bin/manage.py` can change it at the same time. Found by reading the code after the [startup race](2026-12-21-startup-race.md), then reproduced with a test, not reported from an installation:

1. No lock covered a change from reading the file to writing it, so the later of two concurrent changes undid the earlier one. This applied to the users API, the functions in `user_utils.py`, `rename_user()` and `AuthManager`, whose `threading.Lock` only excluded threads of one process.
2. `AuthManager` truncated the file before writing it. Another worker could read it in between and find no users, or two writers could leave invalid JSON behind.
3. `AuthManager` read an invalid file as an empty list, which `update_user()` and `delete_user()` treated like a file without users. It only logged write errors and reported success.
4. The other functions read a file containing `null` as an empty list, and adding a user then replaced it.
5. Reading a missing file created an empty one, which could replace a file written by another process in the meantime.

In the application itself, `AuthManager` only changes the file when it removes the diagnostic users at startup in production mode; the API and the CLI use the other functions.

## Decisions

- All changes go through `modify_users()` in `fastapi_app/lib/utils/users_file.py`, a context manager that holds a file lock on `data/db/users.lock` from reading to writing and saves with `save_json_file()`. One entry point was preferred to adding a lock to each function, since it also contains the check of the file's content.
- The lock is separate from `.startup.lock`, because the startup deletes the diagnostic users while it holds that one, and the lock is not reentrant.
- An unreadable or invalid file raises an error when it is to be changed and is left as it is. For logins, `AuthManager` still treats it as a file without users and logs the error, so logins are refused rather than answered with a server error.
- Only a change creates `users.json`. Reading a missing file returns no users.
- Passwords are hashed before the lock is taken, since scrypt is slow on purpose.
- If the diagnostic users cannot be removed in production mode because `users.json` cannot be written, the startup now fails. Before, the server logged an error and ran with these accounts.

## Not covered

- Copying the default `users.json` at startup and applying a restore replace the file without `users.lock`. Both run at the start of a worker process, before it serves requests, under their own locks.
- `groups.json`, `roles.json`, `projects.json` and `collections.json` are replaced atomically, but concurrent changes can still undo each other.

`tests/unit/fastapi/test_users_file.py` runs four processes that create, change and delete users, and checks each writer against the lock, an invalid file and a failed write.
