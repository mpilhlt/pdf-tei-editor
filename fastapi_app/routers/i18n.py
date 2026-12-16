"""
Translation catalogs of the server and of the active backend plugins (#1227).

The browser loads them at startup, next to the frontend catalogs (``app/src/modules/i18n.js``), to
translate the codes of server messages and the strings of frontend extensions. Served without
authentication, since the login dialog is translated too. See ``fastapi_app/lib/i18n/``.
"""

from fastapi import APIRouter, Depends, HTTPException

from ..lib.i18n.catalog import FlatCatalog, catalog_sources, is_locale, load_catalog
from ..lib.plugins.plugin_manager import PluginManager
from ..lib.plugins.plugin_registry import PluginRegistry

router = APIRouter(prefix="/i18n", tags=["i18n"])


def get_plugin_registry() -> PluginRegistry:
    """The plugin registry (dependency, so tests can replace it)."""
    return PluginManager.get_instance().registry


@router.get("/catalogs/{locale}", response_model=dict[str, str])
def get_catalog(locale: str, registry: PluginRegistry = Depends(get_plugin_registry)) -> FlatCatalog:
    """
    The messages of a locale from the server and the active backend plugins, with flat
    `<namespace>:<key>` keys (`server:...`, `plugin.<id>:...`); empty if there are none.
    """
    if not is_locale(locale):
        raise HTTPException(status_code=400, detail=f"Not a locale code: {locale}")
    return load_catalog(locale, catalog_sources(registry))
