# Capability-filtered models in the extraction options

2026-12-10. Phase 3 of the proposal "Document metadata registry, PDF/TEI metadata sync and PDFs from images" (draft PR #1147, `docs/history/2026-12-10-document-metadata-and-image-upload.md` on its branch), section 6. Decided by Christian on 2026-12-10: all configured providers with the required capabilities are offered, shared keys included; the default is AI tools > Model when it qualifies.

## Before

Extractors with `uses_inference_model` ran on the model of AI tools > Model, shown read-only in the extraction options. An extractor that needs image input (the archival edition) could not say so, and created its own provider instead.

## Changes

| Place | Change |
| --- | --- |
| `ExtractorInfo` (`fastapi_app/lib/models/models_extraction.py`) | `inference: {capabilities: [...]}`; `uses_inference_model` stays as an alias of `inference: {capabilities: ["chat"]}` |
| `fastapi_app/lib/extraction/inference.py` | `required_capabilities()` ("chat" is always added), `normalize_inference()`, applied in `ExtractorRegistry.list_extractors()` and `_validate_extraction()`, so `/extract/list` and the checks see both keys |
| `check_inference_key()` (`fastapi_app/lib/extraction/job_types.py`) | Besides the key check (428), refuses a model that the provider lists without a required capability (400). A model the provider does not list is left to the extraction |
| `LLMProvider.key_source()` (`fastapi_app/lib/llm/base.py`) | `user_key` (copy with the user's stored API key, `uses_user_api_key` set by the registry), `user_account` (`for_user()` copy with `uses_user_key`), `shared`. `GET /api/v1/llm/providers` returns it as `key_source` |
| Extraction dialog (`app/src/plugins/extraction/plugin.js`, `inference-models.js`) | "Model" select with the qualifying models of all providers, a header per provider with "your key", "your account" or "shared key". Preselects the previous choice, then AI tools > Model, then the first model. Read-only "Server default" while no providers are loaded; read-only notice and an error on submit when no model qualifies |
| `inference-settings` plugin | `getProviders()` |
| Plugin API | 1.15.0 |

## Tests

- `tests/unit/fastapi/test_extraction_inference.py`, capability refusal in `test_extraction.py`, key sources in `test_llm_for_user.py` and `test_llm_user_keys.py`.
- `app/src/plugins/extraction/tests/inference-models.test.js`.
- E2E `app/src/plugins/extraction/tests/e2e/extraction-model-capabilities.spec.js` (mocked extractor list, providers and default model).

## Open

- The archival edition switches to `inference: {capabilities: ["vision"]}` and the core providers in phase 5 (pte-plugins).
- Text-only models are not listed for a vision extractor (the mockup listed them as "not offered"); the help text names the required capability instead.
