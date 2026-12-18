/**
 * Unit tests for the errors of plugin API calls (`callPluginApi()` of extensions and plugin pages, exports): a detail with a message
 * code is shown in the user's locale and stays on the error (#1227).
 *
 * @testCovers app/src/modules/plugin-api-error.js
 */

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert';
import * as i18n from '../../../app/src/modules/i18n.js';
import { pluginApiError } from '../../../app/src/modules/plugin-api-error.js';
import { getSecretRequired } from '../../../app/src/modules/secret-required.js';

/** @param {number} status @param {string} [statusText] */
const response = (status, statusText = '') => new Response(null, { status, statusText });

describe('pluginApiError', () => {
  beforeEach(() => {
    i18n.resetCatalogs();
    i18n.addCatalog('en', { 'plugin.example:not_found': 'No document {{id}}' });
    i18n.addCatalog('de', { 'plugin.example:not_found': 'Kein Dokument {{id}}' });
    i18n.setLocale('de');
  });

  it('translates a detail with a message code and keeps it', () => {
    const detail = { code: 'plugin.example:not_found', params: { id: 'd1' }, message: 'No document d1' };
    const error = pluginApiError(detail, response(404));
    assert.strictEqual(error.message, 'Kein Dokument d1');
    assert.strictEqual(error.statusCode, 404);
    assert.deepStrictEqual(error.detail, detail);
  });

  it('uses a text detail, else the status text', () => {
    assert.strictEqual(pluginApiError('Bad input', response(400)).message, 'Bad input');
    assert.strictEqual(pluginApiError(undefined, response(502, 'Bad Gateway')).message, 'Bad Gateway');
    assert.strictEqual(pluginApiError(undefined, response(500)).message, 'HTTP 500');
  });

  it('is recognized as a request for an API key', () => {
    const detail = { code: 'secret_required', service: 'openai', label: 'OpenAI', message: 'OpenAI needs your API key' };
    const error = pluginApiError(detail, response(428));
    assert.strictEqual(error.message, 'OpenAI needs your API key');
    assert.deepStrictEqual(getSecretRequired(error), detail);
  });

  it('translates the message of a request for an API key with the translated service name', () => {
    i18n.addCatalog('de', {
      'server:secrets.required': '{{service}} benötigt Ihren API-Schlüssel',
      'plugin.example:secrets.svc.label': 'Beispieldienst'
    });
    const detail = {
      code: 'secret_required', message_code: 'secrets.required', params: { service: 'Example service' },
      service: 'svc', label: 'Example service', message: 'Example service needs your API key', i18n_prefix: 'plugin.example:secrets.svc'
    };
    const error = pluginApiError(detail, response(428));
    assert.strictEqual(error.message, 'Beispieldienst benötigt Ihren API-Schlüssel');
    assert.deepStrictEqual(error.detail, detail);
  });
});
