"""
Print the directories of the backend plugins outside ``fastapi_app/plugins`` as a JSON array.

These are the plugins installed as packages (entry point group ``pte.plugins``) and the
plugins below the directories of ``FASTAPI_PLUGIN_PATHS``, found the way the server finds
them (``fastapi_app/lib/plugins/plugin_paths.py``), without importing them. The ``plugins``
build step reads their frontend extensions (``<plugin dir>/extensions/*.js``) into
``plugin-deps.json`` (``scripts/build/lib/plugin-deps.js``).

Usage: uv run python scripts/build/lib/backend-plugin-dirs.py
"""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent.parent.parent))

from fastapi_app.lib.plugins.plugin_paths import (  # noqa: E402
    find_external_plugins,
    get_external_plugin_dirs,
    get_installed_plugin_dirs,
)


def main() -> None:
    """Print the plugin directories, external ones first, then installed ones."""
    dirs: list[Path] = [plugin for base in get_external_plugin_dirs() for plugin in find_external_plugins(base)]
    dirs.extend(get_installed_plugin_dirs())
    seen: set[Path] = set()
    unique: list[str] = []
    for directory in dirs:
        resolved = directory.resolve()
        if resolved not in seen:
            seen.add(resolved)
            unique.append(str(resolved))
    print(json.dumps(unique))


if __name__ == "__main__":
    main()
