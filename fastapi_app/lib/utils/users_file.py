"""
Reading and changing `users.json`.

Several worker processes and the CLI change this file. Every change has to go through
`modify_users()`, which excludes the other processes from reading the file until the changed version is
written; otherwise the later of two concurrent changes undoes the earlier one.
"""

import copy
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator

from fastapi_app.lib.utils.data_utils import get_data_file_path, load_json_file, save_json_file
from fastapi_app.lib.utils.file_lock import exclusive_file_lock

USERS_LOCK_FILE = "users.lock"
"""Lock file in the db directory, held while users.json is changed"""


def read_users(db_dir: Path) -> list[dict[str, Any]]:
    """
    Read the users without locking: the file is replaced atomically, so it is always complete.

    Args:
        db_dir: Path to the db directory

    Returns:
        List of user dictionaries, empty if the file does not exist

    Raises:
        OSError: If the file cannot be read
        ValueError: If the file does not contain a JSON list
    """
    users_file = get_data_file_path(db_dir, "users")
    if not users_file.exists():
        return []
    users = load_json_file(users_file, create_if_missing=False)
    if not isinstance(users, list):
        raise ValueError(f"Invalid content in {users_file}: not a list")
    return users


@contextmanager
def modify_users(db_dir: Path) -> Iterator[list[dict[str, Any]]]:
    """
    Change the users while no other process can change them.

    The caller changes the yielded list in place. It is saved when the block ends, also with `return`,
    unless nothing changed. When the block raises an exception, nothing is saved.

    The lock is not reentrant: do not call another function that changes the users within the block.

    Args:
        db_dir: Path to the db directory

    Yields:
        List of user dictionaries

    Raises:
        OSError: If the file cannot be read or written; the existing file is left as it is
        ValueError: If the existing file is invalid; it is left as it is
    """
    with exclusive_file_lock(db_dir / USERS_LOCK_FILE):
        users = read_users(db_dir)
        original = copy.deepcopy(users)
        yield users
        if users != original:
            save_json_file(get_data_file_path(db_dir, "users"), users)
