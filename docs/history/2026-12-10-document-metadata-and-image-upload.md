# Document metadata registry, PDF/TEI metadata sync and PDFs from images

Proposal, 2026-12-10, with Christian's decisions of the same day. Status: not implemented. It replaces the plugin-only design of pte-plugins PR #115 (`docs/history/2026-12-09-archival-image-upload.md` there), after Christian asked which parts belong in the core.

## Starting point

Christian's proposal (2026-12-10):

1. Generating a PDF for extraction from images, in a given order, as an identifiable and printable unit, is generic.
2. Synchronizing metadata between the PDF and the TEI is generic, with use cases implemented by plugins.
3. The header editor supports only a small subset of fields and should be replaced by a more general solution.
4. A registry of mappings: fields of standard vocabularies, stored in the PDF metadata, mapped to XPaths in the TEI header. The core contributes a base set, plugins add or override mappings.
5. By default only PDF extraction is available. Plugins such as the Archival Edition enable image upload, contribute extractors for their variant, and let the user choose among the LLMs that have the capability the extractor needs.

What the core has today, and what the proposal would replace:

| Place | What it does | Hard-coded |
| --- | --- | --- |
| `extract_tei_metadata()` (`fastapi_app/lib/utils/tei_utils.py`) | TEI header -> `doc_metadata` of the document (title, authors, date, journal, publisher, DOI, URL), used for the file list labels; called on save, extraction, import, OCR | XPaths centred on `sourceDesc/biblStruct` (GROBID). For archival documents it finds no authors or date |
| `tei-header-editor` (`app/src/plugins/tei-header-editor/tei-header-form.js`) | Dialog for 10 fields | `FIELD_DEFS`, fixed paths. A generic schema-driven version was dropped in October because it destroyed markup (see `docs/superpowers/specs/2026-10-07-teiheader-editor-plugin-design.md`, Revision 2) |
| PDF information dialog (`app/src/plugins/pdfviewer/pdf-info.js`) | Shows Info dictionary and XMP from PDF.js | Generic key/value rows |
| Extraction dialog (`app/src/plugins/extraction/plugin.js`) | Extractors with `uses_inference_model` run on the model of AI tools > Model, shown read-only | One model for all extractors |
| LLM providers (`fastapi_app/lib/llm/base.py`) | Models report `capabilities` (`chat`, `vision`) | Only used for the eye icon and the OCR review |

## Review of the proposal

| Point | Assessment | Change or alternative |
| --- | --- | --- |
| 1. PDF from images in the core | Agreed. Useful beyond archival material: scans of articles for GROBID via OCR, too | Core service and API; the menu entry appears only when a plugin registers an upload method that uses it (point 5). No core-only "PDF from images" entry without a plugin (decided 2026-12-10) |
| 2. PDF/TEI metadata sync | Agreed, with one constraint: stored PDFs never change in this editor (every change creates a new PDF row, #944) | Sync **PDF -> TEI** at extraction and on request. **TEI -> PDF** is written when a PDF is created (from images) and stamped on download/export, not into the stored file on every header save, which would create a new PDF per save |
| 3. Replace the header editor | Agreed, but not by a generic schema-driven editor, which failed in October | Driven by the registry: only registered fields are shown; structured fields are edited through converters or shown read-only with "Show source"; save writes only changed fields and leaves unknown elements alone (the save rule of Revision 2) |
| 4. Mapping registry keyed by ontology fields | Agreed on the registry, with a different key | Key by a field id (`core.title`, `archival.shelfmark`) that **may** carry a standard property. Many fields have no standard term (shelfmark, source of the date, later additions), one term maps to different XPaths per variant (title vs. supplied title), and XMP needs value types (`rdf:Seq`, `rdf:Alt`, structs). Plain XPaths are not enough either: names, dates with `[…]`/`?` and evidence need converters |
| 5. Plugin-gated upload, plugin extractors, capability-filtered models | Agreed | Extractors declare required capabilities; the extraction dialog offers the models of all providers that have them, defaulting to AI tools > Model when it qualifies. All providers with the capability are offered, shared keys included (decided 2026-12-10) |

The registry also replaces the hard-coded XPaths of `extract_tei_metadata()`, so that the file list shows proper labels for every variant. This is a further reason to do it in the core.

## Core building blocks

### 1. Metadata field registry

One registry of metadata fields, per variant, in the backend (`fastapi_app/lib/metadata/`), exposed to the frontend by `GET /api/v1/metadata/fields?variant=<id>`.

A field definition:

| Property | Meaning |
| --- | --- |
| `id` | Stable id, namespaced by its contributor: `core.title`, `archival.shelfmark` |
| `label`, `help`, `section`, `order`, `required` | Form rendering (upload form, header editor) |
| `kind` | `text`, `textarea`, `date`, `names`, `choice`, `languages`, `keywords`, `identifier` |
| `xmp` | Optional: XMP property (namespace URI, name) and value type (`Text`, `Seq`, `Bag`, `LangAlt`, `Struct`). A standard property where one fits (Dublin Core, PRISM), else the contributor's namespace |
| `tei` | Where the value lives in the header: an XPath for simple text or attribute values, plus how to create the element when it is missing (a template path whose order follows the schema), **or** a converter |
| `converter` | Optional Python class with `read(header) -> value` and `write(header, value)`, for values that are not one text node: names (`persName/surname`, `forename`, `@ref`), dates (`@when`, `@notBefore`/`@notAfter`, `@cert`, `@evidence`), language lists |
| `role` | Optional: what the core uses the field for (`title`, `authors`, `date`, `identifier`, `language`). These feed `doc_metadata` and the file list labels, replacing the fixed XPaths of `extract_tei_metadata()` |

Scope and precedence:

- The core contributes a **base set** for documents without a more specific set: title, authors, date, publisher, DOI, language, journal/book title, volume, issue, pages, mapped to Dublin Core and PRISM (the XMP vocabularies publishers already put into article PDFs) and to the paths the core and GROBID use today.
- A plugin registers a set **for its variant(s)** (`register_metadata_fields(variant_ids, fields)` in `plugin_api`). It can add fields and override core fields by id (the archival edition overrides `core.title` to read `titleStmt/title` or `title[@type="supplied"]`, and `core.authors` to read `msItem/author`).
- Variant resolution uses the variant of the TEI document, or, for uploads, the variant of the chosen upload method.
- Non-bibliographic values of `extract_tei_metadata()` (status, variant, labels, gold flag) stay where they are; they are application state, not document metadata.

### 2. Metadata sync service

Readers and writers over the registry: `read_tei(header, fields)`, `write_tei(header, values, fields)` (only changed fields), `read_xmp(pdf)`, `build_xmp(values, fields)`, `to_doc_metadata(values, fields)`.

| When | Direction | Behaviour |
| --- | --- | --- |
| A PDF is created from images | values -> XMP | The description is written into the new PDF's XMP (and Info dictionary for title, author, subject) |
| Extraction | XMP -> TEI | After the extractor ran, fields that the PDF's XMP has and the extracted header lacks are filled in (`fill-missing`) or always taken from the PDF (`prefer-pdf`). Extractors opt in (`metadata_sync` in the extractor info); without it nothing is taken from the PDF. Recorded in `revisionDesc` |
| TEI save | TEI -> `doc_metadata` | Replaces `extract_tei_metadata()` for the bibliographic fields |
| Header editor or PDF information dialog | XMP <-> TEI, on request | Fields whose PDF value differs from the TEI value are marked; "use PDF value" per field or for all. A TEI change, so it is an edit of the current version |
| Download / export of a PDF | TEI -> XMP | The PDF is served with the current header's values stamped into its XMP; the stored PDF stays unchanged. Optional, per export |

### 3. Header editor

The `tei-header-editor` plugin renders the registry of the document's variant instead of `FIELD_DEFS`:

![The dialog "Edit TEI header" for an archival document: sections on the left (Identification, Where the original is kept, Date and place, …), on the right the fields of the section with their TEI path and XMP property; a field whose PDF value differs shows the PDF value with "use PDF value"; Author(s) is shown read-only with "Show source" because it holds structured markup](2026-12-10-document-metadata-and-image-upload/header-editor-registry.png)

*The header editor with the fields of the archival edition and the core base set.*

- Sections and fields come from the registry; the core base set gives today's fields to documents without a plugin set.
- Edits are applied on the server (`POST /api/v1/metadata/apply` with the header and the changed values), so converters exist only in Python; the dialog puts the returned header into the XML editor as one undoable change.
- A field whose element holds markup the converter does not understand is shown read-only with "Show source", as today.
- Fields that differ from the PDF's XMP show the PDF value (sync service).

### 4. PDFs from images

A core service and API that builds a PDF from images, used by upload methods of plugins:

- `POST /api/v1/files/from-images` (multipart: images or one ZIP, page labels, metadata values, collection, variant) returns a job (`files.from-images`), whose result is the new PDF; plugins call the service from their own routes or jobs as well.
- Order: natural order of file names, or the order given; page labels (`1r`, `1v-2r`) are written as the PDF's **page labels** (`/PageLabels`, one range per page with a prefix), which PDF.js and other viewers show instead of page numbers. The labels are also in the XMP for the TEI's `pb/@n` and `surface/@n`.
- Lossless: JPEG data embedded unchanged, other formats (PNG, TIFF, WebP, HEIC via `pillow-heif`) with Flate; EXIF orientation as page rotation.
- Identifiable: document ID in the XMP (`dc:identifier`) and Info dictionary; new document IDs only.
- Printable: on export for printing, every page gets a margin stamp with the document ID and the page label ("EXAMPLE-1906-001 · 1v-2r"). The stamp is added to the exported copy only; the stored PDF stays a plain facsimile.
- ZIP handling and limits as in the plugin spec (temporary files with generated names, skipped entries reported, size and count limits in the configuration).
- A reusable frontend component for the photographs card (drop zone, thumbnails, reordering, rotation, label schemes) and a form renderer that builds the metadata form from the registry, so a plugin's upload page consists of the component, the rendered form of its variant and its own options.

![The image upload form of the archival edition, rendered from the registry: table of contents of the sections, the photographs card with thumbnails and page labels, and the fields of section A1](2026-12-10-document-metadata-and-image-upload/image-upload-form.png)

*A plugin's upload page built from the core component and the registry (the archival edition's form).*

![Confirmation before creating: page thumbnails, document ID marked as new, collection, transcription and model](2026-12-10-document-metadata-and-image-upload/image-upload-confirm.png)

*The confirmation of the upload page.*

### 5. Upload methods (split button)

The `extractNew` button becomes a split button. The button part uploads a PDF and extracts, as today ("TEI extraction from PDF"); the caret opens a menu of the upload methods that plugins register. Without such plugins the caret is hidden.

![The Extraction group with the PDF button and a caret; the menu lists "TEI extraction from PDF" as the default and "Archival document from images…" from the Archival Edition plugin](2026-12-10-document-metadata-and-image-upload/upload-split-button.png)

*Upload methods contributed by plugins.*

Registration: `getDependency('extraction').registerUploadMethod({ id, label, description, icon, handler })`, or a backend plugin endpoint with `category: "upload"` (an entry of this menu instead of the Tools menu).

### 6. Capability-filtered models in the extraction options

Extractor info gets `inference: { capabilities: ["vision"] }` instead of the flag `uses_inference_model`. The extraction dialog then shows a model choice with the models of all configured providers that have the capabilities, grouped by provider, with whether the user's own key, a shared key or the user's session is used. The default is AI tools > Model if it qualifies. The chosen `provider_id`/`model_id` are sent as options, as today.

![The extraction options for the archival edition extractor: a Model select listing only models with image input, grouped by Anthropic (your key), KISSKI (shared) and MPCDF (your session); text-only models are listed as not offered](2026-12-10-document-metadata-and-image-upload/extraction-model-capabilities.png)

*Only models with the capabilities the extractor needs are offered.*

The archival edition then no longer creates its own Anthropic provider; it uses the provider the user chose, through the core's provider registry (usage metering and per-user keys included).

### 7. Metadata in the PDF information dialog

The dialog gets a section "Document metadata" at the top when the PDF's XMP has registry fields: rendered by the core from the registry (sections, labels, order), with Copy (HTML and text) and Copy as text. This needs no XSLT per plugin. An XSLT hook (`registerPdfInfoView`) stays possible for layouts the registry cannot express, but is not needed for the archival edition.

![The PDF information dialog with the section "Archival description" rendered as tables per section, with Copy buttons](2026-12-10-document-metadata-and-image-upload/pdf-info-metadata-view.png)

*The description embedded in the PDF, rendered from the registry.*

## What stays in the Archival Edition plugin

- The field set of the Document Description Form (about 55 fields, sections A1–A7, B, C, D), with help texts, required flags, XMP properties in its namespace and the converters, which come from today's `header_builder.py` and `values.py`.
- The upload method "Archival document from images…": its page uses the core component and form renderer, its job calls the core service and then its extractor.
- The extractors for the `archival-edition` variant: the one for PDFs with a filled-in form (today's) and one for PDFs whose description is in the XMP; both declare `inference: { capabilities: ["vision"] }`.
- Schema, guidelines, reading view, pb sync, as today.

pte-plugins PR #115 is reduced to this part.

## Risks

- **Scope.** This touches extraction, saving, the file list, the header editor, the PDF information dialog and the upload. It has to land in steps that each keep the current behaviour (see Phases); the base set must reproduce `extract_tei_metadata()` exactly before it replaces it.
- **Writing into headers.** Generic writing was the failure of October's editor. The rules here: only registered fields are written, only when changed, elements are created by template paths in schema order, and fields with markup a converter does not understand are read-only. Tests run every registered set against the real example documents of each plugin (round trip: read, write unchanged, compare).
- **Two languages.** Converters in Python only; the header editor applies edits through the backend. Offline editing of the header is no longer possible in the dialog (it is in the XML editor).
- **Immutable PDFs.** Writing metadata into stored PDFs would create a new PDF row each time. Hence TEI -> XMP only on creation and export.
- **XMP limits.** PDF.js parses XMP only shallowly; the core reads the raw packet (it does so for the raw view already) or asks the backend. Very long values (summaries) are fine in XMP.
- **Model choice and cost.** All vision models are offered, shared keys included, so extractions that used to run on the user's own Anthropic key can now run on a shared provider. The model list shows per provider whether the user's key, a shared key or the user's session is used, and inference usage is metered per user as for other LLM calls.

## Decisions (2026-12-10)

| Question | Decision |
| --- | --- |
| Models offered for an extractor | All configured providers with the required capabilities, shared keys included |
| Core-only "PDF from images" without a plugin | No; image upload comes only with plugins that register an upload method |
| Printed copies | Margin stamp with document ID and page label, added on export only |
| PDF metadata at extraction | Opt-in per extractor |
| Base vocabulary of the core set | Dublin Core + PRISM; other vocabularies (e.g. `dcterms` refinements) can be added later |

## Phases

Each phase is one PR and keeps the current behaviour.

1. **Registry and sync service (backend)** with the core base set; `extract_tei_metadata()` delegates its bibliographic fields to it, with tests that compare old and new results on the fixture documents.
2. **Header editor on the registry**, server-side apply; the base set gives the current ten fields; E2E tests updated.
3. **Capability-filtered models** in the extraction options; `uses_inference_model` kept as an alias of `inference: { capabilities: ["chat"] }`.
4. **PDFs from images** service and API, upload split button with registry, upload component and form renderer; XMP section in the PDF information dialog; XMP -> TEI at extraction.
5. **Archival edition** (pte-plugins): field set, converters, upload method, embedded-description extractor, switch to core providers.

## Implementation status

Christian decided on 2026-12-10 to implement the phases in parallel: phases 1 and 2 in this PR, phase 3 (models), phase 4 (images, upload, print stamp) and phase 5 (archival edition) in separate branches that build on it.

- Phase 1 is done: `fastapi_app/lib/metadata/` (fields, registry, core set, XMP, sync), plugin API 1.15. `extract_tei_metadata()` reads through the registry. On all fixture TEIs its output is unchanged except one addition: `core.authors` also reads `titleStmt/author` when there is no `biblStruct`, so these documents now get authors in `doc_metadata` and in their labels.
- Phase 2 is done: `routers/metadata.py` (`fields`, `read`, `apply`) and the dialog rendered from the registry.
  - The core set has two additional fields, so the dialog keeps today's fields: `core.source` (`sourceDesc/bibl`) and `core.language`.
  - The fields of the old list that only `titleStmt` holds (title, authors) are read as fallbacks of the core fields. A value read from a fallback location is changed where it is.
  - A field is read-only as a whole when its element holds markup.
- Developer documentation: `docs/code-assistant/document-metadata.md`. User manual: "Editing the header metadata" in `editing-workflow.md`.
