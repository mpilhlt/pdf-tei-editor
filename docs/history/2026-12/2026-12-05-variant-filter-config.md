# Variant filter config keys

Requested by Christian (2026-12-05): limit the variants shown in the "Model Variant" selectbox with include/exclude regexes in the config, like the `llm.model-filter.*` keys for language models. No UI; all variants shown by default.

## Implementation

- Config keys `variant-filter.include` and `variant-filter.exclude` in `config/config.json` (empty defaults, merged into existing instances by `db_init`).
- Same value syntax as `llm.model-filter.*`: comma-separated, double-quoted regexes, an unquoted value is one pattern, substring search (`RegExp.test`). Matched against the variant id, not the label.
- Filtering happens in the frontend (`app/src/modules/variant-options.js`: `parseVariantPatterns`, `filterVariants`, `getVariantFilter`), since the variant list is built from the loaded file data. Applied to the toolbar "Model Variant" selectbox and the "Variant" selectbox of the file selection drawer. Invalid patterns are skipped with a console warning.
- The filter only changes the options; documents of hidden variants still appear under "All".
- Documented in `docs/user-manual/app-config.md`.
