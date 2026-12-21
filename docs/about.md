# About the PDF-TEI Editor

## Background and Purpose

Text from PDF documents often needs to be annotated with semantic markup, either as labelled training and evaluation data for machine learning and AI, or for qualitative research in the Digital Humanities. Doing this by hand is slow. Even when extraction tools, including AI-based ones, produce the markup, checking their output in a general-purpose XML editor is tedious and error-prone: XML is hard to read, and every passage has to be compared with the PDF by eye.

The PDF-TEI Editor brings these steps together in one place. It shows the document encoded in TEI, the XML standard for texts in the humanities, next to the PDF it was created from and links passages in both. A visual mode replaces XML tags with colored badges that can be added and changed by pointing and clicking. Every document is validated against the project's schema, and a language model can review the annotations and point out questionable ones. Teams work with versions, review statuses and comments, so it is always clear which version has been checked and by whom. The result is a validated, versioned dataset ready for training, evaluation or publication.

The application is adapted to a project through plugins. Extraction of scholarly PDFs with [GROBID](https://grobid.readthedocs.io/en/latest/Introduction/) and the [Archival Edition](https://github.com/mpilhlt/pte-plugins/tree/main/plugins/archival-edition), which creates TEI editions of letters and manuscripts from photographs transcribed by a vision language model, are both plugins. A [selection of ready-made plugins](https://mpilhlt.github.io/pte-plugins/) adds further extraction tools, language model providers, document types and analysis tools, and detailed instructions for coding agents make writing new ones straightforward. Any language model with an OpenAI-compatible API can be connected, including models running on your own hardware, and the application itself runs on your own server, so no data has to leave it. Its interface can be translated into any language with a built-in editor.

For a full description of the application's capabilities, see the [project's GitHub page](https://github.com/mpilhlt/pdf-tei-editor/blob/main/README.md).

## Authors/Contributors

Architecture and design are by Christian Boulanger. All code was generated with the help of [Claude Code](https://claude.com/claude-code) and other coding assistants, supervised and reviewed by Christian Boulanger.

## License

The PDF-TEI Editor is dedicated to the public domain under [CC0 1.0 Universal](https://github.com/mpilhlt/pdf-tei-editor/blob/main/LICENSE): no copyright is claimed, and the code may be used, changed and redistributed without restriction.
