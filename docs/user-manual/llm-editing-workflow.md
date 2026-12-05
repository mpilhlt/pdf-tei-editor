# Editing with a Language Model

A language model can help you annotate a document and correct the errors of text recognition (OCR). This page describes how to work through a document unit by unit with it: you annotate a unit by hand or let the model review its annotations, correct the OCR errors you spot with the model's help, write the corrections into the PDF, and go on with the next unit.

You need:

- a default model, which you set under **AI tools > Model** (see [Choosing a Language Model](language-models.md)),
- for the annotation review: the [LLM Reviewer](https://github.com/mpilhlt/pte-plugins/blob/main/plugins/annotation-review/README.md) plugin and a document that links to machine-readable annotation rules,
- for the OCR correction: a document with a page layout, such as a GROBID segmentation document (`grobid.training.segmentation`),
- for writing corrections into the PDF: the reviewer role, and a version of the document that you can edit.

## 1. Go to the first unit

Choose the unit to work in with the node navigation in the statusbar of the XML editor (see [XPath Navigation](editing-workflow.md#xpath-navigation)). In a segmentation document, choose **Page (`<pb>`)** to go from page to page. In [focus mode](editing-workflow.md#focus-mode), the unit is in the centre, the rest of the document is dimmed, and the buttons of the language model are shown in the bottom right corner of the unit. The PDF viewer shows the page of the unit when **Locate in PDF** (crosshair icon) is on.

## 2. Annotate the unit

Annotate the unit by hand first, or click **Annotation auto-review** right away: the model checks the annotations of the unit against the annotation rules. Its suggestions appear in the **Diagnostics** drawer and as highlights in the editor. Check each one against the PDF and the annotation guide, then take it over with **Propose fix** or **Apply fix**, or dismiss it (see [Diagnostics drawer](editing-workflow.md#diagnostics-drawer)). The review of the focused unit starts without asking; **AI tools > Review document annotations** reviews the whole document and asks for confirmation first.

## 3. Correct the OCR errors of the unit

If you spot errors of the text recognition, such as misread letters or garbled footnote numbers, click **OCR auto-corrections**. The model looks for OCR errors on the pages of the unit, and its suggestions appear in the Diagnostics drawer. The review starts right away; only **AI tools > OCR > Find OCR errors**, which reviews the whole document, asks for confirmation. Each suggestion shows the old and the new text and why the model thinks it is an error. Accept the suggestions you agree with and dismiss the others. You can also correct words by hand.

If the model does not answer for a page in time, the review tries it again, then goes on with the next pages. When it ends, a notification names the pages that could not be reviewed. To try again, click **OCR auto-corrections** on a unit on one of these pages.

![The XML editor in focus mode with page 3 of a segmentation document in focus. The Diagnostics drawer lists two OCR errors found by the model, "dornain" for "domain" and "manuaIs" for "manuals", each with Propose fix, Apply fix and a × button that dismisses it. A notification says that 2 possible OCR errors were found and that the corrections are written with "Write text corrections to PDF". The button at the bottom right of the page reads "Write text corrections to PDF"](../images/llm-editing-ocr-findings.png)

*The model found two OCR errors on the page. The button of the page now writes the corrections into the PDF.*

Each suggestion you take over is recorded in the revision history of the document, under your name and with the name of the model that suggested it.

## 4. Write the corrections into the PDF

Once the model has found errors in the unit, its button changes from **OCR auto-corrections** to **Write text corrections to PDF**. The corrections are first only in the TEI document. Click the button to write the corrections on the pages of the unit into the text layer of the PDF, so that "Locate in PDF", the text selection of the PDF viewer and new extractions use the corrected text.

![The page after the two suggestions were applied: the text reads "user manuals" and "Public domain", and the button at the bottom right of the page reads "Write text corrections to PDF"](../images/llm-editing-write-button.png)

*The suggestions have been applied to the TEI document. The button writes them into the PDF.*

Only the pages of the unit are compared with the text layer, so this takes a few seconds. The document is saved first. If all corrections can be written, they are written without a dialog; if some differences cannot be written, a dialog lists them and asks whether to skip them (see [Writing text corrections to the PDF](extraction-workflow.md#writing-text-corrections-to-the-pdf)). The corrections are written into a copy of the PDF. No new version of the document is created: the version you are editing is attached to the corrected PDF, which the PDF viewer then shows at the same page, and an entry in its revision history records under your name how many corrections were written on which pages. Other versions of the document keep their PDF.

![A notification says "2 corrections written to the PDF". The PDF viewer shows page 3 of the corrected PDF, and the button at the bottom right of the page reads "OCR auto-corrections" again](../images/llm-editing-written.png)

*The corrections are in the PDF. The page has the "OCR auto-corrections" button again.*

Afterwards, the unit has the **OCR auto-corrections** button again, so you can run the OCR correction once more. If there is nothing to write, for example because you dismissed all suggestions, a message says so and the button changes back as well.

## 5. Go on with the next unit

Go to the next unit with **›** or the **↓** arrow key and repeat steps 2 to 4. Save a revision from time to time, for example at the end of a working day (see [Saving a Revision](editing-workflow.md#saving-a-revision)).

## When the text no longer matches the PDF

If you change the text of a GROBID document, for example to correct an OCR error by hand, the document no longer matches the text layer of the PDF and GROBID's training data for it. The Diagnostics drawer then lists the differences as `Sync:` entries of the source `grobid-sync`, in their own section **Differences from the PDF** below the other entries. Where the original text is known, an entry has a **Revert to PDF text** button that undoes the change. In segmentation documents, this is only the case for the first word of a line, since GROBID's data only contains the first words of each line. The **Write to PDF** button of the section writes the changes on the pages of its entries into the PDF (reviewers only).

Since their fix reverts your change, these entries are never checked automatically, and **Select all** leaves them out: **Apply** in the footer of the drawer applies the fixes of other entries, such as OCR corrections suggested by the model, without undoing your corrections. To revert all changes at once, check the box in the heading of the section, which checks all its entries and unchecks all other entries, and click **Apply**. Entries you dismiss stay hidden until you load another document or change the text they cover.

After the corrections were written into the PDF with **Tools > PDF text layer > Write text corrections to PDF**, the new version matches the corrected PDF. The previous version stays attached to the PDF it was made from and is read-only: its drawer lists the differences from that PDF for reference, without **Revert to PDF text**, **Write to PDF**, **Apply** and **Dismiss**.

![The Diagnostics drawer of a read-only version: "Read-only" in its header, the section "Differences from the PDF" with the help text "The text differs from the PDF this version is attached to." and the entries 'Sync: unexpected token', each followed by the token in a box, without buttons; the footer has only "Select all"](../images/sync-read-only.png)

*The differences of a read-only version*

If you have the reviewer role, the editor asks whether to write intended changes into the PDF, about two seconds after the edit:

![The dialog "Synchronize text changes?" over the editor. It says that the text of the document was changed and that, if the changes are intentional, the PDF text layer and the GROBID training data need to be updated to match, and that unintended changes are undone with "Revert to PDF text" in the diagnostics panel, followed by a "Show changes" link. Below is the checkbox "Don't ask again for this document. I will run Tools › PDF text layer › Write text corrections to PDF myself." and the buttons "Not now" and "Synchronize". The Diagnostics drawer on the left lists the entries 'Sync: unexpected token SYNC9' and 'Sync: unexpected token SYNC2', with the tokens in boxes, in the section "Differences from the PDF", each with a "Revert to PDF text" button](../images/sync-prompt-dialog.png)

*The prompt after a change of the text*

- **Synchronize** writes the text corrections of the pages with the new differences into the PDF, like the button "Write text corrections to PDF" of a unit (see [step 4](#4-write-the-corrections-into-the-pdf)): without a new version, and with a dialog only if some changes cannot be written.
- **Show changes** lists only the `Sync:` entries in the Diagnostics drawer, where you can undo unintended changes with **Revert to PDF text**. The **Sync changes** button in the header of the drawer lists all entries again.
- **Not now** closes the prompt. It asks again only for differences it has not asked about yet.
- **Don't ask again for this document** turns the prompt off for this document in this browser. Write the corrections with **Tools > PDF text layer > Write text corrections to PDF** when you are done.

If a document already differs from the PDF when you open it, for example because corrections were saved without writing them into the PDF, the editor asks once, before your first edit: "The text of this document differs from the PDF in … places". The choices are the same. It asks again for this version only after the browser page is reloaded.

![The Diagnostics drawer with the button "Sync changes ×" in its header, listing only the section "Differences from the PDF" with a checkbox in its heading, its "Write to PDF" button and the entries 'Sync: unexpected token', each followed by the token in a box, with "Revert to PDF text" buttons](../images/sync-prompt-show-changes.png)

*The Diagnostics drawer after Show changes*

Annotators get no prompt: they undo unintended changes with **Revert to PDF text** or dismiss the entries.

On pages whose corrections were written page by page, GROBID's training data still has the old text until the whole document is written (see below). Instead of the `Sync:` entries of such a page, the drawer shows one note saying so.

## When the whole document is done

Writing the corrections page by page does not update the data that the extraction service keeps for the PDF, such as GROBID's feature file of the PDF, since that takes a minute or longer for the whole PDF; the page layout of the document stays correct, since the corrections do not move the words. When you have finished the document, choose **Tools > PDF text layer > Write text corrections to PDF**. It writes the corrections that are left, updates the document for the corrected PDF, and creates a new version labelled "Corrected text layer", also when all corrections were already written page by page. The dialog asks for confirmation and says what will be done.
