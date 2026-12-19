# README: archival documents

The README mentions archival documents (plugins with their own metadata fields and schema, the archival edition plugin) and shows a second screenshot next to `interface-overview.png`: the Schlote letter example of the archival edition plugin (`plugins/archival-edition/examples/schlote-letter-1906/` in pte-plugins) in visual mode. Both screenshots sit in a two-column HTML table so they stay recognizable at half width.

## How the screenshot was made

Cloud session without docker: a `LocalServerManager` instance on port 8010 with `FASTAPI_PLUGIN_PATHS` pointing at the archival edition plugin source and a screenshot-only LLM provider that returns a fixed transcription of the letter. The document was created through "Archival document from images" (the three JPEGs and `description.json`), extracted with `archival-edition-embedded`, then shown with the Visual switch and "Locate in PDF" on, cursor in line 183, viewport 1400×900 like `interface-overview.png`.

## Page counter fix

The PDF toolbar's page counter showed "0 / 0" for every freshly opened document: the plugin updated it only on PDF.js `pagechanging`, which PDF.js does not fire for the first page of a new document. The plugin now also sets it on `pagesinit`. E2E spec `pdfviewer-page-info.spec.js` fails without the fix ("0 / 0") and passes with it.
