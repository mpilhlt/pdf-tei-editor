# PDF-TEI Editor Workflow for Training/Evaluation Datasets

For the creation of datasets that are to be used to train models or evaluate their performance, the basic workflow of the PDF-TEI Editor is this:

1. Extract data from PDF into first "gold" draft
2. Create a version and edit this version, saving one or more revisions
3. Compare the version with the "gold" version, review it and make it the new "gold" version
4. Retraining of models, revision of prompts

This workflow provides isolation of edits and an explicit audit trail that links edits with annotators. This trail is stored in the `<teiHeader>` element in the document.

### 1. Extract data from PDF

(Reviewer role)

![The Extraction button group of the toolbar with the button Extract New, its arrow for further upload methods, and the button Extract Current](../images/extraction-workflow-extraction-buttons.png)

*The Extraction button group.*

By clicking on the first button in the "Extraction" button group, choose a PDF, which is uploaded. The second button extracts again from the PDF that is open.

You are then asked to edit the extractor configuration

![The Extraction options dialog with the fields DOI, Collection, Extractor (GROBID Extraction), Variant identifier and GROBID processing flavor](../images/extraction-workflow-options.png)

*The Extraction options dialog with the GROBID extractor.*

If the PDF has a DOI, enter it here to retrieve document metadata which will automatically be added to the TEI header element. 

Choose the extractor, which in most cases will be "Grobid" or "Llamore". This will then show additional configuration options:

- The "Grobid" extractor has different extraction models ("segmentation", "reference", etc.), which each constitute a variant. You can also select a custom "flavour", tied to a particular type of training data.
- the "LLamore" extractor lets you select "Instructions" which are added to th prompt and can be edited by clicking on the third button in the button group. 
- Extractors that run on a language model, such as "LLamore", show a "Model" field. It lists the models of all configured providers that the extractor can use: an extractor that reads page images only lists models that accept images. The models are grouped by provider, and each group says whose access the model runs on: "your key" (the API key you stored, billed to you), "your account" (an endpoint you started with your own account) or "shared key" (the key of the installation). The field preselects the model chosen under AI tools > Model (see [Choosing a language model](language-models.md)) if the extractor can use it, else the first model in the list. Administrators set the default model for everyone (the app asks them to confirm this); other users can pick another permitted model for their session. Administrators also see a clipboard button next to each model under AI tools > Model, which copies its full id (`<provider>/<model>`, e.g. `kisski/llama-3.3-70b-instruct`) for use in scripts such as the auto-annotation model probe (`--model`).

![The Model field of the Extraction options for an extractor that reads page images: the open list shows only models that accept images, grouped under "Anthropic (your key)", "KISSKI (shared key)" and "MPCDF (your account)", with the KISSKI model selected](../images/extraction-workflow-model-choice.png)

*The models an extractor that reads page images can use, grouped by provider.*

Then, click on "Extract", this starts the extraction and produces a first version of the "gold" file, which refers to the "gold standard" dataset with the corrected and reviewed annotation data.

#### Other upload methods

Plugins can offer other ways to create a document, for example from photographs or scans of an archival document. The first button then has an arrow next to it, which opens a menu: "TEI extraction from PDF" is the upload described here, the other entries come from the plugins. Their pages are described in the documentation of the plugin. Photographs are combined into a PDF in the order and with the page labels (such as 1r, 1v) chosen at the upload; the images are put into the PDF without loss of quality, and the document ID is written into its metadata. A document ID that exists already is refused.

![The Extraction button group with the menu of upload methods open: "TEI extraction from PDF" and "Archival document from images…"](../images/extraction-upload-methods.png)

*The menu of upload methods, with an entry of a plugin.*

#### Text recognition (OCR)

Extractors read the text layer of the PDF. Scanned PDFs have no text layer, and older scans often have one of poor quality. Digital PDFs can have a broken text layer too: the characters can be garbled, or the text can be stored at other places or in another order than it is shown on the page. Below the extractor options, the dialog shows the result of a check of the text layer and the option "Apply text recognition before extraction":

- If the PDF has no text layer, the option is checked and cannot be unchecked.
- If the text layer is of poor quality, the option is checked, with the problems listed below it. You can uncheck it. Problems are garbled characters, many implausible words, text that does not read as natural language, scanned pages without text, and text that does not match the page (see below).
- If the text layer looks fine, the option is unchecked. If you check it anyway, the text layer is replaced, since the check cannot find all problems.

The check runs in two steps. The first looks at the characters of the text layer and takes a moment. If it finds no problem, the text recognition engine reads up to three sample pages and compares the words it finds with the text layer: whether they are the same words, at the same places and in the same order. This takes a few more seconds; the dialog shows "Comparing the text layer with the page images…" meanwhile.

Choose the text recognition engine and click "Configure OCR options" to choose the languages of the document and the engine parameters. By default, the language declared in the document or the language detected in the text layer is used. The parameters are remembered for the next extraction.

The OCRmyPDF engine has these parameters:

- **Mode**: "auto" chooses from the state of the text layer:
  - "skip" recognizes only pages without text
  - "redo" replaces an existing OCR text layer
  - "vectorize" replaces a digital text layer and keeps the pages as they are: the text is converted to vector outlines, which look the same but contain no text, and the pages are recognized again. This is used for broken digital text layers, PDFs with some scanned pages, and when you ask for text recognition although the text layer looks fine.
  - "force" turns all pages into images and recognizes them again.
- **Rasterize if needed**: if "vectorize" is not possible, turn the pages into images instead ("force"). This happens if the PDF is encrypted, if the conversion would change how the pages look, or makes the file too large. The pages then lose their vector graphics, and the file is usually much larger. A message tells you when this happened, and the text layer check of the PDF mentions it later. Uncheck the option to get an error instead.
- **Straighten skewed pages**: rotates crooked scans by small angles before recognition. It is not applied when the pages are kept as vector graphics.
- **Fix page orientation**: turns pages that are upside down or sideways. This changes the page orientation, so coordinates in existing annotations may no longer match.
- **Repair footnote markers**: corrects superscript footnote markers that Tesseract misread, see below. On by default.
- **Optimize images**: recompresses the page images of the result without loss of quality, which makes the file smaller and the recognition take a little longer. It does not change the text. On by default.
- **Recognition model**: "fast" uses the standard Tesseract models, "best" the more accurate `tessdata_best` models, which take several times as long. Languages without a "best" model use the "fast" one. The option is only shown if "best" models are installed. The models used are named in the message at the end of the recognition.

Tesseract, which the OCRmyPDF engine uses, reads small superscript footnote markers as punctuation or quotation marks: `tut³¹²⁾` becomes `tut?!?)`, `Regel¹²` becomes `Regel"`, and a footnote that starts with a superscript number, `¹² Vgl.`, becomes `» Vgl.`. The engine corrects such markers: it reads them again on their own and takes the number that fits the numbering of the footnotes in the document. A marker is only changed if the document has numbered footnotes and the number read fits them, so other text is left as it is. The message at the end of the recognition says how many markers were corrected. This covers markers with and without a closing parenthesis (`Wort¹²)`, `Wort¹²`, `Wort.¹²`) and superscript footnote numbers at the start of the footnotes. Markers that cannot be read are left unchanged and have to be corrected by hand, as are markers that Tesseract drops or reads as letters. The "best" models read most superscript markers correctly; to compare the results with and without the correction, uncheck "Repair footnote markers". The message at the end of the recognition names the steps that were turned off.

Text recognition does not change the PDF: it stores the result as a new PDF of the document, with the improved text layer. The extraction that follows it uses the new PDF, and the new version is attached to it. Its label says that it was extracted after text recognition, such as "Extraction after OCR", and its revision history names the engine and the languages, and the model and the number of corrections if a language model corrected the OCR errors. The same holds for later extractions from that PDF. Every version of a document is attached to the PDF it was made from and is always shown with that PDF, so versions made before the text recognition keep the original PDF, as do new versions copied from them. Different versions of a document can thus be shown with different PDFs. When you select a document without a version, the file selection shows its main PDF: the PDF of its most recently changed gold version, or, if the document has none, its newest PDF. In the file selection drawer, a document with more than one PDF has a "PDFs" section that lists them, newest first, with their date, "main" for the main PDF and the number of versions attached to each; select one to open it without a version, for example the result of text recognition that nothing was extracted from yet. Garbage collection removes a PDF once no version is attached to it, unless it is the main or the newest PDF of its document. Text recognition can take a minute or more for long documents.

The engine, the languages, the date and the user of the text recognition, and the corrections later written into the text layer, are shown in the [PDF information](interface-overview.md#pdf-information) dialog of the PDF viewer.

Every extraction runs in the background, with text recognition as its first step if you chose it: a progress window "Extraction" shows what is being done (for example "Recognizing text, page 3 of 12" with the estimated remaining time, then "Extracting with ..."), and you can go on working meanwhile. Click the window to minimize it. Its cancel button stops the text recognition at the next step it reports, usually after the page being recognized: the PDF stays unchanged and nothing is extracted. Cancelling after the text recognition is finished keeps its result as a new PDF of the document and extracts nothing. Cancelling an extraction stops it before its result is saved. When everything is finished, the result is loaded at once if you still have the same documents open; if you opened other documents meanwhile, you are asked whether to load the result now. If you decline, the new document is only added to the file selection.

#### Correcting OCR errors with a language model during text recognition

Instead of reviewing the OCR errors afterwards, a language model can correct them as part of the text recognition. In "Configure OCR options", check "Correct OCR errors with a language model". The option needs a default model (AI tools > Model, see [Choosing a language model](language-models.md)) and is disabled without one. It is remembered for the next extraction: while it is on, the extraction dialog shows a note with the model's name next to the text recognition options, as long as "Apply text recognition before extraction" is checked.

Use it for scans with many misread letters or footnote numbers. It works with every engine. The model looks only at the pages whose text looks poor (garbled characters, implausible words, or footnote markers misread as punctuation), not at all pages. Footnote markers are recognised by their misread shape, with or without a bracket (`tut?!?)`, `tut?!?`, `Regel’).`), both for choosing the pages and for checking the corrections. Pages whose text layer cannot be patched, or whose text is not stored line by line, are skipped.

With a model that accepts images, each call also sends the images of the pages, and the result message says so ("… with <model> and the page images"). Cost and duration: about one language model call per two flagged pages, so a long, poor scan can need many calls and takes noticeably longer. The pass runs while the text recognition run is active, so other text recognition runs wait for it. The result of the text recognition is stored before the correction starts: if you cancel during the correction ("Correcting OCR errors" in the progress window), the recognized text layer is kept without the corrections and nothing is extracted. To run the correction again later, open the PDF and choose "AI tools > OCR > Correct OCR errors in PDF without review" (see below). It reviews at most 50 flagged pages per run (configuration key `ocr.llm-correction.max-pages`); the result message says how many pages were not reviewed because of this limit.

The corrections are written into the text layer of the stored PDF, without a review. Only whole words are replaced, and a correction is dropped if the letters of any changed word differ too much (stricter than in the review above), or if it changes a number that is not a footnote marker (such as a year or a page number). Problems with the model, such as an unavailable provider, do not fail the text recognition: it finishes without the corrections and says why. The result message lists the corrections (old text, new text, page), and they are recorded in the metadata of the PDF as text corrections with the source "llm-after-ocr". Check the list: the model can be wrong.

#### Correcting OCR errors in a PDF afterwards

"AI tools > OCR > Correct OCR errors in PDF without review" runs the correction described above on the open PDF without running text recognition again, for example after you cancelled it, or for a PDF recognized without the option. It uses the default model, which the confirmation names, and the languages of the last text recognition of the PDF. Like text recognition, it runs in the background with a progress window that you can cancel; cancelling leaves the PDF unchanged. When it is finished and something was corrected, the corrected PDF is stored as a new PDF of the document, like the result of text recognition, and loaded without a version (if you opened other documents meanwhile, you are asked first); extract from it to make a version attached to it. The corrections are listed and recorded in the metadata of the corrected PDF with the source "llm-correction". It cannot run while text recognition runs for the same PDF.

A later review is still possible: find the remaining errors with "Find OCR errors" and write corrections made in the TEI document back to the PDF with "Write text corrections to PDF" (both described below).

#### Finding OCR errors with a language model

Text recognition leaves errors that the footnote correction does not cover: misread letters, wrong characters, garbled footnote numbers. For a segmentation document with line coordinates (such as `grobid.training.segmentation`), a language model can look for them. Choose "AI tools > OCR > Find OCR errors" and confirm. The review uses the default model, which you set under AI tools > Model (see [Choosing a language model](language-models.md)); the confirmation names it. The document is reviewed page by page, with some lines of the neighbouring pages as context. If the model accepts images (a vision model, see [Choosing a language model](language-models.md)), it also gets the images of the pages from the PDF and compares the text with the scan; otherwise it sees the text only. Alternatively, focus a node in the XML editor and click "OCR auto-corrections" to review only the pages of that node; this review starts without confirmation. How to work through a document page by page in this way is described in [Editing with a Language Model](llm-editing-workflow.md).

The model suggests corrections for lines. They are shown as diagnostics in the XML editor and in the diagnostics panel. Each diagnostic shows the correction as plain text, such as “Regel’).” → “Regel12).”, followed by the model's rationale; a note is added if the correction changes the first word of a line. Use "Propose fix" or "Apply" to take over a suggestion. Each suggestion you take over is recorded in the revision history of the document, under your name and with the name of the model that suggested it; suggestions taken over one after another share one entry, such as "Accepted 3 OCR corrections suggested by Gemini Flash". A suggestion is dropped if

- its text cannot be found exactly once in the document,
- it would change markup (text that spans a tag, comment or line break), or
- the letters of the old and the new text are too different. Corrections of footnote numbers, such as `?!?)` to `312)`, are kept, since only letters are compared.

The model is told to check the numbering of footnotes. A footnote marker that only fits the numbering is corrected, but the model can be wrong, so check each suggestion. The suggestions of a document are kept for the browser session and shown again when you reopen the document.

Applying a suggestion changes the TEI document only. To correct the text layer of the PDF, use "Write text corrections to PDF" (next section). After a review of the pages of a node that found errors, the node's button in focus mode becomes "Write text corrections to PDF", which writes only the corrections on these pages (see below).

#### Writing text corrections to the PDF

If you corrected words in the TEI document that the text recognition got wrong, you can write these corrections back into the text layer of the PDF, so that "Locate in PDF", the PDF viewer's text selection and new extractions use the corrected text. This is available to reviewers and administrators, in the menu "Tools > PDF text layer > Write text corrections to PDF" for the whole document, and with the "Write text corrections to PDF" button of a node in focus mode for the pages of that node.

The action saves the document and compares its text with the text layer of the PDF it is attached to; a progress window shows the step and the page being compared. A dialog then lists the words that would be corrected and the differences that cannot be written. Characters that were replaced, added or removed within a word are corrected, and a word the TEI no longer has is removed from the layer; the position and size of the words in the layer do not change. Differences that are only a matter of splitting or joining words, of the order of text blocks, or of the form of dashes and quotation marks (the TEI often has `-` and `"` where the PDF has `—` and `„`) are ignored, and the PDF's dashes and quotation marks are kept. A word can be corrected even if the TEI splits or joins it differently from the text layer, as in "2021?) — es" corrected to "20212) -es", or "Anderson 142)." corrected to `Anderson"142).` (characters added between two words go to the first). A hyphen removed at the end of a word, which joins two words, is not written.

After you click "Write", the dialog closes and the corrections are written in the background, which can take a minute; you can keep working meanwhile. The progress window shows what is being done, such as updating the document for the corrected PDF, and its "Cancel" button stops the write. The corrections are written into a copy of the PDF, which becomes a new PDF of the document; the PDF you started from is not changed. The version you are editing is kept with the corrected text and stays attached to its PDF. A new version of the document, attached to the corrected PDF and with the line coordinates updated for it, is created from it and opened together with the corrected PDF. Its label is "Corrected text layer", and an entry in its revision history records under your name how many corrections were written. Further corrections can be written from either version. If the new version cannot be opened, for example because the connection was lost, it exists nevertheless: open the newest version of the document in the file selection. Other versions of the document are not changed. The corrections are recorded in the metadata of the corrected PDF.

While the document is compared or the corrections are written, the cancel button (×) of the progress window stops the action at the next page or step. The PDF and the document then stay unchanged, and no version is created. Once the corrected PDF and the new version are being saved, the action can no longer be stopped: it finishes, and a message says that the corrections were written.

The button "Write text corrections to PDF" of a node in focus mode works faster and without creating a version: it compares only the pages of the node with the text layer and writes the corrections on them without a dialog, unless some differences cannot be written. The corrections are written into a copy of the PDF, and the version you are editing is attached to it; an entry in its revision history records under your name how many corrections were written on which pages. The data of the extraction service for the PDF, such as GROBID's feature file, is not updated by this. The next time you use "Tools > PDF text layer > Write text corrections to PDF", the document is updated for the corrected PDF in a new version, also if all corrections were already written page by page; the dialog then says so. See [Editing with a Language Model](llm-editing-workflow.md).

The action is refused, with a message that says why, in these cases:

- The document is open read-only, because it is edited in another session or you cannot edit it.
- The document has changes that could not be saved, for example because the XML is not well-formed. Fix and save it first.
- Text recognition is running for the PDF of the document.
- The document (or, for the button of a node, its pages) has no text corrections, or the PDF has no invisible text layer from text recognition. Visible text of the PDF is never changed.
- The version is superseded by a newer version (the button of a node only, since it changes the version).
- The text layer cannot be changed, for example because of an unusual font encoding.
- Some differences cannot be written (a different number of words in a line, unrelated text, pages without text layer). You can skip them and write the other corrections.
- The PDF was changed while the corrections were written. Try again.
- The extraction service of the document's variant is not reachable, or reports that the corrected PDF no longer matches lines of the document that matched before. Nothing is replaced in these cases.

### 2. Versions, corrections and revisions

(Annotator role)

Unless the selected model has been trained with suffient high-quality data, the first extraction will contain many errors and omissions, which need to be corrected according to the annotation rules specific to the target model which the annotators have received.

Edits are always be done in copies, which merged by the reviewers into the "gold" version when they are ready.

![The Document button group of the toolbar with the buttons Save revision and Delete](../images/extraction-workflow-document-buttons.png)

*The Document button group.*

- To create a copy of "gold", click on the "Save revision" button in the "Document" button group (![Save revision button](../images/extraction-workflow-save-button.png)) and check "Save to a new personal version". The "Label" field proposes a name which identifies the version (e.g. "v1 (anna)"); you can change it. Describe the purpose of the copy in the "Change description" field. This creates a new version of the TEI document.

![The Save Revision dialog with the change description "Personal copy for corrections", the status Draft, and the checked option "Save to a new personal version" with the label "v1 (anna)"](../images/extraction-workflow-save-copy.png)

*Creating a personal copy with the Save Revision dialog.*

- Work on this document as instructed by the annotation rules until you are ready to submit it to a reviewer. 

- By turning on "Locate in PDF" (![The "Locate in PDF" button, turned on](../images/extraction-workflow-autosearch.png)) in the footer of the PDF Viewer, you can search the contents of the current entry (e.g. a `<bibl>` or `<biblStruct>`) in the PDF automatically, for any extraction. It works well in most documents; results can be off if the PDF's underlying text extraction is poor (e.g. scanned pages, unusual column layouts, or heavy OCR artifacts), so treat the highlighted region as a starting point and verify it against the page. The first search in a document can take a few seconds, since the text of all PDF pages is read first; meanwhile, "Searching for the selection in the PDF, please wait..." is shown next to the button. If no sufficiently similar text is found, a message next to the button says so for five seconds, or until a later search finds a match.

![The PDF viewer with footnote 5 highlighted in yellow, next to the XML editor with the cursor in the matching bibl element](../images/extraction-workflow-autosearch-result.png)

*"Locate in PDF" highlights the text of the current entry in the PDF.*


- Use XML comments (`<!-- this is a comment -->`) only for remarks that must stay in the document permanently and become part of the published dataset, for example a note explaining an anomaly in the source that is preserved on purpose. For all other remarks, such as questions to the reviewer or notes on open issues, use [unit comments](unit-comments.md).
- When you are done, click on the "Save revision" button (![Save revision button](../images/extraction-workflow-save-button.png)). In the dialog's "Description" field, you can specify more exactly what you have been correcting, and add additional comments if needed.

### 3. Review the version and make it the "gold" version

(Reviewer role)

Once annotators have finished their work:

- By selecting the annotator's version in the "Target XML" selectbox and the gold version in the "Compare with version" selectbox, reviewers can compare the annotator's changes with the "gold" version. Since the annotator's copy supersedes the gold version, the gold version is read-only (see [Superseded versions](editing-workflow.md#superseded-versions)).

![The selectboxes Target XML with the annotator's version "v1 (anna)" and Compare with version with the gold version "Extraction"](../images/extraction-workflow-compare.png)

*Comparing the annotator's version with the gold version.*

- The editor shows the differences visually. For each changed chunk, "Current" keeps the text of the open version and "Incoming" takes the text of the compared version. The buttons at the left of the XML editor toolbar navigate between the changes and accept or reject all of them.

![The merge view in the XML editor: a changed bibl element with the old text in blue, the new text in orange, and the buttons Current and Incoming](../images/extraction-workflow-merge-view.png)

*The merge view: the annotator removed the `<title>` markup around "Couperin.org".*

- When the version is correct, save a revision with "Save as gold version" checked. See [Review Workflow](review-workflow.md) for the review of the individual entries and the approval.
- It is recommended to keep the versions for later reference.

### 4. Retraining of model with gold dataset

When a batch of training data has been corrected, the "gold" standard can be downloaded and used to retrain the extraction models. 

### Extraction with plugins

<!-- plugin-docs: extraction hide-heading -->
