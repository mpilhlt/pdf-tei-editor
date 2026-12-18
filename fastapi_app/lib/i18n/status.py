"""
Review status of translations (#1261).

Next to a catalog ``<dir>/<locale>.json``, the file ``<dir>/status/<locale>.json`` records the state
of each translated key and the English message it was translated from:

    {"keys": {
     "confirm.empty": {"state": "reviewed", "source": "Delete all files permanently?"}
    }}

A key of the catalog without an entry counts as ``draft``; a key whose ``source`` differs from the
current English message is ``outdated``. English catalogs have no status file. The JavaScript side
(``scripts/build/lib/catalog-status.js``) reads and checks the same files; ``npm run generate`` merges
the status files of the frontend catalogs into ``locales/status/<locale>.json`` of its output, with
flat ``<namespace>:<path>`` keys.
"""

import json
import logging
import re
from pathlib import Path
from typing import Literal, TypedDict

logger = logging.getLogger(__name__)

STATUS_DIR = "status"
"""Directory of the status files inside a ``locales`` directory."""

KeyState = Literal["draft", "reviewed"]
"""A state that a status file records."""

DisplayState = Literal["missing", "draft", "reviewed", "outdated"]
"""The state of a key as the translation editor shows it."""

KEY_STATES: tuple[KeyState, ...] = ("draft", "reviewed")

_PLURAL_SUFFIX = re.compile(r"_(zero|one|two|few|many|other)$")


class StatusEntry(TypedDict):
    """The review status of one translated key."""

    state: KeyState
    source: str


class StatusError(ValueError):
    """A status file that does not have the expected format."""


def parse_status(content: object, name: str) -> dict[str, StatusEntry]:
    """
    The entries of a status file by dotted path (without namespace).

    Raises:
        StatusError: if the content does not have the status file format
    """
    if not isinstance(content, dict):
        raise StatusError(f"{name}: must contain a JSON object")
    keys = content.get("keys")
    if not isinstance(keys, dict):
        raise StatusError(f'{name}: "keys" must be an object')
    entries: dict[str, StatusEntry] = {}
    for key, entry in keys.items():
        state = entry.get("state") if isinstance(entry, dict) else None
        source = entry.get("source") if isinstance(entry, dict) else None
        if state not in KEY_STATES:
            raise StatusError(f'{name}: "{key}" has the state {json.dumps(state)}, expected one of {", ".join(KEY_STATES)}')
        if not isinstance(source, str):
            raise StatusError(f'{name}: "{key}" needs the English "source" message')
        entries[key] = StatusEntry(state=state, source=source)
    return entries


def read_status_file(locales_dir: Path, locale: str) -> dict[str, StatusEntry]:
    """
    The status entries of a locale in a ``locales`` directory, by dotted path; empty if there is no
    status file or it cannot be read (logged).
    """
    path = locales_dir / STATUS_DIR / f"{locale}.json"
    if not path.is_file():
        return {}
    try:
        return parse_status(json.loads(path.read_text(encoding="utf-8")), str(path))
    except (OSError, ValueError) as error:
        logger.error(f"Cannot read the status file {path}: {error}")
        return {}


def serialize_status(entries: dict[str, StatusEntry]) -> str:
    """
    The text of a status file: one line per key in the given order, as ``serializeStatus()`` of
    ``scripts/build/lib/catalog-status.js`` writes it, so that a change of one key changes one line.
    """
    if not entries:
        return '{"keys": {}}\n'
    lines = [f" {json.dumps(key, ensure_ascii=False)}: {json.dumps({'state': entry['state'], 'source': entry['source']}, ensure_ascii=False, separators=(',', ':'))}" for key, entry in entries.items()]
    return '{"keys": {\n' + ",\n".join(lines) + "\n}}\n"


def english_reference(key: str, english: dict[str, str]) -> str | None:
    """
    The English message a translated key corresponds to: the same key, or for a plural form that English
    does not have (``_few``), the ``_other`` form.
    """
    if key in english:
        return english[key]
    return english.get(_PLURAL_SUFFIX.sub("_other", key))


def key_state(key: str, translated: dict[str, str], english: dict[str, str], status: dict[str, StatusEntry]) -> DisplayState:
    """
    The state of a key of a locale.

    Args:
        key: The key (any consistent form: dotted path or flat ``<namespace>:<path>``)
        translated: The catalog of the locale
        english: The English catalog
        status: The status entries of the locale
    """
    if key not in translated:
        return "missing"
    entry = status.get(key)
    if entry is None:
        return "draft"
    reference = english_reference(key, english)
    if reference is not None and reference != entry["source"]:
        return "outdated"
    return entry["state"]
