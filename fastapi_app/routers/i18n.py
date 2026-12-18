"""
Translation catalogs of the server, the active backend plugins and this instance (#1227, #1261).

The browser loads them at startup, next to the frontend catalogs (``app/src/modules/i18n.js``), to
translate the codes of server messages and the strings of frontend extensions. The catalogs and the
list of locales are served without authentication, since the login dialog is translated too. The
inventory of the catalogs (``/sources``) is for the translation tools. See ``fastapi_app/lib/i18n/``.
"""

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from ..lib.core.dependencies import require_translator_or_admin
from ..lib.i18n.catalog import FALLBACK_LOCALE, FlatCatalog, catalog_sources, is_locale, load_catalog
from ..lib.i18n.instance_layer import list_instance_locales, read_instance_catalog
from ..lib.i18n.sources import list_sources, shipped_locales, summarize_sources
from ..lib.plugins.plugin_manager import PluginManager
from ..lib.plugins.plugin_registry import PluginRegistry
from ..lib.plugins.plugin_state import InstalledPlugin

router = APIRouter(prefix="/i18n", tags=["i18n"])


def get_plugin_registry() -> PluginRegistry:
    """The plugin registry (dependency, so tests can replace it)."""
    return PluginManager.get_instance().registry


def get_installed_plugins() -> dict[str, InstalledPlugin]:
    """The plugins installed at runtime, by id (dependency, so tests can replace it)."""
    return {plugin.id: plugin for plugin in PluginManager.get_instance().state_store.read().installed}


@router.get("/catalogs/{locale}", response_model=dict[str, str])
def get_catalog(locale: str, registry: PluginRegistry = Depends(get_plugin_registry)) -> FlatCatalog:
    """
    The messages of a locale from the server and the active backend plugins, with flat
    `<namespace>:<key>` keys (`server:...`, `plugin.<id>:...`), and the messages of this instance's
    catalogs in any namespace, which take precedence; empty if there are none.
    """
    if not is_locale(locale):
        raise HTTPException(status_code=400, detail=f"Not a locale code: {locale}")
    catalog = load_catalog(locale, catalog_sources(registry))
    catalog.update(read_instance_catalog(locale))
    return catalog


class LocalesResponse(BaseModel):
    """The locales the language chooser offers."""

    locales: list[str] = Field(description="Locale codes, English first: those of the shipped catalogs and of this instance's catalogs")


@router.get("/locales", response_model=LocalesResponse)
def get_locales(registry: PluginRegistry = Depends(get_plugin_registry)) -> LocalesResponse:
    """The locales that have a catalog: shipped with the application or a plugin, or of this instance."""
    locales = shipped_locales(list_sources(registry))
    locales += [locale for locale in list_instance_locales() if locale not in locales]
    if FALLBACK_LOCALE not in locales:
        locales.insert(0, FALLBACK_LOCALE)
    return LocalesResponse(locales=locales)


class LocaleSummaryModel(BaseModel):
    """How complete a locale of a catalog source is. Plural forms of one message count once."""

    messages: int = Field(description="English messages")
    translated: int
    reviewed: int
    draft: int = Field(description="Translated, not reviewed")
    outdated: int = Field(description="The English message changed since it was translated")
    missing: int = Field(description="Shown in English")
    instance: int = Field(description="Messages of this instance's catalog")


class CatalogSourceModel(BaseModel):
    """A namespace and the place of its catalog files."""

    namespace: str = Field(description="`common`, a frontend plugin name, `server` or `plugin.<id>`")
    origin: str = Field(description="`frontend`, `server` or `plugin`")
    label: str = Field(description="English name: the plugin name, or the namespace")
    plugin_id: str | None = None
    repository: str | None = Field(default=None, description="`owner/repo` on GitHub, null if unknown")
    path: str | None = Field(default=None, description="Path of the `locales` directory in the repository")
    locales: dict[str, LocaleSummaryModel]


class SourcesResponse(BaseModel):
    """The catalog sources and the locales they are summarized for."""

    locales: list[str] = Field(description="Locales other than English, shipped or of this instance")
    sources: list[CatalogSourceModel]


@router.get("/sources", response_model=SourcesResponse)
def get_sources(
    registry: PluginRegistry = Depends(get_plugin_registry),
    installed: dict[str, InstalledPlugin] = Depends(get_installed_plugins),
    user: dict[str, Any] = Depends(require_translator_or_admin),
) -> SourcesResponse:
    """The catalog sources of the frontend, the server and the backend plugins, with a summary per locale."""
    locales, summaries = summarize_sources(list_sources(registry, installed))
    return SourcesResponse(
        locales=locales,
        sources=[
            CatalogSourceModel(
                namespace=s.source.namespace, origin=s.source.origin, label=s.source.label, plugin_id=s.source.plugin_id,
                repository=s.source.repository, path=s.source.path,
                locales={locale: LocaleSummaryModel(**vars(summary)) for locale, summary in s.locales.items()},
            )
            for s in summaries
        ],
    )
