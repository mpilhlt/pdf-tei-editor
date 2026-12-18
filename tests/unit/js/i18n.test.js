/**
 * Translation runtime: catalogs, lookup with fallbacks, plurals, interpolation, locale choice,
 * catalog loading and the translation of marked template elements.
 *
 * @testCovers app/src/modules/i18n.js
 */

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!DOCTYPE html><html><head></head><body></body></html>', { url: 'http://localhost/' });
global.window = /** @type {any} */ (dom.window);
global.document = dom.window.document;
global.Element = dom.window.Element;
global.Node = dom.window.Node;

const i18n = await import('../../../app/src/modules/i18n.js');
const { t, addCatalog, resetCatalogs, setLocale, resolveLocale, flattenCatalog, initI18n, translateElement,
  parseAttributeKeys, hasTranslation, getLocale, getAvailableLocales, getCachedLocale, cacheLocale,
  translateServerMessage, serverMessageKey } = i18n;

/**
 * @param {string} html
 * @returns {Element}
 */
function element(html) {
  const div = document.createElement('div');
  div.innerHTML = html;
  return /** @type {Element} */ (div.firstElementChild);
}

describe('i18n', () => {
  beforeEach(() => {
    resetCatalogs();
    addCatalog('en', {
      'common:save': 'Save',
      'common:greeting': 'Hello {{name}}',
      'trash:files_one': '{{count}} file',
      'trash:files_other': '{{count}} files',
      'common:only.english': 'English only'
    });
    addCatalog('de', {
      'common:save': 'Speichern',
      'trash:files_one': '{{count}} Datei',
      'trash:files_other': '{{count}} Dateien'
    });
  });

  describe('flattenCatalog', () => {
    it('joins nested keys with dots under the namespace', () => {
      assert.deepStrictEqual(flattenCatalog('toolbar', { save: { label: 'Save', tooltip: 'Save it' }, open: 'Open' }), {
        'toolbar:save.label': 'Save',
        'toolbar:save.tooltip': 'Save it',
        'toolbar:open': 'Open'
      });
    });

    it('rejects values that are not strings or objects', () => {
      assert.throws(() => flattenCatalog('x', /** @type {any} */ ({ a: 1 })), /"a" must be a string or an object/);
      assert.throws(() => flattenCatalog('x', /** @type {any} */ ({ a: ['b'] })), /"a" must be a string or an object/);
    });

    it('rejects keys with a colon', () => {
      assert.throws(() => flattenCatalog('x', { 'a:b': 'c' }), /contains ":"/);
    });
  });

  describe('t', () => {
    it('returns the message of the active locale', () => {
      setLocale('de');
      assert.strictEqual(t('common:save'), 'Speichern');
    });

    it('falls back to English, then to the key', () => {
      setLocale('de');
      assert.strictEqual(t('common:only.english'), 'English only');
      assert.strictEqual(t('common:missing'), 'common:missing');
    });

    it('falls back from a regional locale to its base language', () => {
      setLocale('de-AT');
      assert.strictEqual(t('common:save'), 'Speichern');
    });

    it('replaces placeholders and keeps those without a value', () => {
      assert.strictEqual(t('common:greeting', { name: 'Ada' }), 'Hello Ada');
      assert.strictEqual(t('common:greeting'), 'Hello {{name}}');
    });

    it('selects the plural form by count in the active locale', () => {
      assert.strictEqual(t('trash:files', { count: 1 }), '1 file');
      assert.strictEqual(t('trash:files', { count: 3 }), '3 files');
      setLocale('de');
      assert.strictEqual(t('trash:files', { count: 0 }), '0 Dateien');
    });

    it('uses the _other form when the plural category has no message', () => {
      addCatalog('pl', { 'trash:files_other': '{{count}} plików' });
      setLocale('pl');
      // Polish has the categories one, few, many, other
      assert.strictEqual(t('trash:files', { count: 3 }), '3 plików');
    });
  });

  describe('hasTranslation', () => {
    it('finds plain and plural-only keys', () => {
      assert.strictEqual(hasTranslation('common:save'), true);
      assert.strictEqual(hasTranslation('trash:files'), true);
      assert.strictEqual(hasTranslation('common:missing'), false);
    });
  });

  describe('resolveLocale', () => {
    it('takes the first available candidate, ignoring case and empty values', () => {
      assert.strictEqual(resolveLocale([null, '', 'fr', 'DE'], ['en', 'de']), 'de');
    });

    it('matches a regional candidate by its base language', () => {
      assert.strictEqual(resolveLocale(['de-CH'], ['en', 'de']), 'de');
    });

    it('prefers an exact regional match', () => {
      assert.strictEqual(resolveLocale(['pt-BR'], ['en', 'pt', 'pt-BR']), 'pt-BR');
    });

    it('falls back to English', () => {
      assert.strictEqual(resolveLocale(['fr', undefined], ['en', 'de']), 'en');
    });
  });

  describe('initI18n', () => {
    it('loads the index and the catalogs of the locale and its fallbacks, then sets <html lang>', async () => {
      resetCatalogs();
      /** @type {Record<string, any>} */
      const files = {
        '/locales/index.json': { locales: ['en', 'de'] },
        '/locales/en.json': { 'common:save': 'Save', 'common:close': 'Close' },
        '/locales/de.json': { 'common:save': 'Speichern' }
      };
      /** @type {string[]} */
      const requested = [];
      const locale = await initI18n({
        candidates: [null, 'de-DE'],
        fetchJson: async url => { requested.push(url); return files[url] ?? null; }
      });
      assert.strictEqual(locale, 'de');
      assert.strictEqual(getLocale(), 'de');
      assert.deepStrictEqual(getAvailableLocales(), ['en', 'de']);
      assert.deepStrictEqual(requested, ['/locales/index.json', '/locales/de.json', '/locales/en.json']);
      assert.strictEqual(t('common:save'), 'Speichern');
      assert.strictEqual(t('common:close'), 'Close');
      assert.strictEqual(document.documentElement.lang, 'de');
    });

    it('adds the server catalogs of the locale and its fallbacks', async () => {
      resetCatalogs();
      /** @type {string[]} */
      const serverRequests = [];
      await initI18n({
        candidates: ['de'],
        fetchJson: async url => (url.endsWith('index.json') ? { locales: ['en', 'de'] } : {}),
        loadServerCatalog: async locale => {
          serverRequests.push(locale);
          if (locale === 'en') throw new Error('offline');
          return { 'server:files.not_found': 'Datei nicht gefunden' };
        }
      });
      assert.deepStrictEqual(serverRequests, ['de', 'en']);
      assert.strictEqual(t('server:files.not_found'), 'Datei nicht gefunden');
    });

    it('offers the locales of the server and loads a locale that only the server has', async () => {
      resetCatalogs();
      const locale = await initI18n({
        candidates: ['pl'],
        fetchJson: async url => (url.endsWith('index.json') ? { locales: ['en', 'de'] } : null),
        loadServerLocales: async () => ({ locales: ['en', 'de', 'pl'] }),
        loadServerCatalog: async locale => (locale === 'pl' ? { 'common:save': 'Zapisz' } : {})
      });
      assert.strictEqual(locale, 'pl');
      assert.deepStrictEqual(getAvailableLocales(), ['en', 'de', 'pl']);
      assert.strictEqual(t('common:save'), 'Zapisz');
    });

    it('keeps the generated locales when the server list cannot be loaded', async () => {
      resetCatalogs();
      const locale = await initI18n({
        candidates: ['de'],
        fetchJson: async url => (url.endsWith('index.json') ? { locales: ['en', 'de'] } : {}),
        loadServerLocales: async () => { throw new Error('offline'); }
      });
      assert.strictEqual(locale, 'de');
      assert.deepStrictEqual(getAvailableLocales(), ['en', 'de']);
    });

    it('stays in English without generated catalogs', async () => {
      resetCatalogs();
      const locale = await initI18n({ candidates: ['de'], fetchJson: async () => null });
      assert.strictEqual(locale, 'en');
      assert.strictEqual(t('common:save'), 'common:save');
    });
  });

  describe('cached locale', () => {
    it('stores and reads the locale, and tolerates a failing storage', () => {
      /** @type {Record<string, string>} */
      const data = {};
      const storage = { getItem: (/** @type {string} */ k) => data[k] ?? null, setItem: (/** @type {string} */ k, /** @type {string} */ v) => { data[k] = v; } };
      assert.strictEqual(getCachedLocale(storage), null);
      cacheLocale('de', storage);
      assert.strictEqual(getCachedLocale(storage), 'de');
      const failing = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
      assert.strictEqual(getCachedLocale(failing), null);
      assert.doesNotThrow(() => cacheLocale('de', failing));
    });
  });

  describe('translateElement', () => {
    beforeEach(() => setLocale('de'));

    it('translates marked text and keeps child elements', () => {
      const button = element('<sl-button data-i18n="common:save"><sl-icon slot="prefix" name="save"></sl-icon>Save</sl-button>');
      translateElement(button);
      assert.strictEqual(button.textContent, 'Speichern');
      assert.ok(button.querySelector('sl-icon[slot="prefix"]'));
    });

    it('appends the text to an element without text', () => {
      const span = element('<span data-i18n="common:save"></span>');
      translateElement(span);
      assert.strictEqual(span.textContent, 'Speichern');
    });

    it('translates attributes of any name in descendants', () => {
      const root = element('<div><sl-input data-i18n-attr="label=common:save; help-text=common:only.english"></sl-input></div>');
      translateElement(root);
      const input = /** @type {Element} */ (root.querySelector('sl-input'));
      assert.strictEqual(input.getAttribute('label'), 'Speichern');
      assert.strictEqual(input.getAttribute('help-text'), 'English only');
    });

    it('fills placeholders and plural forms from data-i18n-params', () => {
      addCatalog('de', { 'common:files_one': '{{count}} Datei in {{name}}', 'common:files_other': '{{count}} Dateien in {{name}}' });
      const span = element(`<span data-i18n="common:files" data-i18n-attr="title=common:files" data-i18n-params='{"count": 2, "name": "A"}'>2 files in A</span>`);
      translateElement(span);
      assert.strictEqual(span.textContent, '2 Dateien in A');
      assert.strictEqual(span.getAttribute('title'), '2 Dateien in A');
      const invalid = element(`<span data-i18n="common:save" data-i18n-params="not json">Save</span>`);
      translateElement(invalid);
      assert.strictEqual(invalid.textContent, 'Speichern');
    });

    it('keeps the template text when no locale has the key', () => {
      const span = element('<span data-i18n="common:missing" title="Old" data-i18n-attr="title=common:missing">Old</span>');
      translateElement(span);
      assert.strictEqual(span.textContent, 'Old');
      assert.strictEqual(span.getAttribute('title'), 'Old');
    });
  });

  describe('translateServerMessage', () => {
    beforeEach(() => {
      addCatalog('de', { 'server:files.not_found': 'Datei {{file_id}} nicht gefunden', 'plugin.review_queue:empty': 'Leer' });
      setLocale('de');
    });

    it('translates the code with its parameters', () => {
      assert.strictEqual(translateServerMessage({ code: 'files.not_found', params: { file_id: 'x' }, message: 'File not found: x' }), 'Datei x nicht gefunden');
      assert.strictEqual(translateServerMessage({ code: 'plugin.review_queue:empty', message: 'Empty' }), 'Leer');
    });

    it('falls back to the English message, then to the code', () => {
      assert.strictEqual(translateServerMessage({ code: 'document_text_changed', message: 'The text changed' }), 'The text changed');
      assert.strictEqual(translateServerMessage({ code: 'files.unknown' }), 'files.unknown');
    });

    it('maps codes without a namespace to the server namespace', () => {
      assert.strictEqual(serverMessageKey('a.b'), 'server:a.b');
      assert.strictEqual(serverMessageKey('plugin.x:a'), 'plugin.x:a');
    });
  });

  describe('parseAttributeKeys', () => {
    it('parses name=key pairs and skips malformed parts', () => {
      assert.deepStrictEqual(parseAttributeKeys(' label = a:b ;;=x:y; nokey ; title=c:d.e '), [['label', 'a:b'], ['title', 'c:d.e']]);
    });
  });
});
