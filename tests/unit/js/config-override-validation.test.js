#!/usr/bin/env node

/**
 * Validation of project config overrides in the "Edit project" dialog: overrides must use a
 * non-masked key of the global config, and their value must match the key's type and allowed values.
 * Object/array inputs report unparsable JSON through `onInvalid` instead of dropping it silently.
 *
 * @testCovers app/src/modules/config-value-editor.js
 * @testCovers app/src/plugins/rbac-manager.js
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>');
global.window = dom.window;
global.document = dom.window.document;
global.HTMLElement = dom.window.HTMLElement;
global.Event = dom.window.Event;

const { createValueEditor, validateConfigOverride } = await import('../../../app/src/modules/config-value-editor.js');

const globalConfig = {
  'session.timeout': 86400,
  'application.mode': 'development',
  'application.mode.values': ['development', 'production'],
  'annotation.lifecycle.order': ['draft', 'checked'],
  'annotation.lifecycle.order.type': 'array',
  'variant-filter.include': '',
  'variant-filter.include.type': 'string',
  'some.secret': '****',
  'some.secret.masked': true,
  'nullable.key': null
};

describe('validateConfigOverride', () => {
  it('accepts values matching type and allowed values', () => {
    assert.strictEqual(validateConfigOverride(globalConfig, 'session.timeout', 3600), null);
    assert.strictEqual(validateConfigOverride(globalConfig, 'application.mode', 'production'), null);
    assert.strictEqual(validateConfigOverride(globalConfig, 'annotation.lifecycle.order', ['draft']), null);
    assert.strictEqual(validateConfigOverride(globalConfig, 'variant-filter.include', '"grobid"'), null);
    assert.strictEqual(validateConfigOverride(globalConfig, 'nullable.key', { any: 1 }), null);
  });

  it('rejects unknown, metadata and masked keys', () => {
    assert.ok(validateConfigOverride(globalConfig, 'unknown.key', 'x'));
    assert.ok(validateConfigOverride(globalConfig, 'session.timeout.type', 'number'));
    assert.ok(validateConfigOverride(globalConfig, 'some.secret', 'x'));
  });

  it('rejects values of the wrong type or not allowed', () => {
    assert.ok(validateConfigOverride(globalConfig, 'session.timeout', '3600'));
    assert.ok(validateConfigOverride(globalConfig, 'session.timeout', null));
    assert.ok(validateConfigOverride(globalConfig, 'session.timeout', NaN));
    assert.ok(validateConfigOverride(globalConfig, 'application.mode', 'staging'));
    assert.ok(validateConfigOverride(globalConfig, 'annotation.lifecycle.order', 'draft'));
  });
});

describe('createValueEditor onInvalid', () => {
  it('reports unparsable JSON of committed object inputs instead of calling onChange', () => {
    const calls = [];
    const invalid = [];
    const { container } = createValueEditor('obj.key', { a: 1 }, undefined, false,
      (key, value) => calls.push([key, value]),
      { commitOnChange: true, onInvalid: (message) => invalid.push(message) });
    const input = /** @type {HTMLInputElement} */ (container.querySelector('sl-input'));

    input.value = '{not json';
    input.dispatchEvent(new dom.window.Event('sl-change'));
    assert.deepStrictEqual(calls, []);
    assert.strictEqual(invalid.length, 1);

    input.value = '{"b": 2}';
    input.dispatchEvent(new dom.window.Event('sl-change'));
    assert.deepStrictEqual(calls, [['obj.key', { b: 2 }]]);
  });
});
