# "Views and formats" button in the XML editor toolbar (#1171)

## Problem

The `file-code` dropdown of the `xsl-viewer` plugin had the tooltip "View XSL Transformations", which names the technology instead of the purpose. Its tooltip also showed again over the open menu (the menu is inside the `sl-tooltip`), covering the first menu entry and catching its clicks: `tooltip.hide()` on `sl-show` hid it only until the next pointer movement.

## Change

- Tooltip "Show the document in other views and formats"; the overlay's placeholder title is "Document view" (the overlay shows the label of the chosen view).
- `disableTooltipWhileOpen(dropdown, tooltip)` in `app/src/modules/sl-utils.js` disables the tooltip from the dropdown's `sl-show` until `sl-after-hide`, ignoring events that bubble up from inside the menu. The `tools` plugin used the same code for its task menus and now calls the helper; the `xsl-viewer` plugin uses it too.
- User manual (`editing-workflow.md`, `interface-overview.md`) names the button "Views and formats" and the XSLT Export plugin as an example provider.
- Unit test: `tests/unit/js/sl-utils-tooltip.test.js`.
