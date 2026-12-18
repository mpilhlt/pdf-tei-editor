/**
 * Review status files of translation catalogs (#1261).
 *
 * Next to a catalog `<dir>/<locale>.json`, the file `<dir>/status/<locale>.json` records the state of
 * each translated key and the English message it was translated from:
 *
 * ```json
 * { "keys": { "confirm.empty": { "state": "reviewed", "source": "Delete all files permanently?" } } }
 * ```
 *
 * Keys are the dotted paths of the catalog, without namespace. A key of the catalog without an entry
 * counts as `draft`; a key whose `source` differs from the current English message is outdated. English
 * catalogs have no status file. See docs/code-assistant/i18n.md#review-status.
 */

import { existsSync, readdirSync, readFileSync } from 'fs';
import path from 'path';

/** Name of the directory of the status files inside a `locales` directory */
export const STATUS_DIR = 'status';

/** The states a status entry can record */
export const KEY_STATES = /** @type {const} */ (['draft', 'reviewed']);

/**
 * @typedef {object} StatusEntry
 * @property {'draft' | 'reviewed'} state
 * @property {string} source - The English message the translation was made from
 */

/**
 * The status entries of one status file, as flat `<namespace>:<path>` keys.
 * @param {string} namespace
 * @param {unknown} content - The parsed JSON content
 * @param {string} name - File name for error messages
 * @returns {Record<string, StatusEntry>}
 * @throws {Error} if the content does not have the status file format
 */
export function flattenStatus(namespace, content, name) {
  if (!content || typeof content !== 'object' || Array.isArray(content)) throw new Error(`${name}: must contain a JSON object`);
  const keys = /** @type {{keys?: unknown}} */ (content).keys;
  if (!keys || typeof keys !== 'object' || Array.isArray(keys)) throw new Error(`${name}: "keys" must be an object`);
  /** @type {Record<string, StatusEntry>} */
  const flat = {};
  for (const [key, entry] of Object.entries(keys)) {
    const { state, source } = /** @type {{state?: unknown, source?: unknown}} */ (entry ?? {});
    if (typeof state !== 'string' || !(/** @type {readonly string[]} */ (KEY_STATES)).includes(state)) {
      throw new Error(`${name}: "${key}" has the state ${JSON.stringify(state)}, expected one of ${KEY_STATES.join(', ')}`);
    }
    if (typeof source !== 'string') throw new Error(`${name}: "${key}" needs the English "source" message`);
    flat[`${namespace}:${key}`] = { state: /** @type {'draft' | 'reviewed'} */ (state), source };
  }
  return flat;
}

/**
 * Read the status files of `locales` directories into flat status maps per locale.
 * @param {Array<[string, string]>} dirs - `[namespace, locales directory]` pairs; missing directories are skipped
 * @param {string} root - Directory the file names in error messages are relative to
 * @returns {Map<string, Record<string, StatusEntry>>}
 * @throws {Error} for unreadable files or files that do not have the status file format
 */
export function readStatusDirs(dirs, root) {
  /** @type {Map<string, Record<string, StatusEntry>>} */
  const result = new Map();
  for (const [namespace, dir] of dirs) {
    const statusDir = path.join(dir, STATUS_DIR);
    if (!existsSync(statusDir)) continue;
    for (const fileName of readdirSync(statusDir).filter(n => n.endsWith('.json')).sort()) {
      const locale = fileName.slice(0, -'.json'.length);
      const file = path.join(statusDir, fileName);
      const name = path.relative(root, file);
      let content;
      try {
        content = JSON.parse(readFileSync(file, 'utf-8'));
      } catch (error) {
        throw new Error(`${name}: ${error instanceof Error ? error.message : error}`);
      }
      result.set(locale, { ...result.get(locale), ...flattenStatus(namespace, content, name) });
    }
  }
  return result;
}

/**
 * Check status maps against the catalogs.
 * @param {Map<string, Record<string, StatusEntry>>} status - Locale -> flat status entries
 * @param {Map<string, Record<string, string>>} catalogs - Locale -> flat catalog, with English
 * @param {string} fallbackLocale - The source locale, which has no status files
 * @returns {{errors: string[], outdated: Record<string, string[]>}} Errors (an entry for a key the
 *   catalog does not have, a status file for the source locale) and, per locale, the keys whose
 *   English message changed since they were translated
 */
export function checkStatus(status, catalogs, fallbackLocale) {
  /** @type {string[]} */
  const errors = [];
  /** @type {Record<string, string[]>} */
  const outdated = {};
  const english = catalogs.get(fallbackLocale) ?? {};
  for (const [locale, entries] of status) {
    if (locale === fallbackLocale) {
      errors.push(`${locale}: the source locale has no status files`);
      continue;
    }
    const catalog = catalogs.get(locale) ?? {};
    outdated[locale] = [];
    for (const [key, entry] of Object.entries(entries)) {
      if (!(key in catalog)) {
        errors.push(`${locale}: the status of "${key}" names a key without a message`);
        continue;
      }
      const reference = english[key] ?? english[key.replace(/_(zero|one|two|few|many|other)$/, '_other')];
      if (reference !== undefined && reference !== entry.source) outdated[locale].push(key);
    }
  }
  return { errors, outdated };
}

/**
 * The text of a status file: one line per key, in the given order, so that a change of one key
 * changes one line of the diff.
 * @param {Record<string, {state: string, source: string}>} keys - Entries by dotted path
 * @returns {string}
 */
export function serializeStatus(keys) {
  const lines = Object.entries(keys).map(([key, { state, source }]) => ` ${JSON.stringify(key)}: ${JSON.stringify({ state, source })}`);
  return lines.length ? `{"keys": {\n${lines.join(',\n')}\n}}\n` : '{"keys": {}}\n';
}
