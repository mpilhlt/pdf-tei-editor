"""
User preferences API: per-user settings that follow the user across browsers.

Every endpoint reads and changes only the preferences of the current user. Keys are namespaced
by the plugin that owns them (`<plugin>.<name>`, e.g. `inference-settings.favorites`); values
are JSON, at most 16 KB. See `fastapi_app/lib/user_preferences/store.py`.
"""

from fastapi import APIRouter, Depends, HTTPException

from ..lib.core.dependencies import require_authenticated_user
from ..lib.models.models_user_preferences import SetUserPreferenceRequest, UserPreferenceResponse
from ..lib.user_preferences.store import PreferenceError, UserPreferenceStore, get_user_preference_store

router = APIRouter(prefix="/users/me/preferences", tags=["users"])


def get_store() -> UserPreferenceStore:
    """The preference store (dependency, so tests can replace it)."""
    return get_user_preference_store()


@router.get("/{key}", response_model=UserPreferenceResponse)
def get_preference(
    key: str,
    user: dict = Depends(require_authenticated_user),
    store: UserPreferenceStore = Depends(get_store),
) -> UserPreferenceResponse:
    """A preference of the current user; `value` is null if it is not set."""
    try:
        return UserPreferenceResponse(key=key, value=store.get(user["username"], key))
    except PreferenceError as error:
        raise HTTPException(status_code=400, detail=str(error))


@router.put("/{key}", response_model=UserPreferenceResponse)
def set_preference(
    key: str,
    request: SetUserPreferenceRequest,
    user: dict = Depends(require_authenticated_user),
    store: UserPreferenceStore = Depends(get_store),
) -> UserPreferenceResponse:
    """Sets a preference of the current user; a null value deletes it."""
    try:
        store.put(user["username"], key, request.value)
    except PreferenceError as error:
        raise HTTPException(status_code=400, detail=str(error))
    return UserPreferenceResponse(key=key, value=request.value)


@router.delete("/{key}", response_model=UserPreferenceResponse)
def delete_preference(
    key: str,
    user: dict = Depends(require_authenticated_user),
    store: UserPreferenceStore = Depends(get_store),
) -> UserPreferenceResponse:
    """Deletes a preference of the current user."""
    try:
        store.delete(user["username"], key)
    except PreferenceError as error:
        raise HTTPException(status_code=400, detail=str(error))
    return UserPreferenceResponse(key=key, value=None)
