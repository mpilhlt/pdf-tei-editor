/**
 * Extraction of the dependency declarations of frontend plugins and backend plugin extensions
 *
 * Every plugin and extension declares its dependencies in the configuration object of its
 * constructor's `super(context, {...})` call:
 *
 * ```javascript
 * super(context, { name: 'my-plugin', deps: ['logger'], lazyDeps: ['filedata'], optionalDeps: ['tools'] })
 * ```
 *
 * The lists must be literal arrays of strings, so that they can be read without running the code.
 * The result is written to `plugin-deps.json` by the `plugins` build step and read by the
 * boundary check (`scripts/build/check-plugin-boundaries.js`) and the smart test runner.
 */

import { execFileSync } from 'child_process';
import { existsSync, readdirSync, readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import * as acorn from 'acorn';
import * as walk from 'acorn-walk';
import { listPluginEntries, listRegisteredModules } from './plugin-files.js';

export const projectRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/** The dependency kinds, see app/src/modules/plugin-base.js */
export const DEP_KINDS = /** @type {const} */ (['deps', 'lazyDeps', 'optionalDeps']);

/**
 * @typedef {Object} DependencyDeclaration
 * @property {string} name - Plugin name
 * @property {string} file - Path relative to the project root
 * @property {'plugin'|'extension'} kind
 * @property {string|null} backendPlugin - Directory name of the backend plugin, for extensions
 * @property {string[]} deps
 * @property {string[]} lazyDeps
 * @property {string[]} optionalDeps
 */

/**
 * @typedef {Object} PluginDeps
 * @property {string[]} core - The core plugins (`coreDeps` in `app/src/app.js`)
 * @property {string[]} modules - Names of the modules registered with `@registerModule`
 * @property {Record<string, DependencyDeclaration>} plugins - Frontend plugins by name
 * @property {Record<string, DependencyDeclaration>} extensions - Backend plugin extensions by name
 * @property {Record<string, string[]>} dependents - For each plugin, the plugins, extensions and `core` that name it in `deps` or `lazyDeps`
 * @property {string[]} removable - Plugins without dependents
 */

/**
 * Parse JavaScript source as an ES module.
 * @param {string} source
 * @returns {acorn.Program}
 */
export function parseModule(source) {
  return acorn.parse(source, {
    ecmaVersion: 'latest',
    sourceType: 'module',
    allowAwaitOutsideFunction: true,
    allowHashBang: true,
    locations: true,
  });
}

/**
 * Read a literal string array.
 * @param {acorn.Node|undefined} node
 * @returns {string[]|null} null if the node is not an array of string literals
 */
function literalStrings(node) {
  if (!node || node.type !== 'ArrayExpression') return null;
  /** @type {string[]} */
  const values = [];
  for (const element of /** @type {acorn.ArrayExpression} */ (node).elements) {
    if (!element || element.type !== 'Literal' || typeof element.value !== 'string') return null;
    values.push(element.value);
  }
  return values;
}

/**
 * The name of a property key, for plain and string-literal keys.
 * @param {acorn.Property} property
 * @returns {string|null}
 */
function keyName(property) {
  if (property.computed) return null;
  if (property.key.type === 'Identifier') return property.key.name;
  if (property.key.type === 'Literal' && typeof property.key.value === 'string') return property.key.value;
  return null;
}

/**
 * Extract the dependency declaration from a plugin or extension source: the configuration object
 * of the first `super(context, {...})` call that has a `name`.
 * @param {string} source
 * @param {string} file - For error messages
 * @returns {{name: string, deps: string[], lazyDeps: string[], optionalDeps: string[]}|null} null if the source declares no plugin
 * @throws {Error} If a dependency list or the name is not a literal
 */
export function extractDeclaration(source, file) {
  const ast = parseModule(source);
  /** @type {acorn.ObjectExpression|null} */
  let config = null;
  walk.simple(ast, {
    CallExpression(node) {
      if (config || node.callee.type !== 'Super') return;
      const arg = node.arguments[1];
      if (arg?.type !== 'ObjectExpression') return;
      const hasName = arg.properties.some(p => p.type === 'Property' && keyName(p) === 'name');
      if (hasName) config = arg;
    },
  });
  if (!config) return null;

  /** @type {Record<string, acorn.Node>} */
  const props = {};
  for (const property of /** @type {acorn.ObjectExpression} */ (config).properties) {
    if (property.type !== 'Property') continue;
    const key = keyName(property);
    if (key) props[key] = property.value;
  }
  const nameNode = props.name;
  if (nameNode?.type !== 'Literal' || typeof nameNode.value !== 'string') {
    throw new Error(`${file}: the plugin name must be a string literal`);
  }
  /** @type {{name: string, deps: string[], lazyDeps: string[], optionalDeps: string[]}} */
  const declaration = { name: nameNode.value, deps: [], lazyDeps: [], optionalDeps: [] };
  for (const kind of DEP_KINDS) {
    if (!(kind in props)) continue;
    const values = literalStrings(props[kind]);
    if (!values) {
      const line = props[kind].loc?.start.line;
      throw new Error(`${file}:${line}: \`${kind}\` of plugin '${declaration.name}' must be a literal array of strings`);
    }
    declaration[kind] = values;
  }
  return declaration;
}

/**
 * The core plugins: the names in `const coreDeps = [...]` in `app/src/app.js`, which passes them
 * to the `Application`.
 * @param {string} [root=projectRoot]
 * @returns {string[]}
 * @throws {Error} If the list is not found or not a literal
 */
export function readCoreDeps(root = projectRoot) {
  const file = path.join(root, 'app', 'src', 'app.js');
  const ast = parseModule(readFileSync(file, 'utf-8'));
  /** @type {string[]|null} */
  let core = null;
  walk.full(ast, node => {
    if (core || node.type !== 'VariableDeclarator') return;
    const declarator = /** @type {acorn.VariableDeclarator} */ (node);
    if (declarator.id.type !== 'Identifier' || declarator.id.name !== 'coreDeps') return;
    let value = declarator.init;
    // Object.freeze([...])
    if (value?.type === 'CallExpression') value = /** @type {acorn.Expression} */ (value.arguments[0]);
    core = literalStrings(value ?? undefined);
  });
  if (!core) throw new Error('app/src/app.js: `const coreDeps` must be a literal array of strings');
  return core;
}

/**
 * Names of the modules that carry `@registerModule` (see scripts/build/generate-modules.js).
 * Extensions may list them in `deps`; they are not plugins.
 * @param {string} [root=projectRoot]
 * @returns {string[]}
 */
export function readRegisteredModules(root = projectRoot) {
  return listRegisteredModules(path.join(root, 'app', 'src')).map(m => m.name);
}

/**
 * The extension files of backend plugins below a directory: `<dir>/<plugin>/extensions/*.js`, also
 * one level deeper (`<dir>/<plugin>/src/<package>/extensions/*.js`, the layout of pte-plugins).
 * @param {string} dir - Absolute directory
 * @returns {Array<{file: string, backendPlugin: string}>}
 */
export function findExtensionFiles(dir) {
  /** @type {Array<{file: string, backendPlugin: string}>} */
  const found = [];
  if (!existsSync(dir)) return found;
  for (const plugin of readdirSync(dir, { withFileTypes: true })) {
    if (!plugin.isDirectory() || plugin.name.startsWith('.') || plugin.name === 'node_modules') continue;
    const candidates = [path.join(dir, plugin.name, 'extensions')];
    const srcDir = path.join(dir, plugin.name, 'src');
    if (existsSync(srcDir)) {
      for (const pkg of readdirSync(srcDir, { withFileTypes: true })) {
        if (pkg.isDirectory()) candidates.push(path.join(srcDir, pkg.name, 'extensions'));
      }
    }
    for (const extDir of candidates) {
      if (!existsSync(extDir)) continue;
      for (const filename of readdirSync(extDir).filter(f => f.endsWith('.js')).sort()) {
        found.push({ file: path.join(extDir, filename), backendPlugin: plugin.name });
      }
    }
  }
  return found;
}

/**
 * The frontend extensions of one backend plugin directory: `<dir>/extensions/*.js`.
 * @param {string} dir - A plugin directory (with `plugin.py`), e.g. an installed package
 * @returns {Array<{file: string, backendPlugin: string}>}
 */
export function findPluginDirExtensionFiles(dir) {
  const extDir = path.join(dir, 'extensions');
  if (!existsSync(extDir)) return [];
  return readdirSync(extDir).filter(f => f.endsWith('.js')).sort()
    .map(filename => ({ file: path.join(extDir, filename), backendPlugin: path.basename(dir) }));
}

/**
 * The directories of the backend plugins outside `fastapi_app/plugins`: installed packages and
 * the plugins below `FASTAPI_PLUGIN_PATHS` (`scripts/build/lib/backend-plugin-dirs.py`). Their
 * extensions can depend on frontend plugins, which are then not removable.
 *
 * Best effort: without a Python environment (`uv`, the project's `.venv`), the result is empty
 * and a warning is printed.
 * @param {string} [root=projectRoot]
 * @returns {string[]}
 */
export function backendPluginDirs(root = projectRoot) {
  try {
    const output = execFileSync('uv', ['run', '--no-sync', 'python', path.join(root, 'scripts', 'build', 'lib', 'backend-plugin-dirs.py')],
      { cwd: root, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, VIRTUAL_ENV: '' } });
    return JSON.parse(output.trim().split('\n').pop() || '[]');
  } catch (error) {
    const message = error instanceof Error ? error.message.split('\n')[0] : String(error);
    console.warn(`WARNING: cannot list installed backend plugins, their extensions are left out: ${message}`);
    return [];
  }
}

/**
 * Collect the dependency declarations of all frontend plugins (`app/src/plugins/<name>.js` or
 * `app/src/plugins/<name>/plugin.js`) and all
 * backend plugin extensions (`fastapi_app/plugins/<name>/extensions/*.js` and the extension
 * directories of `extraDirs`, which contain one subdirectory per plugin, and of the plugin directories
 * `pluginDirs`, see {@link backendPluginDirs}), and compute dependents and removable plugins.
 * @param {{root?: string, extraDirs?: string[], pluginDirs?: string[]}} [options]
 * @returns {PluginDeps}
 * @throws {Error} If a declaration is not literal, or two plugins have the same name
 */
export function collectPluginDeps({ root = projectRoot, extraDirs = [], pluginDirs = [] } = {}) {
  const rel = (/** @type {string} */ f) => path.relative(root, f).replace(/\\/g, '/');
  /** @type {Record<string, DependencyDeclaration>} */
  const plugins = {};
  for (const { file } of listPluginEntries(path.join(root, 'app', 'src', 'plugins'))) {
    const declaration = extractDeclaration(readFileSync(file, 'utf-8'), rel(file));
    if (!declaration) continue;
    if (plugins[declaration.name]) throw new Error(`Two plugins are named '${declaration.name}': ${plugins[declaration.name].file} and ${rel(file)}`);
    plugins[declaration.name] = { ...declaration, file: rel(file), kind: 'plugin', backendPlugin: null };
  }

  /** @type {Record<string, DependencyDeclaration>} */
  const extensions = {};
  const extensionDirs = [path.join(root, 'fastapi_app', 'plugins'), ...extraDirs.map(d => path.resolve(root, d))];
  const extensionFiles = [
    ...extensionDirs.flatMap(findExtensionFiles),
    ...pluginDirs.map(d => path.resolve(root, d)).flatMap(findPluginDirExtensionFiles),
  ];
  /** @type {Set<string>} */
  const seenFiles = new Set();
  for (const { file, backendPlugin } of extensionFiles) {
    if (seenFiles.has(file)) continue;
    seenFiles.add(file);
    const declaration = extractDeclaration(readFileSync(file, 'utf-8'), rel(file));
    if (!declaration) continue;
    extensions[declaration.name] = { ...declaration, file: rel(file), kind: 'extension', backendPlugin };
  }

  const core = readCoreDeps(root);
  /** @type {Record<string, Set<string>>} */
  const dependentSets = Object.fromEntries(Object.keys(plugins).map(name => [name, new Set()]));
  for (const name of core) dependentSets[name]?.add('core');
  for (const declaration of [...Object.values(plugins), ...Object.values(extensions)]) {
    for (const dep of [...declaration.deps, ...declaration.lazyDeps]) {
      dependentSets[dep]?.add(declaration.kind === 'extension' ? `extension:${declaration.name}` : declaration.name);
    }
  }
  /** @type {Record<string, string[]>} */
  const dependents = {};
  for (const [name, set] of Object.entries(dependentSets)) dependents[name] = [...set].sort();
  const removable = Object.keys(dependents).filter(name => dependents[name].length === 0).sort();

  return { core, modules: readRegisteredModules(root), plugins, extensions, dependents, removable };
}
