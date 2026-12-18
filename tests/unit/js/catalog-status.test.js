/**
 * Review status files of the translation catalogs (#1261): reading, checking against the catalogs,
 * the one-line-per-key format, the status of this repository's German catalogs, and the script that
 * marks a locale as reviewed.
 *
 * @testCovers scripts/build/lib/catalog-status.js
 * @testCovers scripts/dev/i18n-mark-reviewed.js
 * @testCovers *locales/status/*.json
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { checkStatus, flattenStatus, readStatusDirs, serializeStatus } from '../../../scripts/build/lib/catalog-status.js';
import { buildStatus, findLocaleDirs } from '../../../scripts/dev/i18n-mark-reviewed.js';
import { checkProject } from '../../../scripts/build/check-i18n.js';

describe('catalog status', () => {
  it('flattens status entries under the namespace and rejects invalid ones', () => {
    assert.deepStrictEqual(flattenStatus('trash', { keys: { 'a.b': { state: 'draft', source: 'A' } } }, 'x'), { 'trash:a.b': { state: 'draft', source: 'A' } });
    assert.throws(() => flattenStatus('trash', { keys: { a: { state: 'done', source: 'A' } } }, 'x'), /state/);
    assert.throws(() => flattenStatus('trash', { keys: { a: { state: 'draft' } } }, 'x'), /source/);
    assert.throws(() => flattenStatus('trash', [], 'x'), /object/);
  });

  it('writes one line per key and reads it back', () => {
    const keys = { b: { state: 'draft', source: 'Bé' }, a: { state: 'reviewed', source: 'A' } };
    const text = serializeStatus(keys);
    assert.strictEqual(text, '{"keys": {\n "b": {"state":"draft","source":"Bé"},\n "a": {"state":"reviewed","source":"A"}\n}}\n');
    assert.deepStrictEqual(JSON.parse(text).keys, keys);
    assert.strictEqual(serializeStatus({}), '{"keys": {}}\n');
  });

  it('reports entries without a message, status files of English and outdated keys', () => {
    const catalogs = new Map([
      ['en', { 't:a': 'A', 't:b': 'B new', 't:n_other': '{{count}} files' }],
      ['de', { 't:a': 'Ä', 't:b': 'Bö', 't:n_few': '{{count}} x' }]
    ]);
    const status = new Map([
      ['de', { 't:a': { state: /** @type {'reviewed'} */ ('reviewed'), source: 'A' }, 't:b': { state: /** @type {'reviewed'} */ ('reviewed'), source: 'B old' }, 't:n_few': { state: /** @type {'draft'} */ ('draft'), source: '{{count}} files' }, 't:gone': { state: /** @type {'draft'} */ ('draft'), source: 'G' } }],
      ['en', {}]
    ]);
    const { errors, outdated } = checkStatus(status, catalogs, 'en');
    assert.deepStrictEqual(outdated, { de: ['t:b'] });
    assert.strictEqual(errors.length, 2);
    assert.match(errors.join('\n'), /"t:gone" names a key without a message/);
    assert.match(errors.join('\n'), /source locale/);
  });

  it('reads status directories, marks a locale and keeps existing entries', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'catalog-status-'));
    try {
      const locales = path.join(dir, 'plugins', 'trash', 'locales');
      mkdirSync(path.join(locales, 'status'), { recursive: true });
      writeFileSync(path.join(locales, 'en.json'), JSON.stringify({ a: 'A', group: { b: 'B' } }));
      writeFileSync(path.join(locales, 'de.json'), JSON.stringify({ a: 'Ä', group: { b: 'Bö' } }));
      assert.deepStrictEqual(findLocaleDirs(dir), [locales]);
      const status = buildStatus({ a: 'A', 'group.b': 'B' }, { a: 'Ä', 'group.b': 'Bö' }, { a: { state: 'draft', source: 'A' } }, 'reviewed', false);
      assert.deepStrictEqual(status.keys, { a: { state: 'draft', source: 'A' }, 'group.b': { state: 'reviewed', source: 'B' } });
      writeFileSync(path.join(locales, 'status', 'de.json'), serializeStatus(status.keys));
      assert.deepStrictEqual(readStatusDirs([['trash', locales]], dir).get('de'), { 'trash:a': { state: 'draft', source: 'A' }, 'trash:group.b': { state: 'reviewed', source: 'B' } });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('the status files of this repository are valid', () => {
    const { errors, outdated } = checkProject();
    assert.deepStrictEqual(errors.filter(error => error.includes('status')), []);
    assert.ok(outdated.de, 'German has status files');
  });
});
