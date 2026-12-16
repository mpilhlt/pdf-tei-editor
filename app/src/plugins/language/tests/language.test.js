/**
 * The language plugin: the submenu of available locales, choosing a locale and applying the
 * user's preference after a login.
 *
 * @testCovers app/src/plugins/language/plugin.js
 */

import { describe, it, beforeEach, mock } from 'node:test';
import assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { readFile } from 'fs/promises';
import { fileURLToPath } from 'url';

// development mode: registerTemplate() fetches the template, served here from the source tree
const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { url: 'http://localhost/?dev' });
const appDir = fileURLToPath(new URL('../../../../', import.meta.url));
global.fetch = /** @type {any} */ (async (/** @type {string} */ url) => {
  // the path of a module-relative URL: under file:// it is already absolute
  const urlPath = String(url);
  const body = await readFile(urlPath.startsWith(appDir) ? urlPath : appDir + urlPath.replace(/^\//, ''), 'utf-8');
  return { ok: true, status: 200, text: async () => body, json: async () => JSON.parse(body) };
});
global.window = /** @type {any} */ (dom.window);
global.document = dom.window.document;
global.Element = dom.window.Element;
global.HTMLElement = dom.window.HTMLElement;
global.Document = dom.window.Document;
global.Node = dom.window.Node;
/** @type {Record<string, string>} */
const store = {};
global.localStorage = /** @type {any} */ ({
  getItem: (/** @type {string} */ key) => store[key] ?? null,
  setItem: (/** @type {string} */ key, /** @type {string} */ value) => { store[key] = value; },
  removeItem: (/** @type {string} */ key) => { delete store[key]; },
  clear: () => { Object.keys(store).forEach(k => delete store[k]); }
});

mock.module('../../../ui.js', { exports: { default: {}, updateUi: () => {} } });

const { default: PluginManager } = await import('../../../modules/plugin-manager.js');
const { default: StateManager } = await import('../../../modules/state-manager.js');
const { Application } = await import('../../../modules/application.js');
const i18n = await import('../../../modules/i18n.js');
const { LanguagePlugin, nativeLanguageName } = await import('../plugin.js');

/**
 * @typedef {object} Harness
 * @property {InstanceType<typeof LanguagePlugin>} plugin
 * @property {Array<[string, any]>} stored - Calls of userPreferencesSet
 * @property {{ count: number }} reloads
 */

/**
 * @param {object} [options]
 * @param {any} [options.preference] - Value returned by userPreferencesGet
 * @param {object | null} [options.user]
 * @returns {Promise<Harness>}
 */
async function makePlugin({ preference = null, user = { username: 'u' } } = {}) {
  const app = new Application(new PluginManager(), new StateManager());
  const plugin = new LanguagePlugin(app.getPluginContext());
  /** @type {Array<[string, any]>} */
  const stored = [];
  const client = {
    apiClient: {
      userPreferencesGet: async () => ({ key: i18n.LOCALE_PREFERENCE_KEY, value: preference }),
      userPreferencesSet: async (/** @type {string} */ key, /** @type {any} */ body) => { stored.push([key, body]); return { key, value: body.value }; }
    }
  };
  const logger = { info: () => {}, warn: () => {}, debug: () => {}, error: () => {} };
  /** @type {Record<string, any>} */
  const deps = { client, logger };
  plugin.getDependency = /** @type {any} */ ((/** @type {string} */ name) => deps[name]);
  Object.defineProperty(plugin, 'state', { get: () => ({ user }), configurable: true });
  const reloads = { count: 0 };
  plugin.reload = () => { reloads.count++; };
  await plugin.install(/** @type {any} */ ({}));
  return { plugin, stored, reloads };
}

describe('language plugin', () => {
  beforeEach(() => {
    global.localStorage.clear();
    i18n.resetCatalogs();
    i18n.setAvailableLocales(['en', 'de']);
    i18n.setLocale('en');
  });

  it('lists the available locales by their native names, the active one checked', async () => {
    const { plugin } = await makePlugin();
    const [contribution] = plugin['toolbar.menuItems']();
    const items = [...contribution.element.querySelectorAll('sl-menu[slot="submenu"] sl-menu-item')];
    assert.deepStrictEqual(items.map(i => [i.getAttribute('value'), i.textContent, i.hasAttribute('checked')]), [
      ['en', 'English', true],
      ['de', 'Deutsch', false]
    ]);
    assert.strictEqual(contribution.section, 'account');
  });

  it('stores a chosen locale for the user and the browser, then reloads', async () => {
    const { plugin, stored, reloads } = await makePlugin();
    await plugin.chooseLocale('de');
    assert.deepStrictEqual(stored, [[i18n.LOCALE_PREFERENCE_KEY, { value: 'de' }]]);
    assert.strictEqual(i18n.getCachedLocale(), 'de');
    assert.strictEqual(reloads.count, 1);
  });

  it('does not store a preference without a logged-in user', async () => {
    const { plugin, stored, reloads } = await makePlugin({ user: null });
    await plugin.chooseLocale('de');
    assert.deepStrictEqual(stored, []);
    assert.strictEqual(i18n.getCachedLocale(), 'de');
    assert.strictEqual(reloads.count, 1);
  });

  it('does nothing when the active locale is chosen', async () => {
    const { plugin, stored, reloads } = await makePlugin();
    await plugin.chooseLocale('en');
    assert.deepStrictEqual(stored, []);
    assert.strictEqual(reloads.count, 0);
  });

  it('applies a differing preference after login', async () => {
    const { plugin, reloads } = await makePlugin({ preference: 'de-AT' });
    await plugin.applyPreference();
    assert.strictEqual(i18n.getCachedLocale(), 'de');
    assert.strictEqual(reloads.count, 1);
  });

  it('ignores a preference that is unset, active or has no catalog', async () => {
    for (const preference of [null, 'en', 'fr', 42]) {
      const { plugin, reloads } = await makePlugin({ preference });
      await plugin.applyPreference();
      assert.strictEqual(reloads.count, 0, `preference ${preference}`);
    }
    assert.strictEqual(i18n.getCachedLocale(), null);
  });

  it('names unknown locales by their code', () => {
    assert.strictEqual(nativeLanguageName('xx-invalid-'), 'xx-invalid-');
  });
});
