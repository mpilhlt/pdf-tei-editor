/**
 * Unit tests for the plugin folder codemod (#1113 phase 6): moves, rewritten references and a
 * second run that changes nothing, on a fixture tree without git.
 * @testCovers scripts/dev/migrate-plugin-folders.js
 */

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { migrate, planMoves, rewritePaths } from '../../../scripts/dev/migrate-plugin-folders.js';

/**
 * @param {string} root
 * @param {Record<string, string>} files
 */
function writeTree(root, files) {
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), content);
  }
}

const FIXTURE = {
  'app/src/plugins.js': "import Bookmarks from './plugins/bookmarks.js';\nexport default [Bookmarks];\n",
  'app/src/plugins/bookmarks.js': [
    '/**',
    " * @import { bookmarksDialogPart } from '../templates/bookmarks-dialog.types.js'",
    ' */',
    "import { api } from '../modules/api.js';",
    "import { dialog } from './dialog.js';",
    "await registerTemplate('bookmarks-dialog', 'bookmarks-dialog.html');",
    "await registerTemplate('dialog-template', 'dialog.html');",
    '',
  ].join('\n'),
  'app/src/plugins/dialog.js': "await registerTemplate('dialog-template', 'dialog.html');\n",
  'app/src/modules/api.js': 'export const api = {};\n',
  'app/src/templates/bookmarks-dialog.html': '<sl-dialog name="bookmarksDialog"></sl-dialog>\n',
  'app/src/templates/bookmarks-dialog.types.js': "/** @typedef {object} bookmarksDialogPart\n * @property {import('../ui.js').SlDialog} x */\n",
  'app/src/templates/dialog.html': '<sl-dialog></sl-dialog>\n',
  'app/src/ui.js': '',
  'tests/e2e/tests/bookmarks.spec.js': [
    '/**',
    ' * @testCovers app/src/plugins/bookmarks.js',
    ' */',
    "import { test } from '../fixtures/debug-on-failure.js';",
    "import { login } from './helpers/login-helper.js';",
    "const dir = new URL('../fixtures/rules/', import.meta.url);",
    '',
  ].join('\n'),
  'tests/e2e/fixtures/debug-on-failure.js': '',
  'tests/e2e/fixtures/rules/a.md': '',
  'tests/e2e/tests/helpers/login-helper.js': '',
  'tests/unit/js/document-rules.test.js': "const { x } = await import('../../../app/src/plugins/bookmarks.js');\n",
  'docs/x.md': 'See `app/src/plugins/bookmarks.js` and plugins/bookmarks.js, not fastapi_app/plugins/bookmarks.js.\n',
  'docs/history/old.md': 'app/src/plugins/bookmarks.js\n',
};

describe('migrate-plugin-folders', () => {
  /** @type {string} */
  let root;
  const read = (/** @type {string} */ rel) => readFileSync(join(root, rel), 'utf-8');

  before(() => {
    root = mkdtempSync(join(tmpdir(), 'migrate-plugin-folders-'));
    writeTree(root, FIXTURE);
    migrate({ root, git: false });
  });

  after(() => rmSync(root, { recursive: true, force: true }));

  test('moves plugins, their own templates and tests, keeps shared templates', () => {
    for (const f of ['app/src/plugins/bookmarks/plugin.js', 'app/src/plugins/dialog/plugin.js',
      'app/src/plugins/bookmarks/bookmarks-dialog.html', 'app/src/plugins/bookmarks/bookmarks-dialog.types.js',
      'app/src/plugins/bookmarks/tests/e2e/bookmarks.spec.js', 'app/src/plugins/document-rules/tests/document-rules.test.js',
      'app/src/templates/dialog.html']) {
      assert.ok(existsSync(join(root, f)), f);
    }
    assert.ok(!existsSync(join(root, 'app/src/plugins/bookmarks.js')));
  });

  test('rewrites imports, template registrations and type imports', () => {
    const plugin = read('app/src/plugins/bookmarks/plugin.js');
    assert.match(plugin, /from '\.\/bookmarks-dialog\.types\.js'/);
    assert.match(plugin, /from '\.\.\/\.\.\/modules\/api\.js'/);
    assert.match(plugin, /from '\.\.\/dialog\/plugin\.js'/);
    assert.match(plugin, /registerTemplate\('bookmarks-dialog', new URL\('\.\/bookmarks-dialog\.html', import\.meta\.url\)\)/);
    assert.match(plugin, /registerTemplate\('dialog-template', 'dialog\.html'\)/, 'a shared template keeps its string path');
    assert.match(read('app/src/plugins/bookmarks/bookmarks-dialog.types.js'), /import\('\.\.\/\.\.\/ui\.js'\)/);
    assert.match(read('app/src/plugins.js'), /from '\.\/plugins\/bookmarks\/plugin\.js'/);
  });

  test('moved tests use # aliases, other tests and docs get the new paths', () => {
    const spec = read('app/src/plugins/bookmarks/tests/e2e/bookmarks.spec.js');
    assert.match(spec, /from '#e2e-fixtures\/debug-on-failure\.js'/);
    assert.match(spec, /from '#e2e-helpers\/login-helper\.js'/);
    assert.match(spec, /new URL\('\.\.\/\.\.\/\.\.\/\.\.\/\.\.\/\.\.\/tests\/e2e\/fixtures\/rules\/', import\.meta\.url\)/, 'no alias in new URL()');
    assert.match(spec, /@testCovers app\/src\/plugins\/bookmarks\/plugin\.js/);
    assert.match(read('app/src/plugins/document-rules/tests/document-rules.test.js'), /import\('\.\.\/\.\.\/bookmarks\/plugin\.js'\)/);
    assert.strictEqual(read('docs/x.md'),
      'See `app/src/plugins/bookmarks/plugin.js` and plugins/bookmarks/plugin.js, not fastapi_app/plugins/bookmarks.js.\n');
    assert.strictEqual(read('docs/history/old.md'), 'app/src/plugins/bookmarks.js\n', 'history is frozen');
  });

  test('a second run changes nothing, and old paths on a rebased branch are rewritten', () => {
    const before = ['app/src/plugins/bookmarks/plugin.js', 'app/src/plugins.js', 'docs/x.md'].map(read);
    assert.deepStrictEqual(planMoves(root).pending, []);
    writeTree(root, { 'app/src/modules/new.js': "import b from '../plugins/bookmarks.js';\n" });
    migrate({ root, git: false });
    assert.deepStrictEqual(['app/src/plugins/bookmarks/plugin.js', 'app/src/plugins.js', 'docs/x.md'].map(read), before);
    assert.strictEqual(read('app/src/modules/new.js'), "import b from '../plugins/bookmarks/plugin.js';\n");
  });

  test('rewritePaths matches whole paths only', () => {
    const moves = new Map([['app/src/plugins/info.js', 'app/src/plugins/info/plugin.js']]);
    assert.strictEqual(rewritePaths('/src/plugins/info.js plugins/info.json x/plugins/info.js', moves),
      '/src/plugins/info/plugin.js plugins/info.json x/plugins/info.js');
    assert.strictEqual(rewritePaths('[x](../../app/src/plugins/info.js)', moves),
      '[x](../../app/src/plugins/info/plugin.js)');
  });
});
