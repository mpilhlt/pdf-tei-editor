# Translation plugin: spec

Status: decided on 2026-12-18 (see [Decisions](#decisions)). Builds on the i18n effort of issue #1227 (integration PR #1229, branch `i18n`) and its design `docs/history/2026-12/2026-12-16-i18n-design.md`. Visual concepts: see [UI concepts](#ui-concepts).

## Goal

A plugin that lets translators work on the interface translations inside the running application:

1. Load the catalogs of the core and of every installed plugin, in any locale, and edit them.
2. Start a language that has no translation yet with a draft that the inference model selected in the editor writes.
3. Propose new or changed catalogs upstream as pull requests, one per repository.

It implements decision 2 of the i18n design ("other languages are contributed by users, or Claude provides an unreviewed draft") and answers its open question on where the review state of a catalog is recorded.

## Starting point

What the `i18n` branch provides, and what this spec relies on:

| Piece | Where | Use here |
| --- | --- | --- |
| i18next JSON v4 catalogs, one per namespace and locale | `app/src/locales`, `app/src/plugins/<name>/locales`, `fastapi_app/locales`, `<plugin dir>/locales` | the files the plugin edits and proposes |
| Namespaces `common`, `<frontend plugin>`, `server`, `plugin.<id>` | `docs/code-assistant/i18n.md` | the unit of the editor's sidebar and of a PR file |
| Flat catalogs merged by `npm run generate` | `app/src/generated/locales/<locale>.json`, `index.json` | the shipped frontend messages |
| `GET /api/v1/i18n/catalogs/{locale}` | `fastapi_app/routers/i18n.py` | the shipped server and plugin messages |
| Placeholder and key checks | `scripts/build/check-i18n.js` | the same rules validate edits and drafts |
| Plural categories per locale | `Intl.PluralRules` in `i18n.js` | the plural forms a translation needs |
| Language chooser offering every locale with a catalog | `language` plugin | a new language appears without configuration |
| Inference model selection (session choice over instance default) | `inference-settings`, `fastapi_app/lib/llm` (`resolve_inference_model()`) | the model that writes drafts |
| Jobs with progress, cancel and resume | fastapi-jobqueue, `docs/code-assistant/jobs.md` | the draft run |
| Pull requests with the user's own GitHub token, fork fallback, patch download | `fastapi_app/lib/doc_rules/github_pull_request.py` | the upstream proposals |

Size of the work a full draft covers (catalogs on `i18n` at bdb113b, English only):

| Source | Catalog files | Messages | Words |
| --- | --- | --- | --- |
| Core (`common`, 50 frontend plugins, `server`, 11 built-in backend plugins) | 63 | 2,015 | 10,989 |
| pte-plugins (21 plugins) | 21 | 972 | 6,557 |

### Gaps in the core

- **Locales are fixed at build time.** The language chooser lists the locales of `index.json`, which `generate` writes. A language that exists only on the instance cannot be offered or tried.
- **The source of a namespace is not known at runtime.** The flat catalogs no longer say which file a message came from, so the server cannot tell which repository and path a change belongs to.
- **No review state.** The design leaves open where a catalog records whether it was reviewed.
- **The pull request code is specific to document rules.** It commits the files of an `UpstreamProposal` to a guide repository.

These are generic and belong in the core (project rule: generalizable code goes in the core, plugins are use cases). The editor, the drafting job and the proposal workflow are the plugin.

## Where the code lives

- **Core** (PRs against `i18n` while it is open, then `devel`): catalog source inventory, instance catalog layer, review status files, generic GitHub pull request helper, plugin API additions. Details under [Core changes](#core-changes).
- **Plugin** `translations` in mpilhlt/pte-plugins (package `pte-plugin-translations`): a backend plugin with one plugin page, opened as a window from the Admin group of the toolbar ("Translations…"). A window, not the plugin dialog, because the editor needs the full screen and stays open next to the application for checking texts in place. The plugin is removable; without it, everything works as on `i18n` today.

## Terms

- **Source:** one catalog directory, identified by its namespace. It has an origin (core, built-in backend plugin, installed plugin package), a repository (`mpilhlt/pdf-tei-editor`, `mpilhlt/pte-plugins`, a third-party repository or none) and a path in that repository.
- **Shipped catalog:** the messages the running version of the application or plugin brought with it.
- **Workspace:** the plugin's store of edits and drafts on this instance, per locale and namespace. Nothing in the workspace is visible to users until it is published on the instance or merged upstream.
- **Instance layer:** catalogs in `data/locales/`, served by the core over the shipped catalogs. Publishing a workspace locale writes it there.
- **Key state:** `missing` (no message, English is shown), `draft` (written by a model, or imported, and not yet checked), `reviewed`, `outdated` (the English message changed since the translation was made; derived, not stored).

## Review status

Answers the open question of the i18n design. Each catalog directory gets a status file per locale next to the catalog:

```text
app/src/plugins/trash/locales/de.json
app/src/plugins/trash/locales/status/de.json
```

```json
{
  "keys": {
    "confirm.empty": { "state": "reviewed", "source": "Delete all files in the trash permanently?" },
    "emptied_one": { "state": "draft", "source": "{{count}} file deleted" }
  }
}
```

- `source` is the English message the translation was made from. A key whose `source` differs from the current English message is `outdated`. Storing the text (not a hash) lets the editor and the PR diff show what changed in English.
- A catalog is reviewed when all its keys are `reviewed` and none is outdated. The state is derived, so it cannot contradict the keys. The UI of the application does not show it (decision 2); the editor and the PR description do.
- A key of the catalog without an entry in the status file counts as `draft`. English catalogs have no status file.
- `generate` and the server already read only `<locale>.json` files; `generate-locales.js` skips the `status` directory explicitly, and `check-i18n.js` checks the status files: every key exists in the catalog, `state` is one of the two values.
- Migration: one script writes the status files of the German catalogs with `state: "reviewed"` and the current English text (German was approved on 2026-12-17), in the core and in pte-plugins.
- Packages ship the status files (`locales/**` in the package data), so the editor knows the state of the shipped catalogs of installed plugins.

## Feature 1: load and edit catalogs

### Inventory

`GET /api/v1/i18n/sources` (core, see C1) lists every source: namespace, label (the English plugin name, which the browser translates), origin, repository, path, and per locale the counts of missing, draft, reviewed and outdated keys. The plugin's overview shows this as a grid of sources by locale ([concept 1](#concept-1-overview)).

### Editing

The editor shows one locale at a time. The sidebar lists the sources grouped by origin, with a progress bar each. The main area lists the keys of the selected source (or of all sources) with the English message, the translation and the state. Filters: state, text search in key, English or translation, only keys changed in the workspace.

- **Validation on every edit**, with the rules of `check-i18n.js` (shared as a Python port in the core, C4): the placeholders equal those of the English message (`count` excepted), no catalog key syntax in values. An invalid message cannot be saved.
- **Plural forms:** a key with `_one`/`_other` in English shows one field per plural category of the target locale (`Intl.PluralRules(locale).resolvedOptions().pluralCategories`), for example `one`, `few`, `many`, `other` for Polish. Missing categories fall back to `_other`, as the runtime does.
- **Context per key:** namespace and plugin description, the neighbouring keys, the English message's history from the status file (when outdated, old and new English side by side). Where the key is used comes from a usage index that `check-i18n.js` can write (`--usage-index`), linking to the file on GitHub; optional, phase 4.
- **Review:** "Mark reviewed" per key, per selection and per source, by any translator. A manual edit keeps the key's state as the editor chooses (default `reviewed` for a manual edit, `draft` for a model's text); the filter "State: draft" lists what still needs checking.
- **Storage:** every change goes to the workspace at once (no save button), with `updated_by` and `updated_at` per key. Two translators editing the same key: the second save that started from an older value gets a conflict notice with both versions.
- **Export:** a ZIP of the workspace's catalog and status files in repository layout, for translators without a GitHub account and for plugins outside GitHub.
- **Import:** a catalog file (i18next JSON v4) for a source and locale, for translations made in other tools (Weblate, i18n Ally). Imported keys become `draft`.

### Trying translations on the instance

"Publish on this instance" (admin only) copies a workspace locale into the instance layer. After a reload, users see it in the language chooser and the changed messages replace the shipped ones. "Unpublish" removes them. The editor marks keys whose workspace value differs from the published one.

When an upgrade brings a catalog that contains a published message unchanged (the PR was merged and released), the plugin removes that key from the workspace and the instance layer on the next start, so that the shipped catalog takes over. A message that differs stays and is shown as "local change".

Limitations of a language that exists only on the instance: Shoelace's own strings ("Clear entry") stay English until the locale is in the build (`component-translations.js` is generated), and translated manual pages are out of scope.

## Feature 2: drafts written by a language model

### Starting a new language

"Add language" ([concept 3](#concept-3-add-a-language-with-a-draft)):

- **Locale:** a BCP 47 code, chosen from a list with native names (`Intl.DisplayNames`), or typed (`pt-BR`). A locale that already has catalogs opens the editor instead.
- **Sources:** all, the core only, or selected plugins. The dialog shows messages, words and a token estimate for the choice.
- **Model:** the model selected in the editor (`inference-settings`: the session choice, else the instance default), shown with its provider; a link changes it with the same model picker. A model the user may not use, or that needs a key the user has not stored, is handled as in the other inference features (`MissingSecretError` → the API key prompt).
- **Style:** form of address (formal/informal, where the language has it), and free notes for the model.
- **Glossary:** terms with fixed translations or kept as they are (`TEI`, `GROBID`, "upstream" as loanword in German). Stored per locale in the core repository (`docs/i18n/<locale>/glossary.json`) and proposed with the catalogs; the editor edits it.
- **Reference translation:** optionally, a reviewed translation to give the model besides English (for example German as reference for Dutch). Off by default.

The same job also runs from the editor on existing locales: "Draft missing keys", "Redraft outdated keys", "Redraft selected keys".

### The draft job

A job of the job queue (`translations.draft`), started by the plugin's route with the model, locale, sources, style and glossary:

- **Units:** keys are sent in batches per namespace of at most about 60 messages or 3,000 English words, so that a batch fits the output limit of small models. A batch is one unit of progress ("Drafting `trash` (12 of 84)") and the unit at which a resumed job continues (job resumability, #1018). Cancel stops after the running call.
- **Prompt:** what the application is (a TEI/PDF annotation editor for researchers), the target language and style, the glossary, the rules (keep `{{placeholders}}` and their names, do not translate keyboard keys and product names, keep sentence case and length roughly as in English), and per key: the full key, the English message and its neighbours in the namespace. Plural groups are sent as one item with the target's plural categories. The answer is a JSON list `[{key, text}]` (or `{key, forms: {one, few, …}}`), read with the existing `extract_json_list()`.
- **Validation:** every answer passes the same validation as a manual edit. Invalid or missing keys are retried once in a smaller batch, then left missing and listed in the job result.
- **Result:** the messages go into the workspace with `state: "draft"` and `source` = the English message. Keys that were already in the workspace or reviewed are never overwritten by a draft job, except by "Redraft" on keys the user selected.
- **Usage:** calls run in `inference_context` for the user and appear in the inference usage statistics (#1012); rate limits and provider timeouts are handled as in the OCR review (retry, then split the batch).

## Feature 3: upstream pull requests

"Propose upstream" ([concept 4](#concept-4-propose-upstream)) collects the workspace changes of a locale, groups them by repository and opens one pull request per repository.

### Building the files

For each changed source:

1. Read the catalog and status file at the head of the target branch in the upstream repository (GitHub contents API, through the forge adapters and their cache).
2. Merge per key, three ways: base = the shipped catalog of this instance, ours = the workspace, theirs = upstream head. A key changed only in the workspace takes the workspace value. A key that both changed differently is a conflict, shown in the dialog with both values; the user picks one per key. Keys that no longer exist in the upstream English catalog are dropped and listed.
3. Write the file in the order of the upstream English catalog, with the indentation detected from the upstream file and a final newline, so the diff contains only the changed messages.
4. Write the status file the same way, and the glossary if it changed.

A source whose repository is not on GitHub, or not known (a plugin installed from a local directory), cannot be proposed; its files go into the ZIP export.

### The pull request

- **Repository and target branch:** from the source inventory. Defaults: `devel` for mpilhlt/pdf-tei-editor (`main` is its default branch, but work goes to `devel`), the default branch for other repositories. Overridable per repository in the plugin configuration (`translations.target-branch.<owner/repo>`), for example `i18n` while that branch is open.
- **Account:** the user's own GitHub token (secret service `github`, as for document rules). Without push access, the branch goes to the user's fork. Without a token, the dialog offers the patch download and a link to add the token.
- **Branch:** `pdf-tei-editor/i18n-<locale>-<user>`. One open PR per repository, locale and user: a later proposal adds a commit to the same branch and the PR is updated, not duplicated.
- **Commit and title:** Conventional Commits, so that the release tools of both repositories treat them right: `feat(i18n): add French translation (draft)` for a new locale, `fix(i18n): update the German translation` for changes. In pte-plugins the scope lists the plugin ids (`feat(grobid,trash): add French translation`) so that the release filter releases every plugin concerned; a catalog of a package plugin reaches instances only with a release of that plugin.
- **Body:** counts per source (added, changed, removed, still missing), how many keys are drafts and which model wrote them, who reviewed, and the note that a draft is unreviewed. It ends with "Proposed with the PDF-TEI Editor translation plugin".
- **Tracking:** the editor lists the proposals with their PR state (open, merged, closed), read through the forge adapters with the rate-limit handling of PR #1076. After the merge and an upgrade, the absorbed keys leave the workspace (see above).

## Permissions

| Action | Who |
| --- | --- |
| Open the editor, read all catalogs | users with the `translator` role, admins |
| Edit the workspace, run draft jobs | `translator`, admins |
| Mark keys reviewed | `translator`, admins |
| Publish on the instance, unpublish | admins |
| Propose upstream | `translator`, admins, with their own GitHub token |

`translator` is a new role in the default config (`config/roles.json`). The plugin is visible and usable only for the roles `translator` and `admin`: its menu entry, its page and all its routes require one of them (decided by Christian on 2026-12-18).

## UI concepts

Mockups in the style of the current Shoelace interface.

### Concept 1: overview

Opens first. Locales as columns, sources grouped by origin as rows; each cell shows completion and the share of drafts and outdated keys. "Add language" and "Propose upstream" in the header. A click on a cell opens the editor at that source and locale.

![Overview of the catalogs by source and locale](2026-12-18-translation-plugin-concept-1-overview.png)

### Concept 2: editor

Sidebar with sources and progress, table of keys with English and translation side by side, state, filters and search above; the selected row opens a detail panel on the right with plural forms, placeholder chips, neighbouring keys and the actions (Mark reviewed, Redraft). Drafts are reviewed here.

![Editor with the table of keys and the detail panel](2026-12-18-translation-plugin-concept-2-editor.png)

### Concept 3: add a language with a draft

The dialog of Feature 2 and, next to it, the job's progress card while the draft runs.

![Add language dialog and the progress of the draft job](2026-12-18-translation-plugin-concept-3-add-language.png)

### Concept 4: propose upstream

One section per repository with target branch, files and key counts, a conflict to resolve, and the prefilled PR title.

![Propose upstream dialog with one pull request per repository](2026-12-18-translation-plugin-concept-4-propose-upstream.png)

## Core changes

| # | Change | Notes |
| --- | --- | --- |
| C1 | Source inventory: `generate-locales.js` writes `app/src/generated/locales/sources.json` (namespace → path in the repository); the server adds `server` and the backend plugins (repository from the install record of a package plugin, path from `"locales"` in `pte-plugin.json`, else `<index path>/src/<module>/locales`); `GET /api/v1/i18n/sources` with counts per locale | `apiClient.i18nSources()` |
| C2 | Instance layer: `data/locales/<namespace>/<locale>.json` merged over the shipped catalogs by `/i18n/catalogs/{locale}`; `GET /api/v1/i18n/locales` lists the shipped and the instance locales; `initI18n()` and the language chooser use it | no change for instances without the layer |
| C3 | Review status files `locales/status/<locale>.json`: skipped by `generate`, checked by `check-i18n.js`; migration for German in core and pte-plugins | answers the open question of the design |
| C4 | Python port of the catalog validation of `check-i18n.js` (placeholders, plural keys) in `fastapi_app/lib/i18n/` | used by the plugin; JS stays the reference, a shared test corpus keeps both in line |
| C5 | Generic GitHub pull request helper `fastapi_app/lib/forge/pull_request.py` (several files in one commit, fork fallback, update of an existing branch, user token), extracted from `doc_rules/github_pull_request.py`, which then uses it | document rules behave as before |
| C6 | Plugin API: `i18n_sources()`, `read_instance_catalog()`, `write_instance_catalog()`, the validation of C4 and the PR helper of C5 in `plugin_api`; version 1.26 | |
| C7 | Role `translator` in the default config; `ensure_roles()` adds it to existing instances when the plugin starts | |

## Phases

1. **Core** C1–C4, C7, with the German status migration. Useful without the plugin: the check reports outdated German messages.
2. **Plugin, editing:** overview, editor, workspace, publish on the instance, ZIP export and import.
3. **Plugin, drafts:** add-language dialog and the draft job.
4. **Core C5, C6 and plugin proposals:** the upstream dialog and PR tracking. The usage index for "where used" if wanted.

Phases 2 and 3 can be used before phase 4 through the ZIP export.

## Tests

- Core: unit tests for the inventory, the instance layer (merge order, unpublished locale disappears), the status check and the validation port (shared cases with `check-i18n.test.js`), the PR helper against a fake GitHub (as the document rules tests do).
- Plugin: unit tests for the three-way merge and the file writer (key order, indentation, only changed lines in the diff), the batch splitting and answer validation of the draft job with a fake provider; an E2E spec in pte-plugins that edits a key, publishes it and finds it in the application after a reload, and one that runs a draft with the E2E provider.

## Decisions

Decided by Christian on 2026-12-18:

1. **Location:** a removable plugin in mpilhlt/pte-plugins, with the generic parts in the core.
2. **Editor layout:** concept 2, the table with a detail panel. There is no separate review mode; drafts are reviewed in the table.
3. **Publishing on the instance:** explicit, by an admin ("Publish on this instance").
4. **Review status storage:** status files with the English source text per key.
5. **Who may mark keys reviewed:** every translator.

## Implementation

Phase 1 (core, branch of the `i18n` integration PR #1229):

- C1: `npm run generate` writes `sources.json` and the merged status files next to the generated catalogs; `fastapi_app/lib/i18n/sources.py`, `GET /api/v1/i18n/sources` (`translator` or `admin`). Plugins outside this repository declare their upstream directory with `source` in `pte-plugin.json`.
- C2: `fastapi_app/lib/i18n/instance_layer.py`; `GET /api/v1/i18n/catalogs/{locale}` merges the instance catalogs, `GET /api/v1/i18n/locales` lists the locales for `initI18n()`.
- C3: status files with one line per key; `check-i18n.js` checks them and lists outdated keys; `scripts/dev/i18n-mark-reviewed.js` wrote the German status files as reviewed.
- C4: `fastapi_app/lib/i18n/validation.py`.
- C6 without the PR helper: plugin API 1.26.
- C7: role `translator`, `require_translator_or_admin`, `ensure_roles()`.

Phases 2 and 3 (plugin): mpilhlt/pte-plugins#140.

Phase 4, core:

- C5: `fastapi_app/lib/core/github_pull_request.py`, moved out of `doc_rules/github_pull_request.py` (which keeps the branch name, the default text and the check that the guide did not change since the preview). Adds `update_existing` (a merge commit of the earlier branch head and the base head, so a later proposal updates the same branch and pull request without a force push), `read_file()`, `default_branch()`, `branch_head()` and `pull_request_state()`. The description of the `github` secret service now names translations too.
- C6: these in `plugin_api`, version 1.27.
