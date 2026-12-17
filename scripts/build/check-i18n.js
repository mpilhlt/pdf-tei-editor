#!/usr/bin/env node

/**
 * Check the translation catalogs against each other and against the keys used in the code (#1227).
 *
 * Catalogs (see docs/code-assistant/i18n.md):
 *   - app/src/locales/<locale>.json                         namespace `common`
 *   - app/src/plugins/<name>/locales/<locale>.json          namespace `<name>`
 *   - fastapi_app/locales/<locale>.json                     namespace `server`
 *   - fastapi_app/plugins/<dir>/locales/<locale>.json       namespace `plugin.<id>` (id from plugin.py)
 *
 * Errors (exit code 1):
 *   - a key used in the code with a literal argument has no English message: `t('ns:key')`,
 *     `hasTranslation('ns:key')`, `data-i18n="ns:key"`, `data-i18n-attr="attr=ns:key"`,
 *     `user_error(status, "code")`, `user_message("code")`
 *   - a key of another locale has no English message
 *   - a message uses other `{{placeholders}}` than its English message
 *   - a catalog cannot be read
 * Warnings (`--verbose` lists them; they never fail):
 *   - English keys that no code uses with a literal key (they may be built at runtime)
 *   - keys of a locale without a message (untranslated, shown in English)
 *
 * Usage: node scripts/build/check-i18n.js [--verbose] [--json]
 */

import { existsSync, readdirSync, readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { projectRoot, srcDir } from './lib/paths.js';
import { listSourceFiles } from './lib/plugin-files.js';
import { buildCatalogs, collectCatalogSources } from './generate-locales.js';
import { flattenCatalog, FALLBACK_LOCALE, serverMessageKey } from '../../app/src/modules/i18n.js';

/** Plural suffixes of i18next keys (`Intl.PluralRules` categories) */
const PLURAL_SUFFIX = /_(zero|one|two|few|many|other)$/;

/** `{{name}}` placeholders */
const PLACEHOLDER = /\{\{\s*(\w+)\s*\}\}/g;

/**
 * @typedef {object} KeyUse
 * @property {string} key
 * @property {string} file - Path relative to the project root
 */

/**
 * @typedef {object} CheckResult
 * @property {string[]} errors
 * @property {string[]} unused - English keys without a literal use
 * @property {Record<string, string[]>} untranslated - Locale -> English keys without a message
 */

/**
 * The key without its plural suffix.
 * @param {string} key
 * @returns {string}
 */
export function baseKey(key) {
  return key.replace(PLURAL_SUFFIX, '');
}

/**
 * The placeholder names of a message, sorted and without duplicates.
 * @param {string} message
 * @returns {string[]}
 */
export function placeholders(message) {
  return [...new Set([...message.matchAll(PLACEHOLDER)].map(m => /** @type {string} */ (m[1])))].sort();
}

/**
 * The keys used with literal arguments in a source text.
 * @param {string} content
 * @param {'js' | 'html' | 'py'} kind
 * @returns {string[]}
 */
export function findKeyUses(content, kind) {
  /** @type {string[]} */
  const keys = [];
  // html: plugin pages have inline scripts
  if (kind === 'js' || kind === 'html') {
    for (const m of content.matchAll(/\b(?:t|hasTranslation)\(\s*(['"`])([^'"`$\n]+)\1/g)) keys.push(/** @type {string} */ (m[2]));
  }
  if (kind === 'js' || kind === 'html') {
    for (const m of content.matchAll(/\sdata-i18n="([^"]+)"/g)) keys.push(/** @type {string} */ (m[1]).trim());
    for (const m of content.matchAll(/\sdata-i18n-attr="([^"]+)"/g)) {
      for (const part of /** @type {string} */ (m[1]).split(';')) {
        const index = part.indexOf('=');
        if (index > 0) keys.push(part.slice(index + 1).trim());
      }
    }
  }
  if (kind === 'py') {
    for (const m of content.matchAll(/\buser_error\(\s*[^,()]+,\s*(['"])([^'"\n]+)\1/g)) keys.push(serverMessageKey(/** @type {string} */ (m[2])));
    for (const m of content.matchAll(/\buser_message\(\s*(['"])([^'"\n]+)\1/g)) keys.push(serverMessageKey(/** @type {string} */ (m[2])));
  }
  return keys.filter(key => key.includes(':'));
}

/**
 * The id of a backend plugin: the first `"id": "..."` in its plugin.py after `def metadata` (before it,
 * e.g. ids of roles), else the first in the file, else the directory name.
 * @param {string} pluginDir
 * @returns {string}
 */
function backendPluginId(pluginDir) {
  const file = path.join(pluginDir, 'plugin.py');
  const content = existsSync(file) ? readFileSync(file, 'utf-8') : '';
  const metadataIndex = content.indexOf('def metadata');
  const pattern = /["']id["']\s*:\s*["']([^"']+)["']/;
  const match = (metadataIndex >= 0 ? pattern.exec(content.slice(metadataIndex)) : null) ?? pattern.exec(content);
  return match ? /** @type {string} */ (match[1]) : path.basename(pluginDir);
}

/**
 * The catalogs of the server and the backend plugins in this repository, per locale.
 * @param {string} root - Project root
 * @returns {Map<string, Record<string, string>>}
 */
export function collectServerCatalogs(root) {
  /** @type {Array<[string, string]>} */
  const dirs = [['server', path.join(root, 'fastapi_app', 'locales')]];
  const pluginsDir = path.join(root, 'fastapi_app', 'plugins');
  if (existsSync(pluginsDir)) {
    for (const entry of readdirSync(pluginsDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('_')) continue;
      const dir = path.join(pluginsDir, entry.name);
      dirs.push([`plugin.${backendPluginId(dir)}`, path.join(dir, 'locales')]);
    }
  }
  /** @type {Map<string, Record<string, string>>} */
  const catalogs = new Map();
  for (const [namespace, dir] of dirs) {
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir).filter(n => n.endsWith('.json')).sort()) {
      const locale = name.slice(0, -'.json'.length);
      const file = path.join(dir, name);
      const flat = flattenCatalog(namespace, JSON.parse(readFileSync(file, 'utf-8')), path.relative(root, file));
      catalogs.set(locale, { ...catalogs.get(locale), ...flat });
    }
  }
  return catalogs;
}

/** Files whose documentation shows example keys: the i18n implementation itself */
const IGNORED_FILES = ['app/src/modules/i18n.js', 'fastapi_app/lib/i18n/'];

/**
 * The source files whose key uses are checked.
 * @param {string} root
 * @returns {Array<{file: string, kind: 'js' | 'html' | 'py'}>}
 */
function listUseFiles(root) {
  const appSrc = path.join(root, 'app', 'src');
  /** @type {Array<{file: string, kind: 'js' | 'html' | 'py'}>} */
  const files = [];
  for (const file of listSourceFiles(appSrc, ['.js'])) files.push({ file, kind: 'js' });
  for (const file of listSourceFiles(appSrc, ['.html'])) files.push({ file, kind: 'html' });
  // the standalone windows (manual, guide) mark their static texts too
  for (const file of listSourceFiles(path.join(root, 'app', 'public'), ['.html'])) files.push({ file, kind: 'html' });
  const fastapiDir = path.join(root, 'fastapi_app');
  for (const file of listSourceFiles(fastapiDir, ['.py'])) files.push({ file, kind: 'py' });
  // backend plugins: frontend extensions, the scripts and pages of their views (static/), TEI enhancements
  for (const file of listSourceFiles(path.join(fastapiDir, 'plugins'), ['.js'])) files.push({ file, kind: 'js' });
  for (const file of listSourceFiles(path.join(fastapiDir, 'plugins'), ['.html'])) files.push({ file, kind: 'html' });
  return files.filter(({ file }) => {
    const rel = path.relative(root, file).split(path.sep).join('/');
    return !rel.includes('/tests/') && !rel.includes('/generated/') && !IGNORED_FILES.some(ignored => rel.startsWith(ignored));
  });
}

/**
 * Check catalogs and key uses.
 * @param {Map<string, Record<string, string>>} catalogs - Locale -> flat catalog
 * @param {KeyUse[]} uses
 * @returns {CheckResult}
 */
export function checkCatalogs(catalogs, uses) {
  /** @type {string[]} */
  const errors = [];
  const english = catalogs.get(FALLBACK_LOCALE) ?? {};
  const englishBases = new Set(Object.keys(english).map(baseKey));

  for (const { key, file } of uses) {
    if (!(key in english) && !englishBases.has(key)) errors.push(`${file}: "${key}" has no English message`);
  }

  /** @type {Record<string, string[]>} */
  const untranslated = {};
  for (const [locale, catalog] of catalogs) {
    if (locale === FALLBACK_LOCALE) continue;
    for (const [key, message] of Object.entries(catalog)) {
      // a plural form a language needs may be missing in English (e.g. `_few`): compare with `_other`
      const reference = english[key] ?? english[`${baseKey(key)}_other`];
      if (reference === undefined) {
        errors.push(`${locale}: "${key}" has no English message`);
        continue;
      }
      const expected = placeholders(reference).filter(name => name !== 'count');
      const actual = placeholders(message).filter(name => name !== 'count');
      if (expected.join() !== actual.join()) {
        errors.push(`${locale}: "${key}" has the placeholders {${actual.join(', ')}}, English {${expected.join(', ')}}`);
      }
    }
    const bases = new Set(Object.keys(catalog).map(baseKey));
    untranslated[locale] = Object.keys(english).filter(key => !(key in catalog) && !bases.has(baseKey(key)));
  }

  const used = new Set(uses.map(u => u.key));
  const unused = Object.keys(english).filter(key => !used.has(key) && !used.has(baseKey(key)));
  return { errors, unused, untranslated };
}

/**
 * Run the check on a project tree.
 * @param {string} [root]
 * @returns {CheckResult}
 */
export function checkProject(root = projectRoot) {
  /** @type {string[]} */
  const readErrors = [];
  /** @type {Map<string, Record<string, string>>} */
  let catalogs = new Map();
  try {
    catalogs = buildCatalogs(collectCatalogSources(root === projectRoot ? srcDir : path.join(root, 'app', 'src')), file => readFileSync(file, 'utf-8'));
    for (const [locale, catalog] of collectServerCatalogs(root)) catalogs.set(locale, { ...catalogs.get(locale), ...catalog });
  } catch (error) {
    readErrors.push(error instanceof Error ? error.message : String(error));
  }
  /** @type {KeyUse[]} */
  const uses = [];
  for (const { file, kind } of listUseFiles(root)) {
    const rel = path.relative(root, file);
    for (const key of findKeyUses(readFileSync(file, 'utf-8'), kind)) uses.push({ key, file: rel });
  }
  const result = checkCatalogs(catalogs, uses);
  result.errors.unshift(...readErrors);
  return result;
}

function main() {
  const verbose = process.argv.includes('--verbose');
  const result = checkProject();
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    for (const error of result.errors) console.error(`ERROR ${error}`);
    const untranslatedCount = Object.values(result.untranslated).reduce((n, keys) => n + keys.length, 0);
    if (verbose) {
      for (const key of result.unused) console.log(`unused (no literal use): ${key}`);
      for (const [locale, keys] of Object.entries(result.untranslated)) for (const key of keys) console.log(`untranslated (${locale}): ${key}`);
    }
    const summary = Object.entries(result.untranslated).map(([locale, keys]) => `${locale}: ${keys.length} untranslated`).join(', ');
    console.log(`${result.errors.length} errors, ${result.unused.length} English keys without a literal use${summary ? `, ${summary}` : ''}${!verbose && (result.unused.length || untranslatedCount) ? ' (--verbose lists them)' : ''}`);
  }
  process.exit(result.errors.length > 0 ? 1 : 0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
