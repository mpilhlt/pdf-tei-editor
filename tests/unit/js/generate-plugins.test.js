/**
 * Unit tests for the generated plugin list (#1113 phase 7): all plugins sorted by name, with the
 * opt-out `static autoRegister = false`.
 * @testCovers scripts/build/generate-plugins.js
 */

import { test, describe } from 'node:test';
import assert from 'node:assert';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { detectPlugin, discoverPlugins, renderPluginList } from '../../../scripts/build/generate-plugins.js';

const classSource = (/** @type {string} */ cls, /** @type {string} */ extra = '') =>
  `import Plugin from '../../modules/plugin-base.js';\nexport default class ${cls} extends Plugin {\n${extra}\n}\n`;

describe('generate-plugins', () => {
  test('detects the autoRegister opt-out', () => {
    assert.strictEqual(detectPlugin(classSource('APlugin'), 'a')?.autoRegister, true);
    assert.strictEqual(detectPlugin(classSource('APlugin', '  static autoRegister = false'), 'a')?.autoRegister, false);
    assert.strictEqual(detectPlugin(classSource('APlugin', '  static autoRegister = true'), 'a')?.autoRegister, true);
  });

  test('lists the plugins sorted by name and leaves out opted-out plugins', () => {
    const dir = mkdtempSync(join(tmpdir(), 'generate-plugins-'));
    try {
      const files = {
        'zeta/plugin.js': classSource('ZetaPlugin'),
        'alpha/plugin.js': classSource('AlphaPlugin'),
        'experimental/plugin.js': classSource('ExperimentalPlugin', '  static autoRegister = false'),
        'obj-thing/plugin.js': "export const plugin = { name: 'obj-thing' };\n",
      };
      for (const [file, content] of Object.entries(files)) {
        mkdirSync(join(dir, file, '..'), { recursive: true });
        writeFileSync(join(dir, file), content);
      }
      const list = renderPluginList(discoverPlugins(dir));
      assert.match(list, /import \{\n {2}AlphaPlugin,\n {2}ZetaPlugin,\n\} from '\.\/plugin-registry\.js'/);
      assert.match(list, /import \{ plugin as objThingObjectPlugin \} from '\.\.\/plugins\/obj-thing\/plugin\.js'/);
      assert.match(list, /const plugins = \[\n {2}AlphaPlugin,\n {2}objThingObjectPlugin,\n {2}ZetaPlugin,\n\]/);
      assert.doesNotMatch(list, /ExperimentalPlugin,/);
      assert.match(list, /Left out: experimental/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
