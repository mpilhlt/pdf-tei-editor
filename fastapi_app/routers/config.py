"""
Configuration API endpoints for FastAPI.

Provides configuration management and state information.
"""

from typing import Any, Optional
from pydantic import BaseModel
from fastapi import APIRouter, HTTPException, Depends

from ..lib.core.dependencies import require_admin_user, require_authenticated_user
from ..lib.utils.config_utils import get_config, get_config_metadata, MASKED_SENTINEL, METADATA_SUFFIXES
from ..lib.utils.logging_utils import get_logger


logger = get_logger(__name__)
router = APIRouter(prefix="/config", tags=["configuration"])

config = get_config()


# Pydantic Models

class ConfigSetRequest(BaseModel):
    """Request model for setting config values"""
    key: str
    value: Any
    value_type: Optional[str] = None
    allowed_values: Optional[list[Any]] = None
    description: Optional[str] = None
    masked: Optional[bool] = None
    value_format: Optional[str] = None


_SENSITIVE_KEY_PATTERNS = ('api.key', 'api-key', 'password')


def _get_public_config(cfg: dict[str, Any]) -> dict[str, Any]:
    """Return config dict with masked/sensitive keys removed."""
    return {
        k: v for k, v in cfg.items()
        if not cfg.get(f"{k}.masked")                           # metadata-driven
        and not any(p in k for p in _SENSITIVE_KEY_PATTERNS)   # pattern-based safety net
    }


class StateResponse(BaseModel):
    """Response model for application state"""
    hasInternet: Optional[bool] = None
    publicConfig: Optional[dict[str, Any]] = None


class ConfigSetResponse(BaseModel):
    """Response for config set operation"""
    result: str


class ConfigDeleteResponse(BaseModel):
    """Response for config delete operation"""
    result: str


# Only plugin settings can be deleted: plugins re-register their keys with the default value (or the
# environment variable) on startup, whereas core settings have no such fallback.
DELETABLE_KEY_PREFIX = "plugin."


# Helper functions

def has_internet() -> bool:
    """Check if internet connection is available"""
    # Simple check - can be enhanced later
    import socket
    try:
        socket.create_connection(("8.8.8.8", 53), timeout=3)
        return True
    except OSError:
        return False


# API Endpoints

@router.get("/list", response_model=dict)
async def list_config(
    project: Optional[str] = None,
    user: dict = Depends(require_authenticated_user)
) -> dict:
    """
    List all configuration values, optionally merged with project-specific overrides.

    If project is provided, project-level config keys override global defaults.
    Requires authentication.
    """
    config_data = config.load(apply_masks=True)
    if project:
        try:
            from ..lib.utils.project_utils import project_config_get_all
            from ..config import get_settings
            overrides = project_config_get_all(get_settings().db_dir, project)
            if overrides:
                for k, v in overrides.items():
                    if config_data.get(f"{k}.masked") is True:
                        overrides[k] = MASKED_SENTINEL
                config_data = {**config_data, **overrides}
        except Exception:
            logger.warning("project_config_get_all failed; ignoring project param")
    return config_data


@router.get("/get/{key}")
async def get_config_value_endpoint(
    key: str,
    user: dict = Depends(require_authenticated_user)
) -> Any:
    """
    Get a specific configuration value by key.

    Returns the value associated with the key.
    Requires authentication.
    """
    if not key:
        raise HTTPException(status_code=400, detail="Invalid or empty key")

    config_data = config.load()

    if key not in config_data:
        raise HTTPException(status_code=404, detail=f"Key '{key}' not found")

    if config_data.get(f"{key}.masked") is True and config_data[key] not in (None, ""):
        return MASKED_SENTINEL

    return config_data[key]


class ConfigMetadataResponse(BaseModel):
    """Metadata for a config key."""
    key: str
    type: Optional[str] = None
    values: Optional[list[Any]] = None
    description: Optional[str] = None
    masked: bool = False
    format: Optional[str] = None


@router.get("/metadata/{key}", response_model=ConfigMetadataResponse)
async def get_config_metadata_endpoint(
    key: str,
    user: dict = Depends(require_authenticated_user)
) -> ConfigMetadataResponse:
    """Get metadata (type, allowed values, description, masked, format) for a config key. Requires authentication."""
    from ..config import get_settings
    settings = get_settings()
    meta = get_config_metadata(key, settings.db_dir)
    return ConfigMetadataResponse(key=key, **meta)


@router.post("/set", response_model=ConfigSetResponse)
async def set_config(
    request_data: ConfigSetRequest,
    user: dict = Depends(require_admin_user)
):
    """
    Set a configuration value.

    Requires the admin role: configuration values include service URLs and shared API keys, so
    changing them affects all users.
    """
    if not request_data.key:
        raise HTTPException(status_code=400, detail="Missing 'key' in request")

    if request_data.value == MASKED_SENTINEL:
        raise HTTPException(status_code=400, detail="Cannot save masked sentinel value")

    success, message = config.set(
        request_data.key,
        request_data.value,
        value_type=request_data.value_type,
        allowed_values=request_data.allowed_values,
        description=request_data.description,
        masked=request_data.masked,
        value_format=request_data.value_format,
    )

    if not success:
        raise HTTPException(status_code=400, detail=message)

    logger.info(f"User {user['username']} set config {request_data.key}")

    return ConfigSetResponse(result="OK")


@router.delete("/{key}", response_model=ConfigDeleteResponse)
async def delete_config(
    key: str,
    user: dict = Depends(require_admin_user)
) -> ConfigDeleteResponse:
    """
    Delete a plugin configuration value together with its type, allowed values and description.

    Requires the admin role. Only keys starting with "plugin." can be deleted. The plugin registers
    the key again with its default value (or the environment variable) on the next server start;
    until then, code reading the key gets no value. The ".masked" flag is kept.
    """
    if not key.startswith(DELETABLE_KEY_PREFIX):
        raise HTTPException(status_code=400, detail=f"Only keys starting with '{DELETABLE_KEY_PREFIX}' can be deleted")

    if key.endswith(METADATA_SUFFIXES):
        raise HTTPException(status_code=400, detail="Metadata keys cannot be deleted separately")

    if key not in config.load():
        raise HTTPException(status_code=404, detail=f"Key '{key}' not found")

    success, message = config.delete(key, with_metadata=True)
    if not success:
        raise HTTPException(status_code=400, detail=message)

    logger.info(f"User {user['username']} deleted config {key}")

    return ConfigDeleteResponse(result="OK")


@router.get("/state", response_model=StateResponse)
async def get_state():
    """
    Get application state information.

    Returns internet connectivity and all non-sensitive config values (publicConfig).
    This is the only config endpoint that does not require authentication.
    Sensitive config keys (API keys, passwords) are excluded from publicConfig.
    """
    return StateResponse(
        hasInternet=has_internet(),
        publicConfig=_get_public_config(config.load()),
    )
