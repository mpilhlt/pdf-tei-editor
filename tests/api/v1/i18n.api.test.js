/**
 * API tests for the translation catalogs of the server and the backend plugins.
 *
 * @testCovers fastapi_app/routers/i18n.py
 * @testCovers fastapi_app/lib/i18n/catalog.py
 * @testCovers fastapi_app/lib/i18n/sources.py
 */

import { test } from 'node:test';
import assert from 'node:assert';

const API_BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:8014';

test('GET /api/v1/i18n/catalogs/{locale} serves the server catalog without login', async () => {
  const response = await fetch(`${API_BASE}/api/v1/i18n/catalogs/en`);
  assert.strictEqual(response.status, 200);
  const catalog = await response.json();
  assert.strictEqual(typeof catalog['server:errors.unexpected'], 'string');
  for (const key of Object.keys(catalog)) {
    assert.match(key, /^(server|plugin\.[\w-]+):/, `unexpected namespace of ${key}`);
  }
});

test('GET /api/v1/i18n/catalogs/{locale} is empty for a locale without catalogs and rejects invalid codes', async () => {
  const empty = await fetch(`${API_BASE}/api/v1/i18n/catalogs/zu`);
  assert.strictEqual(empty.status, 200);
  assert.deepStrictEqual(await empty.json(), {});
  const invalid = await fetch(`${API_BASE}/api/v1/i18n/catalogs/EN_us`);
  assert.strictEqual(invalid.status, 400);
});

test('GET /api/v1/i18n/locales lists the locales without login', async () => {
  const response = await fetch(`${API_BASE}/api/v1/i18n/locales`);
  assert.strictEqual(response.status, 200);
  const { locales } = await response.json();
  assert.strictEqual(locales[0], 'en');
  assert.ok(locales.includes('de'));
});

test('GET /api/v1/i18n/sources requires a login', async () => {
  const response = await fetch(`${API_BASE}/api/v1/i18n/sources`);
  assert.strictEqual(response.status, 401);
});
