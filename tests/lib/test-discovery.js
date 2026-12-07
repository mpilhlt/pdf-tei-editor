/**
 * Test discovery by file name suffix
 *
 * The suffix of a test file states its type, independent of the directory it is in:
 *
 * | Suffix                  | Kind          | Runner                    |
 * | ----------------------- | ------------- | ------------------------- |
 * | `*.test.js`             | `unit`        | tests/unit-test-runner.js |
 * | `*.api.test.js`         | `api`         | tests/backend-test-runner.js |
 * | `*.integration.test.js` | `integration` | none (manual, own `.env.test`) |
 * | `*.spec.js`             | `e2e`         | tests/e2e-runner.js       |
 * | `test_*.py`             | `py`          | tests/unit-test-runner.py |
 *
 * Tests are searched in all test locations: `tests/`, the frontend plugin folders
 * (`app/src/plugins/<name>/tests/`), the backend plugins (`fastapi_app/plugins/<name>/tests/`)
 * and the directories passed with `--plugin-tests`. A removed plugin folder contributes nothing.
 *
 * Transition: external plugin directories may still use the old names, in which a plain
 * `*.test.js` file is an API test under `tests/api/` and a manual test under
 * `tests/integration/`. Such files are classified accordingly, see {@link legacyKindOf}.
 *
 * Python tests keep their own locations (`tests/unit/`, `fastapi_app/plugins/<name>/tests/`).
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'fs';
import { basename, dirname, join, relative, resolve } from 'path';
import { fileURLToPath } from 'url';

export const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Prefix of backend plugin test copies staged by tests/lib/plugin-tests.js */
const STAGED_PREFIX = 'plugin--';

/**
 * @typedef {'unit'|'api'|'integration'|'e2e'|'py'} TestKind
 */

/** Test locations in the project, relative to the project root */
export const TEST_ROOTS = ['tests', 'app/src/plugins', 'fastapi_app/plugins'];

/** Directories that never contain tests */
const SKIPPED_DIRS = new Set([
  'node_modules', '__pycache__', '.git', '.venv', 'runtime', 'test-results', 'playwright-report', 'fixtures',
]);

/**
 * Normalize a path to forward slashes.
 * @param {string} path
 * @returns {string}
 */
const toPosix = path => path.replace(/\\/g, '/');

/**
 * Old-style kind of a plain `*.test.js` file, from its directory: an API test below
 * `tests/api/`, a manual integration test below `tests/integration/`. Used during the
 * transition to the suffix scheme.
 * @param {string} file
 * @returns {'api'|'integration'|null}
 */
export function legacyKindOf(file) {
  const parts = toPosix(file).split('/').slice(0, -1);
  for (let i = parts.length - 1; i > 0; i--) {
    if (parts[i - 1] !== 'tests') continue;
    if (parts[i] === 'api') return 'api';
    if (parts[i] === 'integration') return 'integration';
  }
  return null;
}

/**
 * The kind of a test file, from its name. Plain `*.test.js` files below `tests/api/` or
 * `tests/integration/` keep their old meaning (transition).
 * @param {string} file
 * @returns {TestKind|null} `null` if the file is not a test file
 */
export function classifyTestFile(file) {
  const name = basename(file);
  if (name.endsWith('.spec.js')) return 'e2e';
  if (name.endsWith('.api.test.js')) return 'api';
  if (name.endsWith('.integration.test.js')) return 'integration';
  if (name.endsWith('.test.js')) return legacyKindOf(file) ?? 'unit';
  if (/^test_.*\.py$/.test(name)) return 'py';
  return null;
}

/**
 * Whether a file name breaks the naming scheme: a plain `*.test.js` file below `tests/api/`
 * or `tests/integration/` (old scheme), or an `*.api.test.js` file outside `tests/api/`.
 * @param {string} file
 * @returns {string|null} The problem, or `null` if the name is fine
 */
export function namingProblemOf(file) {
  const name = basename(file);
  const legacy = legacyKindOf(file);
  if (name.endsWith('.api.test.js')) {
    return legacy === 'api' ? null : 'API tests must be located in a tests/api/ directory';
  }
  if (name.endsWith('.integration.test.js') || name.endsWith('.spec.js')) return null;
  if (name.endsWith('.test.js') && legacy) {
    return `rename to *.${legacy}.test.js`;
  }
  return null;
}

/** File names that look like tests but match no suffix of the scheme */
const NEAR_MISS = /(?:_(?:test|spec)\.(?:c|m)?[jt]s$)|(?:\.(?:test|spec)\.(?:c|m|t)s$)|(?:\.(?:test|spec)\.mjs$)|(?:^test_.*\.(?:c|m)?[jt]s$)/;

/**
 * Find test files whose names break the naming scheme in the given directories: old-style
 * names (see {@link namingProblemOf}) and files that look like tests but match no suffix
 * (`foo_test.js`, `foo.spec.ts`, `test_foo.js`), which no runner would pick up.
 * @param {string[]} dirs - Directories, absolute or relative to the project root
 * @returns {{file: string, problem: string}[]} Paths relative to the project root
 */
export function findNamingProblems(dirs) {
  /** @type {{file: string, problem: string}[]} */
  const problems = [];
  /**
   * @param {string} dir
   */
  const visit = dir => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!entry.name.startsWith('.') && !SKIPPED_DIRS.has(entry.name)) visit(path);
        continue;
      }
      if (!entry.isFile() || entry.name.startsWith(STAGED_PREFIX)) continue;
      const rel = toPosix(relative(projectRoot, path));
      if (classifyTestFile(entry.name)) {
        const problem = namingProblemOf(rel);
        if (problem) problems.push({ file: rel, problem });
      } else if (NEAR_MISS.test(entry.name)) {
        problems.push({ file: rel, problem: 'no runner picks up this name, use *.test.js, *.api.test.js, *.integration.test.js, *.spec.js or test_*.py' });
      }
    }
  };
  for (const dir of dirs) visit(resolve(projectRoot, dir));
  return problems.sort((a, b) => a.file.localeCompare(b.file));
}

/**
 * The directories to search for tests.
 * @param {string[]} [extraDirs=[]] - Additional directories (`--plugin-tests`)
 * @returns {string[]} Absolute paths of existing directories
 */
export function testRoots(extraDirs = []) {
  return [...TEST_ROOTS.map(d => join(projectRoot, d)), ...extraDirs.map(d => resolve(projectRoot, d))]
    .filter(d => existsSync(d) && statSync(d).isDirectory());
}

/**
 * Walk a directory and collect test files.
 * @param {string} dir
 * @param {string[]} found
 */
function walk(dir, found) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (!entry.name.startsWith('.') && !SKIPPED_DIRS.has(entry.name)) walk(join(dir, entry.name), found);
    } else if (entry.isFile() && !entry.name.startsWith(STAGED_PREFIX) && classifyTestFile(entry.name)) {
      found.push(join(dir, entry.name));
    }
  }
}

/**
 * Find all test files, by kind.
 * @param {string[]} [extraDirs=[]] - Additional directories (`--plugin-tests`)
 * @returns {Record<TestKind, string[]>} Sorted paths relative to the project root
 */
export function discoverAllTests(extraDirs = []) {
  /** @type {string[]} */
  const found = [];
  for (const root of testRoots(extraDirs)) walk(root, found);
  /** @type {Record<TestKind, string[]>} */
  const result = { unit: [], api: [], integration: [], e2e: [], py: [] };
  for (const file of new Set(found)) {
    const rel = toPosix(relative(projectRoot, file));
    const kind = classifyTestFile(rel);
    if (kind) result[kind].push(rel);
  }
  for (const list of Object.values(result)) list.sort();
  return result;
}

/**
 * Find the test files of one kind.
 * @param {TestKind} kind
 * @param {string[]} [extraDirs=[]] - Additional directories (`--plugin-tests`)
 * @returns {string[]} Sorted paths relative to the project root
 */
export function discoverTests(kind, extraDirs = []) {
  return discoverAllTests(extraDirs)[kind];
}

/**
 * Parse the `@requiresPlugins` annotations of a test file: comma- or space-separated plugin
 * names in a JSDoc comment (JS) or the module docstring (Python).
 * @param {string} file - Absolute path or path relative to the project root
 * @returns {string[]}
 */
export function parseRequiredPlugins(file) {
  let content;
  try {
    content = readFileSync(resolve(projectRoot, file), 'utf8');
  } catch {
    return [];
  }
  const blocks = file.endsWith('.py')
    ? [content.match(/"""([\s\S]*?)"""/)?.[1] ?? '']
    : [...content.matchAll(/\/\*\*([\s\S]*?)\*\//g)].map(m => m[1]);
  /** @type {string[]} */
  const plugins = [];
  for (const block of blocks) {
    for (const match of block.matchAll(/@requiresPlugins\s+([^\n]+)/g)) {
      plugins.push(...match[1].replace(/\*\/.*$/, '').split(/[\s,]+/).filter(Boolean));
    }
  }
  return [...new Set(plugins)];
}

/**
 * Whether a plugin exists: a frontend plugin (`app/src/plugins/<name>.js` or
 * `app/src/plugins/<name>/plugin.js`), a backend plugin (`fastapi_app/plugins/<name>/`) or a
 * plugin directory of that name with a `plugin.py` in one of the extra directories.
 * @param {string} name
 * @param {string[]} [extraDirs=[]]
 * @returns {boolean}
 */
export function pluginExists(name, extraDirs = []) {
  const candidates = [
    join(projectRoot, 'app/src/plugins', `${name}.js`),
    join(projectRoot, 'app/src/plugins', name, 'plugin.js'),
    join(projectRoot, 'fastapi_app/plugins', name, 'plugin.py'),
  ];
  if (candidates.some(existsSync)) return true;
  return extraDirs.some(dir => findPluginDir(resolve(projectRoot, dir), name, 4));
}

/**
 * @param {string} dir
 * @param {string} name
 * @param {number} depth
 * @returns {boolean}
 */
function findPluginDir(dir, name, depth) {
  if (existsSync(join(dir, name, 'plugin.py'))) return true;
  if (depth === 0) return false;
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return false;
  }
  return entries.some(e => e.isDirectory() && !e.name.startsWith('.') && !SKIPPED_DIRS.has(e.name)
    && findPluginDir(join(dir, e.name), name, depth - 1));
}

/**
 * The plugins listed in a test file's `@requiresPlugins` annotations that do not exist.
 * @param {string} file
 * @param {string[]} [extraDirs=[]]
 * @returns {string[]}
 */
export function missingPlugins(file, extraDirs = []) {
  return parseRequiredPlugins(file).filter(name => !pluginExists(name, extraDirs));
}

/**
 * Split test files into those that can run and those whose required plugins are missing.
 * @param {string[]} files
 * @param {string[]} [extraDirs=[]]
 * @returns {{runnable: string[], skipped: {file: string, missing: string[]}[]}}
 */
export function partitionByRequiredPlugins(files, extraDirs = []) {
  /** @type {string[]} */
  const runnable = [];
  /** @type {{file: string, missing: string[]}[]} */
  const skipped = [];
  for (const file of files) {
    const missing = missingPlugins(file, extraDirs);
    if (missing.length) skipped.push({ file, missing });
    else runnable.push(file);
  }
  return { runnable, skipped };
}

/**
 * Print a line for each skipped test file.
 * @param {{file: string, missing: string[]}[]} skipped
 * @param {(line: string) => void} [log=console.log]
 */
export function reportSkipped(skipped, log = console.log) {
  for (const { file, missing } of skipped) {
    log(`⏭  skipped ${file} (requires plugin${missing.length > 1 ? 's' : ''} ${missing.join(', ')})`);
  }
}
