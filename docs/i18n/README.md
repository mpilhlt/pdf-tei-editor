# Translations of the user manual

Translated pages of the user manual, one directory per locale, with the same relative path as the English page:

```text
docs/index.md                              English
docs/i18n/de/index.md                      German
docs/user-manual/review-workflow.md        English
docs/i18n/de/user-manual/review-workflow.md
```

- The manual shows the translation of the interface locale and falls back to the English page when there is none, page by page.
- Links between pages use the English relative paths (`review-workflow.md`, `../index.md`); they lead to the translation where one exists.
- Images resolve against the English page, so `../images/x.png` refers to `docs/images/x.png`. A translation that needs its own image refers to it with a path from the English page.
- The list of translated pages comes from `GET /api/v1/manual/pages` (`translations` of each page).

See [docs/code-assistant/i18n.md](../code-assistant/i18n.md).
