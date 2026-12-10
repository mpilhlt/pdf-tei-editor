# Generic image upload and form support from the archival-edition plugin

2026-12-10. Christian: "every generalizable piece of code should be in core - the archival plugin is a specific use case for it." The archival-edition plugin (pte-plugins PR #116) had its own upload page, routes, batch script, TEI path helpers and model resolution. The generic parts moved to core; plugin API 1.17.

| Part | Where |
| --- | --- |
| TEI path helpers (`PathStep`, `parse_write_path` with `[not(@x)]`, `CHILD_ORDER`, `insert_child`, `new_element`, `ensure_path`, `find_path`, `prune_empty`) | `fastapi_app/lib/metadata/fields.py`, plugin API |
| Model resolution for extractors (`resolve_inference_model(options, capabilities)`), used by archival-edition and llamore-extractor | `fastapi_app/lib/llm/resolve.py` |
| Field attributes for forms: `visible_when`, `derived`, `read_only`, `shared`, `check`; `normalize_values`, `check_field_values`, `POST /api/v1/metadata/check` | `fastapi_app/lib/metadata/`, `routers/metadata.py` |
| Image file name per page in the XMP (`pte:pageImages`, `read_page_images()`) | `fastapi_app/lib/pdf_from_images/builder.py` |
| "Document from images" dialog for upload endpoints with `image_upload` settings: collection, photographs, metadata form of the variant, drafts, "New document from this one", warnings, then the extraction dialog with the configured extractor | `app/src/plugins/image-upload/` |
| Suggestions (`<datalist>`) for text fields with `choices` | `app/public/components/pte-metadata-form.js` |
| Batch upload of directories with `description.json` | `bin/upload-images.py` |

Decisions:

- In-app dialog instead of a plugin page: plugin pages only get a session cookie for `/api/plugins/`, so a page needed plugin routes for everything; the dialog uses the `/api/v1/` client directly.
- Empty required fields and failed checks are warnings: the second click on Create creates the document anyway. Only the document ID, the collection and the images block.
- The plugin keeps its field set, TEI mappings, header model, form conventions and prompts.

Visual check: dialog opened from the upload split button in a local instance with the archival-edition plugin, photographs added, parts shown by document type, warnings listed and scrolled into view, the PDF created and the extraction dialog opened with the embedded-description extractor preselected. Fixed during the check: the Document ID input was not hidden (`sl-input` ignores `hidden`), unused core fields appeared in the archival form, the warnings were out of view.
