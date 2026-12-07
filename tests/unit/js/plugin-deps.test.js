/**
 * Unit tests for the extraction of plugin dependency declarations
 * @testCovers scripts/build/lib/plugin-deps.js
 */

import { test, describe, after } from 'node:test';
import assert from 'node:assert';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectPluginDeps, extractDeclaration, readCoreDeps } from '../../../scripts/build/lib/plugin-deps.js';

const tmp = mkdtempSync(join(tmpdir(), 'plugin-deps-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

/**
 * @param {string} rel
 * @param {string} content
 */
function write(rel, content) {
  const file = join(tmp, rel);
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, content);
}

/**
 * Source of a plugin class with the given constructor configuration
 * @param {string} config
 */
const pluginSource = config => `class X extends Plugin {\n  constructor(context) {\n    super(context, ${config})\n  }\n}\nexport default X\n`;

describe('extractDeclaration', () => {
  test('reads the name and the three dependency kinds', () => {
    const declaration = extractDeclaration(pluginSource("{ name: 'a', deps: ['b'], lazyDeps: ['c'], optionalDeps: ['d'] }"), 'a.js');
    assert.deepStrictEqual(declaration, { name: 'a', deps: ['b'], lazyDeps: ['c'], optionalDeps: ['d'] });
  });

  test('defaults missing kinds to empty lists', () => {
    assert.deepStrictEqual(extractDeclaration(pluginSource("{ name: 'a' }"), 'a.js'), { name: 'a', deps: [], lazyDeps: [], optionalDeps: [] });
  });

  test('returns null for a file without a plugin', () => {
    assert.strictEqual(extractDeclaration('export const x = 1\n', 'x.js'), null);
  });

  test('fails on a list that is not a literal', () => {
    assert.throws(() => extractDeclaration(pluginSource("{ name: 'a', deps: DEPS }"), 'a.js'), /`deps` of plugin 'a' must be a literal array/);
    assert.throws(() => extractDeclaration(pluginSource("{ name: 'a', lazyDeps: ['b', name] }"), 'a.js'), /`lazyDeps`/);
  });
});

describe('collectPluginDeps', () => {
  test('collects plugins and extensions and computes dependents and removable plugins', () => {
    write('app/src/modules/application.js', "export class Application {\n  static coreDeps = Object.freeze(['logger']);\n}\n");
    write('app/src/modules/tei-utils.js', '/** @registerModule */\nexport const x = 1\n');
    write('app/src/plugins/logger/plugin.js', pluginSource("{ name: 'logger' }"));
    write('app/src/plugins/xmleditor/plugin.js', pluginSource("{ name: 'xmleditor', deps: ['logger'], lazyDeps: ['filedata'] }"));
    write('app/src/plugins/filedata/plugin.js', pluginSource("{ name: 'filedata', deps: ['xmleditor'], optionalDeps: ['tools'] }"));
    write('app/src/plugins/tools/plugin.js', pluginSource("{ name: 'tools' }"));
    write('app/src/plugins/help/plugin.js', pluginSource("{ name: 'help' }"));
    write('fastapi_app/plugins/wizard/extensions/wizard.js', pluginSource("{ name: 'wizard', deps: ['tei-utils', 'help'] }"));
    // pte-plugins layout
    write('ext/foo/src/pte_plugin_foo/extensions/foo.js', pluginSource("{ name: 'foo', deps: ['tools'] }"));

    assert.deepStrictEqual(readCoreDeps(tmp), ['logger']);
    const result = collectPluginDeps({ root: tmp, extraDirs: [join(tmp, 'ext')] });
    assert.deepStrictEqual(Object.keys(result.plugins).sort(), ['filedata', 'help', 'logger', 'tools', 'xmleditor']);
    assert.deepStrictEqual(Object.keys(result.extensions).sort(), ['foo', 'wizard']);
    assert.strictEqual(result.extensions.foo.backendPlugin, 'foo');
    assert.deepStrictEqual(result.modules, ['tei-utils']);
    assert.deepStrictEqual(result.dependents.logger, ['core', 'xmleditor']);
    assert.deepStrictEqual(result.dependents.filedata, ['xmleditor']);
    assert.deepStrictEqual(result.dependents.help, ['extension:wizard']);
    assert.deepStrictEqual(result.dependents.tools, ['extension:foo']);
    // optionalDeps do not block removal; without the external directory, tools is removable
    assert.deepStrictEqual(collectPluginDeps({ root: tmp }).removable, ['tools']);
    assert.deepStrictEqual(result.removable, []);
  });

  test('reads the repository', () => {
    const result = collectPluginDeps();
    assert.ok(result.core.includes('logger'));
    assert.ok(result.plugins.xmleditor.lazyDeps.includes('filedata'));
    assert.ok(!result.removable.includes('xmleditor'));
  });
});
