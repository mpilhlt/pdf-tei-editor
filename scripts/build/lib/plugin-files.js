/**
 * Discovery of frontend plugin files in both layouts (#1113):
 *
 * - flat: `app/src/plugins/<name>.js`
 * - folder: `app/src/plugins/<name>/plugin.js`, with templates, helpers and tests in the same folder
 *
 * The folder name is the plugin name. A folder without `plugin.js` (e.g. one that only holds the
 * tests of a flat plugin) is not a plugin. The tests of a plugin (`plugins/<name>/tests/**`) are
 * not sources: every source scan of the build skips them.
 */

import { existsSync, readdirSync, readFileSync } from 'fs';
import path from 'path';

/** Matches a path (posix, any prefix) inside the tests folder of a plugin. */
const PLUGIN_TEST_PATH = /(^|\/)plugins\/[^/]+\/tests(\/|$)/;

/** Directories that no source scan enters. */
const SKIPPED_DIRS = new Set(['node_modules', 'generated']);

/**
 * @typedef {object} PluginEntry
 * @property {string} name - Plugin name: the file name without `.js`, or the folder name
 * @property {string} file - Absolute path of the plugin file
 * @property {string} relPath - Path relative to the plugins directory, posix: `<name>.js` or `<name>/plugin.js`
 * @property {'flat'|'folder'} layout
 */

/**
 * @param {string} p
 * @returns {string}
 */
const toPosix = p => p.replace(/\\/g, '/');

/**
 * Whether a path lies inside the tests folder of a plugin (`plugins/<name>/tests/`).
 * @param {string} file - Absolute or relative path
 * @returns {boolean}
 */
export function isPluginTestPath(file) {
  return PLUGIN_TEST_PATH.test(toPosix(file));
}

/**
 * The plugin files of a plugins directory, in both layouts, sorted by name.
 * @param {string} pluginsDir - Absolute path of `app/src/plugins`
 * @returns {PluginEntry[]}
 * @throws {Error} If a plugin exists in both layouts
 */
export function listPluginEntries(pluginsDir) {
  /** @type {Map<string, PluginEntry>} */
  const entries = new Map();
  if (!existsSync(pluginsDir)) return [];
  for (const entry of readdirSync(pluginsDir, { withFileTypes: true })) {
    /** @type {PluginEntry|null} */
    let found = null;
    if (entry.isFile() && entry.name.endsWith('.js')) {
      const name = path.basename(entry.name, '.js');
      found = { name, file: path.join(pluginsDir, entry.name), relPath: entry.name, layout: 'flat' };
    } else if (entry.isDirectory() && !entry.name.startsWith('.')) {
      const file = path.join(pluginsDir, entry.name, 'plugin.js');
      if (existsSync(file)) found = { name: entry.name, file, relPath: `${entry.name}/plugin.js`, layout: 'folder' };
    }
    if (!found) continue;
    const other = entries.get(found.name);
    if (other) throw new Error(`Plugin '${found.name}' exists in both layouts: plugins/${other.relPath} and plugins/${found.relPath}`);
    entries.set(found.name, found);
  }
  return [...entries.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The name of the plugin that a file in the plugins directory belongs to: `<name>` for
 * `<name>.js` and for every file below `<name>/`.
 * @param {string} relPath - Path relative to the plugins directory
 * @returns {string|null} The plugin name, or null for a file that is not in the plugins directory
 */
export function pluginNameOfPath(relPath) {
  const p = toPosix(relPath);
  if (p.startsWith('../') || p.startsWith('/')) return null;
  const slash = p.indexOf('/');
  if (slash === -1) return p.endsWith('.js') ? p.slice(0, -3) : null;
  return p.slice(0, slash);
}

/**
 * The source files below a directory with one of the given extensions. Skips hidden
 * directories, `node_modules`, `generated` and the tests of plugins.
 * @param {string} dir - Absolute path
 * @param {string[]} [extensions]
 * @returns {string[]} Absolute paths, sorted
 */
export function listSourceFiles(dir, extensions = ['.js']) {
  /** @type {string[]} */
  const files = [];
  if (!existsSync(dir)) return files;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name.startsWith('.') || SKIPPED_DIRS.has(entry.name) || isPluginTestPath(full)) continue;
      files.push(...listSourceFiles(full, extensions));
    } else if (entry.isFile() && extensions.some(ext => entry.name.endsWith(ext))) {
      files.push(full);
    }
  }
  return files.sort();
}

/**
 * @typedef {object} RegisteredModule
 * @property {string} name - Module name: the file name without `.js`
 * @property {string} file - Absolute path
 */

/**
 * The modules that carry `@registerModule`: `app/src/modules/*.js`, `app/src/*.js` and the
 * files inside plugin folders (`app/src/plugins/<name>/**`, except `plugin.js` and the tests).
 * @param {string} srcDir - Absolute path of `app/src`
 * @returns {RegisteredModule[]} Sorted by name
 * @throws {Error} If two modules have the same name
 */
export function listRegisteredModules(srcDir) {
  const pluginsDir = path.join(srcDir, 'plugins');
  const topLevel = (/** @type {string} */ dir) => existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true }).filter(e => e.isFile() && e.name.endsWith('.js')).map(e => path.join(dir, e.name))
    : [];
  const pluginFolderFiles = listSourceFiles(pluginsDir)
    .filter(f => toPosix(path.relative(pluginsDir, f)).includes('/') && path.basename(f) !== 'plugin.js');
  /** @type {Map<string, RegisteredModule>} */
  const modules = new Map();
  for (const file of [...topLevel(path.join(srcDir, 'modules')), ...topLevel(srcDir), ...pluginFolderFiles]) {
    if (!readFileSync(file, 'utf-8').includes('@registerModule')) continue;
    const name = path.basename(file, '.js');
    const other = modules.get(name);
    if (other) throw new Error(`Two registered modules are named '${name}': ${other.file} and ${file}`);
    modules.set(name, { name, file });
  }
  return [...modules.values()].sort((a, b) => a.name.localeCompare(b.name));
}
