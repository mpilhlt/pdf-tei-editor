# LLM code shared with Bibliograph

Bibliograph 4 needs the same providers of language models as the editor. Instead of a second copy, the part of `fastapi_app/lib/llm` without a connection to the editor became the library [inference-kit](https://github.com/mpilhlt/pte-plugins/tree/main/packages/inference-kit) in `pte-plugins`. The [spec](https://claude.ai/artifact/XYMA7m4PNE9L9fNLYRX1No) covers both applications.

## Decisions

- **Place:** in `pte-plugins`, because the provider plugins there change together with the library.
- **Old names stay:** the seven modules and `lib/extraction/http_utils.py` replace themselves in `sys.modules` by the module of the library. Classes are therefore identical, whichever name a plugin imports, and `except LLMRateLimitError` and `isinstance` work across both. The star import in each file is only for type checkers.
- **Stays in the editor:** registry, configuration, regular expressions of the model filter, default model, usage database, and the mapping of errors to HTTP. `rate_limit_http_error()` moved from `rate_limit.py` to `http_errors.py`; its name in `fastapi_app.plugin_api` is unchanged.
- **Usage:** `lib/llm/__init__.py` tells the library with `set_recorder()` to store calls in the usage database.
- **Access rules:** `model_access.py` applies the rules of the library to the settings of the editor.
- **Plugin system:** unchanged. The plugin API is 1.28.0, so that plugins that need the library do not load in older editors.

## Consequences

- Log messages of these modules have the category `inference_kit`. Filters for `fastapi_app.lib.llm` no longer match them.
- The tests of the moved modules are in the library.
