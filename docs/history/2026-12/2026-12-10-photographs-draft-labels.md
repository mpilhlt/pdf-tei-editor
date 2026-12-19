# Page labels from a loaded draft in the photographs table

Date: 2026-12-10

**Load draft…** of the "Document from images" dialog sets the page labels of the photographs already added through `<pte-photographs>` `setLabel()`. The method changed the page's label but not the label input of its row, so the table kept showing the old labels while the check step and the upload used the new ones. `setLabel()` now updates the input when the label comes from outside. Found while taking the screenshots for the archival edition tutorial (pte-plugins).
