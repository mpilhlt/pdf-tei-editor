"""
Translation catalogs of the server and of the backend plugins (#1227).

The files use the same format as the frontend catalogs (``app/src/modules/i18n.js``): i18next JSON v4,
nested objects whose leaves are messages, ``{{name}}`` placeholders, plural forms ``<key>_one``,
``<key>_other`` etc. Each file is one namespace:

- ``fastapi_app/locales/<locale>.json``: namespace ``server``
- ``<plugin dir>/locales/<locale>.json``: namespace ``plugin.<plugin id>``, for the plugin's server
  messages and the strings of its frontend extensions

The server renders only English (the fallback text of a :class:`~fastapi_app.lib.i18n.messages.UserMessage`);
the browser gets the catalogs of its locale from ``GET /api/v1/i18n/catalogs/{locale}`` and translates there.
"""

import functools
import json
import logging
import re
import threading
from pathlib import Path

from fastapi_app.lib.plugins.plugin_paths import get_installed_plugin_ids
from fastapi_app.lib.plugins.plugin_registry import PluginRegistry

logger = logging.getLogger(__name__)

FALLBACK_LOCALE = "en"
"""The source locale: every key exists in English."""

SERVER_NAMESPACE = "server"
"""Namespace of the core server catalogs."""

LOCALE_PATTERN = re.compile(r"[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*")
"""A BCP 47 locale code as used in file names: ``de``, ``pt-BR``, ``zh-Hans``."""

CORE_LOCALES_DIR = Path(__file__).resolve().parent.parent.parent / "locales"
"""``fastapi_app/locales``"""

NestedCatalog = dict[str, "str | NestedCatalog"]
"""A catalog as written in the JSON files."""

FlatCatalog = dict[str, str]
"""A catalog with ``<namespace>:<a.b.c>`` keys."""


class CatalogError(ValueError):
    """A catalog file that cannot be used."""


def plugin_namespace(plugin_id: str) -> str:
    """The namespace of a backend plugin's catalogs."""
    return f"plugin.{plugin_id}"


def is_locale(value: str) -> bool:
    """Whether a value is a locale code that may name a catalog file."""
    return LOCALE_PATTERN.fullmatch(value) is not None


def flatten_catalog(namespace: str, catalog: NestedCatalog, source: str = "") -> FlatCatalog:
    """
    Flatten a nested catalog into ``<namespace>:<path>`` keys.

    Raises:
        CatalogError: if a value is neither a string nor an object, or a key contains ``:``
    """
    flat: FlatCatalog = {}

    def walk(node: NestedCatalog, prefix: str) -> None:
        for key, value in node.items():
            if ":" in key:
                raise CatalogError(f'{source or namespace}: key "{prefix}{key}" contains ":"')
            path = prefix + key
            if isinstance(value, str):
                flat[f"{namespace}:{path}"] = value
            elif isinstance(value, dict):
                walk(value, path + ".")
            else:
                raise CatalogError(f'{source or namespace}: the value of "{path}" must be a string or an object')

    walk(catalog, "")
    return flat


_cache: dict[Path, tuple[float, FlatCatalog]] = {}
_cache_lock = threading.Lock()


def read_catalog_file(path: Path, namespace: str) -> FlatCatalog:
    """
    The flattened content of a catalog file, cached until the file changes; empty if it does not exist
    or cannot be read (logged).
    """
    try:
        mtime = path.stat().st_mtime
    except OSError:
        return {}
    with _cache_lock:
        cached = _cache.get(path)
        if cached and cached[0] == mtime:
            return cached[1]
    try:
        nested = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(nested, dict):
            raise CatalogError(f"{path}: must contain a JSON object")
        flat = flatten_catalog(namespace, nested, str(path))
    except (OSError, ValueError) as error:
        logger.error(f"Cannot read the catalog {path}: {error}")
        return {}
    with _cache_lock:
        _cache[path] = (mtime, flat)
    return flat


def catalog_sources(registry: PluginRegistry | None, active_only: bool = True) -> list[tuple[str, Path]]:
    """
    The ``locales`` directories with their namespace: the core first, then the plugins.

    Args:
        registry: The plugin registry; None for the core catalogs only
        active_only: Leave out the plugins that are not active
    """
    sources: list[tuple[str, Path]] = [(SERVER_NAMESPACE, CORE_LOCALES_DIR)]
    if registry is None:
        return sources
    for record in registry.get_records():
        if record.directory is None or (active_only and not registry.is_active(record.id)):
            continue
        sources.append((plugin_namespace(record.id), record.directory / "locales"))
    return sources


@functools.cache
def builtin_catalog_sources() -> list[tuple[str, Path]]:
    """
    The ``locales`` directories of the core, of the built-in plugins and of the installed plugins
    (entry point group ``pte.plugins``, e.g. those of the pte-plugins repository), without a plugin
    registry (CLI, tests). A built-in plugin's id is taken to be its directory name with ``-`` for
    ``_``, an installed plugin's id is its entry point name. Computed once per process.
    """
    plugins_dir = Path(__file__).resolve().parents[2] / "plugins"
    sources: list[tuple[str, Path]] = [(SERVER_NAMESPACE, CORE_LOCALES_DIR)]
    for directory in sorted(plugins_dir.iterdir()) if plugins_dir.is_dir() else []:
        if (directory / "locales").is_dir():
            sources.append((plugin_namespace(directory.name.replace("_", "-")), directory / "locales"))
    for plugin_id, directory in get_installed_plugin_ids():
        if (directory / "locales").is_dir():
            sources.append((plugin_namespace(plugin_id), directory / "locales"))
    return sources


def load_catalog(locale: str, sources: list[tuple[str, Path]]) -> FlatCatalog:
    """
    The merged catalog of one locale from the given sources; empty for an invalid locale code.
    """
    if not is_locale(locale):
        return {}
    catalog: FlatCatalog = {}
    for namespace, directory in sources:
        catalog.update(read_catalog_file(directory / f"{locale}.json", namespace))
    return catalog
