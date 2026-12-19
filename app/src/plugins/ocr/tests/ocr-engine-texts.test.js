#!/usr/bin/env node

/**
 * Unit tests for the texts of OCR engines and runs in the active locale.
 * @testCovers app/src/plugins/ocr/ocr-engine-texts.js
 * @import { OcrEngineInfo, OcrResponse } from '../../../modules/api-client-v1.js'
 */

import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert';
import { localizeEngine, ocrResultMessage } from '../ocr-engine-texts.js';
import { addCatalog, setLocale } from '../../../modules/i18n.js';

/** @returns {OcrEngineInfo} */
const engine = () => ({
  id: 'x',
  name: 'X engine',
  description: 'Recognizes text',
  languages: [],
  default_languages: [],
  i18n_prefix: 'plugin.x:engine',
  options: {
    mode: { type: 'string', label: 'Mode', description: 'How', options: ['auto', 'force'] },
    other: { type: 'boolean', label: 'Other' }
  }
});

describe('localizeEngine', () => {
  afterEach(() => setLocale('en'));

  it('translates name, description, options and the labels of values', () => {
    addCatalog('de', {
      'plugin.x:engine.name': 'X-Maschine',
      'plugin.x:engine.options.mode.label': 'Modus',
      'plugin.x:engine.options.mode.values.auto': 'Automatisch'
    });
    setLocale('de');
    const localized = localizeEngine(engine());
    assert.strictEqual(localized.name, 'X-Maschine');
    assert.strictEqual(localized.description, 'Recognizes text');
    assert.strictEqual(localized.options.mode.label, 'Modus');
    assert.strictEqual(localized.options.mode.description, 'How');
    assert.deepStrictEqual(localized.options.mode.valueLabels, { auto: 'Automatisch' });
    assert.strictEqual(localized.options.other.label, 'Other');
    assert.strictEqual(localized.options.other.valueLabels, undefined);
  });

  it('keeps an engine without a prefix as it is', () => {
    const plain = { ...engine(), i18n_prefix: null };
    assert.strictEqual(localizeEngine(plain), plain);
  });
});

describe('ocrResultMessage', () => {
  afterEach(() => setLocale('en'));

  /** @param {Partial<OcrResponse>} fields */
  const response = fields => /** @type {OcrResponse} */ ({ stable_id: 's', source_stable_id: 's', changed: false, ...fields });

  it('translates the sentences of the message', () => {
    addCatalog('de', { 'server:ocr.llm.no_pages': 'Keine Seite musste korrigiert werden.' });
    setLocale('de');
    const result = response({
      message: 'Done. No pages needed correction.',
      message_parts: [
        { code: 'ocr.engine_message', params: { message: 'Done.' }, message: 'Done.' },
        { code: 'ocr.llm.no_pages', params: {}, message: 'No pages needed correction.' }
      ]
    });
    assert.strictEqual(ocrResultMessage(result), 'Done. Keine Seite musste korrigiert werden.');
  });

  it('falls back to the message without sentences', () => {
    assert.strictEqual(ocrResultMessage(response({ message: 'Done.' })), 'Done.');
  });
});
