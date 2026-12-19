# Generic XML functions moved to xml-utils.js (issue #320)

## Change

- `escapeXml`, `unescapeXml`, `encodeXmlEntities` and `prettyPrintNode` moved from `app/src/modules/tei-utils.js` to `app/src/modules/xml-utils.js`. `tei-utils.js` keeps only TEI-specific helpers; it has no re-exports of the moved functions (the issue proposed them, Christian decided against them).
- `xml-utils.js` is now a registered module (`@registerModule`), so extensions get it with `getDependency('xml-utils')`. The `tei-wizard` extension now lists `xml-utils` instead of `tei-utils`.
- Names follow `fastapi_app/lib/utils/xml_utils.py` in camelCase: `encodeXmlEntities` / `encode_xml_entities`, option `encodeQuotes` / `encode_quotes`. They already matched; the file header now states the rule.
- `prettyPrintXmlDom()` delegates to `prettyPrintNode()`. Both share one implementation, so `prettyPrintNode()` now also leaves `desc` and mixed-content elements in a `teiHeader` untouched.
- The unused exported `escapeXml()` duplicate in `standoff-list.js` was removed. `unit-review.js` and `unit-comments.js` keep private escapers that escape `"` but not `'` for double-quoted attributes; the shared `escapeXml()` with `encodeQuotes` would also write `&apos;` into the editor text.
- pte-plugins: no active plugin imports the moved functions (they use `getEditorialDeclGuides` from `tei-utils`). Only `archived/tei_annotator` used `getDependency('tei-utils').encodeXmlEntities`; it is not loaded and was left unchanged.
- Tests for `encodeXmlEntities` moved to `tests/unit/js/xml-utils.test.js`, with new tests for `escapeXml`, `unescapeXml` and `prettyPrintNode`.
- `PLUGIN_API_VERSION` 1.19.0: the functions extensions get through `getDependency('tei-utils')` changed. A minor bump, as for the other removals before v1; a major bump would unload every plugin that requires `^1.x`.
