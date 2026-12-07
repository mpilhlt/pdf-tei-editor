/**
 * Unit tests for the build steps that accept both plugin layouts (#1113): `plugins/<name>.js`
 * and `plugins/<name>/plugin.js`, with templates registered as module-relative URLs and the
 * tests of plugins excluded from every source scan.
 * @testCovers scripts/build/lib/plugin-files.js
 * @testCovers scripts/build/bundle-templates.js
 * @testCovers scripts/build/generate-ui-types.js
 * @testCovers scripts/build/lib/plugin-deps.js
 */

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import {
  isPluginTestPath, listPluginEntries, listRegisteredModules, listSourceFiles, pluginNameOfPath,
} from '../../../scripts/build/lib/plugin-files.js';
import { collectTemplates, parseTemplateRegistrations } from '../../../scripts/build/bundle-templates.js';
import { collectPluginDeps } from '../../../scripts/build/lib/plugin-deps.js';
import { projectRoot } from '../../../scripts/build/lib/paths.js';

/**
 * Write files below a directory.
 * @param {string} root
 * @param {Record<string, string>} files - Relative path -> content
 */
function writeTree(root, files) {
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), content);
  }
}

const pluginSource = (/** @type {string} */ name, /** @type {string} */ body = '') =>
  `import { Plugin } from '../modules/plugin-base.js';\n${body}\nexport default class P extends Plugin {\n  constructor(context) { super(context, { name: '${name}', deps: ['logger'] }); }\n}\n`;

/** A project with a flat plugin, a folder plugin and a flat plugin with a tests folder */
const FIXTURE = {
  'app/src/plugins/flat.js': pluginSource('flat', "await registerTemplate('flat-dialog', 'flat-dialog.html');"),
  'app/src/plugins/folder/plugin.js': pluginSource('folder', [
    "await registerTemplate('folder-popup', new URL('./popup.html', import.meta.url));",
    "await registerTemplate(\n  'folder-panel',\n  new URL('./parts/panel.html', import.meta.url),\n);",
  ].join('\n')).replace('../modules/', '../../modules/'),
  'app/src/plugins/folder/popup.html': '<div name="popupBody"><sl-button name="close"></sl-button></div>\n',
  'app/src/plugins/folder/parts/panel.html': '<div name="panel"></div>',
  'app/src/plugins/folder/helper.js': '/**\n * @registerModule\n */\nexport const x = 1;\n',
  'app/src/plugins/folder/tests/folder.test.js': "registerTemplate('test-only', new URL('./missing.html', import.meta.url));\n",
  'app/src/plugins/folder/tests/fixture.html': '<div name="fixture"></div>',
  'app/src/plugins/withtests.js': pluginSource('withtests'),
  'app/src/plugins/withtests/tests/withtests.test.js': '// test\n',
  'app/src/modules/plugin-base.js': 'export class Plugin {}\n',
  'app/src/modules/application.js': 'export class Application {\n  static coreDeps = [];\n}\n',
  'app/src/modules/tool.js': '/** @registerModule */\nexport default {};\n',
  'app/src/templates/flat-dialog.html': '<sl-dialog name="flatDialog"><sl-button name="ok"></sl-button></sl-dialog>',
  'app/src/generated/plugin-registry.js': "registerTemplate('generated', 'nothing.html');\n",
  'app/src/app.js': '',
  'app/src/plugins.js': '',
};

describe('plugin layouts', () => {
  /** @type {string} */
  let root;
  /** @type {string} */
  let src;

  before(() => {
    root = mkdtempSync(join(tmpdir(), 'plugin-layouts-'));
    src = join(root, 'app', 'src');
    writeTree(root, FIXTURE);
  });

  after(() => rmSync(root, { recursive: true, force: true }));

  test('listPluginEntries finds both layouts by name and ignores folders without plugin.js', () => {
    const entries = listPluginEntries(join(src, 'plugins'));
    assert.deepStrictEqual(entries.map(e => [e.name, e.relPath, e.layout]), [
      ['flat', 'flat.js', 'flat'],
      ['folder', 'folder/plugin.js', 'folder'],
      ['withtests', 'withtests.js', 'flat'],
    ]);
  });

  test('listPluginEntries rejects a plugin in both layouts', () => {
    const dir = mkdtempSync(join(tmpdir(), 'plugin-layouts-both-'));
    try {
      writeTree(dir, { 'x.js': '', 'x/plugin.js': '' });
      assert.throws(() => listPluginEntries(dir), /'x' exists in both layouts/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('the tests of plugins are not sources', () => {
    assert.ok(isPluginTestPath('app/src/plugins/folder/tests/folder.test.js'));
    assert.ok(isPluginTestPath('app/src/plugins/folder/tests'));
    assert.ok(!isPluginTestPath('app/src/plugins/folder/plugin.js'));
    assert.ok(!isPluginTestPath('tests/unit/js/x.test.js'));
    const files = listSourceFiles(src, ['.js', '.html']).map(f => relative(root, f).replace(/\\/g, '/'));
    assert.ok(files.includes('app/src/plugins/folder/parts/panel.html'));
    assert.ok(!files.some(f => f.includes('/tests/')), files.join(', '));
    assert.ok(!files.some(f => f.includes('/generated/')), files.join(', '));
  });

  test('pluginNameOfPath maps flat files and every file in a plugin folder', () => {
    assert.strictEqual(pluginNameOfPath('flat.js'), 'flat');
    assert.strictEqual(pluginNameOfPath('folder/plugin.js'), 'folder');
    assert.strictEqual(pluginNameOfPath('folder/parts/panel.html'), 'folder');
    assert.strictEqual(pluginNameOfPath('../modules/x.js'), null);
  });

  test('listRegisteredModules includes modules in plugin folders, not plugin.js or tests', () => {
    assert.deepStrictEqual(listRegisteredModules(src).map(m => m.name), ['helper', 'tool']);
  });

  test('collectPluginDeps reads plugins in both layouts', () => {
    const deps = collectPluginDeps({ root });
    assert.deepStrictEqual(Object.keys(deps.plugins).sort(), ['flat', 'folder', 'withtests']);
    assert.strictEqual(deps.plugins.folder.file, 'app/src/plugins/folder/plugin.js');
    assert.deepStrictEqual(deps.modules, ['helper', 'tool']);
  });

  test('parseTemplateRegistrations reads string and module-relative URL forms in source order', () => {
    const source = [
      "registerTemplate('a', 'a.html')",
      "registerTemplate(\"b\", new URL('./b.html', import.meta.url))",
      "registerTemplate('c', '<div></div>')",
      "registerTemplate('d', someVariable)",
    ].join('\n');
    assert.deepStrictEqual(parseTemplateRegistrations(source, '/x/y.js').map(r => [r.id, r.kind, r.pathOrHtml]), [
      ['a', 'string', 'a.html'],
      ['b', 'url', './b.html'],
      ['c', 'string', '<div></div>'],
    ]);
  });

  test('collectTemplates bundles templates of both layouts and skips plugin tests and generated files', async () => {
    const { templates, errors } = await collectTemplates({ appSrcDir: src });
    assert.deepStrictEqual(errors, []);
    assert.deepStrictEqual(Object.keys(templates).sort(), ['flat-dialog', 'folder-panel', 'folder-popup']);
    assert.strictEqual(templates['folder-popup'], '<div name="popupBody"><sl-button name="close"></sl-button></div>');
    assert.strictEqual(templates['folder-panel'], '<div name="panel"></div>');
  });

  test('collectTemplates rejects a duplicate template ID and reports missing files', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'plugin-layouts-dup-'));
    try {
      writeTree(dir, {
        'app/src/plugins/a.js': "registerTemplate('same', '<div></div>');\n",
        'app/src/plugins/b/plugin.js': "registerTemplate('same', new URL('./b.html', import.meta.url));\nregisterTemplate('gone', new URL('./gone.html', import.meta.url));\n",
        'app/src/plugins/b/b.html': '<div></div>',
      });
      const { errors } = await collectTemplates({ appSrcDir: join(dir, 'app', 'src') });
      assert.strictEqual(errors.length, 2, errors.join('\n'));
      assert.match(errors[0], /'same' is registered twice: in app\/src\/plugins\/a\.js and in app\/src\/plugins\/b\/plugin\.js/);
      assert.match(errors[1], /'gone'.*app\/src\/plugins\/b\/gone\.html/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('generate-ui-types writes type files next to the templates of plugin folders, and --check detects drift', () => {
    const script = join(projectRoot, 'scripts', 'build', 'generate-ui-types.js');
    const check = () => spawnSync(process.execPath, [script, '--check', '--root', root], { encoding: 'utf-8' });

    assert.strictEqual(check().status, 1, 'missing type files are reported');
    execFileSync(process.execPath, [script, '--root', root], { encoding: 'utf-8' });
    assert.ok(existsSync(join(src, 'templates', 'flat-dialog.types.js')));
    const popupTypes = join(src, 'plugins', 'folder', 'popup.types.js');
    const popup = readFileSync(popupTypes, 'utf-8');
    assert.match(popup, /@typedef \{object\} popupBodyPart/);
    assert.match(popup, /import\('\.\.\/\.\.\/ui\.js'\)\.SlButton/, 'the ui.js path is relative to the plugin folder');
    assert.match(readFileSync(join(src, 'templates', 'flat-dialog.types.js'), 'utf-8'), /import\('\.\.\/ui\.js'\)\.SlButton/);
    assert.ok(existsSync(join(src, 'plugins', 'folder', 'parts', 'panel.types.js')) === false, 'only plugins/<name>/*.html');
    assert.ok(!existsSync(join(src, 'plugins', 'folder', 'tests', 'fixture.types.js')), 'tests are not scanned');
    const ok = check();
    assert.strictEqual(ok.status, 0, ok.stderr);

    writeFileSync(popupTypes, readFileSync(popupTypes, 'utf-8') + '// edited\n');
    const drift = check();
    assert.strictEqual(drift.status, 1);
    assert.match(drift.stderr, /app\/src\/plugins\/folder\/popup\.types\.js \(outdated\)/);
  });
});
