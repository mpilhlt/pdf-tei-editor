#!/usr/bin/env node

/**
 * The "Config overrides" section of the "Edit project" dialog saved and re-rendered
 * its list on every keystroke, which replaced the input and took away its focus.
 * Editors created with `commitOnChange` report a value only when it is committed
 * (`sl-change`: blur or Enter), not on `sl-input`.
 *
 * @testCovers app/src/modules/config-value-editor.js
 * @testCovers app/src/plugins/rbac-manager/plugin.js
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>');
global.window = dom.window;
global.document = dom.window.document;
global.HTMLElement = dom.window.HTMLElement;
global.Event = dom.window.Event;

const { createValueEditor } = await import('../../../app/src/modules/config-value-editor.js');

/**
 * @param {any} value
 * @param {boolean} commitOnChange
 */
function setup(value, commitOnChange) {
  const calls = [];
  const { container } = createValueEditor('some.key', value, undefined, false,
    (key, newValue) => calls.push([key, newValue]), { commitOnChange });
  const input = /** @type {HTMLInputElement} */ (container.querySelector('sl-input'));
  return { calls, input };
}

/**
 * @param {HTMLInputElement} input
 * @param {string} text
 * @param {string} eventName
 */
function type(input, text, eventName) {
  input.value = text;
  input.dispatchEvent(new dom.window.Event(eventName));
}

describe('createValueEditor commitOnChange', () => {
  for (const [label, value, typed, expected] of [
    ['string', 'abc', 'abcd', 'abcd'],
    ['string array', ['a', 'b'], 'a, b, c', ['a', 'b', 'c']],
    ['number', 1, '12', 12],
    ['object', { a: 1 }, '{"a":2}', { a: 2 }],
  ]) {
    it(`${label}: ignores keystrokes and reports the committed value`, () => {
      const { calls, input } = setup(value, true);
      type(input, typed, 'sl-input');
      assert.deepStrictEqual(calls, []);
      type(input, typed, 'sl-change');
      assert.deepStrictEqual(calls, [['some.key', expected]]);
    });
  }

  it('object: does not report invalid JSON', () => {
    const { calls, input } = setup({ a: 1 }, true);
    type(input, '{"a":', 'sl-change');
    assert.deepStrictEqual(calls, []);
  });

  it('without the option, reports every keystroke', () => {
    const { calls, input } = setup('abc', false);
    type(input, 'abcd', 'sl-input');
    assert.deepStrictEqual(calls, [['some.key', 'abcd']]);
  });
});
