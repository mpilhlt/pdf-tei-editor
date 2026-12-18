# PDFs from Images and Upload Methods

The core builds PDFs from photographs or scans and offers upload methods that plugins contribute. There is no image upload without a plugin: the core provides the service, the API, the upload split button, the "Document from images" dialog, the browser components and the batch CLI; a plugin (e.g. the archival edition) provides the metadata fields of its variant, its extractor and the upload method that names them.

## The PDF

`fastapi_app/lib/pdf_from_images/builder.py`, `build_pdf(images, doc_id, labels=None, title=None, default_dpi=300, xmp=None, progress=None) -> BuildResult(pdf, pages, labels)`:

- One page per image (per frame of a multi-frame TIFF), in the given order.
- JPEG data is embedded unchanged (`DCTDecode`); PNG, TIFF, WebP, BMP, GIF and HEIC/HEIF (pillow-heif) are embedded as their pixels with `FlateDecode`. Alpha channels become soft masks, ICC profiles `ICCBased` colour spaces.
- The EXIF orientation of a JPEG becomes the page's `/Rotate`; mirrored orientations and other formats are transposed in the pixels. `ImagePage.rotation` (clockwise, multiple of 90) is added to `/Rotate`.
- Page size from the image resolution; below 100 dpi (phone cameras write 72) or without one, `default_dpi` (`files.from-images.default-dpi`).
- `labels` (a list, or a function of the page count) become `/PageLabels` (one range per page, the label as prefix) and the XMP property `pte:pageLabels` (`rdf:Seq`, namespace `PTE_XMP_NAMESPACE`).
- The file name of the image of each page (without a path inside a ZIP archive) goes to the XMP property `pte:pageImages` (`rdf:Seq`) and `BuildResult.images`; `read_page_images(pdf)` returns the image and label of each page of such a PDF.
- The document ID goes to `dc:identifier` and Info `/Identifier`, a title to `dc:title` and `/Title`. `xmp` is called with the open pikepdf `PdfMetadata` for further properties.

`metadata.apply_metadata(pdf, values, fields)` writes values of metadata fields (see [document-metadata.md](document-metadata.md)) with `build_xmp()` into the packet, keeping the builder's properties, and fields with the role `title`, `authors` or `subject` into the Info dictionary. `metadata.check_values(values, variant)` returns the fields of the variant and raises `MetadataError` for unknown ids or values of the wrong shape.

ZIP archives (`archive.py`) are unpacked into generated file names; hidden files, `__MACOSX`, nested archives, paths with `..` and files that are no images are skipped and reported. Limits: `files.from-images.max-files` (500) and `files.from-images.max-size-mb` (2000, counted as read, not as declared).

## API and job

`POST /api/v1/files/from-images` (multipart; `fastapi_app/routers/files_from_images.py`):

| Field | Meaning |
| --- | --- |
| `files` | Images or ZIP archives (repeated) |
| `doc_id` | ID of the new document; an existing one is refused with 409 |
| `collection` | Collection (default `_inbox`); 403 without access |
| `order` | `name` (natural order of the file names, default) or `given` (upload order; ZIP entries in natural order) |
| `labels` / `label_scheme` | JSON array with a label per page, or `numbers` / `recto-verso` |
| `rotations` | JSON array, clockwise rotation per image in page order |
| `title`, `variant`, `metadata` | Title; metadata values (JSON object by field id of the variant's fields) for the XMP |
| `extractor`, `extractor_options` | Extract from the new PDF as the last step; `collection` and `variant_id` default to the upload's |

The route stages the files in `data/jobs/staging/<uuid>` (removed when the job ends; stale ones after a day) and submits the job `files.from-images` (`service.py`, resumable). Its result: `{stable_id, doc_id, pages, labels, skipped, xml, extraction_error}`. A failed extraction keeps the PDF and sets `extraction_error`. The PDF row has `file_metadata.upload_source = "from_images"`, `images` and `page_labels`, and the metadata roles in `doc_metadata`.

The metadata values of a variant with `derived` fields are normalized through the TEI mappings before they are written (`normalize_values()`, see [document-metadata.md](document-metadata.md)), so a plugin's fields fill the core fields such as `core.title`.

Plugins import the parts from `fastapi_app.plugin_api` (plugin API 1.16): from their own route, stage files with `new_staging_dir()` and call `submit_from_images_job(manager, FromImagesParams(...), user)`; in their own job, call `build_pdf()`, `apply_metadata()` and `store_new_pdf()` (which checks the document ID again, `FromImagesError` with status 409). `extract_in_job(ctx, extractor, file_id, options, user)` runs an extraction as a step of any job, with its progress and cancel, saved as a job step.

## Copies for printing

`GET /api/v1/files/{id}/print` returns a copy of a PDF with a strip below each page (as displayed, after `/Rotate`) with the document ID and the page label, e.g. "EXAMPLE-1906-001 · 1v" (`stamp.py`, Helvetica, WinAnsi). The stored PDF is not changed. The PDF viewer's printer button downloads it (`client.downloadFile(id, {print: true})`).

## Upload methods

The first button of the Extraction group is a split button: the button uploads a PDF and extracts ("TEI extraction from PDF"), the caret opens a menu of the upload methods that plugins register. Without registered methods the caret is hidden. The two halves look like one button with an integrated caret, like the task menus of the Tools group (`extraction.css`: no border between them, narrow caret half), but each has its own hover state and action.

- Frontend plugins: `getDependency('extraction').registerUploadMethod({ id, label, description?, icon?, order?, handler })` returns a function that removes the method; `handler()` gets no arguments. `unregisterUploadMethod(id)`, `getUploadMethods()`.
- Backend plugins: an endpoint with `category: "upload"` becomes an upload method instead of a task menu entry. With `image_upload` settings, it opens the "Document from images" dialog; otherwise selecting it executes the endpoint with its `state_params`, which usually returns `{outputUrl}` for the plugin's own page.

```python
{
    "name": "upload", "label": "Archival document from images…", "category": "upload", "icon": "images",
    "image_upload": {
        "variant": "archival-edition",                 # metadata fields of the form
        "extractor": "archival-edition-embedded",      # optional: extraction dialog for the new PDF
        "extractor_options": {"version_label": "Upload from images"},
        "doc_id_field": "archival.doc_id",             # optional: field with the document ID
        "label_scheme": "recto-verso",                 # recto-verso (default), numbers, none
        "ocr": False,                                  # offer text recognition (default False)
        "description": "Fill in the description and add the photographs.",
    },
}
```

The `title` and `description` of `image_upload` are shown in the user's locale with the messages `endpoints.<endpoint>.image_upload.title` and `endpoints.<endpoint>.image_upload.description` of the plugin's catalog, like the endpoint's `label` (`endpoints.<endpoint>.label`, `localizePlugin()` in `app/src/plugins/backend-plugins/plugin.js`). The fields of the form are translated through their `i18n_prefix`, see [Document Metadata](document-metadata.md#fields).

### The "Document from images" dialog

`app/src/plugins/image-upload/` (`getDependency('image-upload').open(config)`, `ImageUploadConfig`): collection, document ID (or the `doc_id_field`), `<pte-photographs>`, `<pte-metadata-form>` with the variant's fields (from `apiClient.metadataFields()`), "Load draft…"/"Save draft" (the `description.json` of `bin/upload-images.py`), "New document from this one" (keeps the values of `shared` fields), and a draft per upload method in `uiStorage` that is restored when the dialog opens again.

Layout: a sidebar lists the photographs, the sections of the form (`form.sections`) and "Check & create", each with its status (number of images, "N missing", "optional", "—" for sections that do not apply), scrolls to them (`form.showSection(id)`) and follows the scrolling. The column next to it holds the photographs card and the section cards of the form; the footer shows the drafts buttons and the number of missing required fields. "Check and create" opens the check step: the pages of the PDF with their labels, a summary (document ID, pages, missing required fields, filled fields) with the warnings of `POST /api/v1/metadata/check`, the collection, the document ID if there is no `doc_id_field`, and what happens next. A missing document ID, collection or images disable Create; the warnings of the fields do not. Create submits `POST /api/v1/files/from-images` (`apiClient.filesFromImages()`), closes, waits for the job (progress in the jobs widget) and then opens the extraction dialog for the new PDF with the `extractor` preselected (`extractFromPDF({filename, extractor, skipOcr, ...extractor_options})`), or the PDF if there is no extractor.

`bin/upload-images.py` does the same for directories of images, see [upload-images](../user-manual/cli.md#upload-images).

## The photographs component

Upload pages of plugins load `<pte-photographs>` from `/components/pte-photographs.js` (`app/public/components/`, no dependencies):

```html
<script type="module" src="/components/pte-photographs.js"></script>
<pte-photographs label-scheme="recto-verso"></pte-photographs>
```

- Drop zone and file chooser for images and ZIP archives (unpacked in the browser), a table of the pages with thumbnail (placeholders for HEIC and TIFF), file name, pixel and file size and page label, reordering by dragging the rows or with arrows, "Sort by name", rotation, page labels typed in or from the scheme buttons (`recto-verso`, `numbers`, `none`; a button relabels all pages, setting `label-scheme` only the pages without typed labels).
- `pages` (`{file, name, label, labelEdited, rotation, preview, width, height}`; the pixel size once the thumbnail is loaded), `addFiles(files)`, `applyScheme(all)`, `sortByName()`, `move(from, to)`, `rotate(index, degrees)`, `remove(index)`, `setLabel(index, label)`, `clear()`.
- `appendTo(formData)` sets `files`, `order=given`, `labels` and `rotations` for `POST /api/v1/files/from-images`.
- Events: `change` (`{count}`), `error` (`{message}`).

## The metadata form

`<pte-metadata-form>` (`/components/pte-metadata-form.js`) renders the metadata fields of a variant, set as `fields` or loaded from `GET /api/v1/metadata/fields?variant=<id>` with the page's cookies (plugin pages, whose session cookie is sent only to `/api/plugins/`, set `fields`):

```html
<script type="module" src="/components/pte-metadata-form.js"></script>
<pte-metadata-form variant="archival-edition"></pte-metadata-form>
```

- Sections in the order of their first field, each a card with a two-column grid of fields (text areas span both), fields by `order`. `sections` lists them (`{id, title, hidden, required, missing}`, `missing` = labels of the shown required fields without a value) for a table of contents next to the form, `showSection(id)` scrolls to one.
- `derived` fields are not shown; fields whose `visible_when` condition does not hold are hidden (with their section) without re-rendering, and their values are left out of `values` and `validate()`; `read_only` fields are disabled.
- Widgets by `kind`: text inputs for `text`, `identifier`, `date` (free text) and `url`, `textarea`, a select for `choice`, rows of given and family name for `names`, comma-separated lists for `languages` and `keywords`; `repeatable` text fields have one input per value; single text inputs with `choices` offer them as suggestions (`<datalist>`), for fields that also accept other values.
- `ready` (promise of the field list), `fields` (settable instead of loading), `values` (by field id, empty ones left out; settable), `validate()` (labels of empty required fields, which are marked), `appendTo(formData)` (`variant`, `metadata` as JSON).
- Events: `change` (`{id}`), `load`, `error` (`{message}`).

Both components have their fixed texts in English in `TEXTS` (exported by each module) and translate them with the function set as `translate` (`(key, params) => string | undefined`; `undefined` keeps the English text, `{{name}}` marks a parameter); setting it shows the texts again. The dialog of the image-upload plugin sets it to `componentTranslator()` (`app/src/plugins/image-upload/component-texts.js`), which reads `image-upload:components.photographs.*` and `image-upload:components.metadata_form.*`; the English catalog repeats `TEXTS`, which a unit test checks. `readZip()` gives each skipped entry a `code` and throws a `ZipError` with a `code`, both keys of `TEXTS`. A plugin page can pass `window.pteI18n` lookups of its own catalog the same way.

Both components keep native controls (Shoelace inputs have no `list` for suggestions) and style them, their buttons and cards with the CSS custom properties of the Shoelace theme (`--sl-input-*`, `--sl-color-*`, `--sl-panel-*`), which reach into their shadow roots, so they look like the Shoelace controls of the editor; the fallbacks are the values of the light theme.
