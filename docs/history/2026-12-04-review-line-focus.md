# Review: drawer follows the cursor line, discoverable not-OK reviews (#1048)

## Problem

- When reviewing line by line, the diagnostics drawer did not show the entries of the current line; the reviewer had to find them in the list.
- The review of a not-OK unit opened only from a click on the 4 px review strip, which annotators rarely discovered.

## Concepts

Three concepts per part were mocked up (`/mnt/project-files/review-line-focus/concepts.png`). Chosen: 1A + 2A.

- 1A: the drawer highlights the entries on the cursor's line with its "selected" tint and scrolls to them. Rejected: a pinned "At the cursor" section (1B, the list jumps on every line move) and a "This line only" filter (1C, hides the overview).
- 2A: the first line of a not-OK, disputed or changed-after-not-OK unit gets a 16 px tab with a speech bubble in the review strip. Rejected: the bubble in the lint gutter (2B, shares the marker slot with other diagnostics) and a comment chip at the line end (2C, a widget inside the text).

## Implementation

### Diagnostics drawer (`app/src/plugins/diagnostics-drawer.js`)

- `#cursorKeys` replaces `#selectedKey`: the keys of the listed diagnostics whose range touches the lines of the main selection (`#keysAtCursor()`).
- `#followCursor()` runs on selection-only editor updates. If the set changed, it toggles the `selected` class of the items and, while the drawer is expanded, scrolls to them with `#scrollToEntries()` (only if they are not visible). It never expands a retracted drawer.
- `#refresh()` recomputes the set before rendering; expanding the drawer scrolls to the cursor's entries.
- Clicking an entry moves the selection to its range, so the highlight follows from the selection like any other cursor move.
- `app.css`: the `selected` entries get a primary border besides the tint, also in read-only documents, whose rule for the entry background used to override the tint.

### Review strip (`app/src/modules/codemirror/unit-review-gutter.js`, `app/src/plugins/unit-review.js`)

- `LineMark.bubble` (`'comment' | 'plain' | 'dots'`) adds a tab to the strip: an absolutely positioned 16 × 1 line box at the top of the gutter element with an inline Bootstrap icon (`chat-left-text-fill`, `chat-left-fill`, `chat-left-dots-fill`). On wrapped lines the 4 px strip continues below it.
- The gutter is 18 px wide (spacer with a tab).
- `UnitReviewPlugin#bubbleKind()`: `dots` for disputed units; for not-OK units and units changed after a not-OK review (`needsRecheck`), `comment` if one of the not-OK marks has a comment, else `plain`. Only on the first line of the unit, not on lines several units share (`uncertain`) or while dragging.
- The tooltip of a line with a tab ends with "Click to open the review." The click uses the existing strip handler (mousedown/mouseup → `openReview(line)`).

## Tests

- `tests/e2e/tests/diagnostics-drawer.spec.js`: moving the cursor to a diagnostic's line highlights its entry and scrolls it into view.
- `tests/e2e/tests/unit-review.spec.js`: a not-OK mark with a comment shows a `cm-ur-tab cm-ur-bubble-comment` tab whose tooltip contains the comment and whose click opens the popover.
