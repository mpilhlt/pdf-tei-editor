#!/usr/bin/env node

/**
 * Unit tests for the rendering of unit review diagnostics in the diagnostics drawer.
 * @testCovers app/src/modules/review-message.js
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>');
global.document = dom.window.document;
const { reviewMessageElement, reviewMessageRenderer, NO_COMMENT } = await import('../../../app/src/modules/review-message.js');

describe('reviewMessageElement', () => {
  it('shows each comment with the reviewer id, without a state label', () => {
    const el = reviewMessageElement([
      { reviewer: 'maria', reviewerName: 'Maria Muster', comment: 'Title split into two <title> elements' },
      { reviewer: 'jonas' }
    ]);
    const rows = [...el.querySelectorAll('.review-message-entry')];
    assert.strictEqual(rows.length, 2);
    assert.strictEqual(rows[0].querySelector('.review-message-comment')?.textContent, 'Title split into two <title> elements');
    const by = /** @type {HTMLElement} */ (rows[0].querySelector('.review-message-reviewer'));
    assert.strictEqual(by.textContent, 'maria');
    assert.strictEqual(by.title, 'Maria Muster');
    const none = /** @type {HTMLElement} */ (rows[1].querySelector('.review-message-comment'));
    assert.strictEqual(none.textContent, NO_COMMENT);
    assert.ok(none.classList.contains('review-message-no-comment'));
    assert.strictEqual(/** @type {HTMLElement} */ (rows[1].querySelector('.review-message-reviewer')).title, '');
    assert.strictEqual(el.querySelector('.review-message-hint'), null);
    assert.doesNotMatch(el.textContent ?? '', /not OK/i);
  });

  it('renders inline code in comments and shows a hint above the reviews', () => {
    const el = reviewMessageElement([{ reviewer: 'maria', comment: 'Use `<date>`' }], 'Changed since this review');
    assert.strictEqual(el.querySelector('.review-message-hint')?.textContent, 'Changed since this review');
    assert.strictEqual(el.querySelector('code.message-code')?.textContent, '<date>');
  });

  it('returns a renderMessage function creating a new element per call', () => {
    const render = reviewMessageRenderer([{ reviewer: 'maria', comment: 'x' }]);
    const a = render();
    const b = render();
    assert.notStrictEqual(a, b);
    assert.strictEqual(a.outerHTML, b.outerHTML);
  });
});
