# Export ZIP: `gold/` instead of `tei/` (issue #266)

The import/export ZIP kept gold standard TEI files in a directory named `tei/`, although `versions/` also holds TEI files. The directory is now called `gold/`.

## Changes

- `FileExporter` writes gold files to `gold/` (`group_by=type`) and `<collection>/gold/` (`group_by=collection`). `FileZipExporter` looks for TEI files to transform in `*/gold` and `*/versions`.
- `DEFAULT_SKIP_COLLECTION_DIRS` in `fastapi_app/lib/storage/file_importer.py` (`pdf`, `gold`, `tei`, `versions`, `version`) is the list of organizational directories skipped when deriving collection names. It is used by `POST /api/v1/import` and as the `--skip-dirs` default of `bin/import_files.py`.
- Import keeps accepting `tei/`, so existing export archives still import into the right collections. Gold status on import never depended on the directory name (files without a `.vN.` marker are gold), so only the collection derivation needed the extra name.
- User manual (`import-export.md`, `import-export-admin.md`) and tests updated.
