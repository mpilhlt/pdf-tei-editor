/**
 * The `locales` build step: collects the catalogs of the core and the frontend plugins and merges
 * them into one flat catalog per locale.
 *
 * @testCovers scripts/build/generate-locales.js
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { collectCatalogSources, buildCatalogs, renderComponentTranslations, pseudoLocalize } from '../../../scripts/build/generate-locales.js';

/** @type {string} */
let root;

/**
 * @param {string} rel
 * @param {string} content
 */
function write(rel, content) {
  const file = path.join(root, rel);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

describe('generate-locales', () => {
  before(() => {
    root = mkdtempSync(path.join(tmpdir(), 'locales-'));
    write('locales/en.json', JSON.stringify({ save: 'Save' }));
    write('locales/de.json', JSON.stringify({ save: 'Speichern' }));
    write('plugins/toolbar/plugin.js', '');
    write('plugins/toolbar/locales/en.json', JSON.stringify({ open: { label: 'Open' } }));
    write('plugins/toolbar/locales/pt-BR.json', JSON.stringify({ open: { label: 'Abrir' } }));
    write('plugins/no-catalog/plugin.js', '');
    // a folder without plugin.js is not a plugin
    write('plugins/stray/locales/en.json', JSON.stringify({ x: 'y' }));
  });

  after(() => rmSync(root, { recursive: true, force: true }));

  it('finds the core catalogs and those of plugins', () => {
    const sources = collectCatalogSources(root).map(s => `${s.namespace}/${s.locale}`);
    assert.deepStrictEqual(sources, ['common/de', 'common/en', 'toolbar/en', 'toolbar/pt-BR']);
  });

  it('merges them per locale, English first', () => {
    const catalogs = buildCatalogs(collectCatalogSources(root), file => readFileSync(file, 'utf-8'));
    assert.deepStrictEqual([...catalogs.keys()], ['en', 'de', 'pt-BR']);
    assert.deepStrictEqual(catalogs.get('en'), { 'common:save': 'Save', 'toolbar:open.label': 'Open' });
    assert.deepStrictEqual(catalogs.get('pt-BR'), { 'toolbar:open.label': 'Abrir' });
  });

  it('imports the Shoelace translations of the locales that Shoelace has, not English', () => {
    const module = renderComponentTranslations(['en', 'de', 'pt-BR', 'xx'], file => !file.endsWith('/xx.js'));
    assert.match(module, /import '@shoelace-style\/shoelace\/dist\/translations\/de\.js';/);
    assert.match(module, /import '@shoelace-style\/shoelace\/dist\/translations\/pt-br\.js';/);
    assert.doesNotMatch(module, /en\.js|xx\.js/);
  });

  it('pseudo-localizes letters, keeps placeholders and lengthens the text', () => {
    assert.strictEqual(pseudoLocalize('Save {{name}}'), '[Šåvé {{name}}··]');
  });

  it('fails on invalid JSON, a non-object file and a file name that is not a locale', () => {
    const source = { namespace: 'x', locale: 'en', file: path.join(root, 'x.json') };
    assert.throws(() => buildCatalogs([source], () => '{'), /x\.json/);
    assert.throws(() => buildCatalogs([source], () => '[]'), /must contain a JSON object/);
    write('plugins/bad/plugin.js', '');
    write('plugins/bad/locales/german.json', '{}');
    try {
      assert.throws(() => collectCatalogSources(root), /not a locale code/);
    } finally {
      rmSync(path.join(root, 'plugins/bad'), { recursive: true });
    }
  });
});
