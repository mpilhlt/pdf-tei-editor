# Plugins

Much of what the PDF-TEI Editor can do is provided by plugins: extractors such as GROBID, LLM providers, the LLM Reviewer, synchronization with WebDAV or the local file system, overviews of the annotation progress and many of the views in the **Tools** menu. Which plugins are available depends on your installation, so the menus and buttons you see may differ from the screenshots in this manual.

## Where plugins appear

Plugins add their functions to the existing parts of the interface:

- entries in the menus of the **Tools** group (<sl-icon name="stars"></sl-icon> AI tools, <sl-icon name="tools"></sl-icon> Tools, <sl-icon name="graph-up-arrow"></sl-icon> Reports) and in the <sl-icon name="shield-lock"></sl-icon> **Admin** menu, in the section that fits their task,
- buttons in the toolbar (see [Added by Plugins](interface-overview.md#added-by-plugins)) and in the XML editor toolbar,
- extractors and their options in the extraction dialog (see [Extraction Workflow](extraction-workflow.md)),
- entries in the context menu of the XML editor, such as **Bookmark…** and **Comment…** (see [Editing Workflow](editing-workflow.md)),
- models under **AI tools** > **Model**, registered by the LLM provider plugins (see [Choosing a language model](language-models.md)).

![The open AI tools menu with the sections Model, Annotation and OCR; the Annotation section contains the entry Review document annotations](../images/plugins-ai-tools-menu.png)

*The AI tools menu. "Review document annotations" under Annotation is added by the LLM Reviewer plugin.*

Some plugins are only shown to users with a particular role, and some become available only after an administrator has configured them, for example with the URL of a server or an API key.

## Plugin documentation

Most plugins are maintained in the [pte-plugins](https://github.com/mpilhlt/pte-plugins) repository. Its [plugin overview](https://mpilhlt.github.io/pte-plugins/) lists all of them with a short description, the current version, the editor versions they work with and links to their documentation (README), source code and releases. Plugins that ship further documentation, such as the schema and annotation guidelines of the archival edition plugin, publish it there as well.

The plugins that ship with the application, such as the dashboard, the review queue, document search and the TEI Wizard, are described on the pages of this manual that cover the respective workflow.

Plugins can also add pages to this manual. Tutorials are listed below and on the start page of the manual, other pages where they belong, for example in the [Review Workflow](review-workflow.md). A page is listed only if the plugins it describes are installed and enabled; administrators also see the pages of plugins that are not enabled, marked as such. Each page names the plugin and the version it comes from.

![The Tutorials section of this page in the manual, listing "How to use the LLM Reviewer with GROBID" with a one-sentence description](../images/plugins-tutorials.png)

*A tutorial of the GROBID plugin listed in the manual.*

![The tutorial "How to use the LLM Reviewer with GROBID" open in the manual, with the line "Provided by the GROBID Extractor plugin, version 1.8.1." above the title](../images/plugins-tutorial-page.png)

*A page of a plugin names the plugin and its version.*

### Tutorials

<!-- plugin-docs: tutorials hide-heading -->

## Which plugins are installed

Administrators see the installed plugins, their status and a **README** button linking to each plugin's documentation in the [Plugin Manager](plugin-manager.md) (**Admin** > **Manage Plugins**). There they can switch plugins on or off and, if the operator allows it, install plugins from the plugin overview. If a function described in a plugin's documentation is missing in your installation, ask your administrator whether the plugin is installed and enabled.
