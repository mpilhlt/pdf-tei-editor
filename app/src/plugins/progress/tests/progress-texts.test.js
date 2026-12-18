/**
 * The labels and titles of progress events with a message code are shown in the user's locale (#1227).
 *
 * @testCovers app/src/plugins/progress/progress-texts.js
 */

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert';
import * as i18n from '../../../modules/i18n.js';
import { localizedTexts } from '../progress-texts.js';

describe('progress texts', () => {
  beforeEach(() => {
    i18n.resetCatalogs();
    i18n.addCatalog('de', { 'plugin.demo:file': 'Importiere {{name}}' });
    i18n.setLocale('de');
  });

  it('replaces a label or title that has a detail', () => {
    const data = { progress_id: 'p', label: 'Importing a.xml', label_detail: { code: 'plugin.demo:file', params: { name: 'a.xml' }, message: 'Importing a.xml' }, title: 'Import' };
    assert.deepStrictEqual(localizedTexts(data), { ...data, label: 'Importiere a.xml' });
  });

  it('keeps plain texts and falls back to the English message', () => {
    assert.deepStrictEqual(localizedTexts({ label: 'Plain' }), { label: 'Plain' });
    assert.strictEqual(localizedTexts({ title: 'T', title_detail: { code: 'plugin.demo:unknown', message: 'English' } }).title, 'English');
  });
});
