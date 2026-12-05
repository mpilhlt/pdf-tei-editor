#!/usr/bin/env node

/**
 * Unit tests for the options of the "Model Variant" selectbox: grouping by extractor, labels,
 * tooltips and icons.
 * @testCovers app/src/modules/variant-options.js
 */

import { describe, it, mock } from 'node:test';
import assert from 'node:assert';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>');
global.window = dom.window;
global.document = dom.window.document;
global.HTMLElement = dom.window.HTMLElement;

// ui.js loads Shoelace; the options only need plain elements
mock.module('../../../app/src/ui.js', {
  namedExports: {
    SlOption: function SlOption() { return document.createElement('sl-option'); },
    SlIcon: function SlIcon() { return document.createElement('sl-icon'); },
    SlDivider: function SlDivider() { return document.createElement('sl-divider'); }
  }
});

const { groupVariants, createVariantOption, appendVariantOptions } =
  await import('../../../app/src/modules/variant-options.js');

/** @type {any[]} */
const extractors = [
  {
    id: 'grobid', name: 'GROBID Extraction',
    variants: ['grobid.training.segmentation', 'grobid.training.references', 'grobid.service.fulltext'],
    variantInfo: {
      'grobid.training.segmentation': { label: 'Document segmentation', description: 'Model "segmentation"' },
      'grobid.training.references': { label: 'References', description: 'Model "citation"', icon: 'quote' }
    }
  },
  { id: 'llamore', name: 'LLamore', variants: ['llamore-default'] }
];

describe('groupVariants', () => {
  it('groups variants by extractor name, sorted, with undeclared variants last', () => {
    const groups = groupVariants(
      ['unknown.variant', 'llamore-default', 'grobid.training.segmentation', 'grobid.training.references', 'grobid.service.fulltext'],
      extractors
    );
    assert.deepStrictEqual(groups.map(g => g.name), ['GROBID Extraction', 'LLamore', null]);
    assert.deepStrictEqual(groups[0].variants.map(v => v.label), ['Document segmentation', 'grobid.service.fulltext', 'References']);
    assert.deepStrictEqual(groups[2].variants.map(v => v.id), ['unknown.variant']);
  });

  it('only lists the given variants', () => {
    const groups = groupVariants(['llamore-default'], extractors);
    assert.strictEqual(groups.length, 1);
    assert.strictEqual(groups[0].name, 'LLamore');
  });

  it('falls back to the ids without extractors', () => {
    const groups = groupVariants(['b', 'a'], []);
    assert.deepStrictEqual(groups, [{ name: null, variants: [
      { id: 'a', label: 'a', description: null, icon: null },
      { id: 'b', label: 'b', description: null, icon: null }
    ] }]);
  });
});

describe('createVariantOption', () => {
  it('shows the label, the description and id as tooltip, and the icon as prefix', () => {
    const option = /** @type {any} */ (createVariantOption({ id: 'grobid.training.references', label: 'References', description: 'Model "citation"', icon: 'quote' }));
    assert.strictEqual(option.value, 'grobid.training.references');
    assert.strictEqual(option.textContent, 'References');
    assert.strictEqual(option.title, 'Model "citation"\n\ngrobid.training.references');
    const icon = option.querySelector('sl-icon');
    assert.strictEqual(icon.slot, 'prefix');
    assert.strictEqual(icon.getAttribute('name'), 'quote');
  });

  it('has no tooltip and no icon for an undeclared variant', () => {
    const option = /** @type {any} */ (createVariantOption({ id: 'x', label: 'x', description: null, icon: null }));
    assert.strictEqual(option.title, '');
    assert.strictEqual(option.querySelector('sl-icon'), null);
  });
});

describe('appendVariantOptions', () => {
  it('adds a divider and a header per group', () => {
    const select = document.createElement('sl-select');
    appendVariantOptions(select, groupVariants(['llamore-default', 'unknown'], extractors));
    assert.deepStrictEqual([...select.children].map(el => el.tagName.toLowerCase() === 'small' ? `[${el.textContent}]` : el.tagName.toLowerCase()),
      ['sl-divider', '[LLamore]', 'sl-option', 'sl-divider', '[Other]', 'sl-option']);
  });

  it('adds no headers when no extractor declares the variants', () => {
    const select = document.createElement('sl-select');
    appendVariantOptions(select, groupVariants(['a', 'b'], []));
    assert.deepStrictEqual([...select.children].map(el => el.tagName.toLowerCase()), ['sl-option', 'sl-option']);
  });
});
