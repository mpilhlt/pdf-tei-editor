#!/usr/bin/env node

/**
 * Unit tests for inline code markup in diagnostic messages.
 * @testCovers app/src/modules/message-format.js
 * @testCovers app/src/modules/lint-utils.js
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>');
global.document = dom.window.document;
const { splitInlineCode, inlineCode, hasInlineCode, messageNodes } = await import('../../../app/src/modules/message-format.js');
const lintUtils = await import('../../../app/src/modules/lint-utils.js');

/**
 * @param {string} message
 * @returns {Array<string|[string]>} Plain parts as strings, code spans as [content]
 */
const parts = message => splitInlineCode(message).map(p => p.code ? [p.text] : p.text);

describe('splitInlineCode', () => {
  it('returns plain text unchanged', () => {
    assert.deepStrictEqual(parts('no code here'), ['no code here']);
  });

  it('splits single-backtick spans', () => {
    assert.deepStrictEqual(parts('Sync: expected `fähige"`, found `fähige“`'),
      ['Sync: expected ', ['fähige"'], ', found ', ['fähige“']]);
  });

  it('closes a span only with a run of the same length', () => {
    assert.deepStrictEqual(parts('a ``x`y`` b'), ['a ', ['x`y'], ' b']);
  });

  it('removes one space from each end if both are spaces', () => {
    assert.deepStrictEqual(parts('`` `a` ``'), [['`a`']]);
    assert.deepStrictEqual(parts('`  a  `'), [[' a ']]);
    assert.deepStrictEqual(parts('` `'), [[' ']]);
    assert.deepStrictEqual(parts('` a`'), [[' a']]);
  });

  it('keeps unmatched backticks as text', () => {
    assert.deepStrictEqual(parts('it`s `x`'), ['it', ['s '], 'x`']);
    assert.deepStrictEqual(parts('a `` b `c`'), ['a `` b ', ['c']]);
  });

  it('keeps an empty span', () => {
    assert.deepStrictEqual(parts('x `` y'), ['x `` y']);
  });
});

describe('inlineCode', () => {
  for (const text of ['fähige"', 'a`b', '`', '``x', 'x`', ' a ', ' ', ' `a` ', '— –', ' a']) {
    it(`round-trips ${JSON.stringify(text)}`, () => {
      const markup = inlineCode(text);
      const result = splitInlineCode(`before ${markup} after`);
      assert.deepStrictEqual(result[1], { text, code: true }, markup);
    });
  }
});

describe('hasInlineCode', () => {
  it('detects code spans only', () => {
    assert.strictEqual(hasInlineCode('a `b` c'), true);
    assert.strictEqual(hasInlineCode('it`s'), false);
    assert.strictEqual(hasInlineCode('plain'), false);
  });
});

describe('messageNodes', () => {
  it('renders code spans as code elements and links URLs', () => {
    const span = document.createElement('span');
    span.append(...messageNodes('found `<b>` see https://example.org'));
    assert.strictEqual(span.innerHTML,
      'found <code class="message-code">&lt;b&gt;</code> see <a href="https://example.org" target="_blank" rel="noopener noreferrer">https://example.org</a>');
  });

  it('does not link URLs inside code spans', () => {
    const span = document.createElement('span');
    span.append(...messageNodes('`https://example.org`'));
    assert.strictEqual(span.querySelector('a'), null);
  });
});

describe('lint-utils', () => {
  it('re-exports inlineCode for frontend extensions', () => {
    assert.strictEqual(lintUtils.inlineCode('a'), '`a`');
  });
});
