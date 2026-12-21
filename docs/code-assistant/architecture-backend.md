# Backend Architecture

Quick reference for understanding the FastAPI backend structure.

For frontend architecture, see [architecture-frontend.md](./architecture-frontend.md).

## Overview

- **Main application**: [fastapi_app/main.py](../../fastapi_app/main.py) - FastAPI app with router and plugin registration
- **API routes**: [fastapi_app/routers/](../../fastapi_app/routers/) - Route handlers (`files_*.py`, `users.py`, etc.)
- **Library**: [fastapi_app/lib/](../../fastapi_app/lib/) - Core logic organized by domain
- **Plugins**: [fastapi_app/plugins/](../../fastapi_app/plugins/) - Plugin implementations
- **Data storage**: `data/` - PDFs and TEI/XML files
- **Configuration**: `config/` (defaults) and `data/db/` (runtime)
- **Database**: `data/db/metadata.db` - SQLite file metadata database

## Library Structure (`fastapi_app/lib/`)

### `core/` — Infrastructure

| File | Purpose |
| --- | --- |
| `database.py` | `DatabaseManager`, connection pooling |
| `startup.py` | Initialization of the data directory at startup, one worker process at a time |
| `database_init.py` | Database initialization at application startup |
| `db_schema.py` | Schema initialization |
| `db_utils.py` | Database utilities |
| `sqlite_utils.py` | SQLite-specific utilities |
| `db_init.py` | DB initialization helpers |
| `dependencies.py` | FastAPI dependency injection providers |
| `locking.py` | Document locks (`acquire_lock`, `release_lock`, `take_over_lock`, `cleanup_stale_locks`) |
| `sessions.py` | Session management |
| `access_tokens.py` | Personal access tokens for API authentication |
| `login_rate_limit.py` | Limits failed login attempts (password and access-token logins) |
| `shared_data.py` | Host-wide shared data directory |
| `url_cache.py` | Directory-backed, TTL-based cache for content fetched from a URL |
| `git_forge_adapters.py` | Registry of git-forge URL adapters (GitHub, GitLab, ...) |
| `schema_validator.py` | Schema validation |
| `data_restore.py` | Staging and applying backup restores (`data/.restore/`, applied at worker start under a file lock) |
| `worker_recycle.py` | Replacing the uvicorn workers via SIGHUP (`PTE_WORKER_RECYCLE`, set by `bin/start-prod`) |
| `request_cancellation.py` | `CancelledRequestMiddleware`: ends requests that uvicorn cancels at shutdown/reload with a 503 and a one-line log instead of an "Exception in ASGI application" traceback. Routes need no own `CancelledError` handling |
| `gc_registry.py` | Garbage-collection task registry (`register_gc_task`, `run_gc`, `GcContext`, `GcResult`); `POST /api/v1/files/garbage_collect` runs every registered task. A core component that keeps data which can go stale registers its task with a module-level call in its own module (e.g. `register_message_gc_task()` at the end of `lib/messages/service.py`), so it is registered as soon as the module is imported; there is no central list. The module must be imported when the app starts (a test in `test_gc_registry.py` checks the core task ids). The registry itself registers the tmp-dir task; plugins register theirs in `initialize()` |
| `gc_hooks.py` | Deprecated `register_gc_handler` shim for plugins (wraps the handler into a `plugin:<id>` task) |
| `migration_runner.py` | Migration execution |
| `migrations/` | Migration system (`base.py`, `manager.py`, `utils.py`, `versions/`) |

### `models/` — Pydantic Data Models

| File | Purpose |
| --- | --- |
| `models.py` | Core models (`FileMetadata`, etc.) |
| `models_files.py` | File operation models |
| `models_extraction.py` | Extraction models |
| `models_permissions.py` | Permission models |
| `models_sync.py` | Sync models (re-exported from `lib/sync/models.py`) |
| `models_validation.py` | Validation models |
| `models_ocr.py` | OCR API models |
| `models_bookmarks.py`, `models_messages.py`, `models_navigation_xpath.py`, `models_user_preferences.py`, `models_document_rules.py`, `models_rename.py` | Models of the respective APIs |

### `repository/` — Data Access Layer

| File | Purpose |
| --- | --- |
| `file_repository.py` | File metadata repository. Each TEI file is attached to its PDF (`pdf_stable_id`); `get_pdf_for_file()` returns it, `get_pdf_for_document()` the canonical PDF of the document, and document-level queries list only the canonical PDF unless `include_all_pdfs=True` (see [Backend Plugins - OCR Engines](backend-plugins.md#ocr-engines)) |
| `permissions_db.py` | Permissions database |
| `doc_labels.py` | Display labels of documents for lists such as messages and bookmarks |

### `services/` — Business Logic

| File | Purpose |
| --- | --- |
| `metadata_extraction.py` | Metadata extraction service |
| `metadata_update_utils.py` | Metadata update utilities |
| `language_detection.py` | Language detection for extracted documents |
| `tei_versions.py` | Creating new versions of TEI documents (`create_tei_version()`) |
| `trash.py` | The trash of deleted files: listing (`list_trash()`), restore rules (`restore_files()`: whole delete requests, the PDF a TEI needs, gold demotion), purge (`purge_trash()`), daily retention purge (`trash_retention_task()`, `files.trash.retention-days`). A soft delete keeps the stored content, permissions and bookmarks; the purge releases them and emits `file.purged`. Routes in `routers/files_trash.py` |
| `service_registry.py` | Service registry |

### `sync/` — Synchronization base

| File | Purpose |
| --- | --- |
| `base.py` | `SyncServiceBase`, abstract base class of synchronization services (implemented by plugins, e.g. WebDAV sync) |
| `models.py` | Pydantic models of sync operations |

### `storage/` — File I/O

| File | Purpose |
| --- | --- |
| `file_storage.py` | File storage operations |
| `file_importer.py` | File import utilities |
| `file_exporter.py` | File export utilities |
| `file_zip_exporter.py` | ZIP export |
| `file_zip_importer.py` | ZIP import |
| `file_gc.py` | GC tasks of the file repository and storage (deleted files, orphaned storage files, duplicates, collections, orphaned XML) |
| `storage_gc.py` | Reference-count garbage collection used by `bin/cli_storage_gc.py` |
| `storage_references.py` | Reference counting |

### `permissions/` — Access Control

| File | Purpose |
| --- | --- |
| `access_control.py` | Access control manager |
| `acl_utils.py` | ACL utilities |
| `role_utils.py` | Role management |
| `group_utils.py` | Group management |
| `user_utils.py` | User utilities (`user_has_collection_access`, `get_user_collections`) |
| `access_token_permissions.py` | Who may create, list and revoke personal access tokens |

### `plugins/` — Plugin System (Generic)

| File | Purpose |
| --- | --- |
| `plugin_base.py` | Plugin base classes |
| `plugin_manager.py` | Plugin lifecycle management, route and static file mounting |
| `plugin_registry.py` | Plugin discovery and registration |
| `plugin_paths.py` | Plugin search paths (`FASTAPI_PLUGIN_PATHS`), `import_plugin_module()` |
| `plugin_tools.py` | Plugin utilities (`get_plugin_config`, `load_plugin_html`) |
| `plugin_manifest.py` | The optional `pte-plugin.json` manifest |
| `plugin_state.py` | Plugin state shared by all server processes |
| `plugin_gate.py` | Request-time gating of plugin routes and static files |
| `plugin_window_auth.py` | Authentication of plugin pages without the session id in the URL |
| `plugin_install.py`, `plugin_install_policy.py`, `plugin_wheel.py`, `plugin_site.py`, `plugin_deps.py`, `plugin_catalog.py` | Runtime install of plugins from GitHub release wheels into `data/plugins/site/`, operator policy and audit log |
| `plugin_info.py` | Serializable plugin information for the admin API |
| `plugin_manual.py` | Pages that plugins contribute to the user manual |
| `plugin_testing.py` | Test helpers for plugins |
| `frontend_extension_registry.py` | Frontend extension registration |
| `extension_templates.py` | HTML templates and stylesheets of frontend extensions |

### `extraction/` — Extraction Framework (Generic)

| File | Purpose |
| --- | --- |
| `base.py` | `BaseExtractor` class |
| `llm_base.py` | LLM extractor base |
| `registry.py` | Extractor registry |
| `manager.py` | Extractor management |
| `run.py` | The run of an extraction, shared by `POST /api/v1/extract` and the `extract` job |
| `job_types.py` | The job type `extract` |
| `http_utils.py` | HTTP utilities |

### `llm/` — LLM providers and review helpers

Shared by the OCR review and the `annotation-review` plugin (plugin API 1.9.0; `annotation-review` requires `^1.9`).

| File | Purpose |
| --- | --- |
| `base.py` | `LLMProvider` abstraction |
| `registry.py` | Registry of LLM provider connectors (see [LLM Registry](../development/llm-registry.md)) |
| `openai_compatible.py` | Provider for endpoints speaking the OpenAI chat/completions API |
| `default_model.py`, `model_filter.py`, `model_access.py` | Installation-wide default model, admin include/exclude filter, authorization for a model |
| `metered_provider.py`, `usage.py`, `usage_store.py` | Recording of inference usage in `data/db/inference_usage.db` |
| `rate_limit.py` | Recognizing rate limits and exhausted quotas |
| `json_response.py` | `extract_json_list()`: tolerant parsing of a JSON list from a model response (code fences, unescaped quotes, truncated lists); raises `UnusableResponseError` |
| `review_call.py` | `complete_with_retry()`: one LLM call, with a single feedback retry when every result was dropped |
| `http_errors.py` | `llm_http_error()`: maps LLM and provider errors to `HTTPException` (403 model access, 429 rate limit, 502 provider failure or unusable response) or `None` |

### `ocr/` — OCR text layer

| File | Purpose |
| --- | --- |
| `base.py`, `registry.py` | Base class and registry of OCR engines |
| `job_types.py` | OCR runs as jobs |
| `text_quality.py`, `layout_check.py` | Quality of the text layer, check whether it matches the page |
| `provenance.py` | Where the text layer of a PDF comes from |
| `languages.py`, `page_images.py`, `progress.py`, `training_lines.py` | Language codes, page images for vision models, progress reports, Tesseract training lines |
| `text_layer.py` | Reads the words of the invisible OCR text layer of a PDF (`read_text_layer`) and patches words in place (`patch_text_layer`). The width of a patched word is kept with `Tz` and `TJ` kerning; characters missing from the font are added to its `ToUnicode` CMap, `/W` and `CIDToGIDMap`. Refuses visible text, pages whose font objects are shared with visible text, and fonts other than Type0/Identity-H. Without corrections the layer is unchanged: corrections are not written by synthesizing hOCR and rendering again. |
| `text_corrections.py` | Derives word corrections by diffing the words of the TEI pages with the words of the text layer. Tokenization shifts and moved blocks are ignored; word-count changes, unrelated multi-word blocks, unpatchable pages and pages without a layer page are reported as unwritable. |
| `llm_review.py` | LLM review of OCR errors per page window of a zone document (#931 Part A). The prompt shows the plain text of the lines with their ids and asks for line corrections. `parse_corrections()` drops implausible ones: unknown lines, `old` not in the line, and a `difflib` ratio of the case-folded letters of `old` and `new` below `ocr.llm-review.min-letter-similarity` (default 0.5; not applied when a side has fewer than 3 letters, so footnote number fixes pass). `findings_from_corrections()` maps them to findings `{id, old, new, rationale}` with `old` an exact, unique substring of the TEI XML; corrections across markup are dropped. Page windows come from `zone_lines.page_windows()`, `window_lines()` and `window_range()`. |
| `line_review.py` | Text-only core of the LLM review, shared by `llm_review.py` (TEI) and `llm_correction.py` (PDF text layer): `ReviewLines` (numbered lines), prompts, `parse_corrections()` (drops unknown lines, `old` not in the line and corrections below the letter-similarity threshold, which the caller passes) and `review_lines_window()`. |
| `llm_correction.py` | LLM correction pass after OCR (#931 Part C), `correct_text_layer()`. Selects pages with `text_quality.pages_needing_review` (character and token heuristics plus `has_suspicious_marker`, which recognises misread footnote markers by shape with or without a closing bracket), skips pages that cannot be patched or have a text object with more than 80 words (`MAX_LINE_WORDS`), reviews at most `ocr.llm-correction.max-pages` pages (default 50; the rest is in `pages_over_limit`) in windows of at most 2 pages via `line_review.py` with the stricter threshold `ocr.llm-correction.min-letter-similarity` (default 0.7), and turns corrections into whole-word `WordPatch`es for `patch_text_layer`. The context lines of a window come only from its run of consecutive selected pages and their neighbouring pages (`ReviewLines.context`). Each changed word is checked on its own (`_implausible_word`): a change of its digits, whatever the word's length, is only accepted as a restored footnote marker (`_marker_change`: old = letters + 1-4 characters of `MISREAD_MARKER_CHARS` + trailing punctuation, new = the same letters + 1-3 digits + the same punctuation; no bracket needed); other changes must pass the letter similarity, and words with fewer than 3 letters are not changed. Otherwise the correction is dropped. Never raises: LLM and patching problems end up in the `CorrectionRun` result. |

The routes `POST /api/v1/ocr/text-corrections/preview` and `/apply` (`fastapi_app/routers/ocr.py`) use these modules. `apply` writes the corrected PDF, calls the corrected PDF handler registered by the extractor plugin of the document's variant (plugin API 1.8.0) to regenerate its data and update the TEI, then stores the corrected PDF as a new PDF of the document with `create_pdf_version()` (the edited TEI stays attached to its PDF) and saves the updated TEI as a new version attached to the corrected PDF with `create_tei_version()` (`fastapi_app/lib/services/tei_versions.py`, shared with `POST /api/v1/files/save`). Both routes refuse a TEI locked by another session. The applied corrections are recorded under `text_corrections` in the PDF's file metadata. With `pages` (0-based PDF page indices, from `OcrReviewPlanResponse.pages`), both routes read and compare only these pages (`read_text_layer(page_indices=...)`, `tei_words(page_indices=...)`), and `apply` neither calls the corrected PDF handler nor creates a version: it creates the corrected PDF, attaches the given version to it (`FileUpdate.pdf_stable_id`), records the write in an unlabelled `revisionDesc/change` and returns `new_version: false`. The corrected PDF's record then carries `pages`, which marks the document as not updated for its PDF; the next whole-document `apply` calls the handler even if no corrections are left (`update_pending` in the preview) and creates the "Corrected text layer" version on the same PDF. Frontend: `app/src/plugins/text-corrections/plugin.js` (`writePages()` for the focus action of the `ocr-review` plugin, which updates the editor with `applyRemoteContent()` and the viewer with `services.showPdf()`).

The routes `POST /api/v1/ocr/llm-review/plan` (number of page windows, no LLM call) and `POST /api/v1/ocr/llm-review` (one window, selected by `window_index`; optional `scope` limits it to the pages of a node) use `llm_review.py`; the client requests the windows in turn. The plan also returns the PDF pages of the windows (`pages`), which the client passes to the text-corrections routes to write the corrections of a node. Provider errors are mapped with `llm_http_error()`. Frontend: `app/src/plugins/ocr-review/plugin.js` (menu "AI tools > OCR > Find OCR errors" and the focus action "OCR auto-corrections"). The review runs as the client job `ocr.llm-review` (title "Finding OCR errors", `resume_window=600`, registered in `fastapi_app/lib/ocr/job_types.py`; `params: {stable_id, xml_file_id, provider_id, model_id, scope?, xpath?}`, no resources, so the user can keep editing): the findings of each window are saved as step `window-<index>`, and a reload resumes the job through `jobs.resume` after the saved windows. The client discards a resumed job if the editor's XML no longer has the content hash `xml_file_id` (no `input_hash`, since the job has no `file:` resources). A window review is given up after `ocr.llm-review.window-timeout` seconds (default 240, below the 300 s read timeout of common reverse proxies) with 502, so the client gets the route's error instead of a proxy 504; the provider call itself keeps running in its thread until its own read timeout. The client repeats a window that failed with 5xx or a network error (`retryDelays`, 10 s and 30 s), then requests its pages one by one (`page`, 0-based within the window; the plan's `windows` lists the pages of each window), saves the pages that still fail as `skipped_pages` in the window's step and names them at the end. 4xx errors stop the run at once, as do three windows in a row that failed completely.

### `messages/` — Messages for reviews and comments

| File | Purpose |
| --- | --- |
| `standoff_reader.py` | Reads the unit review and unit comment stand-off lists; fingerprints mirror `app/src/modules/standoff-list.js` (checked against the shared fixture `tests/unit/fixtures/standoff/messages-sample.*`) |
| `mentions.py` | `@id` mention rule, same pattern as `app/src/modules/mentions.js` |
| `store.py` | `MessageStore` over `data/db/messages.db` (occurrences, messages, read state) |
| `indexer.py` | `extract_occurrences`, `MessageIndexer` (index, settle, remove, rebuild, `collect_garbage`) |
| `service.py` | Store singletons, `document.saved`/`file.deleted`/`file.restored` hooks, access filtering, `messagesChanged` SSE notification, `message-index` GC task |
| `comment_edit.py` | Text edits of files the user cannot edit: replies (`add_reply`) and persons added by reviewers (`add_person_role`, `POST /files/{stable_id}/people`) |
| `standoff_merge.py` | Text-level merge of the review and comment lists: contributions of users who cannot edit a file (`apply_contribution`, `PUT /files/{stable_id}/standoff`) and other users' changes kept when a file is saved over (`merge_foreign_standoff`). Every read-modify-write of a stored file holds `lib/core/content_lock.py` (shared by all workers). `PUT /files/{stable_id}/standoff` answers 409 `document_text_changed` when `text_fingerprint()` (`lib/utils/revision_hash.py`) of the editor's text differs from the stored text; the `filedata` plugin turns it into `StaleDocumentError`, and `xmleditor` reloads the text |

The index is derived from the TEI files and can be rebuilt (`POST /api/v1/messages/rebuild`, `manage-remote maintenance rebuild-messages`); it is built in the background at startup when `messages.db` is missing. The `message-index` GC task removes the rows of missing or soft-deleted files and removed users, settled review messages older than `messages.settled-retention-days` (0 = keep), and read states without a message. A rebuild is no substitute: it keeps orphaned read states and loses all settled messages.

### `bookmarks/` — Private bookmarks

| File | Purpose |
| --- | --- |
| `store.py` | `BookmarkStore` over `data/db/bookmarks.db` (one row per bookmark, keyed by user), store singleton, `file.purged` hook, `bookmarks` GC task |

Bookmarks are served by `routers/bookmarks.py` (`/api/v1/bookmarks`); every query is restricted to the current user. A bookmark stores the file (`stable_id`), the element's XPath below `/TEI/text` and its content fingerprint (`app/src/modules/node-anchor.js`); the frontend resolves the anchor when it opens the bookmark. Changes are sent to the user's other sessions as the SSE event `bookmarksChanged`. Bookmarks are deleted with their file when it is purged from the trash: the `file.purged` handler (`register_bookmark_hooks()`, called at startup) removes them and sends `bookmarksChanged` to their owners. While the file is in the trash, its bookmarks are listed as unavailable. The `bookmarks` GC task removes the bookmarks of files that are purged without that event (e.g. by synchronization) and of removed users.

### `user_preferences/` — Per-user preferences

| File | Purpose |
| --- | --- |
| `store.py` | `UserPreferenceStore` over `data/db/user-preferences.db` (one JSON value per user and key), key/size validation, store singleton, `user-preferences` GC task |

Preferences are served by `routers/user_preferences.py` (`/api/v1/users/me/preferences/{key}`, GET/PUT/DELETE); every request only reads and changes the current user's preferences. Keys are namespaced by the owning plugin (`<plugin>.<name>`), values are JSON of at most 16 KB. `rename_user` moves a user's preferences; the GC task removes those of removed users. Used for the favorite inference models (`inference-settings.favorites`).

### `jobs/` — Long-running jobs

The job manager on fastapi-jobqueue (`manager.py`), the job type registry (`registry.py`), editor authentication and file-lock hooks (`auth.py`, `hooks.py`), request-driven jobs (`request_job.py`), job output files (`files.py`), the SSE bridge to browser sessions (`sse_bridge.py`) and the routes under `/api/v1/jobs` (`routes.py`). Job types are registered by the modules that own the work. See [Long-Running Jobs](jobs.md).

### `tei/` — TEI layout

| File | Purpose |
| --- | --- |
| `layout.py` | Line layout of documents: a registry of layout providers, one per variant |
| `zone_lines.py` | The `<text>` of a zone document as lines and pieces, changing its zone labels |

### `doc_rules/` — Document rules registry

Resource-kind registry (`kinds.py`, `builtins.py`), user overrides (`storage.py`), guide sync and update, upstream proposals and pull requests. See [TEI Header Integrations](../development/tei-header-integrations.md).

### `secrets/` — User secrets

Fernet-encrypted per-user, per-service secrets in `data/db/secrets.db` (`store.py`: `require_user_secret()`), the encryption key (`encryption.py`) and the registry of services that need a secret (`services.py`).

### `sse/` — Server-Sent Events

| File | Purpose |
| --- | --- |
| `sse_service.py` | SSE service |
| `sse_utils.py` | SSE utilities (`ProgressBar`, `send_notification`, `send_to_user_sessions`) |
| `sse_log_handler.py` | Log streaming |
| `event_bus.py` | Event bus |

### `utils/` — Common Utilities

| File | Purpose |
| --- | --- |
| `config_utils.py` | Configuration management (`get_config`) |
| `project_utils.py` | Project management |
| `rename_utils.py` | Renaming the ids of users, projects and collections |
| `annotation_guides.py`, `annotation_rules_utils.py`, `annotation_tags.py` | Annotation guides of the extractors, annotation-rules text, annotation tags |
| `file_lock.py` | Exclusive locks on files across processes (`exclusive_file_lock`, `NonBlockingFileLock`) |
| `users_file.py` | Reading and changing `users.json` (`read_users`, `modify_users`) |
| `password_hash.py` | Password hashing |
| `revision_hash.py` | Revision hash chain of the document history |
| `semver.py` | Semantic version parsing and range matching |
| `static_files.py` | Static file serving from several directories at one mount point |
| `manual_pages.py` | Pages of the user manual for the manual search |
| `auth.py` | Authentication (`AuthManager`) |
| `tei_utils.py` | TEI document processing |
| `xml_utils.py` | XML utilities |
| `doi_utils.py` | DOI utilities |
| `cache_utils.py` | Caching |
| `logging_utils.py` | Logging configuration |
| `data_utils.py` | Data utilities |
| `debug_utils.py` | Debugging utilities |
| `hash_utils.py` | Hashing utilities |
| `stable_id.py` | Stable ID generation |
| `relaxng_to_codemirror.py` | Schema conversion |
| `doc_id_resolver.py`, `doc_id_utils.py` | Document ID resolution |
| `autocomplete_generator.py` | Autocomplete |
| `collection_utils.py` | Collection utilities |
| `server_utils.py` | Server utilities |
| `server_startup.py` | Server startup |
| `navigation_xpath.py` | XPath expressions of the node navigation in `data/db/navigation_xpath.json`: the extractors' `navigation_xpath` defaults (`"edit": false`) merged in on every read, user entries per variant, XPath validation. Served by `routers/navigation_xpath.py` (`/api/v1/navigation-xpath`) |

### `interfaces/` — Abstract Base Classes

- `__init__.py` — Repository, Service, Plugin interfaces

## Dependency Hierarchy

Intended layering (not strictly enforced; some modules in `core/` and `utils/` import from `repository/`, `services/` or `sse/`):

```text
core/ → models/ → repository/ → services/ → plugins/
     ↘ extraction/ ↗ utils/
```

- `models/` — depends on `core/` and Pydantic
- `repository/` — depends on `core/` and `models/`
- `services/` — depends on `core/`, `models/`, and `repository/`
- `plugins/` — depends on `services/` and `utils/`
- `extraction/` — depends on `services/` and `utils/`

## Plugin Implementations

Plugin-specific implementations live in `fastapi_app/plugins/<name>/`. The `lib/` directory contains only generic, reusable code. See [backend-plugins.md](./backend-plugins.md) for plugin development guide.

## Common Import Patterns

```python
# Core infrastructure
from fastapi_app.lib.core.database import DatabaseManager
from fastapi_app.lib.core.dependencies import get_db, get_file_storage
from fastapi_app.lib.core.sessions import SessionManager
from fastapi_app.lib.core.locking import acquire_lock, release_lock
from fastapi_app.lib.core.migration_runner import run_migrations_if_needed

# Models
from fastapi_app.lib.models.models import FileMetadata

# Data access
from fastapi_app.lib.repository.file_repository import FileRepository

# Storage
from fastapi_app.lib.storage.file_storage import FileStorage

# Services
from fastapi_app.lib.sync.base import SyncServiceBase
from fastapi_app.lib.services.service_registry import get_service_registry

# Permissions
from fastapi_app.lib.permissions.user_utils import user_has_collection_access
from fastapi_app.lib.permissions.access_control import can_edit_document, DocumentAccessFilter

# Plugins
from fastapi_app.lib.plugins.plugin_base import Plugin
from fastapi_app.lib.plugins.plugin_tools import get_plugin_config, load_plugin_html
from fastapi_app.lib.plugins.frontend_extension_registry import FrontendExtensionRegistry

# SSE
from fastapi_app.lib.sse.sse_utils import ProgressBar, send_notification
from fastapi_app.lib.sse.sse_service import SSEService
from fastapi_app.lib.sse.event_bus import EventBus

# Utilities
from fastapi_app.lib.utils.config_utils import get_config
from fastapi_app.lib.utils.auth import AuthManager
from fastapi_app.lib.utils.tei_utils import extract_tei_metadata
```
