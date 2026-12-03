# Boxed inline text in diagnostic messages

Issue #1020. Diagnostic messages that quote text (e.g. grobid-sync's `Sync: expected "fähige"", found "fähige“"`) wrapped the text in quotation marks, which cannot be told apart from quotes in the text itself.

## Change

- `app/src/modules/message-format.js`: messages mark inline code with backtick spans following the CommonMark code span rules (a run of n backticks closes with a run of exactly n; one space is stripped from each end if both are spaces and the content is not only spaces; unmatched runs are literal). `inlineCode(text)` produces the markup for any non-empty text (longer fence for text with backticks, padding for text starting/ending with a backtick or a space). `messageNodes()` renders code spans as `<code class="message-code">` and linkifies the rest, without parsing HTML. Using the Markdown rules avoided inventing an escape syntax and keeps unrendered messages readable.
- Diagnostics drawer renders messages with `messageNodes()`.
- CodeMirror hover tooltips (text and lint gutter): `lint-utils` `diagnosticTooltips()` sets a tooltip filter that adds a non-enumerable `renderMessage` to diagnostics with code spans. It is set on the diagnostic objects themselves because CodeMirror finds the diagnostic of a tooltip action button by identity, so copies would break action buttons. The lint gutter config facet cannot combine two different filters, so the drawer-only filter and the renderer share one config instance (installed by tei-validation and by `drawerOnlyDiagnostics()`).
- The merge view does not show diagnostic messages; no change there.
- `lint-utils` re-exports `inlineCode` for frontend extensions.
- `.message-code` style in `app.css`: monospace, light background, border, `white-space: pre-wrap`.

## Plugins

grobid-sync (mpilhlt/pte-plugins) uses the markup for expected/found tokens and for `<pb/>` in its page-break warnings. Its diff code is a pure module tested in node, so it has its own copy of the `inlineCode` logic (`code()`). Other plugins do not quote document text in diagnostic messages (annotation and OCR review messages are the model's rationale). With an older core, the backticks show literally.

## Screenshots

`sync-prompt-dialog.png` and `sync-prompt-show-changes.png` show the E2E fake sync source, whose message now uses the markup; the quoted tokens in the two images were replaced with rendered boxes.
