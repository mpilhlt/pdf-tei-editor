"""
Pydantic models of the user preferences API (`/api/v1/users/me/preferences`).
"""

from pydantic import BaseModel, Field, JsonValue


class UserPreferenceResponse(BaseModel):
    """A preference of the current user."""

    key: str = Field(description="Namespaced key, e.g. `inference-settings.favorites`")
    value: JsonValue = Field(description="The stored JSON value, or null if the preference is not set")


class SetUserPreferenceRequest(BaseModel):
    """The new value of a preference; null deletes it."""

    value: JsonValue
