# Readable review diagnostics (issue #1057)

The unit review's entries in the diagnostics drawer read "Marked not OK (Maria: comment)": the state label repeated what the stripe colour shows, and author and comment ran together.

Concepts (sheet in the project files, `review-diagnostics-readable/concepts.png`): A signature line below each comment, B reviewer on the comment's line, C comment bubble. Christian picked B and asked to show the reviewer's id instead of the full name to save space.

## Implementation

- `app/src/modules/review-message.js` renders the entry: one row per not-OK review, the comment left (inline code rendered as in other messages, "No comment" dimmed and italic without one), the reviewer id right-aligned and dimmed, with the display name as tooltip. A unit changed after the review gets the dimmed hint "↻ Changed since this review, please check again" above the rows. No state label: the stripe colour (`cm-unit-review-*` mark class) shows not OK, disputed, changed.
- The diagnostics drawer uses a diagnostic's `renderMessage(view)` (the CodeMirror field) for the message when it has one, otherwise the plain-text message as before.
- `unit-review.js` keeps the plain-text `message` unchanged: dismissing, the diagnostic keys and the export still use it.
- E2E tests in `unit-review.spec.js` find the entries by their stripe class and comment instead of the old text.
