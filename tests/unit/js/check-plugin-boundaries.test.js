/**
 * Unit tests for the plugin boundary check
 * @testCovers scripts/build/check-plugin-boundaries.js
 */

import { test, describe } from 'node:test';
import assert from 'node:assert';
import {
  checkBoundaries, dependencyCalls, REPORT_ONLY_RULES, typeImportSpecifiers, uiAccesses,
} from '../../../scripts/build/check-plugin-boundaries.js';

// Built from parts so that the boundary check does not read the fixtures as imports of this file
const IMPORT = '@' + 'import';

describe('typeImportSpecifiers', () => {
  test('finds @import tags and import() types in comments only', () => {
    const source = `/**\n * ${IMPORT} { A } from './a.js'\n * ${IMPORT} * as B from './b.js'\n */\n/** @type {import('./c.js').C} */\nconst x = "import('./d.js')"\n`;
    assert.deepStrictEqual(typeImportSpecifiers(source).map(i => i.specifier), ['./a.js', './b.js', './c.js']);
  });
});

describe('dependencyCalls', () => {
  test('reports names, computed names and guards in the same function', () => {
    const source = `class X {
      a() { if (this.hasDependency('tools')) this.getDependency('tools').add() }
      b() { this.getDependency('tools') }
      get #logger() { return this.getDependency('logger') }
      c(name) { this.getDependency(name) }
    }`;
    const { getCalls, hasCalls } = dependencyCalls(source);
    assert.deepStrictEqual(getCalls.map(c => c.name), ['tools', 'tools', 'logger', null]);
    assert.deepStrictEqual(hasCalls.map(c => c.name), ['tools']);
    const [guarded, unguarded] = getCalls;
    assert.ok(guarded.fn && hasCalls[0].start >= guarded.fn[0] && hasCalls[0].start <= guarded.fn[1]);
    assert.ok(unguarded.fn && !(hasCalls[0].start >= unguarded.fn[0] && hasCalls[0].start <= unguarded.fn[1]));
    assert.strictEqual(getCalls[2].trivialAccessor, true);
  });
});

describe('uiAccesses', () => {
  test('reports the global ui tree only, not local variables named ui', () => {
    const source = `import ui from '../ui.js'
      function f() { ui.fileDrawer.show() }
      function g(ui) { ui.saveBtn.click() }
      function h() { const ui = this.ui; ui.closeBtn.click() }
      ui.xmlEditor.toolbar.add(x)
      document.querySelector('[name="loginDialog"]')`;
    assert.deepStrictEqual(uiAccesses(source).map(a => `${a.kind}:${a.container ? a.container + '.' : ''}${a.name}`), [
      'ui:fileDrawer', 'ui:xmlEditor', 'ui:xmlEditor.toolbar', 'query:loginDialog',
    ]);
  });

  test('ignores files that do not import the ui tree', () => {
    assert.deepStrictEqual(uiAccesses('const ui = {}; ui.fileDrawer.show()'), []);
  });
});

describe('checkBoundaries', () => {
  test('the repository has no violations of the enforced rules', async () => {
    const { violations, pluginDeps } = await checkBoundaries();
    const enforced = violations.filter(v => !REPORT_ONLY_RULES.has(v.rule));
    assert.deepStrictEqual(enforced.map(v => `rule ${v.rule}: ${v.file}${v.line ? `:${v.line}` : ''}: ${v.message}`), []);
    assert.ok(pluginDeps.removable.length > 0);
  });
});
