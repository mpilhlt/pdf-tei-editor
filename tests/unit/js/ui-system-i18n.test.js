/**
 * createFromTemplate() translates the text and attributes marked with data-i18n / data-i18n-attr.
 *
 * @testCovers app/src/modules/ui-system.js
 */

import { describe, it, mock } from 'node:test';
import assert from 'node:assert';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!DOCTYPE html><html><head></head><body></body></html>', { url: 'http://localhost/?dev' });
global.window = /** @type {any} */ (dom.window);
global.document = dom.window.document;
global.Element = dom.window.Element;
global.HTMLElement = dom.window.HTMLElement;
global.Document = dom.window.Document;
global.Node = dom.window.Node;

mock.module('../../../app/src/ui.js', { exports: { default: {}, updateUi: () => {} } });

const { registerTemplate, createSingleFromTemplate } = await import('../../../app/src/modules/ui-system.js');
const { addCatalog, setLocale } = await import('../../../app/src/modules/i18n.js');

describe('createFromTemplate with i18n markers', () => {
  it('translates marked text and attributes into the active locale', async () => {
    addCatalog('en', { 'demo:title': 'Title', 'demo:name.label': 'Name' });
    addCatalog('de', { 'demo:title': 'Titel', 'demo:name.label': 'Name (de)' });
    setLocale('de');
    await registerTemplate('i18n-demo', '<div><h2 data-i18n="demo:title">Title</h2><sl-input data-i18n-attr="label=demo:name.label"></sl-input></div>');
    const root = createSingleFromTemplate('i18n-demo');
    assert.strictEqual(root.querySelector('h2')?.textContent, 'Titel');
    assert.strictEqual(root.querySelector('sl-input')?.getAttribute('label'), 'Name (de)');
  });
});
