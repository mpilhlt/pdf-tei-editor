/**
 * The translation catalog check: key uses in the code, catalogs against English, and the check of
 * this repository, which fails the unit tests when a used key has no English message.
 *
 * @testCovers scripts/build/check-i18n.js
 * @testCovers *locales/*.json
 * @testCovers app/src/*
 * @testCovers fastapi_app/*
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { findKeyUses, checkCatalogs, placeholders, baseKey, checkProject, checkPlugins, findPluginDirs, backendPluginId } from '../../../scripts/build/check-i18n.js';

describe('check-i18n', () => {
  describe('findKeyUses', () => {
    it('finds literal keys in JavaScript', () => {
      const js = `notify(t('trash:emptied', { count })); if (hasTranslation("common:ok")) x(); t(\`toolbar:\${name}\`); t('no-namespace')`;
      assert.deepStrictEqual(findKeyUses(js, 'js'), ['trash:emptied', 'common:ok']);
    });

    it('finds marker attributes in templates', () => {
      const html = '<sl-input data-i18n="a:b" data-i18n-attr="label=a:c; help-text = a:d"></sl-input>';
      assert.deepStrictEqual(findKeyUses(html, 'html'), ['a:b', 'a:c', 'a:d']);
    });

    it('finds marks and t() calls in Python strings', () => {
      const py = `html = f'<th data-i18n="plugin.x:col">Col</th><td data-i18n="{NAMESPACE}:{key}"></td>'\nscript = "pteI18n.t('plugin.x:msg')"`;
      assert.deepStrictEqual(findKeyUses(py, 'py'), ['plugin.x:msg', 'plugin.x:col']);
    });

    it('finds message codes in Python', () => {
      const py = `raise user_error(404, "files.not_found", file_id=x)\nm = user_message('plugin.review-queue:empty')\nuser_error(status, code)`;
      assert.deepStrictEqual(findKeyUses(py, 'py'), ['server:files.not_found', 'plugin.review-queue:empty']);
    });
  });

  describe('checkCatalogs', () => {
    const catalogs = new Map([
      ['en', { 'a:greeting': 'Hello {{name}}', 'a:files_one': '{{count}} file', 'a:files_other': '{{count}} files', 'a:unused': 'x' }],
      ['de', { 'a:greeting': 'Hallo {{nom}}', 'a:extra': 'y' }],
      ['pl', { 'a:files_few': '{{count}} pliki', 'a:files_other': '{{count}} plików', 'a:greeting': 'Cześć {{name}}' }]
    ]);

    it('reports used keys, keys of other locales and placeholders that do not match English', () => {
      const { errors } = checkCatalogs(catalogs, [
        { key: 'a:greeting', file: 'x.js' },
        { key: 'a:files', file: 'x.js' },
        { key: 'a:missing', file: 'y.js' }
      ]);
      assert.deepStrictEqual(errors, [
        'y.js: "a:missing" has no English message',
        'de: "a:greeting" has the placeholders {nom}, English {name}',
        'de: "a:extra" has no English message'
      ]);
    });

    it('lists unused and untranslated keys without failing', () => {
      const { unused, untranslated } = checkCatalogs(catalogs, [{ key: 'a:greeting', file: 'x.js' }, { key: 'a:files', file: 'x.js' }]);
      assert.deepStrictEqual(unused, ['a:unused']);
      assert.deepStrictEqual(untranslated.de, ['a:files_one', 'a:files_other', 'a:unused']);
      assert.deepStrictEqual(untranslated.pl, ['a:unused']);
    });
  });

  it('extracts placeholders and plural bases', () => {
    assert.deepStrictEqual(placeholders('{{b}} {{ a }} {{b}}'), ['a', 'b']);
    assert.strictEqual(baseKey('x:files_other'), 'x:files');
    assert.strictEqual(baseKey('x:other_files'), 'x:other_files');
  });

  it('finds no errors in this repository', () => {
    assert.deepStrictEqual(checkProject().errors, []);
  });

  it('checks backend plugins outside the repository against the core catalogs', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'check-i18n-'));
    try {
      const pkg = path.join(root, 'plugins', 'example', 'src', 'pte_plugin_example');
      mkdirSync(path.join(pkg, 'locales'), { recursive: true });
      mkdirSync(path.join(pkg, 'extensions'));
      mkdirSync(path.join(pkg, 'tests'));
      mkdirSync(path.join(root, 'archived', 'old'), { recursive: true });
      writeFileSync(path.join(root, 'archived', 'old', 'plugin.py'), '');
      writeFileSync(path.join(pkg, 'plugin.py'), 'def metadata(self):\n    return {"id": "example"}\n    raise user_error(400, "plugin.example:bad_input")\n');
      writeFileSync(path.join(pkg, 'extensions', 'example.js'), "t('plugin.example:title'); t('common:cancel'); t('plugin.example:missing')");
      writeFileSync(path.join(pkg, 'tests', 'example.test.js'), "t('plugin.example:only_in_tests')");
      writeFileSync(path.join(pkg, 'locales', 'en.json'), JSON.stringify({ title: 'Example', bad_input: 'Bad input', spare: 'Spare' }));
      writeFileSync(path.join(pkg, 'locales', 'de.json'), JSON.stringify({ title: 'Beispiel', bad_input: 'Falsch {{x}}' }));

      assert.deepStrictEqual(findPluginDirs(root), [pkg]);
      const result = checkPlugins(root);
      assert.deepStrictEqual(result.errors, [
        'plugins/example/src/pte_plugin_example/extensions/example.js: "plugin.example:missing" has no English message',
        'de: "plugin.example:bad_input" has the placeholders {x}, English {}'
      ]);
      assert.deepStrictEqual(result.unused, ['plugin.example:spare']);
      assert.deepStrictEqual(result.untranslated, { de: ['plugin.example:spare'] });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('reads the plugin id from a literal, a constant or the entry point', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'check-i18n-id-'));
    try {
      const write = (/** @type {string} */ dir, /** @type {string} */ py) => {
        mkdirSync(dir, { recursive: true });
        writeFileSync(path.join(dir, 'plugin.py'), py);
        return dir;
      };
      const literal = write(path.join(root, 'a'), 'ROLES = [{"id": "role"}]\ndef metadata(self):\n    return {"id": "literal-id"}\n');
      const constant = write(path.join(root, 'b'), 'PLUGIN_ID: str = "constant-id"\ndef metadata(self):\n    return {"id": PLUGIN_ID}\n');
      const pkg = path.join(root, 'plugins', 'c');
      const entry = write(path.join(pkg, 'src', 'pte_plugin_c'), 'def metadata(self):\n    return {"id": imported_id()}\n');
      writeFileSync(path.join(pkg, 'pyproject.toml'), '[project]\nname = "pte-plugin-c"\n\n[project.entry-points."pte.plugins"]\nentry-id = "pte_plugin_c"\n');
      assert.strictEqual(backendPluginId(literal), 'literal-id');
      assert.strictEqual(backendPluginId(constant), 'constant-id');
      assert.strictEqual(backendPluginId(entry), 'entry-id');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
