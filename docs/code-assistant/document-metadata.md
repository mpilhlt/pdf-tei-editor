# Document Metadata

The metadata of a document (title, authors, date, shelfmark, ...) is a set of **fields** registered per variant in `fastapi_app/lib/metadata/`. Each field says where its value is in the TEI header and, optionally, which XMP property holds it in a PDF. The core registers a base set for all documents; plugins add fields for their variants or replace base fields by id. Plugins import everything from `fastapi_app.plugin_api` (plugin API 1.15).

## Fields

```python
from fastapi_app.plugin_api import MetadataField, PersNameMapping, XmpProperty, XPathMapping

SHELFMARK = MetadataField(
    id="archival.shelfmark",          # stable id, prefixed by the contributor
    label="Shelfmark",
    tei=XPathMapping(
        read_paths=(".//tei:msDesc/tei:msIdentifier/tei:idno",),        # ElementPath from the TEI root, tried in order
        write_path="fileDesc/sourceDesc/msDesc/msIdentifier/idno",      # relative to teiHeader
    ),
    xmp=XmpProperty("https://example.org/ns/1.0/", "ex", "shelfmark"),  # optional
    role="shelfmark",                 # optional key in the document's doc_metadata
    section="Identification", order=10, kind="text", help="", required=False, repeatable=False,
    i18n_prefix="plugin.archival-edition:fields.shelfmark",  # optional: catalog keys of label, help, section, choices
)
```

| Attribute | Meaning |
| --- | --- |
| `kind` | Editor widget: `text`, `textarea`, `date`, `names`, `choice` (select of `choices`; other text kinds with `choices` offer them as suggestions), `languages`, `keywords`, `identifier`, `url` |
| `role` | Key under which the value goes into `doc_metadata` (file list labels, search); the core uses `title`, `authors`, `date`, `journal`, `volume`, `issue`, `pages`, `publisher`, `doi`, `url` |
| `derived` | The value follows from other fields, e.g. a core field that a plugin's own fields fill (`core.title` from the plugin's title): not shown in forms or the header editor, not written from forms; filled by `normalize_values()`. A plugin can also override core fields its variant does not use with `dataclasses.replace(field, derived=True, xmp=None)` to keep them out of its forms |
| `read_only` | Shown in forms and the header editor, but not edited there |
| `visible_when` | `(field_id, values)`: shown in forms only while that field has one of the values (case-insensitive), e.g. the fields of letters only for the document type "letter"; hidden fields are neither submitted nor checked |
| `shared` | Kept by "New document from this one" of the upload dialog: values shared by a batch of documents (holding institution, rights) |
| `check` | `check(value) -> list[str \| UserMessage]`: warnings about a value, e.g. a date in an unexpected form, shown before a document is created. A `UserMessage` (`user_message("plugin.<id>:<key>", params)`) is shown in the user's locale; its parameter `label`, if any, is replaced by the translated label of the field |
| `i18n_prefix` | Prefix of the catalog keys of the field's texts (plugin API 1.25): `<prefix>.label`, `<prefix>.help`, `<prefix>.section` and `<prefix>.values.<choice>` (the text shown for a value of `choices`; the value itself is stored). The header editor and the upload form show them where the catalogs have them, else the English texts (`localizeMetadataField()` in `app/src/modules/registered-texts.js`). The core fields use `server:metadata.fields.<name>` |
| `xmp.value_type` | `Text`, `Seq`, `Bag` or `LangAlt`; `namespace_prefix_match=True` also reads older versions of a versioned namespace (PRISM 2.x for 3.0) |

Values (`FieldValue`) are a string, a list of strings (`repeatable`) or a list of names `{"given": ..., "family": ...}` (kind `names`).

### TEI mappings

- `XPathMapping(read_paths, write_path, attribute=None, repeatable=False, fallback_on_empty=True)`: one element per value, the value is its text or the `attribute`. The write path is a sequence of `name`, `name[@attr='value']` or `name[not(@attr)]` steps; missing elements are created in the order of the TEI schema (`CHILD_ORDER` in `fields.py`), elements left empty by a removal are pruned.
- `PersNameMapping(read_paths, write_path)`: wrapper elements (`author`, `editor`) with `persName/forename|surname`. Writing replaces the wrappers at the position of the first one.
- Anything else: an object with `read(tei_root)`, `write(tei_root, value)`, `is_structured(tei_root)` and `locate(tei_root)` (the elements the value is read from; protocol `TeiMapping`), e.g. for values that need conversion (dates, controlled vocabularies).

Custom mappings use the same path helpers (all in `fastapi_app.plugin_api`): `parse_write_path(path)` gives `PathStep`s (`matches(elem)` in any namespace), `find_path(anchor, steps)`, `ensure_path(anchor, steps, order=None)` and `new_element(parent, step, order=None)` create elements in the namespace of their parent and in `order` (default `CHILD_ORDER`; pass `{**CHILD_ORDER, ...}` for an order of one's own), `insert_child(parent, child, order=None)`, `prune_empty(elem, stop, prunable=None, ignore_attrs=())` removes emptied elements up to `stop` (only those named in `prunable`; attributes in `ignore_attrs`, such as `type`, are no content), `get_header(tei_root)`.

`is_structured()` is true when the element contains markup that the mapping cannot write back without loss (a title with `<hi>`, an author with an affiliation). `write_tei()` does not write such fields unless `force_structured=True`.

## Registering

Register in the plugin's `initialize()` and unregister in `cleanup()`:

```python
from fastapi_app.plugin_api import register_metadata_fields, unregister_metadata_fields

register_metadata_fields(["archival-edition"], [SHELFMARK, TITLE], source="archival-edition")
unregister_metadata_fields("archival-edition")
```

`get_metadata_fields(variant_id)` returns the base set with the variant's fields added; a plugin field with the id of a base field (`core.title`) replaces it at its position. A new registration of the same source and variants replaces the earlier one.

## Reading and writing

| Function | Purpose |
| --- | --- |
| `read_tei(tei_root, fields)` | Values by field id (empty values left out) |
| `write_tei(tei_root, values, fields, force_structured=False)` | Writes only fields named in `values` whose value differs from the document's; returns `WriteResult(changed, skipped)` |
| `to_doc_metadata(values, fields)` | Values of fields with a `role`, keyed by role |
| `read_xmp(packet, fields)` / `build_xmp(values, fields, base_packet=None)` | XMP packet ↔ values; `base_packet` keeps the other properties of an existing packet. Names are stored as `Family, Given` |
| `read_pdf_xmp(path)` / `embed_xmp(pdf_in, pdf_out, packet)` | XMP packet of a PDF file (pikepdf); `embed_xmp` writes a new file, since stored PDFs are never changed |
| `normalize_values(values, fields)` | The values as the TEI holds them: written into an empty header and read back, which fills `derived` fields; `files.from-images` does this for variants with derived fields |
| `check_field_values(values, fields)` | `FieldWarning(field, label, message)` for empty required fields and the fields' `check`; fields hidden by `visible_when` are skipped |
| `merge_pdf_metadata(tei_root, pdf_values, fields, mode)` | Merges values read from a PDF into a TEI document: `fill-missing` (only fields without a value) or `prefer-pdf` |

`extract_tei_metadata()` in `fastapi_app/lib/utils/tei_utils.py` takes the bibliographic fields and `doc_metadata` from the fields of the document's variant, so plugin fields with a `role` appear in `doc_metadata`.

## Header editor and HTTP API

The header editor (`app/src/plugins/tei-header-editor/`) renders the fields of the document's variant, grouped by `section` and sorted by `order`, without `derived` fields and with `read_only` ones not editable. In a read-only document it opens for reading: all inputs are `readonly`, Save is hidden. The server does the reading and writing, so custom mappings exist only in Python:

| Route | Purpose |
| --- | --- |
| `GET /api/v1/metadata/fields?variant=` | The fields of a variant (`apiClient.metadataFields()`) |
| `POST /api/v1/metadata/check` | Warnings about `values` of a `variant` before a document is created (`metadataCheck()`): `{field, label, message, message_detail}`, where `message_detail` is the coded message (`metadata.required_empty` for an empty required field, or a `UserMessage` of a `check`), shown with `metadataWarningText()` |
| `POST /api/v1/metadata/read` | Fields with their values in a teiHeader (`header` as XML), whether they are structured, the element paths of their sources and, with `pdf_id`, the PDF's XMP values that differ (`metadataRead()`) |
| `POST /api/v1/metadata/apply` | Writes changed values (`values` by field id) into a teiHeader and returns it; nothing is saved (`metadataApply()`) |

The variant is read from the header (`application[@type='extractor']/label[@type='variant-id']`). The dialog puts the returned header into the XML editor as one change and saves.

## Core base set

Defined in `fastapi_app/lib/metadata/core_fields.py`, mapped to Dublin Core and PRISM:

| Field | TEI (first read path) | XMP |
| --- | --- | --- |
| `core.title` | `sourceDesc/biblStruct/analytic/title[@level='a']` (fallback `titleStmt/title[@level='a']`) | `dc:title` |
| `core.authors` | `biblStruct/analytic/author` | `dc:creator` |
| `core.date` | `biblStruct/monogr/imprint/date` | `dc:date` |
| `core.journal` | `biblStruct/monogr/title[@level='j']` | `prism:publicationName` |
| `core.volume`, `core.issue`, `core.pages` | `imprint/biblScope[@unit='volume' / 'issue' / 'page']` | `prism:volume`, `prism:number`, `prism:pageRange` |
| `core.publisher` | `imprint/publisher` | `dc:publisher` |
| `core.doi` | `biblStruct/idno[@type='DOI']` (also read from `analytic`, `monogr`) | `prism:doi` |
| `core.url` | `biblStruct/ptr/@target` (also read from `analytic`, `monogr`) | `prism:url` |
| `core.language` | `profileDesc/langUsage/language/@ident` | `dc:language` |

`core.docAuthors` (`titleStmt/author`, no XMP property, no role) is shown in the header editor only. The layout of `fileDesc` is described in [tei-header-integrations.md](../development/tei-header-integrations.md#layout-of-filedesc). A value found at a fallback location is changed where it is (`locate()` of the mapping); a missing value is written to the write path.
