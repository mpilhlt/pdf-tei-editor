"""
Authentication management for PDF-TEI-Editor.

This module provides framework-agnostic authentication utilities with dependency injection.
No FastAPI dependencies - all parameters are explicitly passed.
"""

from pathlib import Path
from typing import Any, Optional

from .password_hash import verify_password as verify_password_hash
from .users_file import modify_users, read_users


class AuthManager:
    """
    Authentication manager with dependency injection.

    Manages user authentication and password verification
    (salted scrypt hashes, see `fastapi_app.lib.utils.password_hash`).
    """

    def __init__(self, db_dir: Path, logger=None):
        """
        Initialize authentication manager.

        Args:
            db_dir: Path to the database directory containing users.json
            logger: Optional logger instance for logging operations
        """
        self.db_dir = db_dir
        self.logger = logger

    def _read_users(self) -> list[dict[str, Any]]:
        """
        Read users from users.json for a lookup.

        Returns:
            List of user dictionaries, empty if the file cannot be read, so that logins are refused.
            Do not write this list back; changes go through `modify_users()`, which raises an error instead.
        """
        try:
            return read_users(self.db_dir)
        except (OSError, ValueError) as e:
            if self.logger:
                self.logger.error(f"Error reading users file: {e}")
            return []

    def get_user_by_username(self, username: str) -> Optional[dict]:
        """
        Get user by username.

        Args:
            username: Username to look up

        Returns:
            User dictionary or None if not found
        """
        users = self._read_users()
        for user in users:
            if user.get('username') == username:
                # Return copy without sensitive session data
                user_copy = user.copy()
                user_copy.pop('session_id', None)  # Remove legacy session_id
                return user_copy
        return None

    def verify_password(self, username: str, password: str) -> Optional[dict]:
        """
        Verify a plain text password and return the user if valid.

        Args:
            username: Username to verify
            password: Plain text password

        Returns:
            User dictionary if credentials valid, None otherwise
        """
        user = self.get_user_by_username(username)
        if user and verify_password_hash(password, user.get('passwd_hash') or ''):
            if self.logger:
                self.logger.info(f"Password verified for user {username}")
            return user

        if self.logger:
            self.logger.warning(f"Failed password verification for user {username}")
        return None

    def get_user_by_session_id(self, session_id: str, session_manager=None) -> Optional[dict]:
        """
        Get user by session ID.

        This is a convenience method that delegates to the session manager.
        Requires a SessionManager instance to be passed in.

        Args:
            session_id: Session ID to look up
            session_manager: SessionManager instance for session validation

        Returns:
            User dictionary or None if session invalid
        """
        if not session_id or not session_manager:
            return None

        # Get username from session
        username = session_manager.get_username_by_session_id(session_id)
        if not username:
            return None

        # Get user data
        return self.get_user_by_username(username)

    def create_user(self, username: str, passwd_hash: str, **kwargs) -> bool:
        """
        Create a new user.

        Args:
            username: Username for the new user
            passwd_hash: Stored password hash (from `password_hash.hash_password`)
            **kwargs: Additional user attributes (e.g., email, role)

        Returns:
            True if user created, False if user already exists

        Raises:
            OSError: If users.json cannot be read or written
            ValueError: If users.json is invalid
        """
        with modify_users(self.db_dir) as users:
            exists = any(user.get('username') == username for user in users)
            if not exists:
                users.append({
                    'username': username,
                    'passwd_hash': passwd_hash,
                    **kwargs
                })

        if exists:
            if self.logger:
                self.logger.warning(f"User {username} already exists")
            return False

        if self.logger:
            self.logger.info(f"Created user {username}")
        return True

    def update_user(self, username: str, **kwargs) -> bool:
        """
        Update user attributes.

        Args:
            username: Username of the user to update
            **kwargs: Attributes to update

        Returns:
            True if user updated, False if user not found

        Raises:
            OSError: If users.json cannot be read or written
            ValueError: If users.json is invalid
        """
        with modify_users(self.db_dir) as users:
            user = next((user for user in users if user.get('username') == username), None)
            if user is not None:
                user.update(kwargs)

        if user is None:
            if self.logger:
                self.logger.warning(f"User {username} not found for update")
            return False

        if self.logger:
            self.logger.info(f"Updated user {username}")
        return True

    def delete_user(self, username: str) -> bool:
        """
        Delete a user.

        Args:
            username: Username of the user to delete

        Returns:
            True if user deleted, False if user not found

        Raises:
            OSError: If users.json cannot be read or written
            ValueError: If users.json is invalid
        """
        with modify_users(self.db_dir) as users:
            original_length = len(users)
            users[:] = [user for user in users if user.get('username') != username]
            deleted = len(users) < original_length

        if not deleted:
            if self.logger:
                self.logger.warning(f"User {username} not found for deletion")
            return False

        if self.logger:
            self.logger.info(f"Deleted user {username}")
        return True
