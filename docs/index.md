# PDF-TEI Editor Documentation

A viewer/editor web application for comparing PDF sources with TEI extraction and annotation results, specifically designed for creating gold standard datasets of TEI documents from legal and humanities literature.

## User Manual

- **[Getting Started](user-manual/getting-started.md)** - First login and basic workflow
- **[Interface Overview](user-manual/interface-overview.md)** - Understanding the interface
- **[Extraction Workflow](user-manual/extraction-workflow.md)** - Creating TEI from PDFs
- **[Editing Workflow](user-manual/editing-workflow.md)** - Editing and validating TEI
- **[Editing with a Language Model](user-manual/llm-editing-workflow.md)** - Working through a document unit by unit with the annotation review and the OCR correction of a language model
- **[Review Workflow](user-manual/review-workflow.md)** - Recommended division of labour between annotators and reviewers, from extraction to approval
- **[Unit Review](user-manual/unit-review.md)** - Marking the units of a document as reviewed OK or not OK
- **[Unit Comments](user-manual/unit-comments.md)** - Commenting on elements of a document, with replies
- **[Messages](user-manual/messages.md)** - Not-OK reviews of your documents and comments addressed to you
- **[Bookmarks](user-manual/bookmarks.md)** - Private bookmarks on elements of a document's text
- **[Trash](user-manual/trash.md)** - Restoring deleted documents and versions
- **[People of a Document](user-manual/document-people.md)** - Who worked on a document, adding people, sending them messages
- **[Collection Management](user-manual/collection-management.md)** - Organizing documents
- **[Import & Export](user-manual/import-export.md)** - Bulk import/export of files
- **[Plugins](user-manual/plugins.md)** - Functions added by plugins and where to find their documentation
- **[Choosing a Language Model](user-manual/language-models.md)** - The default model, your own choice and API keys
- **[Inference Usage](user-manual/inference-usage.md)** - Requests, tokens and rate limits of the language models you used

### Tutorials

<!-- plugin-docs: tutorials hide-heading -->

## Administration

Installing, configuring and running an instance of the editor is described in the [Admin Guide](./user-manual/admin-guide.md), including the [environment variables](./user-manual/environment-variables.md).

## Developer Information

To add new features or fix bugs, see the [Developer Documentation](./development/index.md).

## About

For information about the project background and research context, see [About the PDF-TEI Editor](about.md).

---

> **Note**: This documentation is continuously updated. Please report any issues or suggestions on the [GitHub repository](https://github.com/mpilhlt/pdf-tei-editor/issues).
