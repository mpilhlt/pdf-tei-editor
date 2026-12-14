# "Review unit" label for the node navigation dropdown (issue #1008)

The node navigation dropdown in the XML editor statusbar showed "Select XPath..." when no expression was selected, which is technical and does not say what the dropdown does.

## Changes

- `app/src/plugins/xpath-navigation.js`: the placeholder is now "Review unit", and the dropdown has a tooltip: "Choose the kind of element to step through one by one with ‹ and ›, e.g. references or pages".
- `app/src/modules/panels/widgets/status-dropdown.js`: new `tooltip` attribute/property (also an option of `PanelUtils.createDropdown()`), rendered as an `sl-tooltip` inside the trigger. The tooltip is disabled while the menu is open: otherwise the hover reopens it over the menu, where it covers the entries and catches their clicks.
  - The `sl-tooltip` must sit inside the `slot="trigger"` element, not be that element: `sl-tooltip` has `display: contents`, so as the slotted trigger it has no box and the hoisted menu is positioned at the top left corner of the window.
- User manual (`editing-workflow.md`, `review-workflow.md`): the dropdown is called "Review unit dropdown"; new tooltip screenshot, refreshed dropdown screenshot.
