# Review Workflow: From Extraction to Approval

This page describes a recommended way to take a document from the first machine extraction to an approved annotation. It assigns clear responsibilities to annotators and reviewers and shows how the work is handed over between them. [Document Editing](editing-workflow.md) describes the editor features in general; this page shows how to combine them.

The workflow is opinionated: it fixes one way of working, so that everybody knows what to do next. It does not depend on a particular schema or variant. The screenshots show GROBID reference data, but the steps are the same for any other kind of document.

**Who should read what:**

| Section | Annotators | Reviewers |
| --- | --- | --- |
| [Overview](#overview) | ✓ | ✓ |
| [1. Extracting and preparing the documents](#1-extracting-and-preparing-the-documents) | | ✓ |
| [2. Handing the documents to the annotators](#2-handing-the-documents-to-the-annotators) | | ✓ |
| [3. Annotating and submitting for review](#3-annotating-and-submitting-for-review) | ✓ | |
| [4. Reviewing](#4-reviewing) | read it once | ✓ |
| [5. Correcting](#5-correcting) | ✓ | |
| [6. Checking the corrections](#6-checking-the-corrections) | | ✓ |
| [7. Approving](#7-approving) | | ✓ |
| [Rules of thumb](#rules-of-thumb) | ✓ | ✓ |

**Not covered here:**

- How annotators organise their work among themselves before they submit a document for review: for example, whether two annotators annotate the same document in parallel or one after the other. This is left to each project.
- What happens after a document is approved (gold standard, training, export).
- Setting up the application. Administrators find the prerequisites in [For administrators](#for-administrators) at the end of this page.

## Overview

The workflow has three principles:

1. **Everybody works in their own version.** An annotator makes a personal copy of the extraction and is the only one who edits it. Reviewers do not change the annotator's text; they give feedback with review marks and comments.
2. **The status says whose turn it is.** The status of the latest revision tells everybody what is going on: *extraction* means the document is ready to be annotated, *in-review* means the reviewers have to act, *approved* means the work is done.
3. **The application carries the hand-overs.** Saving a revision with the status *in-review* notifies the reviewers. Marking a unit *not OK* notifies the annotator. A correction appears in the reviewer's diagnostics. You do not need e-mail or a chat to coordinate the review.

| Step | Who | Status | Hand-over |
| --- | --- | --- | --- |
| 1. Extract and prepare | Reviewer | *extraction* | |
| 2. Hand over | Reviewer | *extraction* | Document link or shared link to the Annotation Progress view |
| 3. Annotate, submit | Annotator | *draft* … *in-review* | Message to the reviewers, entry in the review queue of the dashboard |
| 4. Review | Reviewer | *in-review* | Message to the annotator for each not-OK mark, live update in the annotator's editor |
| 5. Correct | Annotator | *in-review* | "Changed since this review, please check again" in the reviewer's diagnostics |
| 6. Check corrections | Reviewer | *in-review* | Steps 5 and 6 repeat until all units are OK |
| 7. Approve | Reviewer | *approved* | The document counts as done in the Annotation Progress view and on the dashboard |

The workflow relies on three optional components of the application, which your administrator has to set up:

- [owner-based access control](access-control.md#owner-based-mode): only the owner of a version can change it,
- the **Annotation Progress** plugin: an overview of the documents of a collection and their status,
- [unit review](unit-review.md), [unit comments](unit-comments.md) and [messages](messages.md), together with the dashboard and its review queue.

## 1. Extracting and preparing the documents

*Reviewer*

Upload the PDFs and extract them into the collection, either one by one in the editor (see [Extraction Workflow](extraction-workflow.md)) or with a batch script (see [Batch Processing](batch-processing.md)). Each extraction is saved with the status *extraction* and is owned by the user who ran it.

![The extraction of a document, as the annotators will see it: read-only, because it belongs to the reviewer](../images/review-workflow-01-extraction.png)

*The extraction, read-only for annotators.*

Before you hand the documents over, you can clean up the extraction, for example with the **TEI Wizard** (wand icon in the editor toolbar): *Pretty Print XML* puts each unit on its own line, which makes the review easier. Do this now and not later: every change that you make after the annotators have made their copies has to be made in each copy.

Keep the clean-up mechanical. Anything that requires a decision about the content is the annotators' work.

## 2. Handing the documents to the annotators

*Reviewer*

Tell the annotators that they can start. There are two ways:

**a) Assign documents to individual annotators.** Open the document and copy the URL from the browser's address bar. The link opens the same PDF and the same version once the recipient has logged in. Send each annotator the links of the documents they should work on. Use this when you want to control who works on what.

**b) Let the annotators choose.** Open the **Annotation Progress** view of the collection: choose the collection and the variant, then open *Show Annotation Progress* in the backend plugins menu of the **Tools** group, or click the variant's progress ring in the *Annotation progress* box of the dashboard. **Share link** copies a link that opens this view for the same collection and variant. Send it to the annotators; they pick the documents that nobody has taken yet, that is, those that only have the extraction.

![The Annotation Progress view of a collection, filtered to one document. "Share link" copies a link to this view](../images/review-workflow-02-annotation-progress.png)

*The Annotation Progress view.*

With b), agree on how annotators claim a document. The simplest rule is: whoever makes the first copy (step 3) owns the document. The new version shows up in the Annotation Progress view with the annotator's name, so the others can see that it is taken.

## 3. Annotating and submitting for review

*Annotator*

### Before you start: get to know the annotation guide

Before your first document, read the annotation guide of the variant you work on. Open a document of the variant, click the help icon (**?**) in the lower right corner and choose **Annotation Guide**. The guide opens in a drawer next to the PDF at the section for the variant; **Contents** lists its sections.

![The annotation guide drawer with the Contents list opened from the footer](../images/review-workflow-02b-annotation-guide.png)

*The annotation guide.*

To find a rule, click the search icon in the header of the drawer (or press `Ctrl+K`) and type a few words. The results list the sections that contain all of them; `↑`/`↓` select a section, `Enter` opens it and highlights the words, `Esc` closes the search.

![The search field in the header of the annotation guide drawer, with matching sections and highlighted words](../images/annotation-guide-search.png)

*Searching the annotation guide.*

The icon next to it opens the section you are reading in a window of its own, which you can keep open next to the editor. The window has the same search and a table of contents, and its address links to the section shown: share it to point someone to a rule. The window needs no login. It shows the version of the guide the document refers to, but not the personal versions of sections that reviewers write for themselves (see [Adjusting the rules the model uses](unit-review.md#adjusting-the-rules-the-model-uses)); those are shown in the drawer only. Hovering a heading in the drawer shows a button that copies the link of its section.

![The annotation guide window with the table of contents on the left and the search field in the header](../images/annotation-guide-window.png)

*The annotation guide window.*

Nobody remembers all the rules after one reading, and you do not have to. The goal of this first reading is an overview: which rules exist, which cases they cover and where to find them again. When you are unsure later, look the rule up instead of guessing. The reviewers will refer to the same guide in their comments.

### Make your own copy

Open the document from the link you received, or from the Annotation Progress view. The extraction belongs to the reviewer who ran it, so it is read-only for you (lock icon and *Read-only* in the top right corner of the editor).

Click **Save revision** (floppy disk icon). *Save to a new personal version* is already checked because you do not own the document. Leave the label as suggested (it contains your user name), enter a short description and click **Save Revision**.

![Save Revision dialog: making a personal copy of the extraction](../images/review-workflow-03-personal-copy.png)

*Making a personal copy.*

You are now editing your own copy. The extraction is superseded by your copy and becomes read-only for everyone.

### Annotate

Work in your copy as described in [Document Editing](editing-workflow.md). Your changes are saved automatically. Use **Save revision** for milestones that you want to see in the revision history, for example at the end of a working day, with status *draft*. Before a larger step that you may want to undo, such as inserting page breaks or applying the suggestions of the LLM Reviewer to a range of pages, save a new personal version instead (check *Save to a new personal version*). The older version stays unchanged, so you can go back to it. A new working session does not need a new version. Once you have set the document *in-review*, keep working in that version (see [step 5](#5-correcting)).

**Work unit by unit in focus mode.** Choose the unit element (for example `<bibl>`) in the **Review unit** dropdown in the status bar of the editor, and step through the units with **‹** and **›**. Focus mode (magnifier button next to the counter) is on by default: the current unit is centred and everything else is dimmed, so you can concentrate on one unit at a time. `Esc` turns focus mode off. See [Node Navigation](editing-workflow.md#xpath-navigation) and [Focus Mode](editing-workflow.md#focus-mode).

![Focus mode: the current &lt;bibl&gt; is highlighted, the rest of the document is dimmed. The "Annotation auto-review" button is in the bottom right corner of the unit](../images/review-workflow-03b-focus-mode.png)

*Focus mode.*

**Let the LLM Reviewer suggest corrections (if configured).** If your installation has the [LLM Reviewer](https://github.com/mpilhlt/pte-plugins/blob/main/plugins/annotation-review/README.md) and the document links to machine-readable annotation rules, click **Annotation auto-review** in the bottom right corner of the focused unit (or **Tools → Review document annotations** for the whole document). The model checks the unit against the rules, and its suggestions appear in the **Diagnostics** drawer and as highlights in the editor. **Propose fix** on a suggestion shows the change in the merge view: accept it with **Incoming**, or keep your text with **Current**. **Apply fix** applies the suggestion directly, without the merge view. To apply several suggestions at once, check them in the drawer and click **Apply**. Treat the suggestions as a draft: check each one against the PDF and the annotation guide before you accept it, and dismiss the ones that are wrong. See [LLM reviewer](unit-review.md#llm-reviewer), [Diagnostics drawer](editing-workflow.md#diagnostics-drawer) and, for the correction of OCR errors along the way, [Editing with a Language Model](llm-editing-workflow.md).

**Ask when you are unsure.** If the guide does not answer a question about a unit, add a [unit comment](unit-comments.md) to it (`Ctrl+Shift+M`, or **Comment…** in the context menu) and mention a reviewer with `@`. Comments are the channel for questions and discussions in both directions: everybody can reply, and every reply notifies the others in the thread. Review marks, in contrast, go only one way, from the reviewer to you.

### Submit for review

When you are done with the whole document, click **Save revision** once more, describe the state of the document (for example "Annotation complete, ready for review"), set **Status** to *In-review* and click **Save Revision**.

![Save Revision dialog: submitting the copy for review with status In-review](../images/review-workflow-04-submit-for-review.png)

*Submitting the copy for review.*

This is the hand-over to the reviewers: each reviewer receives a message, and the document appears in the review queue of their dashboard. Set *in-review* only when you have really finished; the reviewers will start reviewing right away.

## 4. Reviewing

*Reviewer*

### Find the documents waiting for review

The dashboard opens after login (reopen it with the info button in the toolbar). Its **Waiting for review** box lists the documents whose latest version has the status *in-review*; click the label of a version to open it.

![The dashboard with the review queue ("Waiting for review") and the annotation progress of the collection](../images/review-workflow-05-dashboard.png)

*The dashboard of a reviewer.*

You also receive a message for each submitted document. The red badge on the user menu shows the number of unread messages; open them with **Messages** in the user menu. Clicking the message opens the document with review mode on.

![The reviewer's inbox with a review request from the annotator](../images/review-workflow-06-reviewer-inbox.png)

*The review request in the reviewer's inbox.*

### Review unit by unit

The annotator's version is read-only for you. You cannot change the text, and you should not want to: your job is to say what is wrong, the annotator's job is to fix it. You can, however, set review marks and write comments; the server saves them into the annotator's version.

Review mode is switched on with the **Review** button (clipboard icon). Then go through the units, for example the `<bibl>` elements of a reference list (see [Unit Review](unit-review.md) for all shortcuts):

- `Ctrl+Enter` (`Cmd+Enter` on macOS) marks the unit at the cursor as OK and moves to the next unit. To mark a range of units as OK, select them and press `Ctrl+Enter`.
- `Ctrl+Shift+Enter` marks it as not OK and asks for a comment. Write a comment that the annotator can act on: what is wrong and what it should be, if possible with a reference to the annotation guidelines.

![A unit marked as not OK, with the reviewer's comment, in the review popover and in the diagnostics drawer](../images/review-workflow-07-not-ok.png)

*A unit marked not OK.*

The strip left of the line numbers shows the result: green for OK, red for not OK. The progress bar in the status bar shows the share of units that are OK, not OK and not reviewed yet; hover over it to see the counts.

For questions and remarks that are not a verdict on a unit, use a [unit comment](unit-comments.md) (`Ctrl+Shift+M`, or **Comment…** in the context menu). A comment only notifies the users mentioned in it, so mention the annotator with `@` (for example `@annotator`) if they should react to it.

You do not need to review the whole document in one go. Your marks are saved as you set them.

## 5. Correcting

*Annotator*

You learn about the reviewer's feedback in two ways:

- **Messages**: each unit marked as not OK by a reviewer and each comment in which you are mentioned arrives in your inbox. Clicking the message opens your version at the unit, with the review popover open.
- **Live in the editor**: if you have your version open, the reviewer's marks and comments appear immediately, without reloading.

![The annotator's inbox with a not-OK review](../images/review-workflow-08-annotator-inbox.png)

*The not-OK review in the annotator's inbox.*

The not-OK units and open comments are listed in the **Diagnostics** drawer on the left. Click an entry to jump to its unit.

![The annotator's own copy with the reviewer's feedback: one unit marked not OK, one comment](../images/review-workflow-09-annotator-feedback.png)

*The reviewer's feedback in the annotator's copy.*

Correct the unit in your version, as you annotated it in step 3. You do not need to save a revision or change the status: the document stays *in-review* until the reviewer approves it. Your edit is saved automatically, and the unit is shown with grey dashes until the reviewer has looked at it again. In the diagnostics drawer, its entry now has a grey dotted stripe and the note *Changed since this review, please check again* above the reviewer's comment.

A not-OK mark is a one-way notice: you cannot reply to the mark itself. To answer it, ask a question about it or disagree with it, use a comment, which works in both directions:

- Answer the reviewer's comments with **Reply**, either in the diagnostics drawer or in the comment popover. The reviewer is notified of the reply.
- To answer a not-OK mark, click **Reply** on its message in the Messages dialog. This starts a comment thread on the unit that mentions the reviewer. You can also add a comment to the unit yourself and mention the reviewer with `@`.

If you disagree with a not-OK mark, do not just leave the unit as it is: say why in a comment.

![The corrected unit ("Changed since this review, please check again") and a reply to the reviewer's comment](../images/review-workflow-10-correction-reply.png)

*The correction and the reply to the comment.*

Do not make a new version to answer the feedback, and do not mark units as OK yourself: the review takes place in the version that was submitted.

## 6. Checking the corrections

*Reviewer*

If you have the annotator's version open, the annotator's changes appear a few seconds after they were saved. Only the changed parts are updated, so your scroll position, folded sections and open popovers stay as they are. Otherwise, open it again from the dashboard or from the annotator's reply in your inbox.

Corrected units are listed in the **Diagnostics** drawer with a grey dotted stripe and the note *Changed since this review, please check again*. For each of them, decide again:

- **✓ OK** if the correction fixes the problem,
- **✕ Not OK** if it does not, with a new comment. The annotator is notified again, and the round of steps 5 and 6 repeats.

Resolve the comment threads that have been dealt with (**Resolve**). `Shift+F7` jumps to the next unit that is not OK or needs to be checked again.

![The reviewer's view after the correction: the changed unit with the buttons OK and Not OK, and the reply in the comment thread](../images/review-workflow-11-reviewer-recheck.png)

*Checking the correction.*

A resolved thread is no longer listed in the diagnostics drawer, but it stays with the unit: click the comment icon left of the line number to read the discussion again.

![A resolved comment thread, opened from the comment icon next to the unit](../images/review-workflow-14-comment-view.png)

*A resolved comment thread.*

### Disputed units

If several reviewers have marked a unit, their marks are combined (see [Combining the marks of several reviewers](unit-review.md#combining-the-marks-of-several-reviewers)). With as many OK as not-OK marks, the unit is *disputed*: the strip shows it in amber, and the diagnostics drawer lists it with an amber stripe and the comments of the reviewers who marked it not OK. This happens, for example, when the [LLM reviewer](unit-review.md#llm-reviewer) marked a unit as not OK that a person found OK, or the other way round.

A disputed unit needs another review to break the tie. Click **✓ OK** or **✕ Not OK** in the drawer, or **View** to see the other reviews in the review popover first: under *Other reviews* it lists each mark with its comment and shows the combined result. `Shift+F7` also stops at disputed units.

![A disputed unit: in the diagnostics drawer, the amber entry with the LLM reviewer's comment; in the review popover, the other reviews and the combined result "Disputed (1 OK · 1 not OK), needs another review"](../images/review-workflow-15-dispute.png)

*A disputed unit.*

If the dispute comes from a wrong LLM review, consider whether the machine rules need to be improved, and note it in a comment on the unit.

## 7. Approving

*Reviewer*

When all units are OK (the tooltip of the progress bar shows *0 not OK · 0 not reviewed*, and the editor tells you *All units are reviewed*), approve the document: click **Save revision**, describe the result (for example "Review complete, approved"), set **Status** to *Approved* and click **Save Revision**.

![Save Revision dialog: approving the document](../images/review-workflow-12-approve.png)

*Approving the document.*

Because you do not own the annotator's version, *Save to a new personal version* is checked and cannot be unchecked: the approved state is recorded in a new version in your name, which supersedes the annotator's version. The annotator's version, with all review marks and comments, stays in the version history and is read-only from now on. Keep *Keep comments* checked so that the discussion stays with the document; whether you check *Clear reviews* depends on what your project does after approval.

If units are still not OK, disputed or not reviewed, the editor asks you to confirm before it saves the status *approved*. Do not override this unless you know why.

The approved version replaces the annotator's version in the review queue (which then no longer lists the document) and counts as done in the Annotation Progress view and in the progress rings of the dashboard. Its history shows the path of the document: extraction, annotator's version, approved version.

![The Annotation Progress view after the approval: the approved version with its history](../images/review-workflow-13-progress-approved.png)

*The approved document in the Annotation Progress view.*

## Review with plugins

<!-- plugin-docs: review hide-heading -->

## Rules of thumb

**For annotators**

- When in doubt, look the rule up in the annotation guide. If the guide does not answer your question, ask in a comment on the unit and mention a reviewer.
- LLM suggestions are drafts. Accept a fix only after you have checked it against the PDF and the guide.
- Save a new personal version before each larger step, so that you can go back if it goes wrong. Submit only the newest one, and make the corrections after the review in the version you submitted.
- Set *in-review* only when you have finished the whole document.
- Do not leave a not-OK mark unanswered: either correct the unit or explain in a comment why it is correct.
- Check your inbox when you start working. The badge on the user menu tells you if there is something new.

**For reviewers**

- Never edit an annotator's version. Give feedback with marks and comments, so that the annotator learns from it and the correction is documented.
- One not-OK mark per problem, with a comment that says what to change. "Wrong" is not a comment.
- Mention the annotator in comments that need an answer; comments without a mention notify nobody.
- Approve only when the progress bar tooltip shows no not-OK and no unreviewed units.
- If several reviewers review the same document, agree on how marks are combined (see [Combining the marks of several reviewers](unit-review.md#combining-the-marks-of-several-reviewers)).

## For administrators

The workflow requires the following configuration:

| Setting | Value | Why |
| --- | --- | --- |
| `access-control.mode` | `owner-based` | Only the owner can edit a version; everybody else reviews and comments (see [Access Control](access-control.md#owner-based-mode)). |
| `annotation.lifecycle.role.annotator` | must contain `in-review` | Annotators submit their versions for review. The default configuration does not allow annotators to set *in-review*. |
| `annotation.lifecycle.role.reviewer` | must contain `approved` | Reviewers approve the documents (included by default). |
| `plugin.review-queue.statuses` | `["in-review"]` (default) | Statuses listed in the review queue of the dashboard. |
| `plugin.annotation-progress.dashboard-threshold` | `approved` (default) | Status from which a document counts as done on the dashboard. |

Plugins: the *dashboard* and *review-queue* plugins ship with the application; the *annotation-progress* plugin is installed from the [pte-plugins](https://github.com/mpilhlt/pte-plugins) repository (see [Plugin Manager](plugin-manager.md)).

Users: annotators need the roles `user` and `annotator`, reviewers `user`, `annotator` and `reviewer`. Roles do not include each other: without the `user` role, the Annotation Progress view is not available. Annotators and reviewers must be members of a project that contains the collection (see [Access Control](access-control.md)).
