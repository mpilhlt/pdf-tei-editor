#!/usr/bin/env node

/**
 * @testCovers app/src/plugins/tei-header-editor/tei-header-form.js
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { changedValues, normalizeValue, replaceHeaderContent, resolveSourcePath, sameValue } from '../tei-header-form.js';

const NS = 'http://www.tei-c.org/ns/1.0';

/**
 * @param {string} headerInnerXml
 * @returns {{header: Element, window: any}}
 */
function parseHeader(headerInnerXml) {
  const dom = new JSDOM(
    `<?xml version="1.0"?><TEI xmlns="${NS}"><teiHeader>${headerInnerXml}</teiHeader><text/></TEI>`,
    { contentType: 'text/xml' }
  );
  return { header: dom.window.document.getElementsByTagName('teiHeader')[0], window: dom.window };
}

describe('tei-header-form', () => {
  it('resolves element-child index paths below the header', () => {
    const { header } = parseHeader('<fileDesc><titleStmt><title>T</title></titleStmt><!-- c --><sourceDesc><bibl>B</bibl></sourceDesc></fileDesc>');
    assert.strictEqual(resolveSourcePath(header, [0, 1, 0])?.textContent, 'B');
    assert.strictEqual(resolveSourcePath(header, [0, 0, 0])?.localName, 'title');
    assert.strictEqual(resolveSourcePath(header, [0, 5]), null);
  });

  it('normalizes values', () => {
    assert.strictEqual(normalizeValue('  x '), 'x');
    assert.strictEqual(normalizeValue('  '), null);
    assert.deepStrictEqual(normalizeValue(['a', ' ', ' b']), ['a', 'b']);
    assert.deepStrictEqual(normalizeValue([{ family: ' Du ', given: '' }, { family: '', given: '' }]), [{ family: 'Du' }]);
    assert.strictEqual(normalizeValue([]), null);
  });

  it('compares values after normalization', () => {
    assert.ok(sameValue('x', ' x'));
    assert.ok(sameValue(null, ''));
    assert.ok(sameValue([{ family: 'A', given: 'B' }], [{ given: 'B', family: 'A ' }]));
    assert.ok(!sameValue([{ family: 'A' }], [{ family: 'A', given: 'B' }]));
    assert.ok(!sameValue(['a', 'b'], ['b', 'a']));
  });

  it('returns only changed values', () => {
    const opened = { 'core.title': 'T', 'core.doi': null, 'core.authors': [{ family: 'A' }] };
    const current = { 'core.title': 'T ', 'core.doi': '10.1/x', 'core.authors': [] };
    assert.deepStrictEqual(changedValues(opened, current), { 'core.doi': '10.1/x', 'core.authors': null });
  });

  it('replaces the content of the header but keeps the element', () => {
    const { header, window } = parseHeader('<fileDesc><titleStmt><title>Old</title></titleStmt></fileDesc>');
    global.DOMParser = window.DOMParser;
    try {
      replaceHeaderContent(header, `<teiHeader xmlns="${NS}"><fileDesc><titleStmt><title>New</title></titleStmt></fileDesc></teiHeader>`);
    } finally {
      delete global.DOMParser;
    }
    assert.strictEqual(header.ownerDocument.getElementsByTagName('teiHeader')[0], header);
    const title = header.getElementsByTagName('title')[0];
    assert.strictEqual(title.textContent, 'New');
    assert.strictEqual(title.namespaceURI, NS);
  });
});
