/**
 * JavaScript import graph for test selection
 *
 * Parses the ES module imports of all JavaScript files below a set of root directories with
 * es-module-lexer and resolves them to project files:
 *
 * - relative specifiers (`./x.js`, `../x`), also without extension or pointing to a directory
 *   with an `index.js`
 * - Node subpath imports (`#test-helpers/x.js`), through the `imports` field of package.json
 *
 * Bare specifiers (npm packages) and dynamic imports with a computed specifier are ignored.
 * Type-only JSDoc `@import` tags are not runtime dependencies and are ignored as well.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'fs';
import { dirname, join, relative, resolve } from 'path';
import { init, parse } from 'es-module-lexer';
import { projectRoot } from './test-discovery.js';

/** Directories never searched for source files */
const SKIPPED_DIRS = new Set([
  'node_modules', '__pycache__', '.git', '.venv', 'runtime', 'test-results', 'playwright-report',
]);

/**
 * @typedef {Object} ImportGraph
 * @property {Map<string, Set<string>>} imports - File -> files it imports (paths relative to the project root)
 * @property {Map<string, Set<string>>} importers - File -> files that import it
 */

/**
 * Normalize a path to forward slashes.
 * @param {string} path
 * @returns {string}
 */
const toPosix = path => path.replace(/\\/g, '/');

/**
 * Read the string entries of the `imports` field of package.json. Conditional entries are ignored.
 * @param {string} root - Project root
 * @returns {{key: string, target: string}[]}
 */
function readSubpathImports(root) {
  try {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    return Object.entries(pkg.imports ?? {})
      .filter(([, target]) => typeof target === 'string')
      .map(([key, target]) => ({ key, target: /** @type {string} */ (target) }));
  } catch {
    return [];
  }
}

/**
 * Map a `#` specifier through the package.json `imports` field.
 * @param {string} specifier
 * @param {{key: string, target: string}[]} subpathImports
 * @returns {string|null} Path relative to the project root, or null if no entry matches
 */
export function mapSubpathImport(specifier, subpathImports) {
  for (const { key, target } of subpathImports) {
    const star = key.indexOf('*');
    if (star === -1) {
      if (specifier === key) return target.replace(/^\.\//, '');
      continue;
    }
    const prefix = key.slice(0, star);
    const suffix = key.slice(star + 1);
    if (specifier.startsWith(prefix) && specifier.endsWith(suffix) && specifier.length >= prefix.length + suffix.length) {
      const match = specifier.slice(prefix.length, specifier.length - suffix.length);
      return target.replaceAll('*', match).replace(/^\.\//, '');
    }
  }
  return null;
}

/**
 * Resolve an absolute path to an existing file: as is, with `.js` appended, or a directory's `index.js`.
 * @param {string} path
 * @returns {string|null}
 */
function resolveFile(path) {
  for (const candidate of [path, `${path}.js`, join(path, 'index.js')]) {
    try {
      if (statSync(candidate).isFile()) return candidate;
    } catch {
      // try the next candidate
    }
  }
  return null;
}

/**
 * Resolve an import specifier of a file to a project file.
 * @param {string} specifier
 * @param {string} fromFile - Absolute path of the importing file
 * @param {string} root - Project root
 * @param {{key: string, target: string}[]} subpathImports
 * @returns {string|null} Absolute path, or null for bare or unresolvable specifiers
 */
export function resolveSpecifier(specifier, fromFile, root, subpathImports) {
  let target;
  if (specifier.startsWith('./') || specifier.startsWith('../')) {
    target = resolve(dirname(fromFile), specifier);
  } else if (specifier.startsWith('#')) {
    const mapped = mapSubpathImport(specifier, subpathImports);
    if (!mapped) return null;
    target = resolve(root, mapped);
  } else {
    return null;
  }
  const file = resolveFile(target.split('?')[0]);
  if (!file || toPosix(file).includes('/node_modules/')) return null;
  return file;
}

/**
 * The import specifiers of a module's source. Falls back to a regular expression when
 * es-module-lexer cannot parse the source.
 * @param {string} source
 * @returns {string[]}
 */
export function importSpecifiers(source) {
  try {
    const [imports] = parse(source);
    // es-module-lexer 3 names the resolved specifier `specifier`; it is not a string for
    // dynamic imports with a computed specifier
    return imports
      .filter(i => !i.typeOnly)
      .map(i => i.specifier)
      .filter(/** @returns {s is string} */ s => typeof s === 'string');
  } catch {
    const specifiers = [];
    const regex = /(?:\bimport\s*(?:[^'"()]*?\bfrom\s*)?|\bexport\s+[^'"]*?\bfrom\s*|\bimport\s*\(\s*)['"]([^'"]+)['"]/g;
    for (const match of source.matchAll(regex)) specifiers.push(match[1]);
    return specifiers;
  }
}

/**
 * The project files a single file imports.
 * @param {string} file - Absolute path
 * @param {string} [root=projectRoot]
 * @returns {Promise<string[]>} Paths relative to the project root
 */
export async function importsOfFile(file, root = projectRoot) {
  await init;
  let source;
  try {
    source = readFileSync(file, 'utf8');
  } catch {
    return [];
  }
  const subpathImports = readSubpathImports(root);
  return [...new Set(importSpecifiers(source)
    .map(specifier => resolveSpecifier(specifier, file, root, subpathImports))
    .filter(/** @returns {f is string} */ f => f !== null)
    .map(f => toPosix(relative(root, f))))];
}

/**
 * Collect the `.js` files below a directory.
 * @param {string} dir
 * @param {string[]} files
 */
function collectJsFiles(dir, files) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (!entry.name.startsWith('.') && !SKIPPED_DIRS.has(entry.name)) collectJsFiles(join(dir, entry.name), files);
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      files.push(join(dir, entry.name));
    }
  }
}

/**
 * Build the import graph of all JavaScript files below the given directories.
 * @param {string[]} dirs - Directories, absolute or relative to the project root
 * @param {{root?: string}} [options]
 * @returns {Promise<ImportGraph>}
 */
export async function buildImportGraph(dirs, { root = projectRoot } = {}) {
  await init;
  const subpathImports = readSubpathImports(root);
  /** @type {string[]} */
  const files = [];
  for (const dir of dirs) {
    const abs = resolve(root, dir);
    if (existsSync(abs)) collectJsFiles(abs, files);
  }

  /** @type {Map<string, Set<string>>} */
  const imports = new Map();
  /** @type {Map<string, Set<string>>} */
  const importers = new Map();
  for (const file of new Set(files)) {
    let source;
    try {
      source = readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    const from = toPosix(relative(root, file));
    /** @type {Set<string>} */
    const deps = new Set();
    for (const specifier of importSpecifiers(source)) {
      const resolved = resolveSpecifier(specifier, file, root, subpathImports);
      if (resolved) deps.add(toPosix(relative(root, resolved)));
    }
    imports.set(from, deps);
    for (const dep of deps) {
      if (!importers.has(dep)) importers.set(dep, new Set());
      /** @type {Set<string>} */ (importers.get(dep)).add(from);
    }
  }
  return { imports, importers };
}
