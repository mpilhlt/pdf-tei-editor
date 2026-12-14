# Progress widget: two-line status text

Issue #1014: the status text below the title of the progress card was cut off after one line.

## Change

- `app/src/templates/progress.html`: `.label-row` in the card and `.tooltip-label` in the minimized ring's tooltip clamp at two lines (`-webkit-line-clamp: 2`) instead of one, and break long words (`overflow-wrap: anywhere`). Text beyond two lines ends with an ellipsis.
- `app/src/plugins/progress.js`: the status row carries the full text as `title`, so a clamped text stays readable on hover.

Short status texts render as before, so the screenshots in `docs/user-manual/interface-overview.md` are unchanged.
