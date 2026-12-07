/**
 * Unit tests for the removal of removable plugins (isolation check, #1113) and the extensions of
 * backend plugin directories outside fastapi_app/plugins
 * @testCovers scripts/build/remove-plugins.js
 * @testCovers scripts/build/lib/plugin-deps.js
 */

import { test, describe, after } from 'node:test';
import assert from 'node:assert';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { planRemoval } from '../../../scripts/build/remove-plugins.js';
import { collectPluginDeps } from '../../../scripts/build/lib/plugin-deps.js';

const tmp = mkdtempSync(join(tmpdir(), 'remove-plugins-'));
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

/** @param {string} config */
const pluginSource = config => `class X extends Plugin {\n  constructor(context) {\n    super(context, ${config})\n  }\n}\nexport default X\n`;

write('app/src/modules/application.js', "export class Application {\n  static coreDeps = Object.freeze(['logger']);\n}\n");
write('app/src/plugins/logger/plugin.js', pluginSource("{ name: 'logger' }"));
write('app/src/plugins/tools/plugin.js', pluginSource("{ name: 'tools', deps: ['logger'] }"));
write('app/src/plugins/help/plugin.js', pluginSource("{ name: 'help', optionalDeps: ['tools'] }"));
write('app/src/plugins/flat.js', pluginSource("{ name: 'flat' }"));
// an installed backend plugin package whose extension depends on `tools`
write('site-packages/pte_plugin_x/extensions/x.js', pluginSource("{ name: 'x-ext', deps: ['tools'] }"));
const installed = join(tmp, 'site-packages/pte_plugin_x');

describe('remove-plugins', () => {
  test('--all selects the removable plugins, folders and flat files', () => {
    const { removable, targets } = planRemoval({ all: true, names: [], root: tmp });
    assert.deepStrictEqual(removable, ['flat', 'help', 'tools']);
    assert.deepStrictEqual(targets.map(t => t.path.slice(tmp.length + 1)),
      ['app/src/plugins/flat.js', 'app/src/plugins/help', 'app/src/plugins/tools']);
  });

  test('extensions of installed backend plugins keep the plugins they depend on', () => {
    const deps = collectPluginDeps({ root: tmp, pluginDirs: [installed] });
    assert.deepStrictEqual(deps.extensions['x-ext'].backendPlugin, 'pte_plugin_x');
    assert.deepStrictEqual(deps.dependents.tools, ['extension:x-ext']);
    assert.deepStrictEqual(planRemoval({ all: true, names: [], root: tmp, pluginDirs: [installed] }).removable, ['flat', 'help']);
  });

  test('refuses plugins that are not removable or do not exist', () => {
    assert.throws(() => planRemoval({ all: false, names: ['logger'], root: tmp }), /'logger' is not removable: core/);
    assert.throws(() => planRemoval({ all: false, names: ['tools'], root: tmp, pluginDirs: [installed] }), /extension:x-ext/);
    assert.throws(() => planRemoval({ all: false, names: ['nope'], root: tmp }), /No frontend plugin named 'nope'/);
  });
});
