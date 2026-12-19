# TEI header layout (#352) and removal of editionStmt (#308)

## Decision

Issue #352 asked whether the bibliographic data of the source should be kept in `titleStmt`/`publicationStmt`, `sourceDesc/bibl` and `sourceDesc/biblStruct`, which carried it up to three times. The metadata field registry already wrote all values to `sourceDesc/biblStruct` and read the other places only as fallbacks, so `sourceDesc/biblStruct` became the only place:

- `titleStmt/title` stays (TEI requires it): the title of the document, set by extractors to the title of the source. `core.title` reads it when the biblStruct has no title.
- `titleStmt/author` is for authors of the TEI document (`core.docAuthors`). `create_tei_header()` no longer writes the source authors there, and `update_biblstruct_in_tei()` no longer deletes it.
- `publicationStmt` holds only the licence.
- `sourceDesc/bibl` is no longer written; the `core.source` field (`dc:source`) was removed. A `bibl` is still allowed for sources without a structured description.

The v1 plan also listed the removal of `editionStmt/edition/idno[@type="fileref"]` and `edition/title`: the readers (`extract_tei_metadata()`, `extract_fileref()`, `get_artifact_label()`, `getRevisionLabel()`, the metadata extraction in `tei-utils.js`, the merge view label in `xmleditor.js`) no longer read them, and `update_fileref_in_xml()` no longer updates the legacy `idno`. `create_edition_stmt()` and `create_edition_stmt_with_fileref()` were removed.

## Migration

`migrate_tei_header()` in `fastapi_app/lib/utils/tei_header_migration.py` converts a header in place and records a `revisionDesc/change` ("Converted the TEI header to the current layout: ...") with the document's last status. No new version is created: the content of each version is unchanged, only the header layout.

- `editionStmt`: the fileref (or the stored doc_id) becomes `fileDesc/@xml:id` if missing, `edition/title` becomes the label of the first change if no change has a label, `editionStmt` is removed.
- `titleStmt/author` moves to `biblStruct/analytic` if the biblStruct has no authors, else it is removed where it repeats one of them.
- `publicationStmt/publisher`, `date`, `idno`, `ptr` move to the biblStruct where it lacks them, else they are removed.
- `sourceDesc/bibl` is removed together with these duplicates. It is kept when the conversion creates the biblStruct, since older GROBID headers held the journal, volume and pages only in the `bibl` text.

Headers whose `sourceDesc` has an `msDesc` (archival documents) keep `titleStmt/author` and `publicationStmt`, which describe the archival document itself. The conversion is idempotent. It runs

- on stored files with `bin/migrations/migrate-tei-header-layout.py [--dry-run]`, which replaces `migrate-tei-fileref-to-xml-id.py` (same doc_id normalization pass) and updates content hash, label and last revision of each changed file row;
- on import (`FileImporter`), so backups in the older layout can still be imported.

Without running the script, documents that still have only an `editionStmt` fileref lose their document identifier on save; run it once on every instance after updating.

## Fixtures

The example document in `docker/demo-data`, `tests/api/fixtures` and `tests/e2e/fixtures` was converted (journal, volume, issue and pages taken from its `bibl`). The API test fixtures use `fileDesc/@xml:id` and `revisionDesc/change/note[@type="label"]`. The TEI header editor E2E test now checks that `biblStruct/analytic` stays byte-identical when the publisher is edited. The screenshot `header-editor.png` was retaken with the converted example.

## Plugins

pte-plugins: the "Enrich TEI Header from PDF Metadata" enhancement (metadata-extraction) writes the bibliographic data only into the biblStruct; the collection backfill no longer treats `publicationStmt` as a place where a value exists; local-sync records an import from the folder as a labelled `revisionDesc/change` instead of changing `edition/title`; test fixtures use `fileDesc/@xml:id` and change labels.
