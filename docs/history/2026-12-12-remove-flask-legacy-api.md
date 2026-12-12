# Remove Flask leftovers and legacy file API models

Issue #177, v1 checklist #308.

## Changes

- `flask` removed from `pyproject.toml` (with `werkzeug` and `itsdangerous` from `uv.lock`); no code imported it.
- Comments that compared the FastAPI routers and lib modules to the former Flask server removed or rewritten; the tracked `fastapi_app/lib/sessions_json.py.bak` deleted.
- `DocIdResolver` no longer decodes the Flask "pure `$x$`" format (`10.5771$1$xxx`). The `$x$` codes for the special characters of pre-2008 DOIs remain part of the hybrid encoding (`SPECIAL_CHAR_ENCODING_MAP`). Stored files in the old format are converted by `bin/migrations/fix-doc-ids.py`. New unit test `tests/unit/fastapi/test_doc_id_resolver.py`.
- Client plugin: `callApi()` no longer treats a 2xx response with an `error` key as an error, and error responses read only FastAPI's `detail`. No core route or plugin route called through `callApi()` returns a top-level `error`; plugin execution results are wrapped in `{success, result}`. `uploadFile()` no longer checks `result.error` and is typed as `UploadResponse & {originalFilename}`.
- Removed the LEGACY list models `FileListItem`, `DocumentGroup`, `FileListResponse` (for the `/api/files` list route removed in #125).
- Removed the deprecated `filename` field of `UploadResponse` (`POST /api/v1/files/upload`); clients use `stable_id`. The `PDF_UPLOAD_COMPLETED` test log carries `stable_id` instead of `filename`.
- Removed `POST /api/v1/files/create_version_from_upload`, `CreateVersionFromUploadRequest`, `apiClient.filesCreateVersionFromUpload()` and the `UPLOAD_DIR` setting. The endpoint read a temp file from `UPLOAD_DIR` that the upload route never wrote, so the XML editor's upload button always failed with 404. The button now reads the chosen file in the browser and saves it with `POST /api/v1/files/save` (`new_version: true`).
- `state.fileData` typed as `DocumentItem[]` (the `FileListItem` typedef it referenced did not exist).

## Companion PR

pte-plugins: the kisski integration test reads `stable_id` from the upload response.
