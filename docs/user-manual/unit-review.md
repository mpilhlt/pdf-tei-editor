# Unit Review

Unit review lets reviewers go through a document unit by unit (for example each `<bibl>` of a reference list) and mark each one as **OK** or **not OK**. Several reviewers can review the same document; the editor combines their marks and shows the result as a coloured strip left of the line numbers.

## Turning review mode on

Click the **Review** button (clipboard icon) in the XML editor toolbar. Review mode adds:

- the status strip left of the line numbers,
- a progress bar in the status bar; hover over it to see the counts (`12 OK · 2 not OK · 30 not reviewed`). Click it to show the units that are not OK or disputed in the diagnostics drawer; if there are none, clicking it goes to the next unit that nobody has reviewed yet. The units not reviewed yet are not listed in the drawer: use `F7` to go from one unit you have not reviewed to the next,
- a **Review** row of buttons at the top of the editor's context menu, and keyboard shortcuts.

Hover over the **Review** button to see the list of shortcuts.

![The XML editor in review mode: a green strip left of the line numbers for the units marked OK, a red strip with a speech bubble tab for each of the two units marked not OK (the first with a comment), and the review progress bar in the status bar](../images/unit-review-strip.png)

*Review mode: the status strip left of the line numbers, with a speech bubble on the units marked not OK, and the progress bar in the status bar.*

The setting is remembered in the browser. A document that has units marked not OK, disputed units, or units changed after a not-OK review turns review mode on when it is loaded, so that the feedback is visible; it is turned off again when you load a document without such units, unless you switched it on yourself.

Only users with the *reviewer* or *admin* role can set marks; everyone else sees the strip and the marks read-only. For them, the review popover shows only the reviews and the combined result.

## Review units

A review unit is an element below `<text>`. Which elements are units depends on the document variant: for GROBID reference data, each `<bibl>`; for segmentation data, each page (see below). For other documents the editor steps down from `<text>` while there is only one non-empty child element (so `<front/><body/><back><listBibl>…` leads to the `<bibl>`s) and takes the children of the first element with several. The path used is recorded in the document the first time a mark is set, so the units stay the same for all reviewers.

When several units share a line, the strip shows the line striped in amber if their states differ. Pretty-print the document (TEI Wizard) to put each unit on its own line.

### Pages of segmentation documents

In a segmentation document (`grobid.training.segmentation`), the elements below `<text>` are zones such as `<front>`, `<body>`, `<listBibl>`, `<note place="headnote">` or `<page>`, which divide the text of the whole document between them. Correcting the document means moving text from one zone to another, so the zones cannot be review units. Instead, each page of the PDF is a unit. Where the pages begin is marked by the `<pb n="…"/>` elements that the GROBID plugin inserts at the start of every PDF page, or, in documents without them, taken from the layout information that GROBID writes with the extraction. Either way the page breaks do not depend on the zones: moving a running head into a `<note place="headnote">` does not move a page. Do not move or delete a `<pb/>`, since that moves the page start. A page is a range of lines (a line ends with `<lb/>`), so a page often begins inside an editor line; that line is then striped in amber when the two pages have different states. The tooltip of the strip names the page by its number.

![The XML editor in review mode on a segmentation document: a red strip next to the second page, which is marked not OK, and an amber striped strip next to the line in which the third page begins](../images/unit-review-pages.png)

*A segmentation document reviewed by page: the second page is marked not OK, and the third page, which is marked OK, begins inside the `<listBibl>` line.*

A correction changes only the page it is on: that page's marks become marks of an edited unit (see [Edited units](#edited-units)), the marks of the other pages stay as they are.

The layout information is kept by the GROBID plugin for every extraction. For a document without `<pb/>` elements, the TEI Wizard enhancement **Insert page breaks** adds them from it. If a document has neither `<pb/>` elements nor layout information, for example a document extracted before the plugin kept it, it has no units: the progress bar shows a warning, and hovering over it tells you that a fresh extraction of the document provides the layout. The LLM plugins are not available for such a document either.

![The progress bar with a warning icon and its tooltip: "No pages to review: The layout information of this document is missing. A fresh extraction of the document provides it."](../images/unit-review-pages-missing-layout.png)

*A segmentation document without layout information cannot be reviewed by page.*

## Marking units

Reviewers mark units in every document they can see, also in documents they cannot edit (for example an annotator's version when only owners can edit): the text stays read-only, and the server saves only your own marks into the document. Marks refer to units of the text. If the annotator saves changes to the text while you mark, the editor loads the new text, and marks you made just before that are not saved: a message asks you to check them. Superseded versions cannot be reviewed. See [Reviewing and Commenting Documents You Cannot Edit](editing-workflow.md#reviewing-and-commenting-documents-you-cannot-edit) for the workflow.

The keyboard shortcuts act on the unit at the cursor (also when other units share its line) or on all units in the selection, in the XML view as well as in the visual annotation mode. The buttons of the **Review** row in the context menu act on the unit you right-clicked, or on the selected units if you right-clicked inside the selection. Hover over a button to see what it does and its shortcut.

| Action | How |
| --- | --- |
| Mark as OK and go to the next unit | `Ctrl+Enter` (`Cmd+Enter` on macOS), or the green ✓ button |
| Mark as not OK, with a short comment | `Ctrl+Shift+Enter`, then type the comment and press `Enter` (`Esc` keeps the mark without a comment), or the red ✕ button |
| Remove your mark | `Ctrl+Shift+Backspace`, or the eraser button |
| Mark several units as OK | Select them and press `Ctrl+Enter`, or drag over the strip (hold `Alt` while dragging to mark them not OK) |
| Mark all units above as OK | The double-check button (only units you have not marked yet) |
| Open the review of a line | Click the strip, or the speech bubble on a unit that needs attention: shows your mark and comment, the other reviewers' marks, and the combined result |
| Next unit you have not reviewed / next not-OK unit (also disputed units and units changed after a not-OK review) | `F7` / `Shift+F7`, or the arrow / exclamation mark button |
| Final review (only in *final* mode) | `Ctrl+Alt+Enter` (OK) / `Ctrl+Alt+Shift+Enter` (not OK), the green and red badge buttons, or the **Final review** box in the popover |

![The Review row at the top of the context menu with the buttons OK, Not OK, Remove my review, Mark all above as OK, Next unreviewed unit and Next not-OK unit](../images/unit-review-context-menu.png)

*The Review row of the context menu.*

![The Not OK prompt below a bibl element, with a comment field and the hint "Enter: save and go to the next unit · Esc: no comment"](../images/unit-review-not-ok-prompt.png)

*Marking a unit not OK with a comment.*

![The review popover of a unit with the buttons Unreviewed, OK and Not OK, the comment, and the combined result "Not OK (1 : 0)"](../images/unit-review-popover.png)

*The review popover, opened by clicking the speech bubble or the strip.*

Units marked not OK by the combined result are also listed in the diagnostics drawer. The colour of the entry's stripe shows the state, as in the review strip: red for not OK, amber for disputed, grey dots for changed after the review. Each line of the entry shows a reviewer's comment (or *No comment*), with the reviewer's user name right-aligned; hover over it for the full name. The entry has the button **View**, which opens the review, and, for reviewers, buttons to mark them OK or not OK. If one of the not-OK marks is your own, a trash button deletes your review; the unit is then unreviewed by you, and the message the review sent is deleted. So are units that were edited after a not-OK review (with the note "Changed since this review, please check again"): these are usually the corrections of the annotator, which the reviewer should confirm or mark not OK again.

![The diagnostics drawer as the annotator sees it in a read-only document: two red entries with the reviewers' comments and user names and the button View; the first is highlighted because the cursor is on its line](../images/unit-review-diagnostics.png)

*Not-OK marks in the diagnostics drawer. The entry of the line with the cursor is highlighted.*

A not-OK mark is sent as a [message](messages.md) to the owner of the document (if you review in your own copy of it, to the owner of the version you copied). Type `@` in the comment of the mark to mention someone else, too.

Marks are part of the document: they are saved with it, can be undone with `Ctrl+Z`, and are kept when a new version is created.

## Colours of the strip

| Colour | Meaning |
| --- | --- |
| Green | OK |
| Red | Not OK |
| Amber | Disputed: as many OK as not-OK votes, needs another reviewer |
| Grey dashes | The unit was edited after it was reviewed and needs a new review |
| Striped amber | Several units with different states share the line |
| None | Not reviewed yet |

The first line of a unit that is not OK, disputed, or changed after a not-OK review shows a wider tab with a speech bubble instead of the thin strip: a bubble with lines if a reviewer left a comment, a plain bubble if not, and a bubble with dots for a disputed unit. Hover over it to read the reviews, click it to open them.

## Combining the marks of several reviewers

The administrator sets the review mode in the configuration (`unit-review.mode`):

- **majority** (default): each reviewer's mark is one vote. A tie is shown as disputed. Use an odd number of reviewers.
- **final**: a reviewer can set a *final* review that overrides all other marks of the unit. A new final review replaces an earlier one.

## LLM reviewer

When review mode is on and you run **Review document annotations** (AI tools menu, LLM Reviewer plugin) in a document you can edit, the model records its result as a reviewer of its own: the units of each reviewed part are marked OK, or not OK with the model's rationale as comment. By default the model's marks count as votes; with `unit-review.llm-vote` set to `false` they are only shown for units no person has reviewed yet.

In segmentation documents, the model is given whole pages, two at a time, as numbered lines with the zone of each line and hints on its layout (position on the page, font size, whether it repeats on other pages), and it answers which lines belong to another zone. Each answer is turned into a suggestion that moves the zone tags around the lines concerned, and the reviewed pages are marked. **Annotation auto-review** in focus mode on a zone reviews the pages the zone lies on.

The model's suggestions are listed in the diagnostics drawer, most of them with a fix. If you are a reviewer (or an admin) and apply such a fix, from the diagnostics drawer (**Apply fix** or **Apply**) or with **Propose fix** in the comparison view, you agree with the model: if the unit was marked not OK, it is marked OK in your name and the model's mark is removed, instead of the unit being listed as *Changed after a not-OK review*. A unit with other suggestions of the model that you have not applied keeps its marks. Fixes applied by annotators still need the reviewer to check the unit again.

### Adjusting the rules the model uses

**Tools → Edit document rules** lists the rule categories the document links to. Each category can have two layers, shown as tabs in the editor:

- **Guide (human)**: the section of the annotation guide that people read in the Annotation Guide drawer. An override here replaces that section only, not the whole guide file.
- **Machine rules**: the condensed text the LLM reviewer receives. Only shown when the category has a machine version in a separate file.

Each tab has its own list of versions (**Original**, **Override 1**, ...) and its own selection: choosing an override on one tab does not change the other. Click **New override** to start from the text currently shown, edit it and click **Save**. **Save** is enabled only while the text or the note has unsaved changes. If you switch tabs, select another version, open one of the sub-dialogs or close the dialog with unsaved changes, you are asked whether to save them; if you decline, they are lost. Other users are not affected.

When a category has both layers, a status line below the tabs shows whether the machine rules are up to date with the guide section. It compares the texts you currently have selected on both tabs (your override, or else the original) with the sync marker in the machine rules:

| Status line | Meaning |
| --- | --- |
| In sync with the guide | Neither the guide section nor the machine rules changed since the last sync. |
| Machine rules outdated: the guide changed since the last sync | The guide section changed; the machine rules still reflect the old text. The line links to **Update from guide**. |
| Machine rules edited by hand since the last sync | The machine rules changed, the guide section did not. |
| Guide and machine rules both changed since they were last marked as in sync | Both changed, for example after you accepted an update from the guide, or after someone edited both files in the repository. If the machine rules already reflect the guide, click **Mark as in sync**: it opens **Propose upstream** with both layers selected. If neither text differs from the repository, the patch only updates the sync marker. |
| No sync marker | The machine rules carry no marker, so nothing can be compared. |

The guide repository does not check the markers itself: the machine rules are kept in sync from here, with **Update from guide**, **Mark as in sync** and **Propose change upstream** (see below). If someone changes either file directly in the repository, the status line shows it.

Overrides, **Update from guide**, **Mark as in sync** and **Propose change upstream** work in a read-only document too, since overrides are your own and do not change the document. Only **Update to upstream** needs a document you can edit.

When the guide changed and the guide is on GitHub or GitLab, the line also names the commit of the guide that the machine rules were last synced with, e.g. "(last sync: a1b2c3d)". The line is refreshed when you switch tabs, select a version or save.

Which override the LLM reviewer uses: if the category has a separate machine version, your selected override on **Machine rules**; otherwise your selected override on **Guide (human)**.

If you select an override of the guide section, the Annotation Guide drawer shows your text for that section and marks it with a **Personal version** badge. The annotation guide window, which opens from the drawer, always shows the original.

An override that was written against an older version of the original is marked with a warning when the original has changed since ("Based on an older version of the original"). Review it against the current original and save it again to clear the marker.

**Reset to original** reloads the rules of both tabs from their source, but removes only the overrides of the tab you are on. Overrides of the other tab are kept and may then be marked as based on an older version.

**Update from guide** (button on the **Machine rules** tab, for reviewers and admins) has a language model update the machine rules after the guide section changed. The dialog shows how the guide section changed since the machine rules were last synced (**Change in the guide**), lets you choose a model and click **Generate**, and shows the result as a diff against the current machine rules (**Proposed machine rules**), scrolled into view; both diffs show only the changed lines with a few lines of context, and a click on a collapsed stretch expands it. Nothing is saved until you click **Accept as new override**, which appears once there is a proposal: the proposal then becomes a new override of the machine rules, selected for you, with a note naming the model. Other users and the original are not affected, and you can edit the override afterwards.

After you accept an update, the status line says that the guide and the machine rules both changed since they were last marked as in sync until the change is proposed upstream, because the sync marker in the machine rules stays unchanged until then. If the selected machine rules already came from such an update, the dialog warns you that running the update again may apply the same change twice.

The dialog works in one of two modes:

- **Delta**: the guide commit that the machine rules were last synced with was found. The model sees the old and the new guide section and changes only what the change affects.
- **Align**: no sync base was found, for example because the machine rules have no sync marker, the guide is not on GitHub or GitLab, or the synced commit is not among the guide's recent history. The dialog says so, and the model compares the whole guide section with the machine rules.

The guide text and machine rules used are the ones you currently have selected on each tab (your override, or else the original). If no language model is available to you, the dialog says so; update the machine rules by hand, using the change shown in the dialog, and save them as an override.

**Propose change upstream** opens the source file of the rules on GitHub or GitLab with your text in place of the original. For a guide section, your text replaces that section in the file; for machine rules, it replaces the excerpt. The rest of the file stays unchanged.

For a category with both layers, the same **Propose change upstream** button opens the **Propose upstream** dialog, which proposes the guide section and the machine rules together as a patch. The dialog has the checkboxes **Guide section (human)** and **Machine rules**; a layer is checked when you have selected an override of it, and if you have selected none, the layer of the tab you are on is checked. It shows one diff per changed file, headed by the file's path in the guide repository, against the current default branch of the repository. The section is found by its heading, even if it moved in the file since the version your override is based on. If the section's content changed upstream since then, the dialog warns you, because the patch replaces those changes. Both files must be in the same repository.

The patch is built from your saved texts, so you are asked to save unsaved changes before the dialog opens.

If the guide repository is on GitHub, the dialog also shows a **Pull request title** and a **Description** (both prefilled, and editable) and a **Create pull request** button. Above the title, the dialog names the repository the pull request will be opened on. The button opens a pull request with the changed files in one commit, and a message dialog then shows a link to it. Once the pull request has been merged, close the **Propose upstream** dialog: the editor then checks upstream again (bypassing the cached state of the guide repository) and offers **Update to upstream**. Guides on GitLab keep the patch download only.

Creating a pull request needs a GitHub personal access token, stored under **GitHub** in your API keys (the dialog asks for it when it is missing). Create one at <https://github.com/settings/tokens> (the **GitHub** entry's help link opens the form for a classic token with `public_repo` preselected):

- A classic token with the `public_repo` scope (`repo` for a private guide repository) works whether or not you have push access to the guide repository.
- A fine-grained token needs read and write access to "Contents" and "Pull requests" on the guide repository. If you have no push access, it may not be able to create the fork that is then needed, so a classic token is the safer choice.

If you have push access to the guide repository, the changes go on a new branch there. Otherwise a fork of the repository is created in your GitHub account (or an existing one is used), the branch is created in the fork, and the pull request is opened from it; the dialog names the fork. Pull requests from a fork allow the maintainers of the guide repository to edit the branch.

If the guide changed upstream between the moment the dialog showed the diffs and your click on **Create pull request**, no pull request is created and the dialog asks you to close and reopen it to see the current changes.

The patch updates the sync marker in the machine rules, depending on what you include:

| Included | Effect on the sync marker |
| --- | --- |
| Guide section only | The machine rules are marked as outdated until they are updated from the guide. |
| Machine rules (with or without the guide section) | The marker records your current guide text (your override, or else the original) as the one the machine rules were derived from. If the guide section upstream after the patch is the same text, the machine rules are marked as in sync with the guide. If it differs, for example because you propose only the machine rules but have changed the guide section, the dialog warns that the machine rules will be marked as outdated. |

Click **Download patch** to save `<category>-rules.patch`. To apply it, run `git apply <file>` in a clone of the guide repository, commit, and open a pull request. If the section no longer exists in the repository, or nothing would change, the dialog says so.

Overrides of the whole guide file that were created before this change are cut down to the section they belong to when the instance is upgraded. They are removed only if they cannot be matched to a section. If you had selected such an override of the guide before the previous release, it now appears as an override of the guide section.

### After a proposal is merged

Once a proposal has been merged, the editor marks each of your overrides whose text the guide upstream now contains with a cloud icon, and a status line says how many overrides are now in upstream, with a link that does the same as the **Update to upstream** button. The button then applies the current upstream rules to the document and removes only those overrides. Overrides that differ from upstream are kept. A confirmation names the counts before anything is changed. When you open the editor and the document's rules are behind upstream (the guide changed upstream since the document was annotated, or upstream contains some of your overrides), a warning says so and asks whether to update to upstream; **Confirm** does the same as the button, without a second confirmation. The warning is not shown for a read-only document. Shortly after you load a document you can edit (as an annotator, reviewer or admin), the app also checks in the background whether **Refresh document rules** would change its rules, for example because a guide changed upstream since the rules were added to the document. If so, a warning asks whether to refresh the document rules; **Confirm** refreshes them right away and reloads the document, without opening the editor. The check does not ask again about a document whose warning you declined, until you reload the page. The editor learns about a change merged upstream within two minutes, since it keeps the latest commit of the guide repository for no longer than that. If the update brings a guide section that changed since the machine rules were last updated from it, a second confirmation asks whether to update the machine rules now; **Confirm** opens **Update from guide**. After the document is updated, the server checks again, against the rules the document is now pinned to, that they contain each override before it deletes it: an override is only removed when the version of the rules the document now references contains its text. If a deletion fails partway, the message says how many overrides were already removed.

## Edited units

A mark belongs to the exact content of a unit. When you edit a reviewed unit in the editor, its marks are kept as "before the last edit" and the unit is shown with grey dashes until it is reviewed again; undoing the edit restores the marks, also those of units the edit deleted or merged into another unit. If one of these marks was not OK, the unit is also listed in the diagnostics drawer. Marks of units that were changed outside the editor (for example by uploading a new file) are removed the next time a mark is set.

## Starting a version without reviews

When saving a revision to a new personal version, reviewers and admins can check **Clear reviews** in the Save Revision dialog. The new version then starts without review marks; the original keeps its marks.

## Approving a document

When a revision is saved with the status *approved* and the document's review has units that are not OK, disputed or not reviewed, the editor asks for confirmation first.

## How the marks are stored

The `<standOff>` element holds no human-readable data (besides the review marks, it can hold [unit comments](unit-comments.md)). It is folded when a document is loaded, when it is created, and whenever the TEI header is folded; you can unfold it temporarily. Only admins can edit it by hand; the marks are changed through review mode.

The marks are stored in the document in `TEI/standOff/listAnnotation[@type="unit-review"]`, with one `<annotation motivation="assessing">` per reviewer. Units are identified by a short fingerprint of their content, so `<text>` itself is not changed. The fingerprint of a page is computed from the text of its lines and their zones. The `<note type="unit-xpath">` holds the unit path, or `pages` for documents reviewed by page. The `<note type="summary">` of the list holds the counts shown in the progress meter.

```xml
<standOff>
  <listAnnotation type="unit-review" subtype="fp-sha256-8-v1">
    <note type="unit-xpath">./listBibl/*</note>
    <note type="summary">units=3 ok=1 not-ok=1 disputed=0 open=1</note>
    <annotation xml:id="ur-jdoe" motivation="assessing" target="#xpath(//text)" resp="#jdoe">
      <revisionDesc><change when="2026-10-23T14:02:11Z"/></revisionDesc>
      <note type="ok">b7d7ec9c</note>
      <note type="not-ok" n="9e0d6dc9">wrong year</note>
    </annotation>
  </listAnnotation>
</standOff>
```
