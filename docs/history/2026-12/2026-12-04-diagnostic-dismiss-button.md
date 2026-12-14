# Dismiss button per diagnostic (#1013)

Dismissing one diagnostic required unchecking all others, checking it and clicking the footer's **Dismiss**.

## Change

- `DiagnosticsDrawerPlugin#renderEntry()` adds an icon button (`x-lg`, tooltip "Dismiss", class `diagnostics-drawer-dismiss`) as the last button of every diagnostic row, for all sources including the "Differences from the PDF" section. It is hidden in read-only documents, like **Apply fix** and the footer buttons.
- `DiagnosticsDrawerPlugin#dismiss(key)` switches off the merge view, waits for pending re-merges and calls `dismissDiagnostics()` for this diagnostic only, so the dismiss listeners (unit review, comments) behave as with the footer's Dismiss. The checks of the other diagnostics stay.

## Docs and tests

- User manual: editing-workflow.md (diagnostics drawer list, read-only note), llm-editing-workflow.md (alt text).
- `docs/images/llm-editing-ocr-findings.png` patched with the button instead of regenerated (needs an LLM provider for the OCR review).
- E2E: `diagnostics-drawer.spec.js` "dismisses a single diagnostic with its own button (#1013)".
