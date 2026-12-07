"""
Admin-configurable include/exclude filter for LLM models.

Not owned by any single provider plugin - it applies uniformly across every
registered provider (see registry.py), filtered against the same
"<Provider label>/<Model label>" string the frontend's default-model picker
shows (app/src/plugins/inference-settings/plugin.js), letting an admin block
expensive/premium models or restrict usage to e.g. only "flash" models
without needing to know each provider's internal model ids. It protects the
operator's shared API keys and is therefore not applied to providers running
on a user's own key (see model_access.passes_model_filter()).

Registered as flat `llm.*` config keys rather than `plugin.<name>.*` since
it isn't provider-specific - see docs/code-assistant/backend-plugins.md's
naming convention for plugin-owned keys, which this deliberately departs
from for that reason.
"""

import re

from fastapi_app.lib.plugins.plugin_tools import get_plugin_config
from fastapi_app.lib.utils.config_utils import get_config, split_pattern_list

INCLUDE_CONFIG_KEY = "llm.model-filter.include"
EXCLUDE_CONFIG_KEY = "llm.model-filter.exclude"
INCLUDE_ENV_VAR = "LLM_MODEL_FILTER_INCLUDE"
EXCLUDE_ENV_VAR = "LLM_MODEL_FILTER_EXCLUDE"

PATTERN_SYNTAX = (
    'Comma-separated regular expressions (enclose a pattern containing a comma in double quotes) matched (substring search) against '
    'each model\'s "<Provider>/<Model>" label (as shown in the frontend default-model picker). '
)

_registered = False


def _ensure_registered() -> None:
    """
    Seed the config keys (env var fallback + description metadata) exactly
    once per process. get_plugin_config() writes to config.json on every
    call (atomic write + file lock), so - like every other plugin config key
    in this codebase - it must be registered once, not re-invoked on every
    read; the getters read the live value via get_config() afterwards, so a
    config.json edit still takes effect without a restart.
    """
    global _registered
    if not _registered:
        get_plugin_config(
            INCLUDE_CONFIG_KEY,
            INCLUDE_ENV_VAR,
            default="",
            value_format="regex-list",
            description=PATTERN_SYNTAX + "If non-empty, only models matching at least one pattern are listed or usable with the shared API keys (models of providers running on a user's own key are not filtered); empty means no include filtering.",
        )
        get_plugin_config(
            EXCLUDE_CONFIG_KEY,
            EXCLUDE_ENV_VAR,
            default="",
            value_format="regex-list",
            description=PATTERN_SYNTAX + "Models matching at least one pattern are neither listed nor usable with the shared API keys, even if they match an include pattern (models of providers running on a user's own key are not filtered); empty means nothing is excluded.",
        )
        _registered = True


def reset_registration() -> None:
    """Reset the one-time registration guard. For tests only."""
    global _registered
    _registered = False


def parse_patterns(raw: str) -> list[re.Pattern[str]]:
    """
    Compile the regexes of a comma-separated list, the `regex-list` value format
    (see config_utils.split_pattern_list()): `flash, ^gpt-4`, with a pattern that
    contains a comma enclosed in double quotes (`"a{1,3}"`).
    """
    patterns, _ = split_pattern_list(raw)
    return [re.compile(pattern) for pattern in patterns]


def get_include_patterns() -> list[re.Pattern[str]]:
    """The currently configured include patterns (empty means no include filtering)."""
    _ensure_registered()
    return parse_patterns(get_config().get(INCLUDE_CONFIG_KEY, ""))


def get_exclude_patterns() -> list[re.Pattern[str]]:
    """The currently configured exclude patterns (empty means nothing is excluded)."""
    _ensure_registered()
    return parse_patterns(get_config().get(EXCLUDE_CONFIG_KEY, ""))


def has_model_filter() -> bool:
    """True if any include or exclude pattern is configured."""
    return bool(get_include_patterns() or get_exclude_patterns())


def is_model_allowed(label: str) -> bool:
    """
    True if `label` (a "<Provider>/<Model>" string) matches no exclude
    pattern and - if include patterns are configured - at least one include
    pattern. Matching is a substring search (`re.search`), not a full match,
    so a pattern like "flash" matches any label containing it.
    """
    if any(pattern.search(label) for pattern in get_exclude_patterns()):
        return False
    include = get_include_patterns()
    return not include or any(pattern.search(label) for pattern in include)
