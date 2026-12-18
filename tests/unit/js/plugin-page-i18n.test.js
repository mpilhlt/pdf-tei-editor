/**
 * Unit tests for `window.pteI18n`, the translation of backend plugin pages that the sandbox client
 * script provides (`_I18N_SCRIPT` in fastapi_app/lib/plugins/plugin_tools.py).
 *
 * @testCovers fastapi_app/lib/plugins/plugin_tools.py
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'fs';
import path from 'path';
import { JSDOM } from 'jsdom';
import { projectRoot } from '../../../scripts/build/lib/paths.js';

/** The script as the server sends it, read from plugin_tools.py */
function i18nScript() {
  const source = readFileSync(path.join(projectRoot, 'fastapi_app', 'lib', 'plugins', 'plugin_tools.py'), 'utf8');
  const start = source.indexOf('_I18N_SCRIPT = r"""') + '_I18N_SCRIPT = r"""'.length;
  const end = source.indexOf('"""', start);
  const pathMatch = /I18N_CATALOG_PATH = "([^"]+)"/.exec(source);
  assert.ok(start > 20 && end > start && pathMatch, 'the script is found in plugin_tools.py');
  return source.slice(start, end).replace('__I18N_CATALOG_PATH__', `'${pathMatch[1]}'`);
}

/** Catalogs of the fake server, per locale */
const CATALOGS = {
  en: {
    'plugin.demo:title': 'Title',
    'plugin.demo:placeholder': 'Type here',
    'plugin.demo:items_one': '{{count}} item',
    'plugin.demo:items_other': '{{count}} items',
    'plugin.demo:only_english': 'English only',
    'server:demo.error': 'Error {{name}}'
  },
  de: {
    'plugin.demo:title': 'Titel',
    'plugin.demo:placeholder': 'Hier tippen',
    'plugin.demo:items_one': '{{count}} Eintrag',
    'plugin.demo:items_other': '{{count}} Einträge',
    'server:demo.error': 'Fehler {{name}}'
  }
};

/**
 * Load a page with the script.
 * @param {string} openerLang - `<html lang>` of the application window
 * @returns {Promise<{window: any, requested: string[]}>}
 */
async function loadPage(openerLang) {
  const dom = new JSDOM(`<!DOCTYPE html><html><head><title data-i18n="plugin.demo:title">Title</title></head><body>
    <h1 data-i18n="plugin.demo:title">Title</h1>
    <label><span data-i18n="plugin.demo:missing">Kept</span><input data-i18n-attr="placeholder=plugin.demo:placeholder" placeholder="Type here"></label>
    <button data-i18n="plugin.demo:title"><i class="icon"></i>Title</button>
    <p id="count" data-i18n="plugin.demo:items" data-i18n-params='{"count": 3}'>3 items</p>
  </body></html>`, { runScripts: 'outside-only', url: 'http://localhost/api/plugins/demo/view' });
  const { window } = dom;
  /** @type {string[]} */
  const requested = [];
  window.fetch = async (/** @type {string} */ url) => {
    requested.push(url);
    const locale = decodeURIComponent(url.split('/').pop() ?? '');
    return { ok: true, json: async () => CATALOGS[locale] ?? {} };
  };
  Object.defineProperty(window, 'parent', { value: { document: { documentElement: { lang: openerLang } } } });
  window.eval(i18nScript());
  await window.pteI18n.ready;
  return { window, requested };
}

describe('pteI18n of plugin pages', () => {
  it('takes the locale of the application window and translates the marked elements', async () => {
    const { window, requested } = await loadPage('de-AT');
    const { document, pteI18n } = window;
    assert.deepStrictEqual(requested, ['/api/v1/i18n/catalogs/de-AT', '/api/v1/i18n/catalogs/de', '/api/v1/i18n/catalogs/en']);
    assert.strictEqual(pteI18n.locale, 'de');
    assert.strictEqual(document.documentElement.lang, 'de');
    assert.strictEqual(document.title, 'Titel');
    assert.strictEqual(document.querySelector('h1').textContent, 'Titel');
    assert.strictEqual(document.querySelector('input').getAttribute('placeholder'), 'Hier tippen');
    assert.strictEqual(document.querySelector('span').textContent, 'Kept', 'text without a message stays');
    const button = document.querySelector('button');
    assert.strictEqual(button.textContent, 'Titel');
    assert.ok(button.querySelector('i.icon'), 'child elements stay');
    assert.strictEqual(document.getElementById('count').textContent, '3 Einträge', 'plural key with data-i18n-params');
  });

  it('translates with plural forms, placeholders and the English fallback', async () => {
    const { window } = await loadPage('de');
    const { t, hasTranslation } = window.pteI18n;
    assert.strictEqual(t('plugin.demo:items', { count: 1 }), '1 Eintrag');
    assert.strictEqual(t('plugin.demo:items', { count: 3 }), '3 Einträge');
    assert.strictEqual(t('plugin.demo:only_english'), 'English only');
    assert.strictEqual(t('plugin.demo:unknown'), 'plugin.demo:unknown');
    assert.strictEqual(hasTranslation('plugin.demo:unknown'), false);
  });

  it('translates server messages with a code and keeps other details', async () => {
    const { window } = await loadPage('de');
    const { translateServerMessage } = window.pteI18n;
    assert.strictEqual(translateServerMessage({ code: 'demo.error', params: { name: 'X' }, message: 'Error X' }), 'Fehler X');
    assert.strictEqual(translateServerMessage({ code: 'other.code', message: 'English text' }), 'English text');
    assert.strictEqual(translateServerMessage('Plain detail'), 'Plain detail');
    assert.strictEqual(translateServerMessage(undefined), '');
  });

  it('falls back to English for a locale without catalogs', async () => {
    const { window } = await loadPage('fr');
    assert.strictEqual(window.pteI18n.locale, 'en');
    assert.strictEqual(window.document.querySelector('h1').textContent, 'Title');
  });
});
