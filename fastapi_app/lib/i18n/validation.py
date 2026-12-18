"""
Validation of translated messages (#1261), with the rules of ``scripts/build/check-i18n.js``:

- a translated key must have an English message (for a plural form that English lacks, ``_other``)
- a message uses the same ``{{placeholders}}`` as its English message; ``count`` is exempt, since a
  language may leave the number out of a plural form ("un fichier")

The translation plugin validates edits and drafts of a language model with it before they are saved.
"""

import re

from fastapi_app.lib.i18n.status import english_reference

_PLACEHOLDER = re.compile(r"\{\{\s*(\w+)\s*\}\}")
_PLURAL_SUFFIX = re.compile(r"_(zero|one|two|few|many|other)$")

PLURAL_CATEGORIES: tuple[str, ...] = ("zero", "one", "two", "few", "many", "other")
"""The plural categories of ``Intl.PluralRules``, in their usual order."""


def placeholders(message: str) -> list[str]:
    """The placeholder names of a message, sorted and without duplicates."""
    return sorted(set(_PLACEHOLDER.findall(message)))


def base_key(key: str) -> str:
    """The key without its plural suffix."""
    return _PLURAL_SUFFIX.sub("", key)


def plural_category(key: str) -> str | None:
    """The plural category of a key (``one`` for ``files_one``), None for a key without plural suffix."""
    match = _PLURAL_SUFFIX.search(key)
    return match.group(1) if match else None


def check_message(key: str, message: str, english: dict[str, str]) -> list[str]:
    """
    The problems of a translated message, empty if it is valid.

    Args:
        key: The key of the message (the same form as the keys of ``english``)
        message: The translated message
        english: The English catalog
    """
    reference = english_reference(key, english)
    if reference is None:
        return [f'"{key}" has no English message']
    problems: list[str] = []
    if not message.strip():
        problems.append(f'"{key}" is empty')
    expected = [name for name in placeholders(reference) if name != "count"]
    actual = [name for name in placeholders(message) if name != "count"]
    if expected != actual:
        problems.append(f'"{key}" has the placeholders {{{", ".join(actual)}}}, English {{{", ".join(expected)}}}')
    return problems


def plural_keys(key: str, categories: list[str]) -> list[str]:
    """
    The keys a locale needs for a plural message: ``<base>_<category>`` for each category of the locale
    (from ``Intl.PluralRules(locale).resolvedOptions().pluralCategories`` in the browser).
    """
    base = base_key(key)
    return [f"{base}_{category}" for category in PLURAL_CATEGORIES if category in categories]
