"""
Inventory of the translation catalogs (#1261): which namespaces exist, where their files live in this
installation and upstream, and how complete each locale is.

Origins of a namespace:

- ``frontend``: ``common`` and the frontend plugins. Their files are in ``app/src`` of the repository,
  which the production image does not contain; ``npm run generate`` therefore writes the merged messages,
  the merged status entries and the repository path of each namespace (``sources.json``) to
  ``app/src/generated/locales/`` (and ``app/dist/locales/``), which this module reads.
- ``server``: ``fastapi_app/locales``.
- ``plugin``: a backend plugin, ``<plugin dir>/locales``; built in (this repository) or installed from
  another repository (``source`` in ``pte-plugin.json``, the repository it was installed from, or the
  repository of its ``readme`` URL).
"""

import json
import re
import threading
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal
from urllib.parse import urlparse

from fastapi_app.config import get_settings
from fastapi_app.lib.i18n.catalog import FALLBACK_LOCALE, SERVER_NAMESPACE, FlatCatalog, is_locale, plugin_namespace, read_catalog_file
from fastapi_app.lib.i18n.instance_layer import list_instance_locales, read_instance_catalog
from fastapi_app.lib.i18n.status import STATUS_DIR, DisplayState, StatusEntry, key_state, parse_status, read_status_file
from fastapi_app.lib.i18n.validation import base_key
from fastapi_app.lib.plugins.plugin_registry import PluginRecord, PluginRegistry
from fastapi_app.lib.plugins.plugin_state import InstalledPlugin

CORE_REPOSITORY = "mpilhlt/pdf-tei-editor"
"""The repository of the core catalogs."""

Origin = Literal["frontend", "server", "plugin"]

_GITHUB_PATH = re.compile(r"^/([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+)(?:/(?:tree|blob)/[^/]+(/.*)?)?/?$")


@dataclass(frozen=True)
class CatalogSource:
    """One namespace and the place of its catalog files."""

    namespace: str
    origin: Origin
    label: str
    """English name: the plugin name, or the namespace"""
    plugin_id: str | None = None
    repository: str | None = None
    """``owner/repo`` on GitHub, None if unknown"""
    path: str | None = None
    """Path of the ``locales`` directory in the repository, None if unknown"""
    directory: Path | None = None
    """The local ``locales`` directory; None for frontend namespaces (read from the generated catalogs)"""


@dataclass
class LocaleSummary:
    """How complete a locale of a namespace is. Plural forms of one message count once."""

    messages: int = 0
    """English messages"""
    translated: int = 0
    reviewed: int = 0
    draft: int = 0
    outdated: int = 0
    missing: int = 0
    instance: int = 0
    """Messages of the instance catalog (published on this instance)"""


@dataclass
class SourceSummary:
    """A catalog source with the summary of each locale."""

    source: CatalogSource
    locales: dict[str, LocaleSummary] = field(default_factory=dict)


# --- generated frontend catalogs -------------------------------------------------------------------

_flat_cache: dict[Path, tuple[float, dict[str, object]]] = {}
_flat_lock = threading.Lock()


def generated_locales_dir() -> Path | None:
    """
    The directory of the generated frontend catalogs: ``app/src/generated/locales`` or
    ``app/dist/locales``, whichever was written last; None if neither exists.
    """
    root = get_settings().project_root_dir / "app"
    candidates = [d for d in (root / "src" / "generated" / "locales", root / "dist" / "locales") if (d / "index.json").is_file()]
    if not candidates:
        return None
    return max(candidates, key=lambda d: (d / "index.json").stat().st_mtime)


def _read_json(path: Path) -> dict[str, object]:
    """A JSON object file, cached until it changes; empty if missing or invalid."""
    try:
        mtime = path.stat().st_mtime
    except OSError:
        return {}
    with _flat_lock:
        cached = _flat_cache.get(path)
        if cached and cached[0] == mtime:
            return cached[1]
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    result = data if isinstance(data, dict) else {}
    with _flat_lock:
        _flat_cache[path] = (mtime, result)
    return result


def _generated_catalog(locale: str) -> FlatCatalog:
    directory = generated_locales_dir()
    if directory is None:
        return {}
    return {k: v for k, v in _read_json(directory / f"{locale}.json").items() if isinstance(v, str)}


def _generated_status(locale: str) -> dict[str, StatusEntry]:
    directory = generated_locales_dir()
    if directory is None:
        return {}
    data = _read_json(directory / STATUS_DIR / f"{locale}.json")
    return parse_status({"keys": data}, "generated status") if data else {}


def _generated_locales() -> list[str]:
    directory = generated_locales_dir()
    locales = _read_json(directory / "index.json").get("locales") if directory else None
    return [str(locale) for locale in locales] if isinstance(locales, list) else [FALLBACK_LOCALE]


# --- sources ---------------------------------------------------------------------------------------


def parse_github_url(url: str) -> tuple[str, str] | None:
    """``(owner/repo, path)`` of a GitHub URL of a repository, a tree or a file; path may be ``""``."""
    parsed = urlparse(url)
    if parsed.netloc not in ("github.com", "www.github.com"):
        return None
    match = _GITHUB_PATH.match(parsed.path)
    if not match:
        return None
    return f"{match.group(1)}/{match.group(2)}", (match.group(3) or "").strip("/")


def _upstream_of_plugin(record: PluginRecord, installed: InstalledPlugin | None) -> tuple[str | None, str | None]:
    """Repository and ``locales`` path of a plugin that is not part of this repository."""
    manifest = record.manifest
    if manifest and manifest.source:
        parsed = parse_github_url(manifest.source)
        if parsed:
            return parsed[0], "/".join(p for p in (parsed[1], "locales") if p)
    repository: str | None = installed.repository if installed else None
    plugin_path: str | None = None
    if manifest and manifest.readme:
        parsed = parse_github_url(manifest.readme)
        if parsed and (repository is None or parsed[0] == repository):
            repository, plugin_path = parsed
    if repository is None or plugin_path is None or record.directory is None:
        return repository, None
    # the layout of the pte-plugins repository: plugins/<name>/src/<package>/
    package = record.directory.name
    parts = [plugin_path, "src", package, "locales"] if package.startswith("pte_plugin_") else [plugin_path, "locales"]
    return repository, "/".join(p for p in parts if p)


def list_sources(registry: PluginRegistry | None, installed: dict[str, InstalledPlugin] | None = None) -> list[CatalogSource]:
    """
    All catalog sources: the frontend namespaces, the server, then the backend plugins that have a
    ``locales`` directory (active or not).

    Args:
        registry: The plugin registry; None for the frontend and server catalogs only
        installed: Plugins installed at runtime, by id (from the plugin state)
    """
    settings = get_settings()
    root = settings.project_root_dir
    sources: list[CatalogSource] = []
    directory = generated_locales_dir()
    namespaces = _read_json(directory / "sources.json").get("namespaces") if directory else None
    if isinstance(namespaces, dict):
        for namespace, frontend_path in namespaces.items():
            sources.append(CatalogSource(namespace=namespace, origin="frontend", label=namespace, repository=CORE_REPOSITORY, path=str(frontend_path)))
    sources.append(CatalogSource(
        namespace=SERVER_NAMESPACE, origin="server", label="Server", repository=CORE_REPOSITORY,
        path="fastapi_app/locales", directory=settings.app_root_dir / "locales",
    ))
    if registry is None:
        return sources
    for record in registry.get_records():
        if record.directory is None or not (record.directory / "locales").is_dir() or record.metadata.get("hidden", False):
            continue
        locales_dir = record.directory / "locales"
        repository: str | None
        path: str | None
        try:
            relative = locales_dir.resolve().relative_to(root.resolve())
            repository, path = CORE_REPOSITORY, relative.as_posix()
        except ValueError:
            repository, path = _upstream_of_plugin(record, (installed or {}).get(record.id))
        sources.append(CatalogSource(
            namespace=plugin_namespace(record.id), origin="plugin", label=str(record.metadata.get("name", record.id)),
            plugin_id=record.id, repository=repository, path=path, directory=locales_dir,
        ))
    return sources


def find_source(sources: list[CatalogSource], namespace: str) -> CatalogSource | None:
    """The source of a namespace."""
    return next((source for source in sources if source.namespace == namespace), None)


# --- shipped catalogs ------------------------------------------------------------------------------


def _strip(namespace: str, flat: dict[str, object]) -> dict[str, object]:
    prefix = f"{namespace}:"
    return {key[len(prefix):]: value for key, value in flat.items() if key.startswith(prefix)}


def shipped_catalog(source: CatalogSource, locale: str) -> dict[str, str]:
    """The shipped messages of a source and locale, keyed by dotted path (without namespace)."""
    if not is_locale(locale):
        return {}
    if source.directory is None:
        flat: dict[str, object] = dict(_generated_catalog(locale))
    else:
        flat = dict(read_catalog_file(source.directory / f"{locale}.json", source.namespace))
    return {key: str(value) for key, value in _strip(source.namespace, flat).items()}


def shipped_status(source: CatalogSource, locale: str) -> dict[str, StatusEntry]:
    """The shipped review status entries of a source and locale, keyed by dotted path."""
    if not is_locale(locale) or locale == FALLBACK_LOCALE:
        return {}
    if source.directory is None:
        prefix = f"{source.namespace}:"
        return {key[len(prefix):]: entry for key, entry in _generated_status(locale).items() if key.startswith(prefix)}
    return read_status_file(source.directory, locale)


def shipped_locales(sources: list[CatalogSource]) -> list[str]:
    """The locales that have a shipped catalog in any source, English first."""
    locales = set(_generated_locales())
    for source in sources:
        if source.directory is not None and source.directory.is_dir():
            locales.update(path.stem for path in source.directory.glob("*.json") if is_locale(path.stem))
    return sorted(locales, key=lambda locale: (locale != FALLBACK_LOCALE, locale))


def summarize(source: CatalogSource, locale: str) -> LocaleSummary:
    """How complete the shipped catalog of a source is in a locale, and how many instance messages it has."""
    english = shipped_catalog(source, FALLBACK_LOCALE)
    translated = shipped_catalog(source, locale)
    status = shipped_status(source, locale)
    rank: dict[DisplayState, int] = {"reviewed": 0, "draft": 1, "outdated": 2, "missing": 3}
    groups: dict[str, DisplayState] = {}
    for key in english:
        groups.setdefault(base_key(key), "missing")
    for key in translated:
        base = base_key(key)
        if base not in groups:
            continue
        state = key_state(key, translated, english, status)
        current = groups[base]
        groups[base] = state if current == "missing" or rank[state] > rank[current] else current
    summary = LocaleSummary(messages=len(groups))
    for state in groups.values():
        setattr(summary, state, getattr(summary, state) + 1)
    summary.translated = summary.messages - summary.missing
    summary.instance = len(read_instance_catalog(locale, source.namespace)) if locale != FALLBACK_LOCALE else 0
    return summary


def summarize_sources(sources: list[CatalogSource]) -> tuple[list[str], list[SourceSummary]]:
    """The locales (shipped and of this instance, without English) and the summary of every source in each."""
    locales = [locale for locale in shipped_locales(sources) if locale != FALLBACK_LOCALE]
    locales += [locale for locale in list_instance_locales() if locale not in locales]
    return locales, [SourceSummary(source=source, locales={locale: summarize(source, locale) for locale in locales}) for source in sources]
