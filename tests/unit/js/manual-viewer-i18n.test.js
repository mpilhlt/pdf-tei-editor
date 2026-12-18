/**
 * The manual viewer shows the translation of a core page in the interface locale, if the page list
 * names one, and falls back to the English page.
 *
 * @testCovers app/src/modules/manual-viewer.js
 * @testCovers app/src/modules/manual-search-box.js
 */

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!DOCTYPE html><html><body><div id="c"></div></body></html>', { url: 'http://localhost/' });
global.window = /** @type {any} */ (dom.window);
global.document = dom.window.document;
global.Element = dom.window.Element;
global.HTMLElement = dom.window.HTMLElement;
global.Node = dom.window.Node;
global.NodeFilter = dom.window.NodeFilter;

/** @type {string[]} */
let requested = [];
/** @type {Record<string, string>} */
let files = {};
global.fetch = /** @type {any} */ (async (/** @type {string} */ url) => {
  requested.push(url);
  const body = files[url];
  return body === undefined
    ? { ok: false, status: 404, statusText: 'Not Found', text: async () => '' }
    : { ok: true, status: 200, statusText: 'OK', text: async () => body };
});

const { setLocale } = await import('../../../app/src/modules/i18n.js');
const { ManualViewer } = await import('../../../app/src/modules/manual-viewer.js');
const { loadManualIndex } = await import('../../../app/src/modules/manual-search-box.js');

const pages = [
  { path: 'index.md', title: 'Home', translations: { de: 'Startseite' } },
  { path: 'user-manual/a.md', title: 'A', translations: {} }
];

/**
 * @returns {InstanceType<typeof ManualViewer>}
 */
function makeViewer() {
  return new ManualViewer({
    container: /** @type {HTMLElement} */ (document.getElementById('c')),
    getDocsBases: async () => ['/docs'],
    getContributions: async () => [],
    getPages: async () => pages,
    onNavigate: () => {}
  });
}

describe('ManualViewer translations', () => {
  beforeEach(() => {
    requested = [];
    files = {
      '/docs/index.md': '# Home\n\n![x](images/x.png)',
      '/docs/i18n/de/index.md': '# Startseite',
      '/docs/user-manual/a.md': '# A'
    };
    setLocale('de');
  });

  it('fetches the translation of the interface locale; images resolve against the English page', async () => {
    const source = await makeViewer().fetchPage('index.md');
    assert.strictEqual(source.markdown, '# Startseite');
    assert.strictEqual(source.url, '/docs/index.md');
    assert.strictEqual(source.locale, 'de');
    assert.strictEqual(source.path, 'index.md');
  });

  it('fetches the English page when the page has no translation, without trying one', async () => {
    const source = await makeViewer().fetchPage('user-manual/a.md');
    assert.strictEqual(source.markdown, '# A');
    assert.strictEqual(source.locale, undefined);
    assert.deepStrictEqual(requested, ['/docs/user-manual/a.md']);
  });

  it('falls back to the English page when the listed translation cannot be fetched', async () => {
    delete files['/docs/i18n/de/index.md'];
    const source = await makeViewer().fetchPage('index.md');
    assert.strictEqual(source.markdown, '# Home\n\n![x](images/x.png)');
    assert.deepStrictEqual(requested, ['/docs/i18n/de/index.md', '/docs/index.md']);
  });

  it('shows English in the English locale and a requested language over the locale', async () => {
    setLocale('en');
    assert.strictEqual((await makeViewer().fetchPage('index.md')).markdown, '# Home\n\n![x](images/x.png)');
    assert.strictEqual((await makeViewer().fetchPage('index.md', 'de-AT')).markdown, '# Startseite');
  });

  it('marks the language of the rendered page', async () => {
    const viewer = makeViewer();
    await viewer.render('index.md');
    assert.strictEqual(document.getElementById('c')?.lang, 'de');
    await viewer.render('user-manual/a.md');
    assert.strictEqual(document.getElementById('c')?.lang, 'en');
  });

  it('indexes the translated pages under their translated titles', async () => {
    const viewer = makeViewer();
    const index = await loadManualIndex(viewer, pages, [], []);
    const titles = JSON.stringify(index);
    assert.match(titles, /Startseite/);
  });
});
