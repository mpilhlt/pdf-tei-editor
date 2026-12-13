#!/usr/bin/env node

/**
 * Unit tests for the XML utilities.
 * @testCovers app/src/modules/xml-utils.js
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import { JSDOM } from 'jsdom';

const dom = new JSDOM();
global.Node = dom.window.Node;
global.Document = dom.window.Document;

const { prettyPrintXmlDom, prettyPrintNode, hasMixedContent, escapeXml, unescapeXml, encodeXmlEntities } = await import('../../../app/src/modules/xml-utils.js');

const TEI_NS = 'http://www.tei-c.org/ns/1.0';

/** @param {string} source */
const parse = source => new dom.window.DOMParser().parseFromString(source, 'application/xml');
/** @param {Document} doc */
const serialize = doc => new dom.window.XMLSerializer().serializeToString(doc);

describe('prettyPrintXmlDom', () => {
  it('indents the teiHeader', () => {
    const doc = parse(`<TEI xmlns="${TEI_NS}"><teiHeader><fileDesc><titleStmt><title>T</title></titleStmt></fileDesc></teiHeader></TEI>`);
    prettyPrintXmlDom(doc, 'teiHeader');
    assert.match(serialize(doc), /<teiHeader>\n\s+<fileDesc>\n\s+<titleStmt>\n\s+<title>T<\/title>/);
  });

  it('keeps the content of desc elements', () => {
    const doc = parse(`<TEI xmlns="${TEI_NS}"><teiHeader><revisionDesc><change><desc><ptr target="x"/> <measure quantity="2"/></desc></change></revisionDesc></teiHeader></TEI>`);
    prettyPrintXmlDom(doc, 'teiHeader');
    const out = serialize(doc);
    assert.ok(out.includes('<desc><ptr target="x"/> <measure quantity="2"/></desc>'), out);
    assert.match(out, /<change>\n\s+<desc>/);
  });

  it('keeps the content of header elements with mixed content', () => {
    const doc = parse(`<TEI xmlns="${TEI_NS}"><teiHeader><fileDesc><publicationStmt><availability><licence>See <ref target="a">A</ref> <ref target="b">B</ref>.</licence></availability></publicationStmt></fileDesc></teiHeader></TEI>`);
    prettyPrintXmlDom(doc, 'teiHeader');
    assert.ok(serialize(doc).includes('<licence>See <ref target="a">A</ref> <ref target="b">B</ref>.</licence>'));
  });

  it('applies the header rules only in the teiHeader', () => {
    const doc = parse(`<TEI xmlns="${TEI_NS}"><teiHeader/><text><desc><p>a</p></desc></text></TEI>`);
    prettyPrintXmlDom(doc);
    assert.match(serialize(doc), /<desc>\n\s+<p>a<\/p>/);
  });
});

describe('hasMixedContent', () => {
  it('needs both child elements and text other than XML whitespace', () => {
    const doc = parse('<r><a>t<b/></a><c> <b/> </c><d>text</d><e> <b/></e></r>');
    const [a, c, d, e] = Array.from(doc.documentElement.children);
    assert.deepStrictEqual([a, c, d, e].map(el => hasMixedContent(/** @type {Element} */ (el))), [true, false, false, true]);
  });
});

describe('prettyPrintNode', () => {
  it('indents only the given element', () => {
    const doc = parse('<r><a><b>x</b></a><c><d/></c></r>');
    prettyPrintNode(/** @type {Element} */ (doc.documentElement.firstElementChild));
    assert.strictEqual(serialize(doc), '<r><a>\n  <b>x</b>\n</a><c><d/></c></r>');
  });

  it('rejects anything but an element', () => {
    assert.throws(() => prettyPrintNode(/** @type {any} */ (null)), /Expected Element node/);
  });
});

describe('escapeXml / unescapeXml', () => {
  it('escapes only &, < and > by default', () => {
    assert.strictEqual(escapeXml(`a & <b> "c" 'd'`), `a &amp; &lt;b&gt; "c" 'd'`);
  });

  it('escapes quotes on request', () => {
    assert.strictEqual(escapeXml(`"c" 'd'`, { encodeQuotes: true }), '&quot;c&quot; &apos;d&apos;');
  });

  it('round-trips', () => {
    const text = `a & <b> "c" 'd' &amp;`;
    assert.strictEqual(unescapeXml(escapeXml(text, { encodeQuotes: true })), text);
  });

  it('returns an empty string for non-strings', () => {
    assert.strictEqual(escapeXml(/** @type {any} */ (undefined)), '');
    assert.strictEqual(unescapeXml(/** @type {any} */ (null)), '');
  });
});

describe('encodeXmlEntities', () => {
  it('should preserve comments with angle brackets', () => {
    const input = '<root><!-- Comment with & < > characters --><text>Content & text</text></root>';
    const expected = '<root><!-- Comment with & < > characters --><text>Content &amp; text</text></root>';
    const result = encodeXmlEntities(input);
    assert.strictEqual(result, expected);
  });

  it('should preserve comment with processing instruction (RNG schema case)', () => {
    const input = `<!--
To validate TEI documents against this schema, add this processing instruction
to the beginning of your TEI document (after the XML declaration):
<?xml-model href="http://example.com/schema.rng" type="application/xml" schematypens="http://relaxng.org/ns/structure/1.0"?>

V1 - corrected

-->
<root>Content & text</root>`;
    const expected = `<!--
To validate TEI documents against this schema, add this processing instruction
to the beginning of your TEI document (after the XML declaration):
<?xml-model href="http://example.com/schema.rng" type="application/xml" schematypens="http://relaxng.org/ns/structure/1.0"?>

V1 - corrected

-->
<root>Content &amp; text</root>`;
    const result = encodeXmlEntities(input);
    assert.strictEqual(result, expected);
  });

  it('should preserve CDATA sections', () => {
    const input = '<root><![CDATA[Content with & < > characters]]><text>Content & text</text></root>';
    const expected = '<root><![CDATA[Content with & < > characters]]><text>Content &amp; text</text></root>';
    const result = encodeXmlEntities(input);
    assert.strictEqual(result, expected);
  });

  it('should preserve processing instructions', () => {
    const input = '<?xml-stylesheet href="style.css" type="text/css"?><root>Content & text</root>';
    const expected = '<?xml-stylesheet href="style.css" type="text/css"?><root>Content &amp; text</root>';
    const result = encodeXmlEntities(input);
    assert.strictEqual(result, expected);
  });

  it('should handle multiple comments', () => {
    const input = '<root><!-- Comment 1 with > --><text>Content & text</text><!-- Comment 2 with < --></root>';
    const expected = '<root><!-- Comment 1 with > --><text>Content &amp; text</text><!-- Comment 2 with < --></root>';
    const result = encodeXmlEntities(input);
    assert.strictEqual(result, expected);
  });

  it('should encode required entities in content', () => {
    const input = '<root>Test & text</root>';
    const expected = '<root>Test &amp; text</root>';
    const result = encodeXmlEntities(input);
    assert.strictEqual(result, expected);
  });

  it('should preserve quotes by default', () => {
    const input = `<root>Test "quoted" and 'apostrophe' text</root>`;
    const expected = `<root>Test "quoted" and 'apostrophe' text</root>`;
    const result = encodeXmlEntities(input);
    assert.strictEqual(result, expected);
  });

  it('should encode quotes when option enabled', () => {
    const input = `<root>Test "quoted" and 'apostrophe' text</root>`;
    const expected = `<root>Test &quot;quoted&quot; and &apos;apostrophe&apos; text</root>`;
    const result = encodeXmlEntities(input, { encodeQuotes: true });
    assert.strictEqual(result, expected);
  });
});
