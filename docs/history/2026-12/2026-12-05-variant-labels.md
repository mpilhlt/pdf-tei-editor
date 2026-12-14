# Variant labels and groups in the Model Variant menu

Request (Christian, 2026-12-05): group headers per extractor in the "Model Variant" menu; variants get a human-readable label (e.g. "Document segmentation"), a description shown on hover and optionally an icon. Implemented for the GROBID variants, whose descriptions name the GROBID model and its purpose. Icons: support only, none assigned.

## Implementation

- `ExtractorInfo.variantInfo` (`fastapi_app/lib/models/models_extraction.py`): `{variant_id: {label, description?, icon?}}`, plugin API 1.14.0. Cores before 1.14 ignore the key, so the GROBID plugin needs no newer engine requirement.
- `app/src/modules/variant-options.js`: groups the variant ids of the loaded files by the extractor that lists them (`groupVariants()`), sorted by extractor name and by label; variants that no installed extractor lists come last under "Other". Each group gets an `sl-divider` and a `<small class="variant-group-header">` header (Shoelace's grouping pattern for `sl-select`). Options show the icon as `slot="prefix"`, the label, and an `info-circle` icon in `slot="suffix"` wrapped in a hoisted `sl-tooltip` (placement right) with the description and the variant id. A mouseup on the info icon does not reach the select, so clicking it does not select the variant.
- `file-selection.js` fetches the extractor list once (`#getExtractors()`), falls back to plain ids without headers if it fails.
- GROBID: `VARIANT_INFO` in `pte_plugin_grobid/config/variants.py` (mpilhlt/pte-plugins).

## Notes

- `GET /api/v1/extract/list` returns only available extractors. If GROBID is not configured, its variants appear by id under "Other".
- First version used the native `title` tooltip; Christian chose the info icon with a Shoelace tooltip (easier to notice). Only the icon is wrapped: an `sl-tooltip` cannot wrap `sl-option`s inside the listbox. The tooltip shows only on hovering the icon, not the row.
