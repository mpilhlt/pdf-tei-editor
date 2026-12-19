# Withdrawn not-OK reviews delete their message

Christian asked whether removing a not-OK review removes the message to the annotator. It did not: the message index (`fastapi_app/lib/messages/indexer.py`) settled every not-OK mark that disappeared from a saved file, and a mark that was simply removed got the note "unit edited".

Decision (Christian, 2026-12-03): a withdrawn review deletes the message.

Implementation: `index_file()` drops an unsettled not-OK mark occurrence (`r:` key, not an LLM run) when its unit fingerprint is still in the file and the reviewer has no mark on it. The message is removed by `refresh_message()` once no copy of the document holds the mark any more, and its read state is deleted, so a later not-OK mark on the same unit arrives unread. Marks changed to OK and marks of edited units still settle.

## Delete buttons in the diagnostics drawer (#1041)

Folded into the same PR at Christian's request. Diagnostic actions may carry an `icon` (`DrawerAction` in `lint-utils.js`); the drawer shows them as icon buttons at the end of the row with the action name as tooltip. Unit review adds a trash button "Delete my review" to entries where the user has a not-OK mark of their own (it calls `markUnits([fp], null)`, so the message is withdrawn on save); unit comments add "Delete my comment" to threads the user started, which deletes the thread with its replies like the popover. "Open review" is now "View". The annotator screenshot `unit-review-diagnostics.png` was patched (button label only).
