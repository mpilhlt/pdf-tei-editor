# Default review unit on document load

A newly loaded document could leave the "Review unit" dropdown without a selection, which disabled the ‹ › buttons and the focus toggle without an explanation.

## Causes

- The xpath-navigation plugin selected an entry only on `editorAfterLoad`, and only the expression stored for the variant. After the × button removed that preference, or for a variant without one, nothing was selected.
- `editorAfterLoad` fires before `services.load()` sets the `xml` and `variant` state, so with a variant change the stored expression was looked up for the previous variant and checked against its entries.
- On startup, `start.js` dispatched the xpath from the URL (or `''`) after the load, overwriting any selection; an expression from the URL that is not an entry left the dropdown empty.

## Change

- `xpath-navigation.js`: when the `xml` state changes to another document, `onStateUpdate` keeps an xpath state whose expression is a dropdown entry; otherwise it selects the expression stored for the variant if it is an entry, else the first entry (the extractor default). It waits until the entries of the document's variant are loaded. The × button still turns navigation off for the current document.
- `services.load()` accepts `xpath`, which it sets together with `xml`; `start.js` passes the URL xpath there instead of dispatching it after the load.
