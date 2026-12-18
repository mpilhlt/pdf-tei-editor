/**
 * Enhancements get the translator in their environment, and an error with a message code that an
 * enhancement throws is shown in the user's locale (#1227).
 *
 * @testCovers fastapi_app/plugins/tei_wizard/extensions/tei-wizard.js
 */

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert';
import * as i18n from '../../../../app/src/modules/i18n.js';

class FakeFrontendExtensionPlugin {
  constructor(context, config = {}) {
    this.context = context;
    this._config = config;
    this._deps = {
      i18n,
      'unit-review': { getUnitPath: () => null, getVariant: () => 'v1', findUnitElements: () => [] }
    };
  }
  getDependency(name) { return this._deps[name]; }
}
global.FrontendExtensionPlugin = FakeFrontendExtensionPlugin;

const { default: TeiWizardExtension } = await import('../extensions/tei-wizard.js');

describe('TEI wizard enhancement errors', () => {
  beforeEach(() => {
    i18n.addCatalog('de', { 'plugin.demo:enhancements.split.no_body': 'Das Dokument hat kein {{element}}' });
    i18n.setLocale('de');
  });

  it('gives enhancements the translator', () => {
    const env = new TeiWizardExtension({})._env();
    assert.strictEqual(env.t('plugin.demo:enhancements.split.no_body', { element: 'body' }), 'Das Dokument hat kein body');
    assert.strictEqual(env.hasTranslation('plugin.demo:unknown'), false);
  });

  it('translates an error with a code and keeps other messages', () => {
    const ext = new TeiWizardExtension({});
    const coded = Object.assign(new Error('The document has no body'), { code: 'plugin.demo:enhancements.split.no_body', params: { element: 'body' } });
    assert.strictEqual(ext._errorText(coded), 'Das Dokument hat kein body');
    assert.strictEqual(ext._errorText(Object.assign(new Error('English'), { code: 'plugin.demo:unknown' })), 'English');
    assert.strictEqual(ext._errorText(Object.assign(new Error('ENOENT'), { code: 'ENOENT' })), 'ENOENT');
    assert.strictEqual(ext._errorText(new Error('Plain')), 'Plain');
  });
});
