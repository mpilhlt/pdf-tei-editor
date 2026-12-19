# Inference usage recording (issue #1012)

Spec: [comment on #1012](https://github.com/mpilhlt/pdf-tei-editor/issues/1012#issuecomment-7435611173).

## Decisions (Christian, 2026-12-05)

- Shared keys: requests and tokens per user, rate limits per provider and model (the same for every user); own keys: rate limits per user.
- Records are pruned after `llm.usage.retention-days` (config key only, no UI).
- The feature that made a call is stored; showing it in the UI comes later.
- Calls without a user are recorded under `(system)`.

## Implementation

- `fastapi_app/lib/llm/usage.py`: `metered_call()` keeps a usage record in a ContextVar (carried into `asyncio.to_thread()`), logs one DEBUG line and stores the call. Providers report with `report_usage()`, `report_usage_from_json()`, `report_rate_limit_headers()`; `post_completion()` reports requests, headers and OpenAI/Anthropic `usage` itself. `inference_context(stable_id, feature)` attributes calls to a document and a feature.
- `fastapi_app/lib/llm/metered_provider.py`: `MeteredProvider`, returned by `get_provider_for_user()`, wraps the four `chat_completion*()` methods and delegates everything else.
- `fastapi_app/lib/llm/usage_store.py`: `data/db/inference_usage.db` with `inference_call` (one row per call) and `rate_limit_state`; pruning at startup and daily; `rename_user`.
- Core callers set the context: document rules, OCR review, OCR correction jobs, extractions.
- Plugin API 1.13 exports the reporting functions, `metered_call` and `inference_context`.
- Core plugin `inference_usage`: routes `/summary` and `/usage` under `/api/plugins/inference-usage/`, page `static/view.html`, user menu entry (frontend extension). The data API lives in the plugin routes, not in `/api/v1/llm/`, because plugin pages are authenticated by a cookie scoped to `/api/plugins/`.

## pte-plugins

Providers not built on `post_completion()` (google-llm SDK, mpcdf-llm httpx) report usage themselves; the kisski extractor calls `chat_completion_sync()` without a registry provider and wraps it in `metered_call()`; consumer plugins (annotation-review, auto-annotation, archival-edition) set `inference_context()`.
