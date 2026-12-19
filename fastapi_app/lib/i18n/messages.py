"""
Messages for users that the browser can translate (#1227, strategy S3 of
docs/history/2026-12/2026-12-16-i18n-design.md).

A message is sent as a code, its parameters and the English text:

    {"code": "files.not_found", "params": {"file_id": "abc"}, "message": "File not found: abc"}

The browser shows the message of the code in the user's locale and falls back to ``message``
(``app/src/modules/i18n.js``, ``translateServerMessage()``). The CLI, logs and API clients read
``message``. A code without ``:`` is a key of the ``server`` namespace (``fastapi_app/locales``);
a backend plugin uses the full key, ``plugin.<id>:<key>``.

Raise an error for the user with :func:`user_error`:

    raise user_error(404, "files.not_found", file_id=file_id)
"""

import re

from fastapi import HTTPException
from pydantic import BaseModel, Field

from fastapi_app.lib.i18n.catalog import FALLBACK_LOCALE, SERVER_NAMESPACE, FlatCatalog, builtin_catalog_sources, catalog_sources, load_catalog

ParamValue = str | int | float | bool | None
"""A value of a message parameter."""

_PLACEHOLDER = re.compile(r"\{\{\s*(\w+)\s*\}\}")


class UserMessage(BaseModel):
    """A message for the user: a catalog key, its parameters and the English text."""

    code: str = Field(description="Catalog key; without ':' a key of the 'server' namespace, e.g. 'files.not_found'")
    params: dict[str, ParamValue] = Field(default_factory=dict, description="Values of the placeholders; a numeric 'count' selects the plural form")
    message: str = Field(description="The message in English, for clients that do not translate")


def message_key(code: str) -> str:
    """The catalog key of a code: ``server:<code>`` unless it names a namespace."""
    return code if ":" in code else f"{SERVER_NAMESPACE}:{code}"


def interpolate(message: str, params: dict[str, ParamValue]) -> str:
    """Replace ``{{name}}`` placeholders; placeholders without a value stay as they are."""

    def replace(match: re.Match[str]) -> str:
        value = params.get(match.group(1))
        return match.group(0) if value is None else str(value)

    return _PLACEHOLDER.sub(replace, message)


def _english_catalog() -> FlatCatalog:
    """The English catalog of the core and of all plugins, active or not."""
    registry = None
    try:
        from fastapi_app.lib.plugins.plugin_manager import PluginManager

        registry = PluginManager.get_instance().registry
    except Exception:  # noqa: BLE001 - outside the server (CLI, tests): no registry
        registry = None
    if registry is None or not registry.get_records():
        # outside the server (CLI, tests), no plugins were discovered: the built-in ones
        return load_catalog(FALLBACK_LOCALE, builtin_catalog_sources())
    return load_catalog(FALLBACK_LOCALE, catalog_sources(registry, active_only=False))


def render_english(code: str, params: dict[str, ParamValue], catalog: FlatCatalog | None = None) -> str:
    """The English text of a message (see :func:`find_english`); the code itself if the catalog has none."""
    text = find_english(code, params, catalog)
    return code if text is None else text


def find_english(code: str, params: dict[str, ParamValue], catalog: FlatCatalog | None = None) -> str | None:
    """
    The English text of a message: the plural form ``_one`` for ``count == 1``, else ``_other``,
    then the plain key; None if the catalog has none of them.
    """
    catalog = _english_catalog() if catalog is None else catalog
    key = message_key(code)
    count = params.get("count")
    candidates = [key]
    if isinstance(count, (int, float)) and not isinstance(count, bool):
        candidates = [f"{key}_one" if count == 1 else f"{key}_other", f"{key}_other", key]
    for candidate in candidates:
        if candidate in catalog:
            return interpolate(catalog[candidate], params)
    return None


def user_message(code: str, params: dict[str, ParamValue] | None = None, catalog: FlatCatalog | None = None) -> UserMessage:
    """A message with its English text rendered from the catalogs (by default those of the core and all plugins)."""
    params = params or {}
    return UserMessage(code=code, params=params, message=render_english(code, params, catalog))


def user_error(status_code: int, code: str, /, **params: ParamValue) -> HTTPException:
    """An HTTPException whose ``detail`` is a :class:`UserMessage`; the keyword arguments are the message parameters."""
    return HTTPException(status_code=status_code, detail=user_message(code, params).model_dump())


def detail_message(detail: object) -> str | UserMessage:
    """
    The message of an HTTP error ``detail``, e.g. for a job error made from it: a :class:`UserMessage`
    for a detail with a code (``user_error()``; for a detail whose code is a condition, such as
    ``secret_required``, the message of its ``message_code``), else its text.
    """
    if not isinstance(detail, dict):
        return str(detail)
    fields: dict[str, object] = {str(k): v for k, v in detail.items()}
    code, message_code, raw_params = fields.get("code"), fields.get("message_code"), fields.get("params")
    if not isinstance(code, str):
        return str(fields.get("message") or detail)
    if isinstance(message_code, str):
        code = message_code
    params: dict[str, ParamValue] = {}
    if isinstance(raw_params, dict):
        params = {str(k): v for k, v in raw_params.items() if v is None or isinstance(v, (str, int, float, bool))}
    return UserMessage(code=code, params=params, message=str(fields.get("message") or code))
