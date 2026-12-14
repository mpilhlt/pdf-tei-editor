# Model Variant info tooltips close the listbox

Bug: in the "Model Variant" selectbox only the first information tooltip showed per opening; when it hid, the listbox fell behind the toolbars and the other (i) icons showed no tooltip.

Cause: the `sl-show`/`sl-hide` events of the `sl-tooltip` in each option bubble to the `sl-select`. The listener of the file selection plugin took the tooltip's `sl-hide` for the listbox closing and removed the `dropdown-open` class from the toolbar, which lowers its z-index, so the listbox was covered and the icons could no longer be hovered. It also forgot that the user had opened the select.

Fix:

- `createInfoTooltip()` (`app/src/modules/variant-options.js`) stops the propagation of the tooltip's show/hide events.
- The select listeners in `file-selection.js` and the z-index fix in `toolbar.js` ignore events whose target is not the select or dropdown itself.

Tests: unit test in `tests/unit/js/variant-options.test.js`, E2E test `tests/e2e/tests/variant-info-tooltip.spec.js` (hovers the icon twice, checks the toolbar stays raised and the icon is not covered).
