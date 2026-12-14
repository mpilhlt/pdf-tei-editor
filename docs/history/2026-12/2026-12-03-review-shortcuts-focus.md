# Review shortcuts move the focus to the next unit (issue #1042)

## Problem

In focus mode, marking a unit with Ctrl/Cmd+Enter (and the other review shortcuts that go on to the next unit) moved the cursor to the next unit, but the focus stayed on the previous node.

The review shortcuts write the mark into the review list in the `teiHeader`, which shifts the positions of all units, and then move the cursor. The XML editor syncs its DOM tree and the position maps between syntax tree and DOM only 1 s after a change. The selection change was therefore resolved with the maps of the previous sync: the node at the new cursor position was not found (or the wrong one), and `NavXmlEditor.handeSelectionChange()` did not move the focus. Nothing resolved the selection again after the delayed sync.

## Fix

`XMLEditor#onSelectionChange()` (`app/src/modules/xmleditor.js`) syncs the DOM tree first (`syncIfChanged()`) when the cursor has left the focused node and the text changed since the last sync. Cursor moves within the focused node, e.g. while typing, keep the delayed sync. If the selection changed again while syncing, the event is dropped, since the later change is reported on its own.

This covers all shortcuts and commands that move the cursor right after an edit:

- Ctrl/Cmd+Enter (OK and next), Ctrl/Cmd+Alt+Enter (final OK), and Ctrl/Cmd+Shift+Enter after the comment prompt
- the same commands in the review popover of the gutter
- F7 / Shift+F7 within a second after an edit

Ctrl/Cmd+Shift+Backspace (remove my review) does not move the cursor. The ↑/↓ keys in focus mode focus the node directly (`xpath-navigation` plugin) and were not affected.

## Test

`tests/unit/js/focus-mode-cursor-after-edit.test.js`: edits the header of a document in focus mode and moves the cursor into another node before the delayed sync; the focus and `selectedXpath` follow the cursor.
