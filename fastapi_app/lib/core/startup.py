"""
Initialization of the data directory at application startup.

Every worker process runs it, and all workers start at the same time. It creates files and
databases step by step, so a worker must not look at them while another one is at it: it would
see half-created databases or half-written files.
"""

import os
from dataclasses import dataclass

from fastapi_app.config import Settings
from fastapi_app.lib.core.database_init import initialize_all_databases
from fastapi_app.lib.utils.file_lock import exclusive_file_lock
from fastapi_app.lib.utils.logging_utils import get_logger

logger = get_logger(__name__)

STARTUP_LOCK_FILE = ".startup.lock"
"""Lock file in the data directory, held by the worker that initializes the data"""


@dataclass(frozen=True)
class StartupState:
    """
    Result of the initialization.

    Attributes:
        app_mode: Application mode ("development", "production", "testing")
        build_message_index: Whether this worker created the message index and has to fill it
    """

    app_mode: str
    build_message_index: bool


def initialize_data(settings: Settings) -> StartupState:
    """
    Initialize the data directory, one worker process at a time.

    The first worker creates the files and databases; the others wait and then find them complete.
    The lock is released when the process ends, also if it crashes.

    Args:
        settings: Application settings

    Returns:
        The state the rest of the startup needs
    """
    with exclusive_file_lock(settings.data_root / STARTUP_LOCK_FILE):
        return _initialize_data(settings)


def _initialize_data(settings: Settings) -> StartupState:
    """Initialize the data directory. The caller holds the startup lock."""
    # Initialize database directory from config defaults FIRST
    # This copies JSON files from config/ to db/ if they don't exist
    # and merges missing config values into db/config.json
    from fastapi_app.lib.core.db_init import ensure_db_initialized
    try:
        # Use custom config_dir if specified (for tests), otherwise use default
        config_dir = settings.config_dir
        db_dir = settings.db_dir
        if config_dir:
            logger.info(f"Using custom config directory: {config_dir}")
            ensure_db_initialized(config_dir=config_dir, db_dir=db_dir)
        else:
            ensure_db_initialized(db_dir=db_dir)
        logger.info("Database configuration initialized from defaults")
    except Exception as e:
        logger.error(f"Error initializing database from config: {e}")
        raise

    # Now load config and sync settings between environment and config
    # Priority: Environment variables > config.json
    from fastapi_app.lib.utils.config_utils import ConfigSecretError, check_config_secrets, get_config
    config = get_config()

    # Fail fast if the masked (encrypted) config values cannot be decrypted with the configured key,
    # instead of failing later in the plugin that needs the secret
    try:
        encrypted_count, plaintext_keys = check_config_secrets(settings.db_dir)
    except ConfigSecretError as e:
        logger.error(str(e))
        raise
    if encrypted_count:
        logger.info(f"{encrypted_count} masked config value(s) are encrypted at rest")
    if plaintext_keys:
        logger.warning(
            f"{len(plaintext_keys)} masked config value(s) are stored as plain text; they are encrypted when set again, or run bin/migrations/encrypt-masked-config-values.py"
        )

    config_data = config.load()

    if "FASTAPI_APPLICATION_MODE" in os.environ:
        # Environment variable takes precedence
        app_mode = os.environ["FASTAPI_APPLICATION_MODE"]
        config.set("application.mode", app_mode)
        logger.info(f"Application mode from environment: {app_mode}")
    else:
        # Get from config and set environment variable
        app_mode = config_data.get("application", {}).get("mode", settings.application_mode)
        os.environ["FASTAPI_APPLICATION_MODE"] = app_mode
        logger.info(f"Application mode from config: {app_mode}")

    # Sync docs.from-github setting from environment
    if "DOCS_FROM_GITHUB" in os.environ:
        docs_from_github = os.environ["DOCS_FROM_GITHUB"].lower() in ("true", "1", "yes")
        config.set("docs.from-github", docs_from_github)
        logger.info(f"Documentation source from environment: {'GitHub' if docs_from_github else 'local'}")
    else:
        docs_from_github = config_data.get("docs.from-github", False)
        logger.info(f"Documentation source from config: {'GitHub' if docs_from_github else 'local'}")

    # Ensure directories exist
    settings.data_root.mkdir(parents=True, exist_ok=True)
    settings.db_dir.mkdir(parents=True, exist_ok=True)

    # Initialize file storage directory
    file_storage_dir = settings.data_root / "files"
    file_storage_dir.mkdir(parents=True, exist_ok=True)
    logger.info(f"File storage directory: {file_storage_dir}")

    # Initialize ALL databases at startup (application-level initialization)
    # This prevents SQLite WAL concurrency issues by ensuring all databases
    # are ready before any concurrent requests arrive
    try:
        initialize_all_databases(settings.db_dir, settings.data_root)
        logger.info("All databases initialized successfully")
    except Exception as e:
        logger.error(f"Error initializing databases: {e}")
        raise

    # Bookmarks are deleted with their file
    from fastapi_app.lib.bookmarks.store import register_bookmark_hooks
    register_bookmark_hooks()

    # LLM inference usage: retention config key, deletion of expired records
    try:
        from fastapi_app.lib.llm.usage_store import get_usage_store, register_usage_config
        register_usage_config()
        get_usage_store(settings.db_dir).prune_expired()
    except Exception as e:
        logger.error(f"Could not initialize the inference usage store: {e}")

    # Message index: re-index files on save and delete; the caller builds it when it does not exist yet
    from fastapi_app.lib.messages.service import get_message_store, message_index_exists, register_message_hooks
    message_index_existed = message_index_exists(settings.db_dir)
    get_message_store(settings.db_dir)
    register_message_hooks()

    # Auto-migrate existing groups to projects on first run
    from fastapi_app.lib.utils.project_utils import migrate_groups_to_projects
    created = migrate_groups_to_projects(settings.db_dir)
    if created:
        logger.info(f"Auto-migrated {created} group(s) to projects")

    # Remove diagnostic users on startup in production mode
    if app_mode == "production":
        from fastapi_app.lib.core.dependencies import get_auth_manager
        auth_manager = get_auth_manager()
        for diagnostic_user in ['reviewer', 'annotator']:
            if auth_manager.get_user_by_username(diagnostic_user):
                auth_manager.delete_user(diagnostic_user)
                logger.info(f"Removed diagnostic user '{diagnostic_user}' on startup")

    return StartupState(app_mode=app_mode, build_message_index=not message_index_existed)
