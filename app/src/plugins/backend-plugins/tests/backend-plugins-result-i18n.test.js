#!/usr/bin/env node

/**
 * Unit tests for the translation of backend plugin endpoint results: errors with a message code
 * and texts marked with data-i18n in HTML results (#1227).
 * @testCovers app/src/plugins/backend-plugins/plugin.js
 */

import { describe, it, beforeEach, mock } from 'node:test';
import assert from 'node:assert';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { url: 'http://localhost/' });
global.window = dom.window;
global.document = dom.window.document;
global.Node = dom.window.Node;

const notifyCalls = [];
mock.module('../../../modules/sl-utils.js', {
  namedExports: { notify: (...args) => { notifyCalls.push(args); } }
});
mock.module('../../../ui.js', {
  defaultExport: { spinner: { show: () => {}, hide: () => {} } }
});
mock.module('../../../modules/ui-system.js', {
  namedExports: { registerTemplate: async () => {}, createSingleFromTemplate: () => null }
});
mock.module('../../../modules/backend-plugin-sandbox.js', {
  namedExports: { PluginSandbox: class {} }
});

const i18n = await import('../../../modules/i18n.js');
const { resultErrorText } = await import('../plugin.js');

describe('backend plugin results', () => {
  beforeEach(() => {
    notifyCalls.length = 0;
    i18n.resetCatalogs();
    i18n.addCatalog('en', { 'plugin.example:no_collection': 'Select a collection first.' });
    i18n.addCatalog('de', { 'plugin.example:no_collection': 'Wählen Sie zuerst eine Sammlung aus.' });
    i18n.setLocale('de');
  });

  it('shows a text error as it is', () => {
    assert.strictEqual(resultErrorText('Something failed'), 'Something failed');
  });

  it('translates an error with a message code', () => {
    const error = { code: 'plugin.example:no_collection', params: {}, message: 'Select a collection first.' };
    assert.strictEqual(resultErrorText(error), 'Wählen Sie zuerst eine Sammlung aus.');
  });

  it('falls back to the English message of an unknown code', () => {
    assert.strictEqual(resultErrorText({ code: 'plugin.example:unknown', message: 'English' }), 'English');
  });
});
