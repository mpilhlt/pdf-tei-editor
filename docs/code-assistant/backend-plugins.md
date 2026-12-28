# Backend Plugin Development Guide

Practical guide for creating **backend plugins** in the PDF-TEI Editor.

**Note**: This guide covers **backend plugins** (Python code running on the server). For **frontend plugins** (JavaScript code running in the browser), see [plugin-development.md](./plugin-development.md). For detailed backend plugin architecture, see [../development/plugin-system-backend.md](../development/plugin-system-backend.md).

**Key Differences**:

- **Backend plugins**: Python modules in `fastapi_app/plugins/` that provide server-side functionality and API endpoints
- **Frontend plugins**: JavaScript classes in `app/src/plugins/` that extend the UI and handle client-side logic

## Architecture

Backend plugins are Python modules discovered at runtime from:

- `fastapi_app/plugins/<plugin_id>/`
- Paths in `FASTAPI_PLUGIN_PATHS` environment variable (see [External Plugins](#external-plugins))

Each plugin:

- Inherits from `fastapi_app.lib.plugins.plugin_base.Plugin` (re-exported by `fastapi_app.plugin_api`)
- Defines metadata (id, name, description, category, version, required_roles)
- Implements endpoints as async methods
- Has access to `PluginContext` for app state and user info

## External Plugins

Plugins do not have to live in the source tree. Set `FASTAPI_PLUGIN_PATHS` to one or more directories, separated by `:` (`;` on Windows). An external plugin is a directory with the same layout as a built-in plugin plus the manifest `pte-plugin.json` (see [Plugin manifest](#plugin-manifest); an empty file or `{}` is fine):

```text
/opt/my-plugins/            # FASTAPI_PLUGIN_PATHS=/opt/my-plugins
├── my_extractor/
│   ├── pte-plugin.json     # marks the directory as a plugin, declares version and compatibility
│   ├── __init__.py
│   ├── plugin.py
│   ├── extractor.py        # imported from plugin.py as `from .extractor import ...`
│   ├── routes.py
│   ├── static/
│   └── extensions/
└── some-repo/
    └── plugins/
        └── another_plugin/ # found too: plugins may be nested up to three levels deep
```

- Only directories containing both `pte-plugin.json` and `plugin.py` are imported, so `FASTAPI_PLUGIN_PATHS` can point to a folder of checked-out repositories: other code, including unrelated `plugin.py` files, is never executed. A listed directory may also be a plugin itself. Hidden directories (`.git`, `.venv`), `node_modules`, `venv`, `env`, `site-packages`, `__pycache__`, symlinked directories and the subdirectories of a plugin are not searched (`find_external_plugins()` in `fastapi_app/lib/plugins/plugin_paths.py`).
- A plugin whose import fails, including one that calls `sys.exit()`, is listed as failed in the Plugin Manager; the other plugins and the server keep running.

- External plugins are imported as packages under the `pte_external_plugins` namespace (e.g. `pte_external_plugins.my_extractor`), so they can consist of several modules using relative imports. Import application code with absolute imports (`from fastapi_app.lib.extraction import BaseExtractor`).
- A directory name that also exists in `fastapi_app/plugins/` does not shadow or load the built-in plugin; plugin ids must still be unique.
- `routes.py`, `static/` (served at `/api/plugins/{plugin_id}/static/`) and frontend extensions registered from `initialize()` work as for built-in plugins.
- External plugins run in the application's Python environment and cannot declare their own dependencies. Use only packages the application already installs, or install additional ones into the deployment yourself.
- The Plugin Manager lists them as "external". See [pte-edition-plugin](https://github.com/cboulanger/pte-edition-plugin) for a complete example.

### Installed Plugins (Python Packages)

A plugin can also be a regular Python distribution installed into the application's environment (e.g. with `uv sync --extra ...`). It declares an entry point in the group `pte.plugins` that maps the plugin id to its package:

```toml
[project]
name = "pte-plugin-grobid"
dependencies = ["requests>=2.33"]

[project.entry-points."pte.plugins"]
grobid = "pte_plugin_grobid"
```

- The package directory is the plugin directory: it contains `plugin.py`, `pte-plugin.json` (required, as for external plugins), and optionally `routes.py`, `static/`, `extensions/` and `templates/` as package data.
- Modules are imported under the real package name (`pte_plugin_grobid.plugin`), so plugins can import each other's packages; declare such dependencies both as a Python dependency and in `metadata["dependencies"]`.
- The package is located with `importlib.util.find_spec()` without importing it (`get_installed_plugin_dirs()` in `plugin_paths.py`). Unlike directory plugins, an installed plugin declares its own Python dependencies.
- The Plugin Manager lists installed plugins as "external", and plugins installed in the Plugin Manager as "site" (see [Runtime Install](#runtime-install)).
- The first-party plugins (all except the ones in `fastapi_app/plugins/`) are such packages, maintained in the [pte-plugins](https://github.com/mpilhlt/pte-plugins) monorepo. Core declares them as optional dependencies with git sources pinned to a commit (`[project.optional-dependencies]` and `[tool.uv.sources]` in `pyproject.toml`); the Docker build selects them with `PTE_PLUGIN_EXTRAS`. To update a plugin, change the `rev` of its source and run `uv lock`. Core code must not import them (guard test `tests/unit/fastapi/test_core_plugin_independence.py`).
- **Developing plugins against an editor checkout**: `npm run dev:install` in a pte-plugins checkout installs all its plugins into the editor's `.venv` as editable packages (`uv pip install -e`), so they are loaded from the checkout without a release (see [Installation - Plugins](../development/installation.md#plugins)). `bin/start-dev` adds the directories of editable plugins and of `FASTAPI_PLUGIN_PATHS` plugins outside the project to uvicorn's `--reload-dir` list (`get_plugin_reload_dirs()` in `plugin_paths.py`), so changes there reload the dev server too. `uv sync` in the editor removes editable installs; `uv run` keeps them.

### Plugin API

`fastapi_app/plugin_api.py` re-exports the core symbols plugins are supposed to use (plugin base classes, dependencies, registries, extension points such as `register_gc_task()` and `register_schema_config()`). Within a major `PLUGIN_API_VERSION` they stay compatible; imports from other core modules keep working but may break with any core release. Plugins maintained outside the core repository should import from `fastapi_app.plugin_api` and declare `engines.pte-plugin-api` in their manifest.

The plugin API also covers the frontend extension points of `app/src/extension-points.js`. Frontend extensions place their contributions with `section` and `order` (toolbar, user menu, XML editor context menu, PDF viewer status bar); since plugin API 1.18 no other placement field is read (`position`, `after`, `prepend`, `row`, `priority` as order).

### Extension Points Instead of Core Couplings

Core must not import, call or name any plugin (enforced by `tests/unit/fastapi/test_core_plugin_independence.py` and the CI job that runs the core suites with `fastapi_app/plugins/` emptied). Plugins hook into core through:

- `register_gc_task(task_id, label, task, order=500, supports_dry_run=True, i18n_prefix="")` (`lib/core/gc_registry.py`, plugin API 1.1; `i18n_prefix` since 1.25): a garbage-collection task run by `POST /api/v1/files/garbage_collect`. Register it in `initialize()` with an id `plugin:<plugin id>` and remove it with `unregister_gc_task()` in `cleanup()`. The task receives a `GcContext` (`deleted_before`, `sync_status`, `is_admin`, `dry_run`, `file_repo`, `file_storage`, `db_dir`) and returns a `GcResult` (`items_deleted`, `bytes_freed`, `details: dict[str, int]`, `errors`); the result is shown as one row of the GC result dialog. A task that supports dry runs must not delete anything when `context.dry_run` is set. Use order 800-899 for caches; `register_directory_gc_task(task_id, label, get_dir, i18n_prefix="")` empties a cache directory and reports its size. With `i18n_prefix` (e.g. `"plugin.<id>:gc.<task>"`), the result dialog shows the message `<prefix>.label` of the plugin's catalog instead of the English `label` (see [i18n](i18n.md#backend-plugins)). Exceptions are caught and reported as the task's error. The older `register_gc_handler(plugin_id, handler)` (handler returns the number of deleted items) is deprecated; it registers a task `plugin:<plugin_id>` without dry-run support, whose count still appears in the response's `plugin_items_deleted`.
- `register_lock_holder(prefix, notice=None, *, code=None)` (`lib/core/locking.py`, plugin API 1.4; `code` since 1.24): a plugin that locks files under its own holder id instead of a user session (e.g. a background job calling `acquire_lock(stable_id, f"auto-annotation:{job_id}", ...)`) registers the prefix of that id with the notice that users see when they open such a file, e.g. "This document is locked while its annotations are corrected automatically". Give the notice as a message code of the plugin's catalog (`code="plugin.<id>:locks.auto_annotation"`), which the browser shows in the user's language; plain text (`notice`) is shown as it is. `POST /api/v1/files/acquire_lock` returns it in its 423 detail (`holder: "process"`): the English `message`, and `message_code` and `params`. Remove it with `unregister_lock_holder(prefix)` in `cleanup()`.
- Event bus events (`lib/sse/event_bus.py`): e.g. `file.lock_changed` (emitted after a lock is acquired or released, payload `stable_id`), `file.deleted` (moved to the trash, can be restored), `file.restored` and `file.purged` (permanently deleted: remove the plugin's data of the file here; plugin API 1.21), `document.saved`, and `user.renamed`, `project.renamed`, `collection.renamed` (payload `old_id`, `new_id`; emitted after an admin renamed the id and the core stores were updated, see `lib/utils/rename_utils.py`). A plugin that stores usernames, project or collection ids in its own data subscribes to the rename events and replaces the old id. In the frontend, the RBAC manager invokes the extension points `rbac.userRenamed`, `rbac.projectRenamed`, `rbac.collectionRenamed` (`oldId`, `newId`) and `rbac.userRelabeled`, `rbac.projectRelabeled`, `rbac.collectionRelabeled` (`id`, new full name or name) after the change was saved; frontend extensions implement them to refresh their UI (see `app/src/extension-points.js`).
- `register_layout_provider(variant, plugin_id, provider)` (`lib/tei/layout.py`, plugin API 1.5): the line layout of the documents of a variant whose `<text>` children are zones partitioning one text stream (zone documents, such as `grobid.training.segmentation`). `provider(xml, doc_id)` returns a `LineLayout` (page index and layout hints of every `<lb/>`-delimited line of `<text>`) or None if the layout is missing; exceptions are logged and count as missing. `get_line_layout(xml, doc_id, variant)` calls it; `GET /api/v1/files/{stable_id}/layout` serves it to the frontend (`status` `ok`, `missing` or `unsupported`, `MISSING_LAYOUT_MESSAGE`). Remove it with `unregister_layout_provider(variant)` in `cleanup()`. An extractor that produces zone documents declares `reviewUnits[variant] = "pages"` (`PAGES_UNIT_PATH`) and the zone labels in `zoneLabels[variant]` (`[{code, element, attributes}]`, read with `get_zone_labels(variant)`). The pure module `zone_lines` (`lib/tei/zone_lines.py`, also exported) reads zone documents as lines and pieces, computes pages, page windows and fingerprints (mirrored in `app/src/modules/zone-lines.js`, shared fixtures in `tests/unit/fixtures/zone-lines/`), formats the numbered line listing sent to models, parses and checks their label changes, and rebuilds the zones with `apply_labels()`. Since plugin API 1.6, zones and `<text>` may contain `<pb/>` page breaks, which carry no text: `ZoneDocument.page_breaks` lists them with the first line of their page, `line_pages_from_page_breaks()` gives the page index of every line from them (None without `<pb/>`), and `insert_page_breaks(xml, labels, line_pages)` inserts `<pb n="…"/>` at the page starts of a layout, except where an existing `<pb/>` lies within `PAGE_BREAK_VICINITY` lines.
- `register_schema_config(url, timeout, reason)` (`lib/core/schema_validator.py`): a shorter validation timeout for complex schemas.
- `ExtractorUnavailableError` (`lib/extraction`): raise it when an external dependency of an extractor is missing; the extraction router then falls back to the mock extractor if one is registered.
- `BaseExtractor.check_ready(options)` (`lib/extraction`, plugin API 1.7): an async check whether an extraction can run now, e.g. whether the service the extractor uses is reachable, returning None or a message for the user. `is_available()` only tells whether the extractor is configured. `POST /api/v1/extract/check` calls it; the extraction dialog does so before text recognition, so that a long OCR run is not wasted on an extraction that would fail. The default reports the extractor as ready; extractors that depend on a service should override it with a quick request. Overriding it is harmless on cores before 1.7, which never call it.
- `register_corrected_pdf_handler(variant, plugin_id, handler)`, `get_corrected_pdf_handler(variant)`, `unregister_corrected_pdf_handler(variant)` (`lib/ocr/text_corrections.py`, plugin API 1.8): the handler that regenerates the feature file of a corrected PDF for a variant. `handler(xml, doc_id, pdf_path, pdf_hash, corrected_lines)` returns the XML with updated labels; it runs in a worker thread and raises `CorrectedPdfMismatch(message, lines)` when the PDF does not match the document. Remove it with `unregister_corrected_pdf_handler(variant)` in `cleanup()`.
- LLM providers (`LLMProvider` in `lib/llm/base.py`) report `"vision"` in `LLMModel.capabilities` for models that accept images. The default `supports_image_input(model_id)` returns whether `list_models()` reports it, so a provider only overrides it when it knows without listing its models; one that accepts images implements `chat_completion_with_images()` (`OpenAICompatibleProvider` sends `image_url` parts). Consumers check `supports_image_input()` before sending images; the Inference menu shows an eye icon for vision models.
- `extract_json_list(raw_response, log_prefix)`, `UnusableResponseError`, `complete_with_retry(provider, model_id, system_prompt, user_prompt, parse, retry_note, log_prefix)`, `llm_http_error(error, provider_id)` (`lib/llm`, plugin API 1.9): helpers for plugins that ask an LLM for a JSON list. `extract_json_list` finds the list in a response with fences or prose, repairs unescaped quotes and invalid escapes, and salvages the complete objects of a truncated list, else raises `UnusableResponseError`. `complete_with_retry` calls the model, parses with `parse(raw) -> (kept, dropped)` and retries once with `retry_note(dropped)` appended when everything was dropped; with `images=[...]`, both calls go through `chat_completion_with_images()`. `llm_http_error` maps `ModelAccessDenied` (403), `UnusableResponseError`, `LLMProviderError` and `requests.RequestException` (502) and `LLMRateLimitError` (429) to an `HTTPException`, or returns None for other errors.
- `get_shared_data_dir(name)`, `download_shared_file(url, target, timeout=300)` (`lib/core/shared_data.py`, plugin API 1.10): the host-wide shared data directory (`SHARED_DATA_DIR`, default `<DATA_ROOT>/shared`, `settings.shared_data_dir`) for data that a plugin downloads itself or that all installations share (downloaded models, models shared by all instances), so that it is stored once per host. `get_shared_data_dir(name)` creates and returns a named subdirectory; `name` is slash-separated segments of letters, digits, `.`, `_`, `-`, starting with the owner and containing a version (`tesseract/tessdata_best-4.1.0`), since installations of different versions may share the directory. `download_shared_file()` downloads to a temporary file and renames it into place, under an exclusive `fcntl` lock on `<target>.lock`; it returns False without downloading if the file exists or another process holds the lock, and raises `OSError` on failures. Instance-specific data belongs in `settings.plugins_data_dir`, not here. Example: the OCRmyPDF plugin downloads the `tessdata_best` models (`fastapi_app/plugins/ocrmypdf/tessdata.py`).
- `pending_text_correction_pages(file_metadata)` (`lib/ocr/provenance.py`, plugin API 1.11): the pages (0-based) whose text corrections were written page by page into a PDF since the document was last updated for it (`file_metadata` of the PDF). These writes do not call the corrected-PDF handler, so an extractor's data (such as GROBID's feature file) still belongs to the text before the corrections on these pages.
- `derive_document_corrections(xml, doc_id, variant, pdf_path)` (`lib/ocr/text_corrections.py`, plugin API 1.12): the `CorrectionPlan` that "Write text corrections to PDF" would derive for a zone document and its PDF: `corrections` and `unwritable` (`UnwritableChange` with `page`, `line` (index in the zone document's lines), `layer_text`, `tei_text`, `reason`); None without a line layout. Blocking, it reads the whole text layer: call it in a worker thread. The GROBID plugin uses it to tell which feature-file mismatches no reload can resolve.
- Translation tools (plugin API 1.26, see [i18n](i18n.md#catalog-sources)): `list_sources(registry, installed)`, `find_source()`, `shipped_catalog(source, locale)`, `shipped_status()`, `shipped_locales()`, `summarize()` (`lib/i18n/sources.py`); `read_instance_catalog()`, `write_instance_catalog(namespace, locale, messages)`, `delete_instance_catalog()`, `list_instance_locales()`, `list_instance_namespaces()` (`lib/i18n/instance_layer.py`, the catalogs of this instance); `StatusEntry`, `parse_status()`, `serialize_status()`, `key_state()` (`lib/i18n/status.py`); `check_message()`, `placeholders()`, `plural_category()`, `plural_keys()` (`lib/i18n/validation.py`); `require_translator_or_admin` (route dependency, roles `translator`, `admin`, `*`); `ensure_roles(db_dir, roles)` (`lib/permissions/role_utils.py`) adds a plugin's roles to `roles.json` of an existing instance, call it in `initialize()`.
- GitHub pull requests (plugin API 1.27, `lib/core/github_pull_request.py`): `open_github_pull_request(token, repo_id, base_branch, files, title, body, branch, update_existing=False, check_base=None)` commits `ChangedFile(path, text)`s in one commit on a branch (in the user's fork without push access) and opens the pull request; with `update_existing`, the branch of an earlier proposal gets a merge commit of its head and the base head and its open pull request is updated (`PullRequestResult.updated`). `read_github_file(token, repo_id, ref, path)` (None if missing), `github_branch_head()`, `github_default_branch()`, `github_pull_request_state()` (`open`, `merged`, `closed`); the token is the user's secret of the service `GITHUB_SECRET_SERVICE` (`require_user_secret(username, GITHUB_SECRET_SERVICE)`, `MissingSecretError` without one). Errors are `GitHubError` with `status_code` for the route and a `message` without the token. The document rules use the same helper.
- Shared library `inference-kit` (plugin API 1.28): the environment contains the package `inference_kit`, so provider plugins may depend on it and announce a `Connector` that other applications load too, see its [README](https://github.com/mpilhlt/pte-plugins/tree/main/packages/inference-kit#readme). The classes of `fastapi_app.plugin_api` such as `LLMProvider` are those of the library. See [llm-registry.md](../development/llm-registry.md).

### Plugin Manifest

`pte-plugin.json` marks an external plugin directory and may declare the plugin version and the editor versions it works with:

```json
{
  "version": "1.2.0",
  "readme": "https://github.com/me/my-plugin#readme",
  "engines": { "pte": ">=0.75.0 <1.0.0", "pte-plugin-api": "^1.0" }
}
```

- `version`: semantic version of the plugin. The plugin manager shows it instead of the `version` in the plugin's `metadata`.
- `readme`: http(s) URL of the plugin documentation. The plugin manager shows it as a "README" button (a `readme_url` in the plugin `metadata` takes precedence).
- `engines.pte-plugin-api`: semver range of plugin API versions (`PLUGIN_API_VERSION`, see [Plugin API](#plugin-api)); a plugin outside the range is not loaded.
- `engines.pte`: npm-style semver range of PDF-TEI-Editor versions (as `engines.node` in `package.json`): comparators (`>=0.75.0`, `<1.0.0`), caret (`^0.75.0`), tilde (`~0.75.1`), x-ranges (`0.75.x`, `*`), hyphen ranges, space for AND and `||` for OR. The editor version is the `version` in `package.json`; pre-release suffixes are ignored (`0.76.0-devel.2` counts as `0.76.0`).
- `manual`: pages the plugin contributes to the user manual, see [Manual Pages](#manual-pages).
- `source`: http(s) URL of the plugin's package directory (the one with `plugin.py`) in its GitHub repository, e.g. `https://github.com/mpilhlt/pte-plugins/tree/main/plugins/grobid/src/pte_plugin_grobid`. Translation tools use it to find the plugin's catalogs (`locales/`) upstream, see [Catalog sources](i18n.md#catalog-sources). Without it, the repository is taken from the plugin's installation or from its `readme` URL.
- All fields are optional. An empty manifest, a manifest without fields and plugins without manifest (all built-in plugins) declare no constraints and load as before.
- The manifest is read before `plugin.py` is imported. A plugin outside the declared range is not imported and shows as "Incompatible" in the plugin manager, with the required and the actual version. A manifest that is not valid JSON, or has an invalid `version` or range, marks the plugin as "Failed".

### Manual Pages

A plugin can add Markdown pages, such as tutorials, to the user manual. It declares them in the `manual` list of its manifest:

```json
{
  "manual": [
    {
      "id": "llm-review-tutorial",
      "slot": "tutorials",
      "title": "How to use the LLM Reviewer with GROBID",
      "description": "Review GROBID training documents part by part.",
      "file": "docs/llm-review-tutorial.md",
      "requires": ["annotation-review"],
      "roles": ["annotator", "reviewer"],
      "order": 100
    }
  ]
}
```

- `slot`: where the page is listed. Core manual pages contain slots as HTML comments (`<!-- plugin-docs: <slot> -->`, optionally with `hide-heading` to remove the heading before an empty slot), which the manual drawer replaces with a list of links. The slots are fixed in `MANUAL_SLOTS` (`fastapi_app/lib/plugins/plugin_manual.py`): `tutorials` (start page and Plugins page), `extraction` (Extraction Workflow), `review` (Review Workflow), `inference` (Choosing a Language Model, `user-manual/language-models.md`), `admin` (Admin Guide). A page for another slot is not listed and logged as a warning.
- `file`: path of the Markdown file relative to the plugin directory (for packages, the package directory), or an object with one file per language code (`{"en": "docs/en/a.md", "de": "docs/de/a.md"}`); the drawer picks the browser language and falls back to `en`. A path may end with `#<anchor>` (lowercase letters, digits, `_` and `-`, as the manual renderer creates heading ids): the page then opens at that heading, so one file can be listed in several slots and open at the section that belongs there. The contributions API returns the paths without the anchor in `files` and the anchors per language in `anchors`. Images and links in a page are relative to its file. Include the files as package data.
- `requires`: further plugins that must be active for the page to be listed; the plugin itself must always be active. `roles`: the page is listed only for users with one of these roles (empty: everyone). `order`: sort key within the slot (default 500), then the title. `description`: one sentence after the link. `id`: lowercase letters, digits and hyphens, unique within the plugin.
- Administrators also see the pages of plugins that are not active, marked as not enabled.
- Titles and descriptions in the user's language: the drawer, the search and the manual window show the messages `manual.<page id>.title` and `manual.<page id>.description` of the plugin's catalog (namespace `plugin.<plugin id>`) where they exist, else the texts of the manifest, and the plugin's name from `metadata.name` (`localizeManualContribution()` in `app/src/modules/registered-texts.js`).
- `GET /api/v1/manual/contributions` lists the pages the user can see (with `all_roles=true`: the pages of all active plugins whatever their roles, used by the manual window; roles only keep the drawer free of pages that do not concern the user, they do not protect pages); `GET /api/v1/manual/plugins/{plugin_id}/{path}` serves the files without authentication, like `docs/`. Only Markdown and PNG, JPEG, GIF and WebP images are served, and only from the directories that contain the declared Markdown files (and their subdirectories).
- The drawer and the manual window show a page under the virtual path `plugins/<plugin id>/<file>` (`app/src/modules/manual-slots.js`). Plugin pages are rendered without raw HTML (`createMarkdownRenderer({ html: false })`), so `<sl-icon>` and other tags appear as text. They are part of the manual search and have manual window URLs (`/manual/plugins/<plugin id>/<file without .md>`, see [User Manual Window and Search](architecture-frontend.md#user-manual-window-and-search)). Link to core manual pages with manual links (GitHub blob URLs, see [Links to the User Manual](architecture-frontend.md#links-to-the-user-manual)).

### Developing an External Plugin in Its Own Repository

[pte-edition-plugin](https://github.com/cboulanger/pte-edition-plugin) is a complete example (extractor, schema, guidelines, tests). Its conventions:

- Keep the plugin directories under `plugins/` in the repository, each with `plugin.py` and `pte-plugin.json`. Users clone the repository and set `FASTAPI_PLUGIN_PATHS=<clone>/plugins`, or mount it into the Docker container (see [Docker deployment](../user-manual/docker-deployment.md#external-plugins)).
- Run the plugin's tests in the Python environment of an editor checkout (`uv run --project <editor checkout> python -m pytest`), with a `conftest.py` that adds the `plugins/` directory to `sys.path`. A test can load the plugin through `FASTAPI_PLUGIN_PATHS` like the application does.
- In CI, check out the editor, install its environment and run the same command, pinned to a branch or tag of the editor.
- Everything the plugin ships (schema, guidelines, prompts) stays inside the plugin directory; serve files through `static/` and reference them by their `/api/plugins/{plugin_id}/static/` URL.
- A schema the plugin's documents reference by a public URL (`<?xml-model href=...?>`) is shipped in `static/` as well and registered in `initialize()` with `register_bundled_schema(url, path)` from `fastapi_app.lib.core.schema_validator`. Validation and autocomplete then read the bundled file instead of downloading the URL, so they work offline and with the schema version of the installed plugin.

## Moving a Feature from Core to a Plugin

Checklist for moving behavior out of core into a plugin (built-in in `fastapi_app/plugins/` or a package in pte-plugins). It was derived from walking the document rules feature (#666) through an extraction; the result is recorded in [docs/history/2026-10/2026-10-29-extension-html-templates-design.md](../history/2026-10/2026-10-29-extension-html-templates-design.md#validation-case-document-rules-666-as-a-plugin).

Run each step against the feature and record the outcome in the plan before writing code. A step that finds a missing piece in core (a "gap") blocks the extraction until core provides it in a separate PR.

1. **Inbound dependencies.** `git grep` for the feature's modules, routes, templates and API client methods outside the feature's own files, in core and in pte-plugins. Each hit is moved with the feature, replaced by a hook, or a gap.
2. **Outbound dependencies.** List the core imports the feature makes (`git grep -h "from fastapi_app" <files> | sort | uniq -c`). Each must be exported by `fastapi_app/plugin_api.py` (see [Plugin API](#plugin-api)); anything else is a gap (add the export) or moves with the feature.
3. **Persistent state.** Tables, migrations, files under `data/`, secrets, config keys. Existing instances keep their data: the plugin adopts existing tables and config keys under their current names, never renames them.
4. **Startup and background work.** Code in the `main.py` lifespan, background threads, GC handlers: move it to `initialize()` / `cleanup()` and check that it is safe to run in every worker.
5. **Request-path hooks.** Places where core routers call into the feature (validation, extraction, file save). Each needs a registration function in `plugin_api` that does nothing while no plugin is registered (see [Extension Points Instead of Core Couplings](#extension-points-instead-of-core-couplings)).
6. **Routes and client.** `/api/v1/<feature>` becomes `/api/plugins/<id>/...` (`routes.py`). Remove the methods and typedefs from `app/src/modules/api-client-v1.js`; the extension calls its routes with `callPluginApi()` and declares local JSDoc typedefs for the responses. Check whether external clients use the old URL.
7. **Frontend code.** The frontend plugin becomes a `FrontendExtensionPlugin` ([Frontend Extensions](#frontend-extensions)), whose `import` statements are stripped. Every import must be reachable through `getDependency()`: app plugins, or modules tagged `@registerModule` (`app/src/generated/module-registry.js`, written by `npm run generate`). A missing module is a gap. Follow the extension code conventions ([frontend-extensions.md](../development/frontend-extensions.md#code-conventions)), which a lint checks: `fetch` outside `/api/`, `window.open` (open links through an `<a target="_blank" rel="noopener">` instead), `localStorage`, dynamic `import()`.
8. **Templates and styles.** Move the templates to the plugin's `templates/` directory, prefix top-level `name` attributes with the plugin id in camelCase, move the feature's CSS from `app/src/plugins/<name>/*.css` or `app/src/css/` to `templates/*.css` (it lands in the `extensions` cascade layer), and drop its `ui.js` typedefs and `.types.js` files (access through `ui` is untyped). Icons used by templates must be bundled (see [HTML Templates and Stylesheets](../development/frontend-extensions.md#html-templates-and-stylesheets)).
9. **Frontend consumers.** Core plugins that call the feature's methods or client endpoints need an extension point that the extension implements.
10. **Plugin consumers.** For plugins that import the feature's Python API, choose between a hard dependency (`Requires-Dist` plus `metadata["dependencies"]`) and an optional capability looked up through the [Service Registry](#service-registry) in `initialize()`, and update them in the same release.
11. **Tests.** Python unit tests move to `<plugin>/tests/` (packages: `src/<pkg>/tests/`), JS unit tests import the extension file directly, API and E2E tests move to `<plugin>/tests/api` and `<plugin>/tests/e2e`. Add the feature's modules to `tests/unit/fastapi/test_core_plugin_independence.py` so core cannot import them again.
12. **Docs and references.** User manual, `docs/development/*`, the CLAUDE.md files of core and of repositories that refer to the feature, and plugin configs that point at it.
13. **Release order.** A core release with the new hooks and exports first, then the plugin release, then the core release that deletes the feature and pins the plugin in `pyproject.toml`.

Known gaps in core as of 2026-10 (each needs a core PR before a feature that depends on it can move):

- No migrations owned by a plugin: a plugin cannot version its own tables or adopt tables created by core migrations.
- `plugin_api` does not export the secrets API (`register_secret_service`, `MissingSecretError`, `get_secret_store`), `UrlCache`, `GitForgeAdapterRegistry`, `check_file_access` or `extract_schema_locations`.
- No hook for per-user schema overrides in `routers/validation.py`.
- Modules not available to extensions: `markdown-utils`, `panels` (`PanelUtils`) and CodeMirror. CodeMirror has to be exposed as one module that re-exports the app's instances, since a second copy of `@codemirror/state` breaks `instanceof` checks.
- Plugin E2E data fixtures (e.g. TEI files) are not staged by `tests/lib/plugin-tests.js`; only spec files are.

## User API Keys

A plugin that calls a service billed to the user (instead of using a key configured by the administrator) reads the user's own key from the encrypted secret store in `fastapi_app/lib/secrets/` (SQLite `secrets.db`, Fernet; see [User API Keys](../user-manual/cli.md#user-api-keys) for the key management and the CLI):

```python
from fastapi_app.lib.secrets import register_secret_service, require_user_secret

# in initialize(): tells the frontend how to ask for the key
register_secret_service("anthropic", "Anthropic Claude", "Billed to your account.", "https://console.anthropic.com/settings/keys",
                        i18n_prefix="plugin.my-plugin:secrets.anthropic")  # catalog keys <prefix>.label, <prefix>.description

# in extract(), on behalf of options["username"]; raises MissingSecretError if the user has no key yet
api_key = require_user_secret(options.get("username"), "anthropic")
```

- `POST /api/v1/extract` turns `MissingSecretError` into HTTP 428 with `detail = {code: "secret_required", message, message_code: "secrets.required", params: {service: <label>}, service, label, description, help_url, i18n_prefix}` (`secret_required_detail()`). With `i18n_prefix` (plugin API 1.25), the API Keys dialog and the prompt show the messages `<prefix>.label` and `<prefix>.description` of the plugin's catalog; the client shows the message `secrets.required` with the translated label. The frontend (`api-keys` plugin, `withKeyPrompt()`) then asks for the key, stores it through `PUT /api/v1/secrets/{service}` and repeats the request. Other routes can use the same pattern: raise `MissingSecretError` and wrap the frontend call in `getDependency('api-keys').withKeyPrompt(...)`.
- The REST API (`GET /api/v1/secrets`, `PUT`/`DELETE /api/v1/secrets/{service}`) never returns values. Only registered services can be stored.
- `unregister_secret_service(id)` removes a service that no longer exists (e.g. a deleted endpoint of the inference-endpoints plugin) from the API Keys dialog; stored keys are kept.
- An extractor that calls its own provider with such a key declares no `inference` in `get_info()`, so the client sends no model in the options. An extractor that runs on a provider of the core registry declares `inference` instead (see [Models of Extractors](#models-of-extractors)); the registry then uses the user's key.

## Models of Extractors

An extractor that runs on an LLM of the provider registry (`fastapi_app/lib/llm/`) declares in `get_info()` the capabilities the model must have (plugin API 1.15):

```python
"inference": {"capabilities": ["vision"]},  # the model must accept images; "chat" is always added
```

- The extraction dialog offers the models of every provider that has all capabilities (`capabilities` of `GET /api/v1/llm/providers`), the providers of shared keys included, grouped by provider with whose key each one runs on (`key_source`: `user_key`, `user_account` or `shared`). It preselects the model of AI tools > Model when it qualifies, and sends the choice as the `provider_id`/`model_id` options. Without a choice (no provider listed), the server uses the default model.
- In `extract()`, `resolve_inference_model(options, capabilities, no_model_message)` from `fastapi_app.plugin_api` (plugin API 1.17) returns the provider and model to call: `provider_id`/`model_id` of the options, else the default model; the provider for the user named by `options["username"]` (with the user's key where stored, metered for the user), after checking the capabilities (`vision` with `supports_image_input()`) and the user's access to the model. It raises `ValueError` (no model, unknown provider, missing capability), `MissingSecretError` and `ModelAccessDenied`.
- `POST /api/v1/extract/job` checks before submitting that the provider has a key for the user (428 `secret_required`) and that the model has the capabilities (400), `check_inference_key()` in `fastapi_app/lib/extraction/job_types.py`.
- `uses_inference_model: True` is an alias of `inference: {capabilities: ["chat"]}`. `normalize_inference()` (`fastapi_app/lib/extraction/inference.py`) gives the extractor info of `GET /api/v1/extract/list` and of the extraction both keys, so older clients that read the flag keep working. Cores before 1.15 ignore `inference`; an extractor that supports them sets the flag as well.

## Texts of Extractors

An extractor gives the catalog keys of its texts in `get_info()` (plugin API 1.25):

```python
"i18n_prefix": "plugin.my-plugin:extractor",
```

The extraction dialog and the Model Variant menu then show the messages `<prefix>.name`, `<prefix>.description`, `<prefix>.options.<option>.label`, `.options.<option>.description`, `.options.<option>.values.<value>` (the label of a value of a choice; the value itself is sent) and `<prefix>.variants.<variant_id>.label` and `.description` (of `variantInfo`) where the catalogs have them, else the English texts (`localizeExtractor()` in `app/src/modules/registered-texts.js`). Errors of an extraction are coded: an `HTTPException` with a `user_error()` detail raised in `extract()` keeps its code in the error of the `extract` job, and so does an `ExtractJobError`, which takes a `UserMessage` (`ExtractJobError(user_message("plugin.<id>:<key>", params), 400)`); a plain exception is reported as the message `extraction.errors.failed` with its text as the parameter `error`.

## Long-Running Jobs

Work that can take longer than a request may wait (imports, LLM passes, batch operations) runs as a job: register a handler with `@job_type(...)` from `fastapi_app.lib.jobs` at import time of the plugin's module, and submit it with `get_job_manager().submit(...)` or let the frontend submit it through `/api/v1/jobs`. See [Long-Running Jobs](./jobs.md).

## OCR Engines

Plugins provide text recognition by registering an `OcrEngine` (`ocr_kit.base`) with the `OcrEngineRegistry` in `initialize()` and unregistering it in `cleanup()`. The core plugin `fastapi_app/plugins/ocrmypdf/` registers the engine for OCRmyPDF/Tesseract. That engine, the base class, the progress reports, the language codes and the checks of the text layer are in the package [ocr-kit](https://github.com/mpilhlt/pte-plugins/tree/main/packages/ocr-kit) (`ocr_kit`), which [Bibliograph](https://github.com/cboulanger/bibliograph) uses too, so it must not import `fastapi_app`.

```python
from fastapi_app.lib.ocr import OcrEngine, OcrEngineRegistry

class MyEngine(OcrEngine):
    id = "my-ocr"
    name = "My OCR"
    description = "..."
    i18n_prefix = "plugin.my-ocr:engine"  # catalog keys of the texts above and of the options

    def get_options(self):  # parameters shown in the OCR dialog, apart from the languages
        return {"mode": {"type": "string", "label": "Mode", "options": ["fast", "best"], "default": "fast"}}

    def is_available(self): ...
    def get_languages(self): ...  # normalized codes, e.g. ["de", "en", "zh-Hans"]

    # runs in a worker thread; returns a message or an OcrResult(message, method, fallback_reason, models),
    # with sentences the browser translates: ocr_result([user_message("plugin.my-ocr:run.done")], method=...)
    def recognize(self, input_path, output_path, languages, options, rebuild=False): ...

    # optional: words on a page image, used by the text layer check
    def supports_word_recognition(self): return True
    def recognize_words(self, image_path, languages): ...  # list[OcrWord], coordinates 0-1 from the top left

# in initialize():
OcrEngineRegistry.get_instance().register(MyEngine())
```

- Languages are normalized BCP 47 tags as used in the teiHeader (`de`, `grc`, `zh-Hans`, `de-Latf`). Map engine codes with `normalize_ocr_language()` and `to_iso639_3()` from `ocr_kit.languages`.
- `recognize()` must write a PDF with the same page geometry, since annotation coordinates refer to it. Raise `ValueError` for invalid parameter combinations (HTTP 400), or `OcrUserError("plugin.<id>:<key>", **params)` to fail the job with a message code that the browser translates; other exceptions become HTTP 500.
- Texts in the user's language (plugin API 1.24): with `i18n_prefix`, the `ocr` plugin translates the engine's texts from the plugin's catalog (`localizeEngine()` in `app/src/plugins/ocr/ocr-engine-texts.js`, `localizeRegisteredInfo()` in `app/src/modules/registered-texts.js`): `<prefix>.name`, `<prefix>.description`, `<prefix>.options.<option>.label` and `.description`, and `<prefix>.options.<option>.values.<value>`, the label of a value of a choice (the value itself is sent). The message of a run is a list of sentences (`message_parts` of `OcrResult` and of the response, each a `UserMessage`); build the result with `ocr_result(parts, method=..., ...)`, which also sets the English `message`. A plain `message` is shown as it is. The messages of `ocr_kit` are a class of its own with the same fields (`ocr_kit.messages.Message`); `result_message_parts()` in `fastapi_app/lib/ocr/job_types.py` turns them into `UserMessage`. Their English texts are also in `fastapi_app/plugins/ocrmypdf/locales/en.json`; `tests/test_engine_texts.py` there checks that both are the same.
- `rebuild=True` means the user explicitly asked for text recognition. An engine that chooses its method automatically should then replace a digital text layer even if the check found no problem.
- Returning an `OcrResult` with `method` (`skip`, `redo`, `force`, `vectorize`), `fallback_reason` and `models` (the recognition models used, e.g. `best/deu`) records them in `file_metadata.ocr`; the extraction dialog warns when pages were rasterized (`force` with a `fallback_reason`).
- Option types are `string` (a select box with `options`), `boolean` and `integer`. The router validates the values against `get_options()` before calling `recognize()`.
- API (`fastapi_app/routers/ocr.py`): `GET /api/v1/ocr/engines`, `GET /api/v1/ocr/text-quality/{stable_id}` (text layer assessment, `ocr_kit.text_quality`; with `?layout=true` also the comparison with the words recognized on sample pages, `ocr_kit.layout_check`, by the first engine that supports word recognition), `POST /api/v1/ocr` (stores the result as a new PDF of the document, returned as `stable_id` with `source_stable_id`, and records the run in its `file_metadata.ocr`; see the PDFs of a document below). OCR runs are jobs (`fastapi_app/lib/ocr/job_types.py`, see [Long-Running Jobs](jobs.md)): `POST /api/v1/ocr` checks the request at once (400, 403, 404, and for the LLM correction 404/428/403 for the provider and model) and submits a job of type `ocr` (title "Text recognition", `max_concurrent=1`, so further runs wait as `queued`), returning the `Job` (202). Status, progress, cancel and the result (an `OcrResponse`) are those of the job API (`/api/v1/jobs`); the frontend waits with `jobs.wait()` and the `jobs` plugin shows the progress widget. The job holds the lock of its PDF (resource `file:<stable_id>`), so a second job for a PDF that a job holds is rejected with 409 ("Text recognition is already running for this PDF"), and writing text corrections into it is refused while the lock is held by a `job:` holder. The handler passes the job's `report_threadsafe` and `check_cancelled` to `progress_reporter()` (`ocr_kit.progress`); engines report with `report_progress()`, and once the job is cancelled the next report raises `JobCancelled` (a `BaseException`, so that `except Exception` handlers do not catch it); an engine that does not report progress is stopped when it returns. Cancelling during text recognition leaves the PDF unchanged. The OCR result is stored before the LLM correction pass starts; cancelling during the pass keeps it (`llm_correction_cancelled` in the result, status `done`). `recognize_for_job(ctx, params, user)` runs OCR inside any job (also the `ocr` step of other jobs). The UI's extraction is a job of type `extract` (`POST /api/v1/extract/job`, `fastapi_app/lib/extraction/job_types.py`; the run is `fastapi_app/lib/extraction/run.py`, shared with the synchronous `POST /api/v1/extract` that `bin/batch-extract.js` uses): with `ocr`, it runs `recognize_for_job` as step `ocr` under the lock of the source PDF that the extract job holds, then extracts from the new PDF (step `extract`). Its result is an `ExtractJobResult`; cancelling after the OCR result is stored ends it `done` with `cancelled` and the `ocr` result, nothing extracted. A TEI source of an XML extractor is not locked, since the user who extracts from it usually edits it. Since a job's error carries only a message and a status, the route checks before submitting that the LLM provider of an extractor with `uses_inference_model` has the user's key (428 `secret_required`, so that `withKeyPrompt` can ask for it); a key found missing during the run fails the job with status 428. `POST /api/v1/ocr/text-corrections/preview` and `/apply` take an optional `job_id` of a client job of type `ocr.text-corrections` (`params: {stable_id, mode}`, no resources): the route runs inside `run_request_job` and reports its steps and the pages done to the job (`phase`, `done`, `total`, `unit` "pages"), and cancelling the job through the job API makes the route answer 409 `{code: "cancelled"}`. The `text-corrections` plugin submits the job, passes its id, does not wait for it (the response is the result) and cancels the job if the request fails before the route took it; the `jobs` plugin shows the widget. Without `job_id` the routes run without progress. `POST /api/v1/ocr/llm-correction` submits a job of type `ocr.llm-correction` (title "OCR correction", no concurrency limit) that runs the LLM correction pass alone on the stored PDF (frontend: `ocr-correction` plugin, AI tools > OCR > Correct OCR errors in PDF without review); it holds the lock of the PDF like an OCR job, uses the languages of the last OCR run and records the corrections with the source `llm-correction`. OCRmyPDF and fontTools INFO messages are logged at DEBUG level (`DemoteToDebugFilter` in `fastapi_app/lib/utils/logging_utils.py`).
- Progress: inside `recognize()`, an engine may call `report_progress(phase, done, total, unit)` from `ocr_kit.progress`. The router passes the reports on through a context variable (so `recognize()` needs no extra parameter) and records them, with an estimate of the remaining time of the phase, in the `progress` field of the job; the frontend shows them while it polls. Reports from threads other than the one running `recognize()` are not received.
- Frontend: the `ocr` plugin (`app/src/plugins/ocr/plugin.js`) wraps the API and the options dialog; the generic language chooser is `app/src/modules/language-chooser.js`.
- PDFs of a document (#944): every TEI file is attached to the PDF it was made from (`pdf_stable_id`; `insert_file()` sets it to the canonical PDF if the caller passes none, and attaches TEI files without one when a PDF of their document is inserted). PDFs never change: text recognition, the LLM correction and writing text corrections store their result with `FileRepository.create_pdf_version()` as a new PDF row (same `doc_id` and document fields, new content hash and `stable_id`); the TEI files attached to the source stay attached to it, and only the version made by the operation (an extraction, the new version of the text corrections) is attached to the new PDF. Different lineages of versions can thus lead to different PDFs. The canonical PDF of a document (`get_pdf_for_document()`, SQL in `canonical_pdf_sql()`) is the PDF of its most recently changed gold version, else its most recently created PDF; it stands for the document where no version is involved (file list source, document fields, new versions without a source). Plugins that need the PDF of a version (text layer, feature files) must use `file_repo.get_pdf_for_file(tei_file)`. `get_files_by_doc_id`, `list_files`, `get_all_files` and `get_files_by_collection` list only the canonical PDF unless `include_all_pdfs=True` is passed; `get_document_pdfs()` returns all of them. The document fields (`doc_collections`, `doc_metadata`) are shared by the PDFs of a document: `update_file()` copies changes to the other PDFs. The GC task `superseded-pdfs` purges a PDF that no file record (also no soft-deleted one) references and that is neither the canonical nor the most recent PDF of its document. The file list returns all PDFs of a document in `pdfs` and the PDF of each artifact in `pdf_id`; the frontend loads a version with its PDF, which becomes `state.pdf` (`ServicesPlugin.load()`), and finds the document of any of its PDFs (`findFileBySourceId()`, `documentHasPdf()` in `app/src/modules/file-data-utils.js`); the file selection drawer lists the PDFs of a document with more than one in a "PDFs" section (`getDocumentPdfs()`, items of type `pdf-file`), from which a PDF is opened without a version.

## Variant Labels

The "Model Variant" menu of the toolbar groups the variants of the loaded files under the `name` of the extractor that lists them in `variants`; variants that no installed extractor lists come last under "Other". An extractor gives its variants a label, a description and an icon in `get_info()` under `variantInfo` (plugin API 1.14):

```python
"variantInfo": {
    "grobid.training.segmentation": {
        "label": "Document segmentation",
        "description": "GROBID model 'segmentation': divides the pages into zones such as header, body, footnotes and bibliography",
        "icon": None,  # optional Bootstrap icon name, e.g. "layout-text-window"
    },
},
```

The menu shows the icon before the label (else the variant id) and an information icon after it, whose tooltip shows the description and the variant id. Cores before 1.14 ignore `variantInfo`. The menu is populated by `app/src/modules/variant-options.js`.

## Document Metadata Fields

A plugin registers the metadata fields of its variants (TEI paths, XMP properties, labels for the header editor) with `register_metadata_fields()` (plugin API 1.15). See [document-metadata.md](document-metadata.md).

## Annotation Tags (Visual Mode)

The XML editor offers its visual annotation mode for a variant only when an extractor declares chips for it in `get_info()` under `annotationTags[variant_id]`. Generate them from the variant's RelaxNG schema with `generate_annotation_tags()` instead of writing them by hand:

```python
from fastapi_app.lib.utils.annotation_tags import generate_annotation_tags

# chips: <p> and every element allowed in it, plus the children of <choice>, without <lb>/<pb>
"annotationTags": {VARIANT_ID: generate_annotation_tags(SCHEMA_PATH, "p", exclude={"lb", "pb"}, expand=["choice"])},
```

A chip whose element allows neither text nor any of its (non-excluded) children gets `empty: true` (e.g. `gap`, `pb`): the editor shows such elements as outlined badges that open the attributes popup, but does not offer them for wrapping selected text. Tags passed as `read_only` (e.g. `read_only={"text"}` with root `text`) get `readOnly: true`: they are shown as badges, but cannot be clicked or edited, are not offered in the palette, do not color their content and do not count as a nesting level, so their children render as top-level chips. A `read_only` tag outside the chip scope is added if the schema defines it. Unit review is unaffected, as review units are always descendants of `<text>`. Exclude a tag (e.g. `lb`) to leave it as plain XML. The result is cached until the schema file's mtime changes. Colors are derived from the tag name, so a tag has the same color in every variant. The GROBID plugin uses the same function with the scopes in `pte-plugins/plugins/grobid/src/pte_plugin_grobid/config/annotation_tags_scope.py`.

## Creating a Plugin

### Directory Structure

**Use underscores in directory names** (not hyphens) to avoid Python import issues:

```text
fastapi_app/plugins/my_plugin/
├── __init__.py
├── plugin.py          # Main plugin class
├── routes.py          # Optional custom routes
├── extensions/        # Optional: frontend extensions to be registered
│   ├── my-script.js
├── templates/         # Optional: HTML templates and stylesheets of the frontend extensions
│   ├── my-dialog.html
│   └── my-plugin.css
├── locales/           # Optional: translations, en.json, de.json, ... (namespace plugin.<id>, see i18n.md)
├── static/            # Optional: static assets served at /api/plugins/{plugin_id}/static/
│   ├── view.html      # HTML templates (read by routes.py, also served statically)
│   ├── view.js        # JavaScript for view.html
│   ├── styles.css
│   └── template.xslt
└── tests/             # Plugin tests
    ├── test_plugin.py # Python unit tests
    └── script.test.js # JavaScript unit tests (if applicable; see testing-guide.md for the naming scheme)
```

**Static assets** (`static/`): Files in the `static/` subdirectory are automatically served at `/api/plugins/{plugin_id}/static/`. Use this for HTML templates, JS, CSS, XSLT, and other assets. See [Static File Serving](../development/plugin-system-backend.md#static-file-serving).

**Keep JavaScript out of HTML templates**: Never put `<script>` blocks with significant logic inline in HTML template files. Instead, place JavaScript in a separate `.js` file in the `static/` directory — it will be served automatically at `/api/plugins/{plugin_id}/static/view.js` — and reference it from the template:

```html
<script type="module" src="/api/plugins/my-plugin/static/view.js"></script>
```

This keeps templates lean, enables IDE type-checking and autocompletion in the JS file, and avoids JSDoc type resolution limitations in inline scripts.

**Translations**: menu labels, frontend extensions and view pages are translated with the plugin's `locales/<locale>.json` catalogs; view pages use `window.pteI18n` from the sandbox client script. See [Backend plugins](i18n.md#backend-plugins) in the i18n guide.

**Test Discovery**: The smart test runner automatically discovers tests in plugin `tests/` directories. Use `@testCovers` annotations to link tests to plugin files for dependency-based test execution.

**Example Test Annotation**:

```python
"""
Unit tests for My Plugin.

@testCovers fastapi_app/plugins/my_plugin/plugin.py
"""
```

### Minimal Plugin

```python
# plugin.py
from fastapi_app.lib.plugins.plugin_base import Plugin
from typing import Any

class MyPlugin(Plugin):
    @property
    def metadata(self) -> dict[str, Any]:
        return {
            "id": "my-plugin",
            "name": "My Plugin",
            "description": "What it does",
            "category": "document",  # Section of the toolbar menus, see "Frontend Integration"
            "version": "1.0.0",
            "required_roles": ["user"]  # or ["*"] for all
        }

    def get_endpoints(self) -> dict[str, callable]:
        return {
            "execute": self.execute,
            "info": self.get_info
        }

    async def execute(self, context, params: dict) -> dict:
        """Main execution endpoint"""
        # Access user: context.user
        # Access app: context.app
        # Caller's session id (e.g. as SSE client id): params["_session_id"]
        return {"result": "data"}

    async def get_info(self, context, params: dict) -> dict:
        """Info endpoint"""
        return {"plugin": self.metadata["id"]}
```

### Plugin Registration

Plugins are discovered from the filesystem: `PluginRegistry` imports the `plugin` module of each plugin directory (`fastapi_app.plugins.<dir>.plugin` for built-in plugins), finds the `Plugin` subclass in it and instantiates it. No registration code is required. By convention `__init__.py` re-exports the plugin class (and the router, if any):

```python
# __init__.py
from .plugin import MyPlugin

__all__ = ["MyPlugin"]
```

Do not put required initialization in `__init__.py` (see [Initialization Pattern](#initialization-pattern)).

## Service Registry

Plugins can register and consume services by capability name without hard dependencies. See [Service Registry](../development/service-registry.md) for details.

## Plugin Dependencies

Plugins can declare dependencies on other plugins. The plugin system loads dependencies first and provides runtime access to them.

### Declaring Dependencies

Add a `dependencies` field to your plugin metadata:

```python
@property
def metadata(self) -> dict[str, Any]:
    return {
        "id": "my-plugin",
        "name": "My Plugin",
        "description": "Plugin that uses another plugin",
        "category": "analyzer",
        "version": "1.0.0",
        "required_roles": ["user"],
        "dependencies": ["base-analyzer", "data-exporter"],
    }
```

### Accessing Dependencies

Use `context.get_dependency()` in your endpoint methods:

```python
async def execute(self, context, params: dict) -> dict:
    # Get dependency plugin instance
    analyzer = context.get_dependency("base-analyzer")
    if analyzer:
        # Call dependency endpoint
        result = await analyzer.get_endpoints()["analyze"](context, params)
        return {"analysis": result}
    return {"error": "Dependency not available"}
```

### Behavior

- Plugins are loaded in dependency order (dependencies first)
- Missing dependencies prevent plugin registration
- Circular dependencies are detected and reported
- Undeclared dependency access logs a warning and returns None

## Conditional Availability

Plugins can define runtime availability conditions using the `is_available()` class method. This allows plugins to be conditionally loaded based on:

- Environment variables (e.g., application mode)
- External dependencies
- Configuration settings
- System capabilities

```python
import os
from fastapi_app.lib.plugins.plugin_base import Plugin

class MyPlugin(Plugin):
    # ... metadata and endpoints ...

    @classmethod
    def is_available(cls) -> bool:
        """Only available in development and testing modes."""
        app_mode = os.environ.get("FASTAPI_APPLICATION_MODE", "development")
        return app_mode in ("development", "testing")
```

**When to Use:**

- Development/testing-only plugins
- Plugins requiring optional external services
- Feature-flagged functionality
- Environment-specific tools

**Behavior:**

- Unavailable plugins are not registered, but are listed in the plugin manager with the reason from `unavailable_reason()`. To show it in the user's language, also return its message code from the classmethod `unavailable_reason_code()` (`"plugin.<id>:<key>"`, plugin API 1.24)
- Default implementation returns `True` (always available)
- Checked once at startup during plugin discovery

**Example - Mock Extractor Pattern:**

Similar to the mock extractor of the test plugin ([tests/fixtures/plugins/test_plugin/extractor.py](../../tests/fixtures/plugins/test_plugin/extractor.py)):

```python
@classmethod
def is_available(cls) -> bool:
    """Available only in testing mode."""
    app_mode = os.environ.get("FASTAPI_APPLICATION_MODE", "development")
    return app_mode == "testing"
```

## Runtime Enable/Disable

Administrators can enable and disable plugins at runtime from the Admin menu ("Manage Plugins", see the [user manual](../user-manual/plugin-manager.md)). Plugins stay imported and their routes stay mounted; a persisted state gates them. Consequences for plugin authors:

- **`initialize()` and `cleanup()` must be re-entrant and symmetric.** `cleanup()` must undo everything `initialize()` did (service/extractor/provider registrations, event handlers, registrations with other plugins such as `tei-wizard` enhancements) so that `initialize()` can safely run again. Frontend extensions registered through `FrontendExtensionRegistry` are removed automatically. The test `TestBuiltinLifecycleConformance` in `tests/unit/fastapi/test_plugin_management.py` runs `initialize -> cleanup -> initialize` for all built-in plugins; plugin repositories run the same check with `check_lifecycle_conformance()` from `fastapi_app/lib/plugins/plugin_testing.py`.
- **Disabling cascades along `dependencies`.** Disabling a plugin makes its dependents `inactive`; they return when it is enabled again (unless they are disabled explicitly). Dependents are cleaned up first, dependencies are initialized first.
- **Inactive plugins answer 404.** Custom routes (`routes.py`) are gated with a router dependency and `static/` mounts with `GatedStaticFiles`; `/api/v1/plugins` and `/extensions.js` list only active plugins.
- **Module-level code and `__init__()` still run at startup** for disabled plugins, so keep them free of side effects.
- **Every worker process applies the change.** The disabled set is stored in `data/db/plugins-state.json` (`{"generation": n, "disabled": [...]}`, `fastapi_app/lib/plugins/plugin_state.py`). The worker that serves the admin request writes it and runs the hooks; the other workers check the file every 2 seconds (`PluginManager.watch_state()`, started in the lifespan) and run `cleanup()`/`initialize()` themselves. Each worker reports the generation it has applied in `data/db/plugin-workers/<pid>.json`; `GET /api/v1/plugins/admin` returns `propagation` (`generation`, `workers`, `pending`) and the dialog waits until `pending` is 0. So hooks run once per worker, possibly a few seconds apart. The former config key `plugins.disabled` is migrated when the state file is created.
- **Status** is derived: `active`, `disabled`, `inactive` (dependency not active), `unavailable` (`is_available()` is false; override `unavailable_reason()` to explain why), `failed` (import error, unresolved dependency, or `initialize()` raised).
- **Optional metadata:** `"protected": True` prevents disabling (use for plugins the admin tooling depends on); `"readme_url"` overrides the README link shown in the manager (built-in plugins with a `README.md` link to GitHub automatically).

## Runtime Install

With `PTE_PLUGIN_INSTALL=1` (operator setting, see [Runtime Plugin Install](../user-manual/docker-deployment.md#runtime-plugin-install)), administrators install plugins from GitHub release wheels in the Plugin Manager. Modules: `plugin_catalog.py` (discovery), `plugin_wheel.py` (inspection, requirement check, unpacking), `plugin_install.py` (download and verification), `plugin_site.py` (`data/plugins/site/`), `plugin_install_policy.py` (settings and audit log), and the install/upgrade/remove methods of `PluginManager`.

- **Releases.** A plugin repository lists its plugins in `pte-plugins.json` on its default branch (`id`, `package`, `module`, `path`, `version`, `requires` (plugin ids), `dependencies` (other Python requirements), `engines`, optionally `readme`, an http(s) URL shown as the plugin's README link in the **Available** tab, which otherwise links the README of `path` on the default branch); a repository with one plugin uses `"path": "."`. Releases are tagged `<id>-v<version>` (`v<version>` in a single-plugin repository) and carry the wheel (`py3-none-any`) and `SHA256SUMS` as assets; [pte-plugins](https://github.com/mpilhlt/pte-plugins) creates them with its release workflow.
- **Install.** The wheel is downloaded, checked against `SHA256SUMS`, inspected without importing it (one `pte.plugins` entry point, only the plugin package plus `.dist-info`, no `.data`, compatible `engines`), and its `Requires-Dist` is checked against the installed distributions. Plugins that need packages that are not installed are refused ("install it with uv sync"). The wheel is unpacked into `data/plugins/site/<distribution>/<version>/` and recorded in `installed` of `plugins-state.json`. An existing directory of the same version (left by a removal that waits for a restart, or by an interrupted install) is replaced, and the path is dropped from `pending_removal`.
- **Not imported until enabled.** A new plugin is installed disabled. Disabled runtime-installed plugins are listed from their state entry (`PluginRecord.deferred`), not imported, also at startup. Enabling one imports it (`PluginRegistry.load_deferred()`), registers its routes and static files live and runs `initialize()`, in every worker (`PluginManager.reconcile()`).
- **Live routes.** `register_plugin_routes()` records the position after the startup plugin routes; `register_live_routes()` inserts the routes of a plugin loaded later at that position, before the catch-all compat router and static mounts, by replacing `app.router.routes` in one assignment, and resets `app.openapi_schema`.
- **Precedence.** The version directories are put at the front of `sys.path` at startup, so a runtime-installed version replaces a version installed with `uv sync` (its entry point and package are found first). Built-in plugins and plugins from `FASTAPI_PLUGIN_PATHS` cannot be replaced. An editable install of the same distribution (`npm run dev:install` in a pte-plugins checkout, recognized by `dir_info.editable` in its `direct_url.json`) takes precedence over the runtime-installed version, which is then neither activated nor listed, and a warning is logged at startup (`plugin_site.without_editable()`).
- **Upgrade and removal** of a plugin that is imported take effect only in worker processes started afterwards: the state records `restart_required_at` and `restart_plugins`, heartbeats carry each worker's start time, and `propagation.restart_pending` counts the workers still running old code. `POST /api/v1/plugins/admin/restart` calls `recycle_workers()` (`fastapi_app/lib/core/worker_recycle.py`): with `PTE_WORKER_RECYCLE=1` (set by `bin/start-prod`) it sends `SIGHUP` to the uvicorn supervisor, which restarts the workers one after the other; with `PTE_DEV_RELOAD_TRIGGER` (set by `bin/start-dev` with auto-reload) it writes to that file (`data/plugins/dev-reload-trigger.py`), which makes the reloader restart the dev server. `bin/start-dev` excludes `data/plugins/site/` from the watched files, so unpacking a plugin does not reload the dev server in the middle of an "Upgrade installed", which upgrades all plugins first and then restarts once. Superseded version directories (`pending_removal`) are deleted at startup once no older worker runs. Entries of `installed` whose package directory no longer exists in the site directory (for example deleted by hand) are dropped from the state at startup (`PluginManager._prune_missing_installed()`), so the plugin can be installed again; its `disabled` entry is kept. Enabling a plugin with a pending restart is refused.
- **Client reload**: after a worker applied a plugin change it calls the listeners of `PluginManager.add_change_listener()`; `fastapi_app/main.py` uses this to broadcast the SSE event `serverChanged` to the worker's clients. The clients compare `plugins_version` of `GET /api/v1/maintenance/status` (null while a restart is pending) with the value at page load and reload (`app/src/modules/server-change-monitor.js`).
- **Trust.** Repositories of `PTE_PLUGIN_TRUSTED_OWNERS` are trusted; others need the repository name as `confirm`, and `PTE_PLUGIN_TRUSTED_ONLY=1` refuses them. Only repositories in the catalog (`PTE_PLUGIN_SOURCES` and the `pte-plugin` topic search) can be installed from.
- **Audit.** Discover, install, upgrade, remove, enable, disable and restart are appended to `data/db/plugin-audit.jsonl` and logged.

## Plugin Configuration with Environment Variables

Plugins often need configuration that can be set via environment variables or config keys.

### Initialization Pattern

**Initialize configuration values in the plugin class `__init__()`**, not in the package's `__init__.py`. `plugin.py` and `routes.py` are imported as part of their package (`import_plugin_module()` in `fastapi_app/lib/plugins/plugin_paths.py`), so `__init__.py` runs first, but plugins without `__init__.py` are supported too, so keep required initialization out of it. The plugin constructor always runs when the plugin is loaded, so config keys are created from environment variables at that point:

```python
# plugin.py
from fastapi_app.lib.plugins.plugin_base import Plugin
from fastapi_app.lib.plugins.plugin_tools import get_plugin_config

class MyPlugin(Plugin):
    def __init__(self) -> None:
        # Initialize config values from environment variables
        get_plugin_config("plugin.my-plugin.enabled", "MY_PLUGIN_ENABLED", default=False, value_type="boolean")
        get_plugin_config("plugin.my-plugin.api-key", "MY_PLUGIN_API_KEY", default=None)
        get_plugin_config("plugin.my-plugin.timeout", "MY_PLUGIN_TIMEOUT", default=30, value_type="number")
```

For plugins with many keys, put them in an `init_plugin_config()` function in a `config.py` and call it from the constructor (see `pte_plugin_webdav_sync/config.py` in [pte-plugins](https://github.com/mpilhlt/pte-plugins)).

**Access configuration in plugin methods** using `get_config()`:

```python
# plugin.py
from fastapi_app.lib.utils.config_utils import get_config

class MyPlugin(Plugin):
    async def execute(self, context, params: dict) -> dict:
        config = get_config()
        api_key = config.get("plugin.my-plugin.api-key")
        timeout = config.get("plugin.my-plugin.timeout", default=30)

        # Use config values...
```

**Access configuration in custom routes** using `get_config()`:

```python
# routes.py
from fastapi_app.lib.utils.config_utils import get_config

@router.get("/action")
async def custom_action():
    config = get_config()
    api_key = config.get("plugin.my-plugin.api-key")

    # Use config values...
```

**Priority**: non-empty value in the config file (`data/db/config.json`) > non-empty environment variable > default value. An empty string counts as unset in both places.

**Key points**:

- Initialize config in the plugin class `__init__()` using `get_plugin_config()` (creates keys from env vars)
- Access config everywhere else using `get_config()` (retrieves existing keys)
- A missing key is created with the resulting value on first initialization (the environment variable's value if set, otherwise the default). A key stored as an empty string stays empty, so that the environment variable keeps applying when it is set or changed later; in that case only the return value of `get_plugin_config()` contains the variable's value, `get_config().get()` returns `""`. Keep the returned value when the default is empty and the variable may be set later.
- Routes and plugin methods use the same `get_config()` pattern

**MANDATORY: Mask credentials** — Any plugin that reads an API key, password, token, or other credential from an environment variable and stores it via `get_plugin_config()` **must** pass `masked=True`. This ensures the value is excluded from the public (pre-auth) config endpoint and displayed as `****` in the config editor:

```python
get_plugin_config(
    "plugin.my-plugin.api-key",
    "MY_PLUGIN_API_KEY",
    default=None,
    description="API key for My Plugin",
    masked=True,   # REQUIRED for any secret / credential
)
```

Failure to pass `masked=True` for credentials is a security defect.

**Value formats** — A string key with a fixed syntax declares it with `value_format`, so that the server and the config editor reject malformed values. The only format is `regex-list`, comma-separated regular expressions with a pattern containing a comma enclosed in double quotes; parse it with `split_pattern_list()` from `config_utils.py` (see `llm/model_filter.py`):

```python
get_plugin_config("plugin.my-plugin.model-filter", "MY_PLUGIN_MODEL_FILTER", default="", value_format="regex-list")
```

Masked values are stored encrypted in `config.json` (`"fernet:<token>"`, with the key of the user secret store) and decrypted by `get_plugin_config()`, `config.get()` and `get_config_value()`. `config.load()` returns the stored tokens, so read a secret with `get()`, never from `load()`.

A masked key without a value (no environment variable, `default=None`) is stored as an empty string, so that it appears as "not set" in the config editor and administrators can enter a shared key there. An empty string counts as unset: the environment variable still applies at every start without being copied into `config.json`, and plugins must treat an empty value like a missing one. Administrators can clear a masked value in the config editor (it saves `""`) and delete any `plugin.*` key (`DELETE /api/v1/config/{key}`); code reading a plugin key must therefore cope with a missing key until the next start re-registers it.

**Example - Plugin availability based on config**:

```python
@classmethod
def is_available(cls) -> bool:
    """Only available if enabled in config."""
    from fastapi_app.lib.plugins.plugin_tools import get_plugin_config

    enabled = get_plugin_config(
        "plugin.my-plugin.enabled",
        "MY_PLUGIN_ENABLED",
        default=False,
        value_type="boolean"
    )

    if not enabled:
        return False

    # Check if required configuration is present
    api_key = get_plugin_config(
        "plugin.my-plugin.api-key",
        "MY_PLUGIN_API_KEY",
        default=None
    )

    if not api_key:
        return False

    return True
```

**Reference Implementation**: See [local_sync plugin](https://github.com/mpilhlt/pte-plugins/tree/main/plugins/local-sync/src/pte_plugin_local_sync) for complete example.

## Translations

A plugin translates its user-facing strings with catalogs in `<plugin dir>/locales/<locale>.json` (namespace `plugin.<id>`): server messages with `user_error(status_code, "plugin.<id>:<key>", **params)`, strings of frontend extensions with `this.getDependency('i18n').t('plugin.<id>:<key>')`. English is required, other locales are optional. See [i18n.md](i18n.md#server-messages).

## Role-Based Access

- `required_roles: ["admin"]` - Only admin users
- `required_roles: ["user"]` - Any authenticated user
- `required_roles: ["*"]` - Everyone (including anonymous)
- `required_roles: []` - Everyone (including anonymous)

Wildcard `*` in user roles grants access to all plugins. `required_roles` is any-of, so list every role that should see the plugin (e.g. `["admin", "backup", "restore"]`).

A plugin that needs its own roles adds them to `data/db/roles.json` in `initialize()` with an idempotent function (`ensure_roles(db_dir, roles)` from `fastapi_app.plugin_api`, implemented in `fastapi_app/lib/permissions/role_utils.py`), since the `config/roles.json` defaults are only copied on first start.

## Frontend Integration

Each endpoint appears as an entry in one of the toolbar's task menus, next to the entries of frontend plugins. Its section is the endpoint's `category`, falling back to the plugin's; the section decides the menu (`SECTIONS` in `app/src/plugins/tools/plugin.js`):

| Menu | Sections (`category`) |
| --- | --- |
| AI tools | `inference` (label "Model"), `annotation`, `ocr` |
| Tools | `document-rules`, `text-layer`, `grobid`, `schema` (alias `converter`), `sync` |
| Reports | `document` ("This document"), `collection` ("Collections") |
| Admin | `admin-access` ("Users & access"), `admin-system` ("System", alias `admin`), `admin-data` ("Data") |

Any other category becomes a section of its own at the end of the Tools menu, except `upload`: such an endpoint becomes an entry of the menu of the upload split button in the Extraction group (see [pdf-from-images.md](pdf-from-images.md#upload-methods)). Give admin-only endpoints one of the `admin-*` categories, so that they appear in the Admin menu. Frontend calls:

```javascript
const { apiClient } = this.getDependency('client');

// List plugins (role-filtered)
const { plugins } = await apiClient.plugins();

// Execute plugin
const response = await apiClient.pluginsExecute('my-plugin', { endpoint: 'execute', params: { param: 'value' } });
if (!response.success) throw new Error(response.error);
const result = response.result;
```

### Multi-Endpoint Menu Support

Plugins can define multiple menu entries, each calling a different endpoint with different parameters from the application state:

```python
@property
def metadata(self) -> dict[str, Any]:
    return {
        "id": "my-analyzer",
        "name": "Document Analyzer",
        "description": "Analyzes documents",
        "version": "1.0.0",
        "category": "analyzer",
        "required_roles": ["user"],
        "endpoints": [
            {
                "name": "analyze",
                "label": "Analyze Current XML",
                "description": "Analyze currently open XML document",
                "state_params": ["xml", "variant"]
            },
            {
                "name": "analyze_all",
                "label": "Analyze All Documents",
                "description": "Run analysis on all documents",
                "state_params": []
            },
            {
                "name": "info",
                "label": "Plugin Info",
                "description": "Get plugin information",
                "state_params": []
            }
        ]
    }
```

**Endpoint Definition Fields:**

- `name` (required): Endpoint method name (must match key in `get_endpoints()`)
- `label` (required): Display label for menu item
- `description` (optional): Tooltip text
- `state_params` (required): List of state fields to pass as parameters (see [app/src/state.js](../../app/src/state.js))
- `icon` (optional): Shoelace/Bootstrap icon name shown as the menu item's prefix icon
- `url_openable` (optional): If `true`, the endpoint can be opened from a link (see below)

**Opening an endpoint from a link:**

A link to the app with `#plugin=<plugin-id>/<endpoint-name>` in the URL hash opens that endpoint once the plugins are loaded (after login, if the user is not logged in yet), if the endpoint sets `"url_openable": True`. Its `state_params` are taken from the URL hash, falling back to the current state, e.g. `https://host/#plugin=annotation-progress/show_progress&collection=batch-1&variant=grobid`. The `plugin` parameter is removed from the hash after opening, so that a reload does not open the endpoint again. Only mark endpoints without side effects as `url_openable`, since a link runs them without user interaction. A view can build such a link from `window.top.location` to offer a "share link" (see the `annotation-progress` plugin).

**Available State Parameters:**

- `pdf` - PDF document ID
- `xml` - XML document ID
- `diff` - Diff XML document ID
- `xpath` - Current XPath selection
- `variant` - Variant filter
- `collection` - Current collection ID
- Other fields from `ApplicationState` typedef

**Backward Compatibility:**

- If `endpoints` not defined: Single menu item calls `execute` endpoint
- If `endpoints` is empty array: Plugin appears in list but adds no menu items

**Example with State Parameters:**

```python
async def analyze(self, context, params: dict) -> dict:
    """Analyze XML document from state parameters"""
    xml_id = params.get("xml")  # Passed from frontend state
    variant = params.get("variant")  # Passed from frontend state

    if xml_id:
        # Load and analyze the XML file
        from fastapi_app.lib.core.dependencies import get_db, get_file_storage
        from fastapi_app.lib.repository.file_repository import FileRepository

        db = get_db()
        file_repo = FileRepository(db)
        file_storage = get_file_storage()

        file_metadata = file_repo.get_file_by_id_or_stable_id(xml_id)
        if file_metadata and file_metadata.file_type == "tei":
            content_bytes = file_storage.read_file(file_metadata.id, "tei")
            text = content_bytes.decode("utf-8")
            # Perform analysis on text
            return {"analysis": "result"}

    return {"error": "No XML document open"}
```

## Backend Plugin Output Pattern

**IMPORTANT: When creating backend plugins that generate HTML or CSV output, ALWAYS use custom routes instead of returning content directly from plugin endpoints except when generating simple messages such a report on a completed task.**

### Pattern for HTML/CSV Output

1. **Plugin endpoint returns URLs** (not HTML/CSV content):

   ```python
   async def analyze(self, context, params: dict) -> dict:
       """Return URLs pointing to custom routes."""
       pdf_id = params.get("pdf")
       variant = params.get("variant")

       view_url = f"/api/plugins/my-plugin/view?pdf={pdf_id}&variant={variant}"
       export_url = f"/api/plugins/my-plugin/export?pdf={pdf_id}&variant={variant}"

       return {
           "outputUrl": view_url,    # For HTML view
           "exportUrl": export_url,  # For CSV export
           "pdf": pdf_id,
           "variant": variant
       }
   ```

2. **Custom routes generate content** (in `routes.py`):

   ```python
   @router.get("/view", response_class=HTMLResponse)
   async def view_history(
       pdf: str = Query(...),
       variant: str = Query("all"),
       user: dict[str, Any] = Depends(require_authenticated_user),
   ):
       """Generate HTML page with results."""
       # Process data
       # Generate HTML using generate_datatable_page() or custom template
       return HTMLResponse(content=html)

   @router.get("/export")
   async def export_csv(
       pdf: str = Query(...),
       variant: str = Query("all")
   ):
       """Generate CSV export."""
       # Process data
       # Generate CSV
       return StreamingResponse(
           iter([csv_content]),
           media_type="text/csv",
           headers={"Content-Disposition": f"attachment; filename=export.csv"}
       )
   ```

### Reference Examples

- `pte-plugins/plugins/edit-history/src/pte_plugin_edit_history/` - Collection-based edit history with DataTables
- `pte-plugins/plugins/annotation-history/src/pte_plugin_annotation_history/` - Document-based annotation history with nested tables



## API Endpoints

- `GET /api/v1/plugins` - List plugins (filtered by user roles)
- `POST /api/v1/plugins/{plugin_id}/execute` - Execute endpoint

Request body:

```json
{
  "endpoint": "execute",
  "params": {"key": "value"}
}
```

## Custom Routes (Optional)

Add `routes.py` for custom FastAPI routes. Plugin routes use the unversioned `/api/plugins` prefix:

```python
from fastapi import APIRouter

# Router prefix uses unversioned /api/plugins
router = APIRouter(prefix="/api/plugins/my-plugin", tags=["my-plugin"])

@router.get("/custom")
async def custom_route():
    return {"custom": "data"}
```

This creates the endpoint at `/api/plugins/my-plugin/custom`.

**Automatic Route Discovery:**

Routes are automatically discovered and registered by the `PluginManager` at application startup. The discovery process:

1. Searches for `routes.py` in each plugin directory
2. Imports it as part of the plugin package (`import_plugin_module()`)
3. Looks for a `router` object in the module
4. Registers the router with the FastAPI app via `app.include_router()`

**No manual registration is required** - simply create a `routes.py` file with a `router` export and it will be automatically discovered. The router is registered at the application level (not under `api_v1`), so routes are unversioned.

**Export in `__init__.py` (recommended):**

For consistency with other plugins, also export the router in `__init__.py`:

```python
# __init__.py
from .plugin import MyPlugin
from .routes import router

__all__ = ["MyPlugin", "router"]
```

**Path Requirements:**

- Router prefix should be `/api/plugins/{plugin-id}` (unversioned)
- The router is registered directly on the app (not under the versioned api_v1 router)
- Plugin routes are unversioned and independent of the main API versioning
- Plugin routes have no methods in the API client (`api-client-v1.js`)

**Frontend Access:**

Plugin routes should be called using the `callPluginApi` method from `BackendPluginsPlugin`, not the main `callApi` function:

```javascript
// In a frontend plugin or extension
const backendPluginsPlugin = this.getDependency('backend-plugins');

// GET request with query params
const response = await backendPluginsPlugin.callPluginApi(
  '/api/plugins/my-plugin/custom',
  'GET',
  { param1: 'value1', param2: 'value2' }
);

// POST request with JSON body
const response = await backendPluginsPlugin.callPluginApi(
  '/api/plugins/my-plugin/action',
  'POST',
  { data: 'value' }
);

// Handle different response types
const jsonData = await response.json();  // For JSON responses
const blob = await response.blob();      // For file downloads
const text = await response.text();      // For text responses
```

The `callPluginApi` method:

- Automatically adds authentication headers (`X-Session-ID`)
- Handles query parameters for GET requests
- Handles JSON body for POST/PUT/etc requests
- Returns the raw `Response` object for flexible response handling
- Throws errors for non-OK responses

## Authentication of Plugin Pages

Plugin pages (`outputUrl`, `executeUrl`, `sandbox.navigateIframe()`, `sandbox.openControlledWindow()`) never get the session id in their URL. The frontend requests a single-use launch token (`POST /api/v1/plugins/launch-token`, valid for 60 seconds) and loads `/api/plugins/<id>/<route>?launch=<token>`. `PluginWindowAuthMiddleware` ([plugin_window_auth.py](../../fastapi_app/lib/plugins/plugin_window_auth.py)) redeems the token, sets the HttpOnly cookie `pte_plugin_session` (`Path=/api/plugins/`, `SameSite=Strict`) and redirects to the same URL without the token. The address bar, the browser history and the access logs therefore never show the session id.

For every request under `/api/plugins/` without an `X-Session-ID` header, the middleware copies the cookie's session id into that header. Routes therefore authenticate through `X-Session-ID` only, with `Depends(require_authenticated_user)` or one of the other authentication dependencies:

- In page JavaScript, call plugin routes with plain same-origin `fetch()`, `EventSource`, links or `navigator.sendBeacon()`, and do not put the session id into URLs, neither in JavaScript nor in Python.
- Non-GET requests authenticated by the cookie are rejected if their `Origin` header names another host.
- The cookie belongs to the browser profile, not to a tab: the most recently opened plugin page decides which session it carries. So that two tabs logged in as different users can both use plugin pages, the sandbox client script (injected by `load_plugin_html()` / `wrap_html_with_sandbox_client()`) asks the application tab that opened the page for its session and adds it as `X-Session-ID` header to every same-origin `fetch()` and `XMLHttpRequest` to `/api/`, unless the request sets one itself. Plain navigations (reload, links, `window.location` downloads), `navigator.sendBeacon()` and `EventSource` cannot carry the header and use the cookie, so with parallel sessions in one browser they act for the session of the most recently opened plugin page.
- Logout clears the cookie.

## Key Files

- [fastapi_app/lib/plugins/plugin_base.py](../../fastapi_app/lib/plugins/plugin_base.py) - Base classes
- [fastapi_app/lib/plugins/plugin_registry.py](../../fastapi_app/lib/plugins/plugin_registry.py) - Discovery
- [fastapi_app/lib/plugins/plugin_manager.py](../../fastapi_app/lib/plugins/plugin_manager.py) - Lifecycle
- [fastapi_app/routers/plugins.py](../../fastapi_app/routers/plugins.py) - API routes
- [app/src/plugins/backend-plugins/plugin.js](../../app/src/plugins/backend-plugins/plugin.js) - Frontend integration

## Plugin Response Formats

Backend plugins can return results in three formats depending on the complexity and interaction requirements:

### 1. Inline HTML (for simple content)

Use the `html` field for short, simple text results that fit comfortably in the dialog:

```python
async def execute(self, context, params: dict) -> dict:
    """Return simple HTML content."""
    return {
        "html": "<p>Analysis complete. Found 42 matches.</p>"
    }
```

**When to use:**

- Short text results (a few paragraphs)
- Simple lists or small tables
- Quick status messages or summaries
- Content that doesn't need extensive formatting

### 2. Standalone Pages (for complex content)

Use the `outputUrl` field for complex, tabular data, or content requiring JavaScript libraries:

```python
async def execute(self, context, params: dict) -> dict:
    """Return URL to standalone page."""
    collection_id = params.get("collection")
    variant = params.get("variant")

    # Build URL to custom route that returns complete HTML page
    view_url = f"/api/plugins/my-plugin/view?collection={collection_id}&variant={variant}"
    export_url = f"/api/plugins/my-plugin/export?collection={collection_id}&variant={variant}"

    return {
        "outputUrl": view_url,      # Displayed in iframe
        "exportUrl": export_url,    # Optional: enable export button
        "collection": collection_id # Optional: pass data to frontend
    }
```

**When to use:**

- Large tables with sorting/filtering (e.g., DataTables)
- Content requiring external JavaScript libraries
- Complex visualizations or charts
- Multi-section reports
- Any content needing custom CSS or extensive styling

**Benefits:**

- Proper script execution (iframe loads scripts naturally)
- Better performance (libraries load once)
- "Open in new window" button for full-screen viewing
- Cleaner separation (route generates HTML, plugin coordinates)

**Implementation pattern:**

1. **Create a custom route** in `routes.py` that generates the full HTML page:

```python
from typing import Any

from fastapi import APIRouter, Depends, Query
from fastapi.responses import HTMLResponse
from fastapi_app.lib.plugins.plugin_tools import generate_datatable_page, escape_html
from fastapi_app.plugin_api import require_authenticated_user

router = APIRouter(prefix="/api/plugins/my-plugin", tags=["my-plugin"])

@router.get("/view", response_class=HTMLResponse)
async def view_results(
    collection: str = Query(...),
    variant: str | None = Query(None),
    user: dict[str, Any] = Depends(require_authenticated_user),
):
    """Generate standalone HTML page with results."""
    # Prepare table data
    headers = ["Column 1", "Column 2", "Column 3"]
    rows = [
        [escape_html("Data 1"), escape_html("Data 2"), "Data 3"],
        # ... more rows
    ]

    # Generate HTML page with DataTables
    html = generate_datatable_page(
        title="My Plugin Results",
        headers=headers,
        rows=rows,
        table_id="resultsTable",
        page_length=25,
        default_sort_col=0,
        default_sort_dir="desc",
        enable_sandbox_client=True  # For inter-window communication
    )

    return HTMLResponse(content=html)
```

1. **Return the URL** from your plugin endpoint:

```python
async def execute(self, context, params: dict) -> dict:
    collection_id = params.get("collection")
    view_url = f"/api/plugins/my-plugin/view?collection={collection_id}"

    return {
        "outputUrl": view_url,
        "collection": collection_id
    }
```

**See also:** [edit_history plugin](https://github.com/mpilhlt/pte-plugins/tree/main/plugins/edit-history/src/pte_plugin_edit_history) for complete example.

### 3. Preview-then-Execute Pattern (for operations requiring confirmation)

Use the `outputUrl` and `executeUrl` fields together for operations that should show a preview before execution:

```python
async def execute(self, context, params: dict) -> dict:
    """Return URLs for preview and execute endpoints."""
    collection_id = params.get("collection")
    variant = params.get("variant", "all")

    # Build URLs for preview and execute
    variant_param = f"&variant={variant}" if variant != "all" else ""
    preview_url = f"/api/plugins/my-plugin/preview?collection={collection_id}{variant_param}"
    execute_url = f"/api/plugins/my-plugin/execute?collection={collection_id}{variant_param}"

    return {
        "outputUrl": preview_url,      # Shows preview in iframe
        "executeUrl": execute_url,      # Execute button calls this URL
        "collection": collection_id,
        "variant": variant
    }
```

**When to use:**

- Operations that modify data (syncing, batch updates, deletions)
- Operations where users need to review changes before applying
- Operations that can be expensive and should be confirmed

**User flow:**

1. Plugin returns `outputUrl` and `executeUrl`
2. Frontend displays preview in iframe (from `outputUrl`)
3. Execute button appears in dialog footer
4. User reviews changes and clicks Execute
5. Execute button loads `executeUrl` in the same iframe
6. Execute button is hidden after clicking

**Implementation pattern:**

Create two routes in `routes.py`:

```python
@router.get("/preview", response_class=HTMLResponse)
async def preview_operation(
    collection: str = Query(...),
    user: dict[str, Any] = Depends(require_authenticated_user),
):
    """Generate preview HTML (dry-run mode)."""
    # Perform dry-run operation
    # Generate detailed HTML with preview notice
    # Return HTML with message: "Click Execute to apply these changes"
    return HTMLResponse(content=preview_html)

@router.get("/execute", response_class=HTMLResponse)
async def execute_operation(
    collection: str = Query(...),
    user: dict[str, Any] = Depends(require_authenticated_user),
):
    """Execute the operation and return summary HTML."""
    # Perform actual operation
    # Generate summary HTML (statistics only)
    return HTMLResponse(content=summary_html)
```

**Preview HTML structure:**

- Include prominent notice: "Preview Mode - Click Execute to apply changes"
- Show detailed list of changes that will be made
- Use complete HTML document with styles
- Keep layout clean and readable

**Execute HTML structure:**

- Show success message
- Display summary statistics only (no details)
- Optionally show errors if any occurred
- Use complete HTML document with styles

**See also:** [local_sync plugin](https://github.com/mpilhlt/pte-plugins/tree/main/plugins/local-sync/src/pte_plugin_local_sync) for complete example.

### 4. Options-then-Execute Pattern (for user-configured operations)

Use `outputUrl` with `sandbox.navigateIframe()` when the user must configure options in a form before execution starts. Unlike Preview-then-Execute (which uses a fixed `executeUrl`), this pattern lets the iframe build the next URL dynamically based on form input.

**User flow:**

1. Plugin endpoint returns `outputUrl` pointing to an options form route
2. Frontend loads form in iframe
3. User configures options, clicks "Start"
4. Form JS calls `sandbox.navigateIframe('/api/plugins/.../execute?params...')`
5. Sandbox adds a launch token and navigates iframe to execution route
6. Execution route runs and displays results

**Key requirements:**

- Options form must include `generate_sandbox_client_script()` so `sandbox.navigateIframe()` is available
- Authentication is handled automatically (see [Authentication of Plugin Pages](#authentication-of-plugin-pages)) — form JS only builds the path and query parameters
- "Cancel" button can call `sandbox.closeDialog()`
- Each page in the chain is a full page load; the sandbox client reconnects on each navigation

For detailed implementation pattern with code examples, see [Options-then-Execute Pattern](../development/plugin-system-backend.md#4-options-then-execute-pattern-for-user-configured-operations).

**See also:** [update_metadata plugin](https://github.com/mpilhlt/pte-plugins/tree/main/plugins/update-metadata/src/pte_plugin_update_metadata) for complete example.

## Interactive HTML Content

Both response formats support interactive elements through the **Plugin Sandbox** interface.

### Plugin Sandbox API

When plugin content is displayed (either via `html` or `outputUrl`), a `window.pluginSandbox` object (or `window.sandbox` in standalone pages) exposes methods to interact with the application:

```javascript
// Available methods:
// - In inline HTML: window.pluginSandbox
// - In standalone pages (outputUrl): window.sandbox

// Update application state (any fields from ApplicationState) - async
await pluginSandbox.updateState({ xml: 'doc-id', variant: 'model-x' });

// Close the result dialog
pluginSandbox.closeDialog();

// Navigate the iframe to a new URL (authenticated with a launch token automatically)
sandbox.navigateIframe('/api/plugins/my-plugin/execute?param=value');

// Show the result of another backend plugin endpoint in the result dialog, in place of this page
// (plugin API 1.22). The dialog shows a Back button that returns to this page. The params are passed
// as they are, without the endpoint's state params. From a page in its own window, the result opens
// in the application window's dialog.
sandbox.executePlugin('annotation-progress', 'show_progress', { collection: 'c1', variant: 'v1' });

// Convenience: Open a document (updates xml state, clears diff, closes dialog) - async
await pluginSandbox.openDocument('stable-id');

// Convenience: Open diff view (updates xml and diff states, closes dialog) - async
await pluginSandbox.openDiff('stable-id-1', 'stable-id-2');
```

### Dialogs in plugin pages

The sandbox client script also defines `window.pteDialog`, modal dialogs that replace the blocking native `alert()`, `confirm()` and `prompt()` in plugin pages (plugin API 1.20). They are shown in the plugin page itself, with a native `<dialog>` element, and work without Shoelace and without an application window:

```javascript
await pteDialog.alert('The test could not be deleted.', 'Error');
if (!await pteDialog.confirm('Delete this preset?', 'Delete preset', { okLabel: 'Delete', danger: true })) return;
const name = await pteDialog.prompt('Preset name:', 'Rename preset', currentName); // null when cancelled
```

Messages are shown as text (line breaks kept), not as HTML. Pages served with `load_plugin_html()`, `generate_datatable_page(enable_sandbox_client=True)` or `generate_sandbox_client_script()` have it; a page built as an HTML string gets it from `wrap_html_with_sandbox_client(html)` (exported by `fastapi_app.plugin_api` since 1.20). Frontend extensions use the `dialog` plugin instead (`getDependency('dialog')`, see [frontend-extensions.md](../development/frontend-extensions.md)).

### Example: Clickable Links

**In inline HTML:**

```python
async def execute(self, context, params: dict) -> dict:
    """Generate interactive HTML with clickable links."""
    doc_id = "abc123"

    # Create clickable link that opens document
    html = f'''
    <p>View document:
      <a href="#"
         onclick="window.pluginSandbox.openDocument('{doc_id}'); return false;"
         style="color: #0066cc; text-decoration: underline;">
        {doc_id}
      </a>
    </p>
    '''

    return {"html": html}
```

**In standalone pages (outputUrl):**

When using `generate_datatable_page()` with `enable_sandbox_client=True`, use `sandbox` (not `pluginSandbox`):

```python
# In your custom route
from fastapi_app.lib.plugins.plugin_tools import escape_html

doc_link = f'''<a href="#"
   onclick="sandbox.openDocument('{entry["stable_id"]}'); return false;"
   style="color: #0066cc; text-decoration: underline;">
   {escape_html(entry["doc_label"])}
</a>'''

rows.append([
    escape_html(entry["date"]),
    doc_link,  # Clickable link
    escape_html(entry["description"])
])
```

### Available State Fields

The sandbox can update any field from `ApplicationState` (see [app/src/state.js](../../app/src/state.js)):

- `xml` - Open XML document ID
- `diff` - Diff XML document ID (triggers diff view when set with `xml`)
- `pdf` - Open PDF document ID
- `xpath` - Current XPath selection
- `variant` - Variant filter
- `collection` - Current collection ID
- Other fields as needed

### Implementation Examples

- **Inline HTML**: The [iaa_analyzer plugin](https://github.com/mpilhlt/pte-plugins/tree/main/plugins/iaa-analyzer/src/pte_plugin_iaa_analyzer/plugin.py) demonstrates inline HTML with clickable stable IDs and match counts that open documents or diff views
- **Standalone pages**: The [edit_history plugin](https://github.com/mpilhlt/pte-plugins/tree/main/plugins/edit-history/src/pte_plugin_edit_history) demonstrates the `outputUrl` pattern with a complete DataTables implementation

### Utility Functions

The `fastapi_app.lib.plugins.plugin_tools` module (re-exported by `fastapi_app.plugin_api`) provides utilities for generating plugin content:

**`generate_datatable_page()`** - Generate complete HTML page with sortable DataTables table:

```python
from fastapi_app.lib.plugins.plugin_tools import generate_datatable_page, escape_html

html = generate_datatable_page(
    title="Results",                    # Page title
    headers=["Col1", "Col2"],          # Column headers
    rows=[                              # Table rows (can contain HTML)
        [escape_html("A"), "B"],
        [escape_html("C"), "D"]
    ],
    table_id="myTable",                # HTML table ID
    page_length=25,                    # Rows per page
    default_sort_col=0,                # Sort column index
    default_sort_dir="desc",           # "asc" or "desc"
    enable_sandbox_client=True,        # Include sandbox for links
    custom_css="",                     # Additional CSS
    custom_js=""                       # Additional JavaScript
)
```

**`VENDOR_URLS`** - URLs of the third-party libraries that the server serves for plugin pages (plugin API 1.23). `generate_datatable_page()` uses them; pages built by hand reference them instead of public CDNs, so that they also work on instances without internet access or behind a restrictive proxy or Content Security Policy:

| Key | Library |
| --- | --- |
| `jquery` | jQuery 4.1 |
| `datatables.js` | DataTables 3.1 (registers `$.fn.DataTable` when jQuery is loaded first) |
| `datatables.css` | DataTables 3.1 default styling |

```python
from fastapi_app.plugin_api import VENDOR_URLS

head = f'<script src="{VENDOR_URLS["jquery"]}"></script>'
```

In static HTML files, use the same paths (`/third-party/jquery/jquery.min.js`, `/third-party/datatables/jquery.dataTables.min.js`, `/third-party/datatables/jquery.dataTables.min.css`); they do not change with the library versions. DataTables 2 and later renamed the classes and IDs it generates: style `.dt-container`, `.dt-search`, `.dt-paging` and `.dt-ordering-asc` instead of `.dataTables_wrapper`, `#<table-id>_filter`, `.dataTables_paginate` and `.sorting_asc`. The `vendor` build step copies the files from `node_modules` (`scripts/build/copy-vendor.js`). A library that only one plugin uses is shipped in that plugin's `static/` folder and loaded from `/api/plugins/<plugin-id>/static/...` (e.g. the diff viewer of iaa-analyzer in `static/third-party/`). Do not load scripts or stylesheets from public CDNs: a unit test (`tests/unit/js/copy-vendor.test.js`, and `tests/test_packages.py` in pte-plugins) fails on CDN URLs in shipped files.

**`escape_html()`** - Escape HTML to prevent XSS:

```python
from fastapi_app.lib.plugins.plugin_tools import escape_html

safe_text = escape_html(user_input)  # Escapes <, >, &, ", '
```

**`generate_sandbox_client_script()`** - Generate sandbox client for custom HTML pages (advanced use). In development it extracts the API live from `app/src/modules/backend-plugin-sandbox.js`. In production that source directory is removed after the frontend build (see `Dockerfile`), so it instead reads the script pre-generated at build time into `app/dist/sandbox-client.js` by `scripts/build/generate-sandbox-client-script.py`. If you add a method to `PluginSandbox` (`backend-plugin-sandbox.js`), no action is needed beyond the normal build - the script is regenerated as part of the Docker build automatically.

**`load_plugin_html()`** - Load an HTML template from `static/` and inject the sandbox client automatically:

```python
from fastapi_app.lib.plugins.plugin_tools import load_plugin_html

@router.get("/view", response_class=HTMLResponse)
async def view_page(...):
    html = load_plugin_html(__file__, "view.html")
    return HTMLResponse(content=html)
```

Reads `static/view.html` relative to the calling module's directory. Pass `inject_sandbox=False` to skip sandbox injection.

**`wrap_html_with_sandbox_client()`** - Lower-level helper that injects the sandbox client script into an arbitrary HTML string (advanced use).

**IMPORTANT**: Never inline long HTML strings in route files. Place HTML in external template files in `static/` and load them with `load_plugin_html()`.

## Frontend Extensions

Backend plugins can register JavaScript files that extend frontend functionality. These extensions integrate with the application's PluginManager lifecycle and have access to a controlled sandbox API.

See [Frontend Extensions](../development/frontend-extensions.md) for detailed documentation.

Quick reference:

- Register extensions via `FrontendExtensionRegistry.register_extension(path, plugin_id)`
- Extensions integrate with PluginManager lifecycle (`install`, the startup phases `start`, `authenticated`, `documentsLoaded`, `ready`, and `onStateUpdate`); `start()` runs before the login
- Use sandbox for controlled API access (`ui`, `dialog`, `notify`, `invoke`, etc.)
- Ship HTML templates and stylesheets in `templates/` next to `extensions/`; they are inlined into the extension bundle and used with `this.createSingleFromTemplate(name, ...)`. Top-level element names start with the plugin id in camelCase. See [HTML Templates and Stylesheets](../development/frontend-extensions.md#html-templates-and-stylesheets) and the reference implementation `tests/fixtures/plugins/reference_plugin`
- Test fixture plugins can set `"hidden": True` in their metadata to be left out of the plugin manager list

**Example registration in plugin initialize():**

```python
from fastapi_app.lib.plugins.frontend_extension_registry import FrontendExtensionRegistry
from pathlib import Path

async def initialize(self, context: PluginContext) -> None:
    registry = FrontendExtensionRegistry.get_instance()
    extension_file = Path(__file__).parent / "extensions" / "my-extension.js"
    if extension_file.exists():
        registry.register_extension(extension_file, self.metadata["id"])
```


### Fallback for the PDF sync

When the text of the selected XML node is not found in the PDF (typically because the PDF is a scan without text layer), or the node has no text at all (e.g. an empty `<pb/>` selected via the navigation), the editor sync plugin (`app/src/plugins/editor-sync/plugin.js`, "Locate in PDF" toggle button) asks the `pdfSearch.fallback` extension point for a page. A frontend extension implements it to supply its own heuristic:

```javascript
/**
 * @import { PluginContext } from '../../../../app/src/modules/plugin-context.js'
 */

export default class MyExt extends FrontendExtensionPlugin {
  static extensionPoints = ['pdfSearch.fallback'];

  constructor(/** @type {PluginContext} */ context) {
    super(context, { name: 'my-ext' });
  }

  /**
   * @param {Element} node - the selected XML node
   * @param {{xml: string|null, pageCount: number}} info - the document id and the page count of the loaded PDF
   * @returns {{page: number}|null} 1-based PDF page, or null if the handler does not apply to this document
   */
  ['pdfSearch.fallback'](node, { pageCount }) {
    return { page: 3 }
  }
}
```

The first handler returning a valid page wins; the viewer scrolls to the top of that page. The pdf-tei-editor plugin [pte-edition-plugin](https://github.com/cboulanger/pte-edition-plugin) uses it to map the nearest preceding `<pb>` to a PDF page, taking the pages of the prepended form into account.

## Notes

- **Directory naming**: Use underscores (e.g., `my_plugin`) not hyphens (e.g., `my-plugin`) in directory names to avoid Python import issues
- Shadow DOM: Frontend uses `querySelector` to access Shoelace menu elements
- Plugin discovery happens at startup
- Plugins can be reloaded without restart in dev mode
- Use `PluginManager.get_instance()` to access plugin manager
- **Plugin Sandbox**: Always available as `window.pluginSandbox` when plugin HTML is displayed
- **HTML escaping**: Always escape user-provided content in HTML to prevent XSS attacks
