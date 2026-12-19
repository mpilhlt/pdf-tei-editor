# Demo image always has all plugins

The demo container lacked the archival-edition plugin, so the letter `schlote-letter-1906` of the demo data (variant `archival-edition`) opened without its plugin.

## Cause

The `demo` stage was `production` plus demo data, so its plugins were those of the `builder` stage, selected by the build argument `PTE_PLUGIN_EXTRAS` (default `default`, which does not contain archival-edition). Only the release workflow and `scripts/deploy/container.js` passed `PTE_PLUGIN_EXTRAS=all`, and `container.js` let a `PTE_PLUGIN_EXTRAS` from the environment or `.env` take precedence. A plain `docker build --target demo .`, or a `.env` with `PTE_PLUGIN_EXTRAS=default`, gave a demo without archival-edition.

## Change

- New stage `demo-venv`: `uv sync --frozen --all-extras` from `pyproject.toml` and `uv.lock`. The `demo` stage copies its `.venv` over the production one. The frontend build does not depend on the installed backend plugins (all icons are shipped), so only the Python environment differs.
- `container.js` no longer passes `PTE_PLUGIN_EXTRAS` for the `demo` target; the release workflow no longer passes `PTE_PLUGIN_EXTRAS=all`, so the demo build reuses the cached `builder` layers of the production build.
- Docs: `docs/development/docker.md`, `docs/development/ci-cd-pipeline.md`.
