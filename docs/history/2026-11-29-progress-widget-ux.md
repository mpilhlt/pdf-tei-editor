# Progress widget UX (issue #977)

The progress widget had three rough edges: minimizing worked by clicking anywhere on the widget, which was not discoverable; widgets could not be moved; title and status had nearly the same style.

## Concepts

Three concepts were mocked up over the running app (project files, `progress-widget-ux/`):

- A: header card with grip, minimize and cancel buttons; dragged by the header; minimized widgets become compact chips.
- B: one collapsible "Background tasks" panel listing all jobs.
- C: card with "Run in background"/"Cancel" buttons; minimized jobs as progress rings with hover tooltips.

Christian chose C.

## Implementation

- `app/src/templates/progress.html`: each widget holds a card (shown when maximized) and a ring (shown when minimized).
  - Card: header with `titleRow` (600 weight) and `toggleBtn` (minimize); status row with `labelRow` and `percent` (smaller, grey); `progressBar`; footer with `cancelBtn` and `backgroundBtn` ("Run in background", minimizes).
  - Ring: `sl-tooltip` (title and label) around `ringBtn`, which holds an `sl-progress-ring` with the percentage and an `sl-spinner` shown while the value is indeterminate (class `indeterminate` on the widget). Clicking the ring expands the widget.
  - Rings stack in a row bottom-left (`progress-stack-minimized`, wrapping upward).
- `app/src/ui.js` registers `SlProgressRing` and `SlSpinner`.
- `app/src/plugins/progress.js`:
  - Clicking the card no longer toggles.
  - A widget without a title shows its label in the header.
  - Dragging the card header (after a 3 px threshold) moves the widget out of its stack into `document.body` with class `floating` and fixed `left`/`top`, clamped to the viewport (also on window resize). The position is stored per progress id in session storage (`progress-widget-position-<id>`) and restored when the card is expanded again.
  - Move/up listeners are on `window`, not on the header with pointer capture: re-parenting the header into `document.body` releases the capture, so only the first move event would arrive.
  - Shoelace elements in a cloned, not yet connected widget are not upgraded, so their methods (e.g. `tooltip.hide()`) do not exist yet; the plugin removes the `open` attribute instead.
- `tests/e2e/tests/sse-progress.spec.js`: minimizing to a ring and expanding from it, "Run in background", untitled widgets, dragging, restoring the position and clamping.
- User manual: section "Progress of Long-Running Operations" in `interface-overview.md` with screenshots.
