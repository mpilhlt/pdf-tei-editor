#!/usr/bin/env node

/**
 * Write the review status files (`locales/status/<locale>.json`, #1261) of a locale's catalogs, for
 * translations that were reviewed outside the translation plugin.
 *
 * For every `locales` directory under the root that has an `en.json` and a `<locale>.json`, every
 * translated key gets an entry with the given state and its current English message as `source`.
 * Entries that already exist are kept, unless `--force` is given. Entries for keys that the catalog no
 * longer has are removed.
 *
 * Usage: node scripts/dev/i18n-mark-reviewed.js --locale <locale> [--state reviewed|draft] [--force] [--root <dir>]
 *   --root defaults to the project root; use the checkout of the pte-plugins repository for its plugins.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { flattenCatalog, FALLBACK_LOCALE } from '../../app/src/modules/i18n.js';
import { KEY_STATES, serializeStatus, STATUS_DIR } from '../build/lib/catalog-status.js';

/** Directories never searched */
const SKIPPED_DIRS = new Set(['node_modules', '.git', '.venv', 'venv', 'dist', 'build', 'generated', '__pycache__', 'tests']);

/**
 * @typedef {object} StatusFileEntry
 * @property {string} state
 * @property {string} source
 */

/**
 * The `locales` directories under a directory that have an English catalog.
 * @param {string} dir
 * @returns {string[]}
 */
export function findLocaleDirs(dir) {
  /** @type {string[]} */
  const found = [];
  /** @param {string} current */
  const visit = current => {
    for (const entry of readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isDirectory() || SKIPPED_DIRS.has(entry.name) || entry.name.startsWith('.')) continue;
      const child = path.join(current, entry.name);
      if (entry.name === 'locales' && existsSync(path.join(child, `${FALLBACK_LOCALE}.json`))) found.push(child);
      else visit(child);
    }
  };
  visit(dir);
  return found;
}

/**
 * The flat catalog of a file, keyed by dotted path without namespace.
 * @param {string} file
 * @returns {Record<string, string>}
 */
function readFlat(file) {
  const flat = flattenCatalog('x', JSON.parse(readFileSync(file, 'utf-8')), file);
  return Object.fromEntries(Object.entries(flat).map(([key, message]) => [key.slice(2), message]));
}

/**
 * The status file content for one catalog.
 * @param {Record<string, string>} english - Flat English catalog
 * @param {Record<string, string>} translated - Flat catalog of the locale
 * @param {Record<string, StatusFileEntry>} existing - Entries of the current status file
 * @param {string} state - State of new entries
 * @param {boolean} force - Replace existing entries
 * @returns {{keys: Record<string, StatusFileEntry>}}
 */
export function buildStatus(english, translated, existing, state, force) {
  /** @type {Record<string, StatusFileEntry>} */
  const keys = {};
  for (const key of Object.keys(translated)) {
    const old = existing[key];
    if (old && !force) {
      keys[key] = old;
      continue;
    }
    const source = english[key] ?? english[key.replace(/_(zero|one|two|few|many|other)$/, '_other')];
    if (source !== undefined) keys[key] = { state, source };
  }
  return { keys };
}

function main() {
  const arg = (/** @type {string} */ name) => {
    const i = process.argv.indexOf(name);
    return i >= 0 ? process.argv[i + 1] : undefined;
  };
  const locale = arg('--locale');
  const state = arg('--state') ?? 'reviewed';
  const root = path.resolve(arg('--root') ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..'));
  if (!locale || locale === FALLBACK_LOCALE) {
    console.error('--locale <locale> is required and must not be the source locale');
    process.exit(2);
  }
  if (!(/** @type {readonly string[]} */ (KEY_STATES)).includes(state)) {
    console.error(`--state must be one of ${KEY_STATES.join(', ')}`);
    process.exit(2);
  }
  let written = 0;
  for (const dir of findLocaleDirs(root)) {
    const file = path.join(dir, `${locale}.json`);
    if (!existsSync(file)) continue;
    const statusFile = path.join(dir, STATUS_DIR, `${locale}.json`);
    const existing = existsSync(statusFile) ? JSON.parse(readFileSync(statusFile, 'utf-8')).keys ?? {} : {};
    const status = buildStatus(readFlat(path.join(dir, `${FALLBACK_LOCALE}.json`)), readFlat(file), existing, state, process.argv.includes('--force'));
    mkdirSync(path.dirname(statusFile), { recursive: true });
    writeFileSync(statusFile, serializeStatus(status.keys));
    written++;
    console.log(`${path.relative(root, statusFile)}: ${Object.keys(status.keys).length} keys`);
  }
  console.log(`${written} status files written`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
