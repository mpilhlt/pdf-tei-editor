# "Locate in PDF" toggle replaces the "Sync with editor" switch (#975)

"Sync with editor" was ambiguous: "sync" also names removing drift between the TEI document, the PDF text layer and the GROBID feature file. The switch in the PDF viewer statusbar is now an icon-only toggle button (`PanelUtils.createToggleButton`, `appearance: 'flat'`, icon `crosshair`, name `syncToggle`), the same widget as the focus toggle of the XML editor. Its `sl-tooltip` explains both directions: "Locate in PDF: highlight the selected XML element in the PDF, and scroll the XML editor along when paging the PDF". The persisted state (`editor-sync` UIStorage key `enabled`) is unchanged.

Concepts considered: highlighter icon (reads as "edit"), eye / eye-slash (reads as "show/hide"), link icon, crosshair (chosen), text-only rename.

## Documentation screenshots

The footer in 22 screenshots (19 of them still showing the earlier "Autosearch" label) was patched instead of retaken. A script found the old switch in the flat footer band (1x and 2x images, also under dimmed modal overlays), read its on/off state from the blue switch track, filled the area with the footer background and pasted a rendering of the toggle in the same state, dimmed by the ratio of the sampled background to `#f5f5f5`. The inline image `extraction-workflow-autosearch.png` was replaced by a rendering of the checked toggle.
