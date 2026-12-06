# Application configuration

The configuration editor is only accessible to administrator roles and is opened with the menu item "Configuration Editor" of the Admin menu.

![The configuration editor dialog with a search field and a table of configuration keys, their descriptions, values and edit buttons](../images/config-editor.png)

*The configuration editor.*

## Overview

The configuration editor displays all application settings in a table with four columns:

| Column | Description |
| --- | --- |
| **Key** | The internal configuration key name (monospace font) |
| **Description** | A short explanation of what the setting controls |
| **Value** | The current value, shown read-only until edited |
| **Actions** | Buttons to edit, save, reset, clear or delete the value |

## Searching

Use the search box at the top of the dialog to filter entries by key name or description. The list updates as you type.

## Editing a value

There are two ways to start editing a value:

- Click the **pencil icon** in the Actions column of the row you want to change.
- **Double-click** the value cell directly.

Once in edit mode, the value becomes interactive. Depending on the type of the setting, the editor may be:

- A **text input** for free-form strings or numbers
- A **dropdown** for settings with a fixed list of allowed values
- A **text area** for JSON objects or arrays

## Saving and resetting

While a value is being edited or has been changed, the row is highlighted and the action buttons change:

- **Check-circle icon** — saves the modified value to the server immediately.
- **Counterclockwise arrow icon** — discards your change and restores the original value.

Each value is saved individually. There is no global "save all" button.

A success or error notification appears after each save attempt.

## Clearing hidden values

Values such as shared API keys are hidden: the input shows "(set but hidden)" or "(not set)" instead of the value. To remove a hidden value, click the **eraser icon** and confirm. The value is saved as empty and shown as "(not set)". If the value was originally taken from an environment variable, that variable applies again on the next server start.

## Deleting plugin settings

Settings whose key starts with `plugin.` have a red **trash icon**. Deleting a setting removes it together with its type, allowed values and description. The plugin creates it again with its default value (or the environment variable) on the next server start; until then, the setting has no value, which can make the plugin, or the application, misbehave. A warning has to be confirmed before the setting is deleted. Core settings cannot be deleted.

## Notes

- Changes take effect immediately after saving
- If a setting expects a JSON value and you enter invalid JSON, an error notification is shown and the value is not saved.
- The configuration editor is not visible to non-administrator users.

## Configuration reference

The following settings can be changed via the Configuration Editor (admin role required).

### `document.id.mode`

Controls how the **document ID** (`doc_id`) is derived when a new PDF is uploaded. The document ID connects the PDF to its extracted TEI annotations and is used as the base name of exported files.

| Value | Behaviour |
| --- | --- |
| `doi` (default) | Uses the filename as the ID. If the filename is not already a valid DOI, the first two pages of the PDF are scanned and the extracted DOI is used instead. |
| `filename` | Always uses the filename as the ID (no DOI extraction). |
| `collection` | Generates `{collection_id}-{NNNN}` (e.g. `my-corpus-0003`). Requires the upload request to include a `collection_id` form field; without one, falls back to `doi` mode. The counter is per collection and zero-padded to four digits. |
| `uuid` | Generates a random UUID v4 as the ID. |

**Example** — set in `data/db/config.json` or via the Configuration Editor:

```json
"document.id.mode": "collection"
```

**Frontend note:** To use `collection` mode, the upload call must pass the target `collection_id` as a form field alongside the file. Without it, the mode silently falls back to `doi`.

### `llm.usage.retention-days`

Number of days for which the records of [inference usage](inference-usage.md) (requests, tokens and rate limits of language models) are kept. Older records are deleted at startup and once a day while the server runs. `0` keeps all records. Default: `730`. The environment variable `LLM_USAGE_RETENTION_DAYS` sets the initial value.

### `variant-filter.include` and `variant-filter.exclude`

Limit the variants listed in the **Model Variant** selectbox of the toolbar and in the **Variant** selectbox of the file selection drawer. Both settings take a comma-separated list of regular expressions, matched against the variant id (for example `grobid.training.segmentation`), not its label: `^grobid\., segmentation`. Enclose a pattern that contains a comma in double quotes, e.g. `"seg.{1,3}"`. A pattern matches if it occurs anywhere in the id; use `^` and `$` to match the whole id. Values with unbalanced quotes, empty items or invalid regular expressions are rejected.

| Setting | Effect |
| --- | --- |
| `variant-filter.include` | If not empty, only variants matching at least one pattern are listed. |
| `variant-filter.exclude` | Variants matching at least one pattern are not listed, even if they match an include pattern. |

Both are empty by default, so all variants are listed. The settings only change which variants can be chosen in the selectboxes; documents of hidden variants are still shown when **All** is selected. Invalid patterns are ignored and reported in the browser console. Changes take effect after the page is reloaded. As [project config overrides](rbac-manager.md#config-overrides), the settings apply while a document of one of the project's collections is selected.

**Example** — list only the GROBID training variants, but not the one for references:

```json
"variant-filter.include": "\"^grobid\\.training\\.\"",
"variant-filter.exclude": "\"references\""
```

In the Configuration Editor, enter the value without the JSON escaping: `"^grobid\.training\."`.
