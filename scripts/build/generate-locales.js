#!/usr/bin/env node

/**
 * The `locales` build step (#1227): merges the translation catalogs of the core and of the frontend
 * plugins into one catalog per locale (see app/src/modules/i18n.js).
 *
 * Sources, one namespace per file:
 *   - app/src/locales/<locale>.json                 namespace `common`
 *   - app/src/plugins/<name>/locales/<locale>.json  namespace `<name>`
 *
 * Writes:
 *   - app/src/generated/locales/<locale>.json: `{ "<namespace>:<a.b.c>": message }`
 *   - app/src/generated/locales/index.json: `{ "locales": [...] }`, English first
 *   - app/src/generated/locales/sources.json: `{ "namespaces": { "<namespace>": "<locales directory>" } }`,
 *     the directory relative to the project root, so that the server knows the files of the frontend
 *     catalogs after app/src is gone (production image)
 *   - app/src/generated/locales/status/<locale>.json: the review status entries of the locale's catalogs
 *     (`locales/status/<locale>.json`, see lib/catalog-status.js) with flat `<namespace>:<path>` keys
 *   - the same files in app/dist/locales/ (with `--dist`)
 *   - app/src/generated/component-translations.js: imports the translations of the Shoelace components' own
 *     strings ("Clear entry", "Close") for the locales that have a catalog and that Shoelace translates. It
 *     is imported by app.js, so the importmap step, which runs after this step, maps them in development mode.
 *
 * With the environment variable `I18N_PSEUDO=1`, the step adds the pseudo-locale `en-XA`: every English
 * message with accented letters in brackets (`[Šåṿé]`), to find strings that are not translated yet
 * (they stay plain English) and layouts that break with longer text. Not for production builds.
 *
 * A removed plugin takes its catalogs with it. Invalid JSON, a non-string message or a file name
 * that is not a locale code fails the step.
 *
 * Usage: node scripts/build/generate-locales.js [--dist]
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { distDir, generatedDir, projectRoot, srcDir } from './lib/paths.js';
import { listPluginEntries } from './lib/plugin-files.js';
import { flattenCatalog, FALLBACK_LOCALE } from '../../app/src/modules/i18n.js';
import { readStatusDirs, STATUS_DIR } from './lib/catalog-status.js';

/**
 * @import { StatusEntry } from './lib/catalog-status.js'
 */

/** Namespace of the catalogs in app/src/locales/ */
export const CORE_NAMESPACE = 'common';

/** Directory of the translations of the Shoelace components, relative to the project root */
export const SHOELACE_TRANSLATIONS = 'node_modules/@shoelace-style/shoelace/dist/translations';

/** The pseudo-locale, written with `I18N_PSEUDO=1` */
export const PSEUDO_LOCALE = 'en-XA';

/** @type {Record<string, string>} */
const PSEUDO_LETTERS = Object.fromEntries([...'abcdeghiklnorstuyzABCDEGHIKLNORSTUYZ'].map((c, i) => [c, [...'åƀçđéĝĥîķļñöŕšţûýžÅßÇĐÉĜĤÎĶĻÑÖŔŠŢÛÝŽ'][i]]));

/**
 * A message in the pseudo-locale: letters accented, in brackets, a third longer; placeholders kept.
 * @param {string} message
 * @returns {string}
 */
export function pseudoLocalize(message) {
  const parts = message.split(/(\{\{\s*\w+\s*\}\})/);
  const text = parts.map((part, i) => (i % 2 === 1 ? part : [...part].map(c => PSEUDO_LETTERS[c] ?? c).join(''))).join('');
  const padding = '·'.repeat(Math.ceil(message.replace(/\{\{\s*\w+\s*\}\}/g, '').length / 3));
  return `[${text}${padding}]`;
}

/** A BCP 47 locale code as used for file names: `de`, `pt-BR`, `zh-Hans` */
const LOCALE_FILE = /^([a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*)\.json$/;

/**
 * @typedef {object} CatalogSource
 * @property {string} namespace
 * @property {string} locale
 * @property {string} file - Absolute path
 */

/**
 * The catalog files of a locales directory.
 * @param {string} dir - Absolute path of a `locales` directory
 * @param {string} namespace
 * @returns {CatalogSource[]}
 * @throws {Error} for a JSON file whose name is not a locale code
 */
function listCatalogFiles(dir, namespace) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter(name => name.endsWith('.json'))
    .sort()
    .map(name => {
      const match = LOCALE_FILE.exec(name);
      if (!match) throw new Error(`${path.relative(projectRoot, path.join(dir, name))}: the file name is not a locale code`);
      return { namespace, locale: /** @type {string} */ (match[1]), file: path.join(dir, name) };
    });
}

/**
 * All catalog files of the core and the plugins in an app/src tree.
 * @param {string} appSrcDir - Absolute path of app/src
 * @returns {CatalogSource[]}
 */
export function collectCatalogSources(appSrcDir) {
  const sources = listCatalogFiles(path.join(appSrcDir, 'locales'), CORE_NAMESPACE);
  for (const plugin of listPluginEntries(path.join(appSrcDir, 'plugins'))) {
    if (plugin.layout !== 'folder') continue;
    if (plugin.name === CORE_NAMESPACE) throw new Error(`The plugin name '${CORE_NAMESPACE}' is reserved for the core catalog`);
    sources.push(...listCatalogFiles(path.join(appSrcDir, 'plugins', plugin.name, 'locales'), plugin.name));
  }
  return sources;
}

/**
 * Merge catalog files into one flat catalog per locale.
 * @param {CatalogSource[]} sources
 * @param {(file: string) => string} readFile
 * @returns {Map<string, Record<string, string>>} Locale -> flat catalog, English first, then by code
 */
export function buildCatalogs(sources, readFile) {
  /** @type {Map<string, Record<string, string>>} */
  const catalogs = new Map();
  for (const { namespace, locale, file } of sources) {
    const name = path.relative(projectRoot, file);
    let nested;
    try {
      nested = JSON.parse(readFile(file));
    } catch (error) {
      throw new Error(`${name}: ${error instanceof Error ? error.message : error}`);
    }
    if (!nested || typeof nested !== 'object' || Array.isArray(nested)) throw new Error(`${name}: must contain a JSON object`);
    catalogs.set(locale, { ...catalogs.get(locale), ...flattenCatalog(namespace, nested, name) });
  }
  const locales = [...catalogs.keys()].sort((a, b) => (a === FALLBACK_LOCALE ? -1 : b === FALLBACK_LOCALE ? 1 : a.localeCompare(b)));
  return new Map(locales.map(locale => [locale, /** @type {Record<string, string>} */ (catalogs.get(locale))]));
}

/**
 * Write the catalogs and the index into a directory, replacing what was there.
 * @param {string} dir
 * @param {Map<string, Record<string, string>>} catalogs
 */
function writeCatalogs(dir, catalogs) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const [locale, catalog] of catalogs) {
    writeFileSync(path.join(dir, `${locale}.json`), JSON.stringify(catalog, null, 1) + '\n');
  }
  writeFileSync(path.join(dir, 'index.json'), JSON.stringify({ locales: [...catalogs.keys()] }, null, 1) + '\n');
}

/**
 * The `[namespace, locales directory]` pairs of catalog sources, in order.
 * @param {CatalogSource[]} sources
 * @returns {Array<[string, string]>}
 */
export function localeDirs(sources) {
  /** @type {Map<string, string>} */
  const dirs = new Map();
  for (const { namespace, file } of sources) dirs.set(namespace, path.dirname(file));
  return [...dirs];
}

/**
 * Write the source directories and the merged status entries next to the catalogs.
 * @param {string} dir - Output directory, already written by writeCatalogs()
 * @param {Array<[string, string]>} dirs - `[namespace, locales directory]` pairs
 * @param {Map<string, Record<string, StatusEntry>>} status
 */
function writeSourcesAndStatus(dir, dirs, status) {
  const namespaces = Object.fromEntries(dirs.map(([namespace, localesDir]) => [namespace, path.relative(projectRoot, localesDir).split(path.sep).join('/')]));
  writeFileSync(path.join(dir, 'sources.json'), JSON.stringify({ namespaces }, null, 1) + '\n');
  if (!status.size) return;
  mkdirSync(path.join(dir, STATUS_DIR), { recursive: true });
  for (const [locale, entries] of status) {
    writeFileSync(path.join(dir, STATUS_DIR, `${locale}.json`), JSON.stringify(entries, null, 1) + '\n');
  }
}

/**
 * The module that registers the Shoelace translations of the given locales. Shoelace names its
 * files in lower case (`de.js`, `pt-br.js`) and needs none for English.
 * @param {Iterable<string>} locales
 * @param {(file: string) => boolean} exists - Whether a file relative to the project root exists
 * @returns {string}
 */
export function renderComponentTranslations(locales, exists) {
  const imports = [...locales]
    .filter(locale => locale !== FALLBACK_LOCALE)
    .map(locale => `@shoelace-style/shoelace/dist/translations/${locale.toLowerCase()}.js`)
    .filter(specifier => exists(specifier.replace('@shoelace-style/shoelace/dist/translations', SHOELACE_TRANSLATIONS)))
    .map(specifier => `import '${specifier}';`);
  return [
    '// Built by scripts/build/generate-locales.js — do not edit.',
    '// Translations of the Shoelace components\' own strings, selected by <html lang>.',
    ...imports,
    'export {};',
    ''
  ].join('\n');
}

function main() {
  const sources = collectCatalogSources(srcDir);
  const catalogs = buildCatalogs(sources, file => readFileSync(file, 'utf-8'));
  const dirs = localeDirs(sources);
  const status = readStatusDirs(dirs, projectRoot);
  if (process.env.I18N_PSEUDO === '1') {
    const english = catalogs.get(FALLBACK_LOCALE) ?? {};
    catalogs.set(PSEUDO_LOCALE, Object.fromEntries(Object.entries(english).map(([key, message]) => [key, pseudoLocalize(message)])));
  }
  const targets = [path.join(generatedDir, 'locales')];
  if (process.argv.includes('--dist')) targets.push(path.join(distDir, 'locales'));
  for (const dir of targets) {
    writeCatalogs(dir, catalogs);
    writeSourcesAndStatus(dir, dirs, status);
    console.log(`Generated ${path.relative(projectRoot, dir)}/ (${[...catalogs.keys()].join(', ') || 'no catalogs'})`);
  }
  const componentTranslations = path.join(generatedDir, 'component-translations.js');
  writeFileSync(componentTranslations, renderComponentTranslations(catalogs.keys(), rel => existsSync(path.join(projectRoot, rel))));
  console.log(`Generated ${path.relative(projectRoot, componentTranslations)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
