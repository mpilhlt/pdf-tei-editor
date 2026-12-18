"""
Catalogs of this instance (#1261): translations that are used on the instance before, or instead of,
being shipped with the application or a plugin.

Files: ``<data root>/locales/<namespace>/<locale>.json``, in the format of the shipped catalogs (nested
i18next JSON v4). Any namespace can have them: ``common``, a frontend plugin, ``server`` or
``plugin.<id>``. ``GET /api/v1/i18n/catalogs/{locale}`` serves them over the shipped catalogs, and
``GET /api/v1/i18n/locales`` offers their locales in the language chooser. The translation plugin
writes them ("Publish on this instance"); nothing in the core does.
"""

import json
import os
import re
import tempfile
import threading
from pathlib import Path

from fastapi_app.config import get_settings
from fastapi_app.lib.i18n.catalog import FALLBACK_LOCALE, FlatCatalog, NestedCatalog, is_locale, read_catalog_file

NAMESPACE_PATTERN = re.compile(r"[a-z0-9][a-z0-9._-]*")
"""A namespace as used for a directory name: ``common``, ``trash``, ``server``, ``plugin.grobid``."""

_write_lock = threading.Lock()


class InstanceCatalogError(ValueError):
    """An instance catalog cannot be written."""


def instance_locales_dir() -> Path:
    """``<data root>/locales``"""
    return get_settings().data_root / "locales"


def is_namespace(value: str) -> bool:
    """Whether a value is a namespace that may name a directory."""
    return NAMESPACE_PATTERN.fullmatch(value) is not None and ".." not in value


def _check(namespace: str, locale: str) -> None:
    if not is_namespace(namespace):
        raise InstanceCatalogError(f"Not a namespace: {namespace}")
    if not is_locale(locale):
        raise InstanceCatalogError(f"Not a locale code: {locale}")
    if locale == FALLBACK_LOCALE:
        raise InstanceCatalogError("The English catalogs are the source and cannot be replaced on an instance")


def _namespace_dirs() -> list[Path]:
    root = instance_locales_dir()
    if not root.is_dir():
        return []
    return sorted(path for path in root.iterdir() if path.is_dir() and is_namespace(path.name))


def list_instance_locales() -> list[str]:
    """The locales that have an instance catalog in any namespace, sorted."""
    locales: set[str] = set()
    for directory in _namespace_dirs():
        for path in directory.glob("*.json"):
            if is_locale(path.stem) and path.stem != FALLBACK_LOCALE:
                locales.add(path.stem)
    return sorted(locales)


def list_instance_namespaces(locale: str) -> list[str]:
    """The namespaces that have an instance catalog of a locale."""
    if not is_locale(locale):
        return []
    return [directory.name for directory in _namespace_dirs() if (directory / f"{locale}.json").is_file()]


def read_instance_catalog(locale: str, namespace: str | None = None) -> FlatCatalog:
    """
    The instance messages of a locale with flat ``<namespace>:<path>`` keys: of one namespace, or of
    all; empty if there are none.
    """
    if not is_locale(locale) or locale == FALLBACK_LOCALE:
        return {}
    catalog: FlatCatalog = {}
    for directory in _namespace_dirs():
        if namespace is None or directory.name == namespace:
            catalog.update(read_catalog_file(directory / f"{locale}.json", directory.name))
    return catalog


def unflatten(messages: dict[str, str]) -> NestedCatalog:
    """
    A nested catalog from messages keyed by dotted path, in the given order.

    Raises:
        InstanceCatalogError: if a path is both a message and the parent of another one
    """
    nested: NestedCatalog = {}
    for path, message in messages.items():
        parts = path.split(".")
        node = nested
        for part in parts[:-1]:
            child = node.setdefault(part, {})
            if isinstance(child, str):
                raise InstanceCatalogError(f'"{path}": "{part}" is a message, not a group')
            node = child
        if isinstance(node.get(parts[-1]), dict):
            raise InstanceCatalogError(f'"{path}" is a group of messages')
        node[parts[-1]] = message
    return nested


def write_instance_catalog(namespace: str, locale: str, messages: dict[str, str]) -> None:
    """
    Replace the instance catalog of a namespace and locale; an empty ``messages`` deletes it.

    Args:
        namespace: The namespace, e.g. ``trash`` or ``plugin.grobid``
        locale: The locale code; not English
        messages: The messages by dotted path (without namespace), in the order to write

    Raises:
        InstanceCatalogError: for an invalid namespace, locale or message structure
    """
    _check(namespace, locale)
    if not messages:
        delete_instance_catalog(namespace, locale)
        return
    if any(not isinstance(message, str) for message in messages.values()):
        raise InstanceCatalogError("Messages must be strings")
    text = json.dumps(unflatten(messages), ensure_ascii=False, indent=1) + "\n"
    directory = instance_locales_dir() / namespace
    with _write_lock:
        directory.mkdir(parents=True, exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=directory, suffix=".tmp")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as handle:
                handle.write(text)
            os.replace(tmp, directory / f"{locale}.json")
        except BaseException:
            Path(tmp).unlink(missing_ok=True)
            raise


def delete_instance_catalog(namespace: str, locale: str) -> bool:
    """Delete the instance catalog of a namespace and locale. Returns whether there was one."""
    _check(namespace, locale)
    path = instance_locales_dir() / namespace / f"{locale}.json"
    with _write_lock:
        if not path.is_file():
            return False
        path.unlink()
        try:
            path.parent.rmdir()
        except OSError:
            pass  # other locales remain
        return True
