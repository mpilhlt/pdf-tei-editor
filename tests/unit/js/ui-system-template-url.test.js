#!/usr/bin/env node

/**
 * registerTemplate() with a module-relative URL (`new URL('./popup.html', import.meta.url)`), the
 * form for templates in plugin folders (#1113), and with the string forms, in development mode
 * (fetched from the server) and in production mode (looked up by ID in templates.json).
 *
 * @testCovers app/src/modules/ui-system.js
 */

import { describe, it, mock } from 'node:test';
import assert from 'node:assert';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!DOCTYPE html><html><head></head><body></body></html>', { url: 'http://localhost/?dev' });
global.window = dom.window;
global.document = dom.window.document;
global.Element = dom.window.Element;
global.HTMLElement = dom.window.HTMLElement;
global.Document = dom.window.Document;
global.Node = dom.window.Node;

mock.module('../../../app/src/ui.js', {
  defaultExport: {},
  namedExports: { updateUi: () => {} }
});

/** @type {string[]} */
let fetched = [];

/**
 * Replace fetch with a stub that serves the given responses by URL and records the requests.
 * @param {Record<string, string>} responses - URL -> body
 */
function stubFetch(responses) {
  fetched = [];
  global.fetch = /** @type {typeof fetch} */ (/** @type {unknown} */ (async (/** @type {string} */ url) => {
    fetched.push(String(url));
    const body = responses[String(url)];
    return body === undefined
      ? { ok: false, status: 404, statusText: 'Not Found', text: async () => '', json: async () => ({}) }
      : { ok: true, status: 200, statusText: 'OK', text: async () => body, json: async () => JSON.parse(body) };
  }));
}

// isDev is read when the module is evaluated: one instance per mode, told apart by the query
const dev = await import('../../../app/src/modules/ui-system.js?mode=development');
dom.reconfigure({ url: 'http://localhost/' });
const production = await import('../../../app/src/modules/ui-system.js?mode=production');

describe('registerTemplate with a URL', () => {
  it('fetches a URL by its path in development mode', async () => {
    stubFetch({ '/src/plugins/example/popup.html': ' <div name="popup"></div>\n' });
    const url = new URL('./popup.html', 'http://localhost/src/plugins/example/plugin.js');
    await dev.registerTemplate('example-popup', url);
    assert.deepStrictEqual(fetched, ['/src/plugins/example/popup.html']);
    assert.strictEqual(dev.getRegisteredTemplateHtml('example-popup'), '<div name="popup"></div>');
  });

  it('keeps the string forms in development mode', async () => {
    stubFetch({ '/src/templates/example-dialog.html': '<sl-dialog></sl-dialog>' });
    await dev.registerTemplate('example-dialog', 'example-dialog.html');
    await dev.registerTemplate('example-literal', ' <span>literal</span> ');
    assert.deepStrictEqual(fetched, ['/src/templates/example-dialog.html']);
    assert.strictEqual(dev.getRegisteredTemplateHtml('example-dialog'), '<sl-dialog></sl-dialog>');
    assert.strictEqual(dev.getRegisteredTemplateHtml('example-literal'), '<span>literal</span>');
  });

  it('reports the path of a URL that cannot be fetched', async () => {
    stubFetch({});
    await assert.rejects(
      dev.registerTemplate('example-missing', new URL('http://localhost/src/plugins/example/missing.html')),
      /'example-missing' from '\/src\/plugins\/example\/missing\.html': 404/
    );
  });

  it('looks up a URL template by its ID in templates.json in production mode', async () => {
    stubFetch({ 'templates.json': JSON.stringify({ 'example-popup': '<div name="popup"></div>' }) });
    // in the bundle, import.meta.url is the URL of app.js, so the URL points nowhere useful
    await production.registerTemplate('example-popup', new URL('./popup.html', 'http://localhost/app.js'));
    assert.deepStrictEqual(fetched, ['templates.json']);
    assert.strictEqual(production.getRegisteredTemplateHtml('example-popup'), '<div name="popup"></div>');
  });
});
