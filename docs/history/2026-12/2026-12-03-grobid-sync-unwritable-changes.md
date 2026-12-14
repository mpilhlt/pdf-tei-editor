# GROBID sync errors that a feature file reload cannot fix

Issue: mpilhlt/pte-plugins#95. Segmentation documents showed "Sync:" errors (TEI vs GROBID feature file) for legitimate corrections, and "Reload feature file" did not remove them.

## Cause

The feature file is GROBID's reading of the PDF's text layer, so a TEI change only leaves the sync check once "Write text corrections to PDF" has written it into the layer. `derive_corrections()` sorted the reported changes into three groups:

| Change (layer → TEI) | Before |
| --- | --- |
| `§` → `§§`, `9)` → `89)`, `Anderson142).` → `Anderson"142).` | written (one-for-one word replacements) |
| `- gäbe.` → `gabe.`, `Anderson 142).` → `Anderson"142).` | unwritable, "different number of words": `_respell()` refused inserted and deleted characters |
| `( §` → `(§` | silently ignored as a whitespace difference, but the line-based sync check compares first words, so the error stayed forever; its fix replaced `(§` by `(` |

## Changes

Core (plugin API 1.12):

- `_respell()` in `fastapi_app/lib/ocr/text_corrections.py` writes characters inserted or deleted within a layer word; characters inserted between two layer words go to the first; a layer word whose characters are all deleted gets the empty text, which `patch_text_layer()` writes as a space (removing the word from the layer while keeping the operator's width). A deleted line-break hyphen (a dash at the end of a word with other characters) stays unwritable. Short differences (at most `MAX_RESPELL_EDITS` = 2 characters, fewer than half of the TEI's) pass even below `MIN_RESPELL_SIMILARITY`.
- `derive_document_corrections(xml, doc_id, variant, pdf_path)` exported in `plugin_api` with `CorrectionPlan` and `UnwritableChange`.
- The text corrections dialog shows an emptied word as "(removed)".

GROBID plugin:

- Column 2 of a segmentation feature row is the line's second token (`FeaturesVectorSegmentation.secondString`; GROBID repeats the first token for a line with one). A line matches a row also by the row's first two tokens joined, or by its own first two words joined (`layout.row_forms()`, `line_token()`; `rowForms()`, `firstTwoWords()` in grobid-sync.js; `joined_tokens` in `/feature-tokens`).
- `GET /api/plugins/grobid/unwritable-lines` returns the lines whose first word starts a change that cannot be written (`text_corrections.unwritable_lines()`); grobid-sync fetches it once per document and PDF when it has mismatches, and appends the reason to these diagnostics.
