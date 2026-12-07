#!/usr/bin/env node

/**
 * Check the plugin isolation contract (#1113) on both plugin layouts: `app/src/plugins/<name>.js` and
 * `app/src/plugins/<name>/plugin.js`. Every file in a plugin folder belongs to that plugin.
 *
 * Rules (see docs/development/plugin-isolation.md):
 *
 * 1. No runtime import across plugins.
 * 2. Modules and core files never import plugins at runtime, directly or through the plugin
 *    registry. Only `plugins.js` imports plugin files; only `app.js` and `plugins.js` import the
 *    registry at runtime.
 * 3. Type imports (`@import`, `import()` in JSDoc) from another plugin, or from a template that
 *    another plugin registers, only with a declared dependency on it. Core files and modules
 *    import no types from plugins or plugin templates. The registry may be imported for types.
 * 4. Tests import no plugin statically; a dynamic import needs `@requiresPlugins` for the plugin.
 * 5. Every `getDependency('x')` of a plugin or extension names a declared dependency (or a
 *    registered module, or `ui`); a dependency in `optionalDeps` is guarded by `hasDependency('x')`.
 * 6. A plugin accesses only its own UI parts and the core containers: `ui.<name>` and DOM queries
 *    for named elements of another plugin need a declared dependency on it.
 * 7. `app.js` and `Application` name plugins only through `Application.coreDeps`.
 *
 * Rules 4 and 6 are reported but do not fail the check yet: the tests move into the plugin
 * folders in phase 6, and the UI parts become plugin-local step by step.
 *
 * Also prints the removable plugins, the dependents of the others, and the modules that are
 * imported by a single plugin only.
 *
 * Usage: node scripts/build/check-plugin-boundaries.js [--report-only] [--quiet] [--json]
 *          (`--quiet`: no dependency report, only counts for the report-only rules)
 *          [--plugin-tests <dir>]...
 *
 * `--plugin-tests <dir>` adds the backend plugin extensions of an external plugin directory
 * (e.g. a pte-plugins checkout) to the dependency analysis and rule 5.
 */

import { existsSync, readdirSync, readFileSync } from 'fs';
import path from 'path';
import * as walk from 'acorn-walk';
import { collectPluginDeps, parseModule, projectRoot } from './lib/plugin-deps.js';
import { importsOfFile, resolveSpecifier } from '../../tests/lib/import-graph.js';
import { parseRequiredPlugins } from '../../tests/lib/test-discovery.js';
import { parseTemplateRegistrations, resolveTemplatePath } from './bundle-templates.js';
import { listSourceFiles } from './lib/plugin-files.js';

/** Rules that are reported but do not fail the check yet */
export const REPORT_ONLY_RULES = new Set([4, 6]);

/** Top-level parts of the global `ui` tree that every plugin may use */
export const CORE_CONTAINERS = new Set(['toolbar', 'pdfViewer', 'xmlEditor', 'spinner']);

/** Dependency names that are not plugins but are always available through getDependency() */
const BUILTIN_DEPENDENCIES = new Set(['ui']);

/**
 * @typedef {Object} Violation
 * @property {number} rule
 * @property {string} file - Relative to the project root
 * @property {number} [line]
 * @property {string} message
 */

const toPosix = (/** @type {string} */ p) => p.replace(/\\/g, '/');
const rel = (/** @type {string} */ f) => toPosix(path.relative(projectRoot, f));

/**
 * The `.js` files below a directory, skipping node_modules and hidden directories.
 * @param {string} dir - Absolute path
 * @param {(dirPath: string) => boolean} [skipDir]
 * @returns {string[]}
 */
function listJs(dir, skipDir = () => false) {
  /** @type {string[]} */
  const files = [];
  if (!existsSync(dir)) return files;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules' || skipDir(full)) continue;
      files.push(...listJs(full, skipDir));
    } else if (entry.name.endsWith('.js')) {
      files.push(full);
    }
  }
  return files;
}

/**
 * The line number of a character offset.
 * @param {string} source
 * @param {number} offset
 * @returns {number}
 */
function lineAt(source, offset) {
  let line = 1;
  for (let i = 0; i < offset && i < source.length; i++) if (source.charCodeAt(i) === 10) line++;
  return line;
}

/**
 * The type import specifiers in the JSDoc comments of a source: `@import ... from '...'` and
 * `import('...')`.
 * @param {string} source
 * @returns {Array<{specifier: string, line: number}>}
 */
export function typeImportSpecifiers(source) {
  /** @type {Array<{specifier: string, line: number}>} */
  const found = [];
  for (const comment of source.matchAll(/\/\*[\s\S]*?\*\//g)) {
    const text = comment[0];
    const base = comment.index ?? 0;
    for (const m of text.matchAll(/@import\s*(?:\{[^}]*\}|\*\s+as\s+\w+|\w+)\s*from\s*['"]([^'"]+)['"]/g)) {
      found.push({ specifier: m[1], line: lineAt(source, base + (m.index ?? 0)) });
    }
    for (const m of text.matchAll(/import\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      found.push({ specifier: m[1], line: lineAt(source, base + (m.index ?? 0)) });
    }
  }
  return found;
}

/**
 * The template files a source file registers, as a path or as a module-relative URL
 * (see scripts/build/bundle-templates.js).
 * @param {string} source
 * @param {string} file - Absolute path of the source file
 * @param {string} src - Absolute path of app/src
 * @returns {string[]} Absolute paths of the template files
 */
function registeredTemplates(source, file, src) {
  return parseTemplateRegistrations(source, file)
    .filter(r => r.pathOrHtml.endsWith('.html'))
    .map(r => resolveTemplatePath(r, src));
}

/**
 * The element names a plugin creates itself: `setAttribute('name', 'x')` and `name: 'x'` in
 * widget options.
 * @param {string} source
 * @returns {string[]}
 */
function createdNames(source) {
  return [
    ...[...source.matchAll(/setAttribute\(\s*['"]name['"]\s*,\s*['"]([^'"]+)['"]/g)].map(m => m[1]),
    ...[...source.matchAll(/\bname:\s*['"]([A-Za-z][\w-]*)['"]/g)].map(m => m[1]),
  ];
}

/**
 * Calls of `getDependency('x')` and `hasDependency('x')` in a source, with the source range of the
 * enclosing function.
 * @param {string} source
 * @returns {{getCalls: Array<{name: string|null, line: number, fn: [number, number]|null, trivialAccessor: boolean}>, hasCalls: Array<{name: string, start: number}>}}
 */
export function dependencyCalls(source) {
  const ast = parseModule(source);
  /** @type {Array<{name: string|null, line: number, fn: [number, number]|null, trivialAccessor: boolean}>} */
  const getCalls = [];
  /** @type {Array<{name: string, start: number}>} */
  const hasCalls = [];
  walk.ancestor(ast, {
    CallExpression(node, _state, ancestors) {
      const callee = node.callee;
      const method = callee.type === 'MemberExpression' && !callee.computed && callee.property.type === 'Identifier'
        ? callee.property.name
        : callee.type === 'Identifier' ? callee.name : null;
      if (method !== 'getDependency' && method !== 'hasDependency') return;
      const arg = node.arguments[0];
      const name = arg?.type === 'Literal' && typeof arg.value === 'string' ? arg.value : null;
      if (method === 'hasDependency') {
        if (name) hasCalls.push({ name, start: node.start });
        return;
      }
      const fnIndex = ancestors.findLastIndex(a => a.type === 'FunctionExpression' || a.type === 'ArrowFunctionExpression' || a.type === 'FunctionDeclaration');
      const fn = fnIndex >= 0 ? ancestors[fnIndex] : null;
      // `get #x() { return this.getDependency('x') }`: the guard is at the use site
      const owner = fnIndex > 0 ? ancestors[fnIndex - 1] : null;
      const trivialAccessor = Boolean(owner && owner.type === 'MethodDefinition' && owner.kind === 'get');
      getCalls.push({ name, line: lineAt(source, node.start), fn: fn ? [fn.start, fn.end] : null, trivialAccessor });
    },
  });
  return { getCalls, hasCalls };
}

/**
 * Whether a pattern (parameter or declarator id) binds the given name.
 * @param {any} pattern
 * @param {string} name
 * @returns {boolean}
 */
function bindsName(pattern, name) {
  if (!pattern) return false;
  switch (pattern.type) {
    case 'Identifier': return pattern.name === name;
    case 'ObjectPattern': return pattern.properties.some((/** @type {any} */ p) => bindsName(p.type === 'RestElement' ? p.argument : p.value, name));
    case 'ArrayPattern': return pattern.elements.some((/** @type {any} */ e) => bindsName(e, name));
    case 'AssignmentPattern': return bindsName(pattern.left, name);
    case 'RestElement': return bindsName(pattern.argument, name);
    default: return false;
  }
}

/**
 * Whether one of the ancestors declares a local `ui` (function parameter or variable in a block).
 * @param {any[]} ancestors
 * @returns {boolean}
 */
function shadowsUi(ancestors) {
  for (const node of ancestors) {
    if ((node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression' || node.type === 'FunctionDeclaration') && node.params.some((/** @type {any} */ p) => bindsName(p, 'ui'))) return true;
    const body = node.type === 'BlockStatement' || node.type === 'Program' ? node.body : null;
    if (body && node.type !== 'Program') {
      for (const statement of body) {
        if (statement.type === 'VariableDeclaration' && statement.declarations.some((/** @type {any} */ d) => bindsName(d.id, 'ui'))) return true;
      }
    }
  }
  return false;
}

/**
 * Accesses of the global `ui` tree (the default import of `ui.js`) and DOM queries for named
 * elements (`[name="x"]`) in a source. For `ui.<container>.<name>` of a core container, the
 * second-level name is reported as well.
 * @param {string} source
 * @returns {Array<{name: string, line: number, kind: 'ui'|'query', container?: string}>}
 */
export function uiAccesses(source) {
  /** @type {Array<{name: string, line: number, kind: 'ui'|'query', container?: string}>} */
  const found = [];
  const ast = parseModule(source);
  const importsUi = ast.body.some(node => node.type === 'ImportDeclaration'
    && /(^|\/)ui\.js$/.test(String(node.source.value))
    && node.specifiers.some(s => s.type === 'ImportDefaultSpecifier' && s.local.name === 'ui'));
  if (importsUi) {
    walk.ancestor(ast, {
      MemberExpression(node, _state, ancestors) {
        if (node.object.type !== 'Identifier' || node.object.name !== 'ui' || node.computed || node.property.type !== 'Identifier') return;
        if (shadowsUi(ancestors)) return;
        const name = node.property.name;
        found.push({ name, line: lineAt(source, node.start), kind: 'ui' });
        const parent = ancestors[ancestors.length - 2];
        if (CORE_CONTAINERS.has(name) && parent?.type === 'MemberExpression' && parent.object === node && !parent.computed && parent.property.type === 'Identifier') {
          found.push({ name: parent.property.name, line: lineAt(source, parent.start), kind: 'ui', container: name });
        }
      },
    });
  }
  const code = source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, m => m.replace(/[^\n]/g, ' '));
  for (const m of code.matchAll(/\[name=\\?["']([\w-]+)\\?["']\]/g)) {
    found.push({ name: m[1], line: lineAt(source, m.index ?? 0), kind: 'query' });
  }
  return found;
}

/**
 * Run the check.
 * @param {{extraDirs?: string[]}} [options]
 * @returns {Promise<{violations: Violation[], pluginDeps: import('./lib/plugin-deps.js').PluginDeps, singleImporterModules: Array<{module: string, plugin: string}>}>}
 */
export async function checkBoundaries({ extraDirs = [] } = {}) {
  const pluginDeps = collectPluginDeps({ extraDirs });
  const src = path.join(projectRoot, 'app', 'src');
  const pluginsDir = path.join(src, 'plugins');
  const registryFile = 'app/src/generated/plugin-registry.js';

  /** @type {Map<string, string>} plugin file -> plugin name */
  const pluginOfFile = new Map(Object.values(pluginDeps.plugins).map(d => [d.file, d.name]));
  /** @type {Map<string, string>} folder of a plugin in the folder layout (`app/src/plugins/<name>/`) -> plugin name */
  const pluginOfFolder = new Map(Object.values(pluginDeps.plugins)
    .filter(d => d.file.endsWith('/plugin.js'))
    .map(d => [d.file.slice(0, -'plugin.js'.length), d.name]));
  /**
   * The plugin a file belongs to: a plugin file, or any file in a plugin folder.
   * @param {string} file - Relative to the project root
   * @returns {string|null}
   */
  const pluginOf = file => {
    const direct = pluginOfFile.get(file);
    if (direct) return direct;
    const folder = /^app\/src\/plugins\/[^/]+\//.exec(file)?.[0];
    return (folder && pluginOfFolder.get(folder)) ?? null;
  };
  /** @type {Array<[string, string]>} the source files of each plugin (absolute path, plugin name), without tests */
  const pluginSources = Object.values(pluginDeps.plugins).flatMap(d => d.file.endsWith('/plugin.js')
    ? listSourceFiles(path.join(projectRoot, path.dirname(d.file))).map(f => /** @type {[string, string]} */ ([f, d.name]))
    : [/** @type {[string, string]} */ ([path.join(projectRoot, d.file), d.name])]);
  /** @type {Map<string, string>} extension file -> extension name */
  const extensionOfFile = new Map(Object.values(pluginDeps.extensions).map(d => [d.file, d.name]));
  const isPluginName = (/** @type {string} */ n) => n in pluginDeps.plugins;
  const declaredOf = (/** @type {string} */ name) => {
    const d = pluginDeps.plugins[name] ?? pluginDeps.extensions[name];
    return d ? new Set([...d.deps, ...d.lazyDeps, ...d.optionalDeps]) : new Set();
  };

  // template ownership: template file -> registering plugins; element name -> owning plugins
  /** @type {Map<string, Set<string>>} */
  const templateOwners = new Map();
  /** @type {Map<string, Set<string>>} */
  const nameOwners = new Map();
  const addOwner = (/** @type {Map<string, Set<string>>} */ map, /** @type {string} */ key, /** @type {string} */ owner) => {
    if (!map.has(key)) map.set(key, new Set());
    /** @type {Set<string>} */ (map.get(key)).add(owner);
  };
  for (const [abs, name] of pluginSources) {
    const source = readFileSync(abs, 'utf-8');
    for (const html of registeredTemplates(source, abs, src)) {
      addOwner(templateOwners, rel(html), name);
      addOwner(templateOwners, rel(html).replace(/\.html$/, '.types.js'), name);
      if (existsSync(html)) {
        for (const m of readFileSync(html, 'utf-8').matchAll(/\bname="([\w-]+)"/g)) addOwner(nameOwners, m[1], name);
      }
    }
    for (const created of createdNames(source)) addOwner(nameOwners, created, name);
  }

  // names of the static elements of the page are core, whoever else uses the same name
  const indexHtml = path.join(projectRoot, 'app', 'public', 'index.html');
  if (existsSync(indexHtml)) {
    for (const m of readFileSync(indexHtml, 'utf-8').matchAll(/\bname="([\w-]+)"/g)) nameOwners.delete(m[1]);
  }

  /** @type {Violation[]} */
  const violations = [];
  /** @type {Map<string, Set<string>>} module -> importing plugins */
  const moduleImporters = new Map();
  /** @type {Set<string>} modules imported by something other than a plugin */
  const sharedModules = new Set();

  // tests inside a plugin's directory (app/src/plugins/<name>/tests/) are checked with the tests
  const pluginTestDir = /^app\/src\/plugins\/([^/]+)\/tests\//;
  const appFiles = listJs(src).filter(f => !pluginTestDir.test(rel(f)) && (!rel(f).startsWith('app/src/templates/') || rel(f).endsWith('.types.js')));
  for (const abs of appFiles) {
    const file = rel(abs);
    if (file.startsWith('app/src/generated/')) continue;
    const source = readFileSync(abs, 'utf-8');
    const plugin = pluginOf(file);
    const isCore = !plugin && !file.startsWith('app/src/modules/') && !file.startsWith('app/src/templates/') && !file.startsWith('app/src/plugins/');
    const isModule = file.startsWith('app/src/modules/');
    const declared = plugin ? declaredOf(plugin) : new Set();

    // rules 1 and 2: runtime imports
    for (const target of await importsOfFile(abs)) {
      const targetPlugin = pluginOf(target);
      if (target.startsWith('app/src/modules/')) {
        if (plugin) addOwner(moduleImporters, target, plugin);
        else sharedModules.add(target);
      }
      if (target === registryFile) {
        if (file !== 'app/src/app.js' && file !== 'app/src/plugins.js') {
          violations.push({ rule: plugin ? 1 : 2, file, message: 'imports the plugin registry at runtime (only app.js and plugins.js may, for registration)' });
        }
        continue;
      }
      if (!targetPlugin) continue;
      if (plugin && targetPlugin !== plugin) {
        violations.push({ rule: 1, file, message: `imports plugin '${targetPlugin}' (${target}) at runtime; use getDependency(), state or an extension point` });
      } else if (!plugin && file !== 'app/src/plugins.js') {
        violations.push({ rule: 2, file, message: `imports plugin '${targetPlugin}' (${target}) at runtime` });
      }
    }

    // rule 3: type imports
    for (const { specifier, line } of typeImportSpecifiers(source)) {
      const resolved = resolveSpecifier(specifier, abs, projectRoot, []);
      if (!resolved) continue;
      const target = rel(resolved);
      if (target === registryFile) continue;
      const targetPlugin = pluginOf(target);
      const owners = targetPlugin ? new Set([targetPlugin]) : templateOwners.get(target);
      if (!owners || (plugin && owners.has(plugin))) continue;
      if (plugin) {
        if (![...owners].some(o => declared.has(o))) {
          violations.push({ rule: 3, file, line, message: `imports types from ${target} of plugin '${[...owners].join("', '")}' without declaring a dependency on it` });
        }
      } else if (isCore || isModule) {
        violations.push({ rule: 3, file, line, message: `imports types from ${target} of plugin '${[...owners].join("', '")}'; core files and modules import no plugin types` });
      }
    }

    // rule 5: declared dependencies (plugins)
    if (plugin) checkDependencyCalls(source, file, plugin, declared, pluginDeps, violations);

    // rule 6: UI parts
    if (plugin) {
      for (const { name, line, kind, container } of uiAccesses(source)) {
        if (kind === 'ui' && !container && CORE_CONTAINERS.has(name)) continue;
        const owners = nameOwners.get(name);
        if (!owners || owners.has(plugin)) continue;
        if ([...owners].some(o => declared.has(o))) continue;
        const what = kind === 'ui' ? `ui.${container ? `${container}.` : ''}${name}` : `a query for [name="${name}"]`;
        violations.push({ rule: 6, file, line, message: `uses ${what}, a UI part of plugin '${[...owners].join("', '")}', without declaring a dependency on it` });
      }
    }

    // rule 7: core plugin names in app.js and Application
    if (file === 'app/src/app.js' || file === 'app/src/modules/application.js') {
      const code = source.replace(/\/\/ @test-start[\s\S]*?\/\/ @test-end/g, m => m.replace(/[^\n]/g, ' '));
      for (const m of code.matchAll(/\bget(?:Core)?Dependency\(\s*['"]([\w-]+)['"]/g)) {
        if (!pluginDeps.core.includes(m[1]) && isPluginName(m[1])) {
          violations.push({ rule: 7, file, line: lineAt(source, m.index ?? 0), message: `names plugin '${m[1]}', which is not in Application.coreDeps` });
        }
      }
    }
  }

  // rule 5: extensions
  for (const declaration of Object.values(pluginDeps.extensions)) {
    const abs = path.resolve(projectRoot, declaration.file);
    checkDependencyCalls(readFileSync(abs, 'utf-8'), declaration.file, declaration.name, declaredOf(declaration.name), pluginDeps, violations);
  }

  // rule 4: tests
  const testFiles = [
    ...listJs(path.join(projectRoot, 'tests'), dir => rel(dir).startsWith('tests/fixtures')),
    ...listJs(pluginsDir).filter(f => pluginTestDir.test(rel(f))),
  ];
  for (const abs of testFiles) {
    const file = rel(abs);
    const required = new Set(parseRequiredPlugins(abs));
    // a plugin's own tests may import it
    const ownPlugin = pluginTestDir.exec(file)?.[1];
    if (ownPlugin) required.add(ownPlugin);
    for (const target of await importsOfFile(abs)) {
      const targetPlugin = pluginOf(target) ?? (target === registryFile ? 'registry' : null);
      if (targetPlugin && !required.has(targetPlugin)) {
        violations.push({ rule: 4, file, message: `imports ${target}; plugin tests belong to the plugin, cross-plugin tests need @requiresPlugins ${targetPlugin}` });
      }
    }
  }

  /** @type {Array<{module: string, plugin: string}>} */
  const singleImporterModules = [];
  for (const [module, importers] of moduleImporters) {
    if (importers.size === 1 && !sharedModules.has(module)) singleImporterModules.push({ module, plugin: [...importers][0] });
  }
  singleImporterModules.sort((a, b) => a.module.localeCompare(b.module));
  void extensionOfFile;
  void pluginsDir;
  return { violations, pluginDeps, singleImporterModules };
}

/**
 * Rule 5 for one plugin or extension source.
 * @param {string} source
 * @param {string} file
 * @param {string} name - Plugin or extension name
 * @param {Set<string>} declared - All declared dependencies
 * @param {import('./lib/plugin-deps.js').PluginDeps} pluginDeps
 * @param {Violation[]} violations
 */
function checkDependencyCalls(source, file, name, declared, pluginDeps, violations) {
  const own = pluginDeps.plugins[name] ?? pluginDeps.extensions[name];
  const optional = new Set(own?.optionalDeps ?? []);
  let calls;
  try {
    calls = dependencyCalls(source);
  } catch (error) {
    violations.push({ rule: 5, file, message: `cannot be parsed: ${error instanceof Error ? error.message : String(error)}` });
    return;
  }
  const guardedAnywhere = new Set(calls.hasCalls.map(c => c.name));
  for (const call of calls.getCalls) {
    if (call.name === null) {
      violations.push({ rule: 5, file, line: call.line, message: 'calls getDependency() with a computed name; dependencies must be literal' });
      continue;
    }
    const dep = call.name;
    if (dep === name || BUILTIN_DEPENDENCIES.has(dep)) continue;
    if (!declared.has(dep)) {
      const kind = pluginDeps.modules.includes(dep) ? 'module' : 'plugin';
      violations.push({ rule: 5, file, line: call.line, message: `uses ${kind} '${dep}' without declaring it in deps, lazyDeps or optionalDeps` });
      continue;
    }
    if (optional.has(dep)) {
      const guarded = call.trivialAccessor
        ? guardedAnywhere.has(dep)
        : calls.hasCalls.some(h => h.name === dep && call.fn && h.start >= call.fn[0] && h.start <= call.fn[1]);
      if (!guarded) {
        violations.push({ rule: 5, file, line: call.line, message: `uses optional dependency '${dep}' without a hasDependency('${dep}') guard in the same function` });
      }
    }
  }
}

/**
 * Format the result for the console.
 * @param {Awaited<ReturnType<typeof checkBoundaries>>} result
 * @param {{quiet?: boolean}} [options]
 * @returns {string}
 */
export function formatReport({ violations, pluginDeps, singleImporterModules }, { quiet = false } = {}) {
  const lines = [];
  if (!quiet) {
    lines.push(`Removable plugins (${pluginDeps.removable.length}): ${pluginDeps.removable.join(', ')}`, '', 'Dependents of the other plugins:');
    for (const [name, deps] of Object.entries(pluginDeps.dependents).sort()) {
      if (deps.length) lines.push(`  ${name}: ${deps.join(', ')}`);
    }
    lines.push('', `Modules imported by a single plugin only (${singleImporterModules.length}):`);
    for (const { module, plugin } of singleImporterModules) lines.push(`  ${module} (${plugin})`);
    lines.push('');
  }
  const byRule = new Map();
  for (const v of violations) {
    if (!byRule.has(v.rule)) byRule.set(v.rule, []);
    byRule.get(v.rule).push(v);
  }
  for (const rule of [...byRule.keys()].sort()) {
    const list = byRule.get(rule);
    lines.push(`Rule ${rule}${REPORT_ONLY_RULES.has(rule) ? ' (report only)' : ''}: ${list.length} violation(s)`);
    if (quiet && REPORT_ONLY_RULES.has(rule)) continue;
    for (const v of list) lines.push(`  ${v.file}${v.line ? `:${v.line}` : ''}: ${v.message}`);
    lines.push('');
  }
  const failing = violations.filter(v => !REPORT_ONLY_RULES.has(v.rule)).length;
  lines.push(failing ? `${failing} violation(s) of the isolation contract` : 'No violations of the enforced rules of the isolation contract');
  return lines.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('check-plugin-boundaries.js')) {
  const args = process.argv.slice(2);
  /** @type {string[]} */
  const extraDirs = [];
  for (let i = 0; i < args.length; i++) if (args[i] === '--plugin-tests') extraDirs.push(args[++i]);
  const result = await checkBoundaries({ extraDirs });
  if (args.includes('--json')) {
    console.log(JSON.stringify({ violations: result.violations, removable: result.pluginDeps.removable, dependents: result.pluginDeps.dependents, singleImporterModules: result.singleImporterModules }, null, 2));
  } else {
    console.log(formatReport(result, { quiet: args.includes('--quiet') }));
  }
  const failing = result.violations.filter(v => !REPORT_ONLY_RULES.has(v.rule)).length;
  process.exit(failing && !args.includes('--report-only') ? 1 : 0);
}
