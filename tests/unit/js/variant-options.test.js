#!/usr/bin/env node

/**
 * Unit tests for the options of the "Model Variant" selectbox: grouping by extractor, labels,
 * tooltips and icons, filtering by the variant-filter config keys.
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
    SlDivider: function SlDivider() { return document.createElement('sl-divider'); },
    SlTooltip: function SlTooltip() { return document.createElement('sl-tooltip'); }
  }
});

const { groupVariants, createVariantOption, appendVariantOptions, parseVariantPatterns, filterVariants, getVariantFilter } =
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
  it('shows the icon as prefix, the label, and the description and id in the tooltip of an info icon', () => {
    const option = /** @type {any} */ (createVariantOption({ id: 'grobid.training.references', label: 'References', description: 'Model "citation"', icon: 'quote' }));
    assert.strictEqual(option.value, 'grobid.training.references');
    const prefix = option.querySelector(':scope > sl-icon[slot="prefix"]');
    assert.strictEqual(prefix.getAttribute('name'), 'quote');
    const tooltip = option.querySelector(':scope > sl-tooltip[slot="suffix"]');
    assert.strictEqual(tooltip.getAttribute('placement'), 'right');
    assert.ok(tooltip.hasAttribute('hoist'));
    assert.strictEqual(tooltip.querySelector('sl-icon').getAttribute('name'), 'info-circle');
    const content = tooltip.querySelector('[slot="content"]');
    assert.strictEqual(content.querySelector('div').textContent, 'Model "citation"');
    assert.strictEqual(content.querySelector('code').textContent, 'grobid.training.references');
    // Shoelace takes the option label from the text and the elements without a slot
    const label = [...option.childNodes].filter(n => n.nodeType === 3 || !n.hasAttribute('slot')).map(n => n.textContent).join('').trim();
    assert.strictEqual(label, 'References');
  });

  it('shows only the id in the tooltip of a labelled variant without description', () => {
    const option = /** @type {any} */ (createVariantOption({ id: 'x.y', label: 'X', description: null, icon: null }));
    const content = option.querySelector('sl-tooltip [slot="content"]');
    assert.strictEqual(content.textContent, 'x.y');
    assert.strictEqual(option.querySelector(':scope > sl-icon'), null);
  });

  it('has no info icon and no icon for an undeclared variant', () => {
    const option = /** @type {any} */ (createVariantOption({ id: 'x', label: 'x', description: null, icon: null }));
    assert.strictEqual(option.querySelector('sl-tooltip'), null);
    assert.strictEqual(option.querySelector('sl-icon'), null);
  });

  it('keeps the show/hide events of the tooltip from reaching the select', () => {
    const select = document.createElement('sl-select');
    const option = createVariantOption({ id: 'x.y', label: 'X', description: 'D', icon: null });
    select.append(option);
    /** @type {string[]} */
    const received = [];
    for (const type of ['sl-show', 'sl-after-show', 'sl-hide', 'sl-after-hide']) {
      select.addEventListener(type, () => received.push(type));
      option.querySelector('sl-tooltip')?.dispatchEvent(new window.Event(type, { bubbles: true, composed: true }));
    }
    assert.deepStrictEqual(received, []);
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

describe('variant filter', () => {
  const ids = ['grobid.training.segmentation', 'grobid.training.references', 'llamore-gemini', 'other']

  it('parses comma-separated, double-quoted patterns', () => {
    const patterns = parseVariantPatterns('"^grobid\\.", "gemini$"');
    assert.deepStrictEqual(patterns.map(p => p.source), ['^grobid\\.', 'gemini$']);
  });

  it('splits unquoted values at commas, keeps quoted commas and takes an empty value as none', () => {
    assert.deepStrictEqual(parseVariantPatterns('segmentation|references').map(p => p.source), ['segmentation|references']);
    assert.deepStrictEqual(parseVariantPatterns('^grobid\\., gemini$').map(p => p.source), ['^grobid\\.', 'gemini$']);
    assert.deepStrictEqual(parseVariantPatterns('"a{1,3}", b').map(p => p.source), ['a{1,3}', 'b']);
    assert.deepStrictEqual(parseVariantPatterns('  '), []);
    assert.deepStrictEqual(parseVariantPatterns(undefined), []);
  });

  it('skips invalid patterns and reports them', () => {
    const errors = [];
    const patterns = parseVariantPatterns('"(", "ok"', pattern => errors.push(pattern));
    assert.deepStrictEqual(patterns.map(p => p.source), ['ok']);
    assert.deepStrictEqual(errors, ['(']);
  });

  it('keeps all variants without patterns', () => {
    assert.deepStrictEqual(filterVariants(ids, [], []), ids);
  });

  it('keeps only variants matching an include pattern (substring search)', () => {
    assert.deepStrictEqual(filterVariants(ids, [/training/], []), ['grobid.training.segmentation', 'grobid.training.references']);
  });

  it('hides variants matching an exclude pattern, even if they match an include pattern', () => {
    assert.deepStrictEqual(filterVariants(ids, [/^grobid/], [/references/]), ['grobid.training.segmentation']);
    assert.deepStrictEqual(filterVariants(ids, [], [/^grobid/]), ['llamore-gemini', 'other']);
  });

  it('reads the patterns from the config keys', async () => {
    /** @type {Record<string, string>} */
    const values = { 'variant-filter.include': '"grobid"', 'variant-filter.exclude': '' };
    const filter = await getVariantFilter({ get: async (key, defaultValue) => values[key] ?? defaultValue });
    assert.deepStrictEqual(filter.include.map(p => p.source), ['grobid']);
    assert.deepStrictEqual(filter.exclude, []);
  });
});
