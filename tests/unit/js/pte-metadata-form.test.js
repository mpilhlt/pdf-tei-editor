#!/usr/bin/env node

/**
 * `<pte-metadata-form>`, the form for the metadata fields of a variant on plugin upload pages:
 * sections, widgets by kind, values, required fields, form data.
 *
 * @testCovers app/public/components/pte-metadata-form.js
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { url: 'http://localhost/' });
global.window = dom.window;
global.document = dom.window.document;
global.HTMLElement = dom.window.HTMLElement;
global.customElements = dom.window.customElements;
global.CustomEvent = dom.window.CustomEvent;

const { groupFields, isVisible, PteMetadataForm } = await import('../../../app/public/components/pte-metadata-form.js');

/** @type {import('../../../app/public/components/pte-metadata-form.js').MetadataFieldInfo[]} */
const FIELDS = [
  { id: 'core.title', label: 'Title', kind: 'text', section: 'Identification', order: 1, required: true },
  { id: 'core.authors', label: 'Authors', kind: 'names', section: 'Identification', order: 2, repeatable: true },
  { id: 'x.type', label: 'Type', kind: 'choice', section: 'Description', order: 10, choices: ['letter', 'note'] },
  { id: 'core.language', label: 'Languages', kind: 'languages', section: 'Description', order: 11 },
  { id: 'x.places', label: 'Places', kind: 'text', section: 'Identification', order: 3, repeatable: true },
];

/**
 * @param {Element} element
 * @param {string} value
 * @param {string} [type]
 */
function type(element, value, type = 'input') {
  /** @type {HTMLInputElement} */ (element).value = value;
  element.dispatchEvent(new dom.window.Event(type));
}

describe('pte-metadata-form', () => {
  it('groups fields by section in field order', () => {
    assert.deepStrictEqual(groupFields(FIELDS).map(g => [g.section, g.fields.map(f => f.id)]), [
      ['Identification', ['core.title', 'core.authors', 'x.places']],
      ['Description', ['x.type', 'core.language']],
    ]);
  });

  it('collects values, reports required fields and fills the form data', async () => {
    const form = /** @type {InstanceType<typeof PteMetadataForm>} */ (document.createElement('pte-metadata-form'));
    form.fields = FIELDS;
    document.body.append(form);
    const root = /** @type {ShadowRoot} */ (form.shadowRoot);
    assert.deepStrictEqual([...root.querySelectorAll('section h3')].map(h => h.textContent), ['Identification', 'Description']);
    assert.deepStrictEqual(form.sections, [
      { id: 'identification', title: 'Identification', hidden: false, required: 1, missing: ['Title'] },
      { id: 'description', title: 'Description', hidden: false, required: 0, missing: [] },
    ]);

    assert.deepStrictEqual(form.validate(), ['Title']);
    assert.ok(root.querySelector('.field[data-id="core.title"]')?.classList.contains('invalid'));

    type(root.querySelector('#f-core_title'), ' Brief an X ');
    const names = root.querySelectorAll('.field[data-id="core.authors"] input');
    type(names[0], 'Anna');
    type(names[1], 'Muster');
    type(root.querySelector('#f-x_type'), 'letter', 'change');
    type(root.querySelector('#f-core_language'), 'de, la');
    // a second value of a repeatable field
    /** @type {HTMLButtonElement} */ (root.querySelector('.field[data-id="x.places"] .add')).click();
    const places = root.querySelectorAll('.field[data-id="x.places"] input');
    type(places[0], 'Berlin');
    type(places[1], 'Wien');

    assert.deepStrictEqual(form.values, {
      'core.title': 'Brief an X',
      'core.authors': [{ given: 'Anna', family: 'Muster' }],
      'x.places': ['Berlin', 'Wien'],
      'x.type': 'letter',
      'core.language': ['de', 'la'],
    });
    assert.deepStrictEqual(form.validate(), []);
    assert.deepStrictEqual(form.sections[0].missing, []);

    // setting the variant loads its fields
    const requested = [];
    global.fetch = async (url) => { requested.push(String(url)); return new Response(JSON.stringify(FIELDS), { status: 200 }); };
    form.variant = 'archival-edition';
    await form.ready;
    assert.deepStrictEqual(requested, ['http://localhost/api/v1/metadata/fields?variant=archival-edition']);
    const data = new FormData();
    form.appendTo(data);
    assert.strictEqual(data.get('variant'), 'archival-edition');
    // values of fields that are still there are kept
    assert.deepStrictEqual(JSON.parse(String(data.get('metadata')))['core.title'], 'Brief an X');
  });

  it('shows given values', () => {
    const form = /** @type {InstanceType<typeof PteMetadataForm>} */ (document.createElement('pte-metadata-form'));
    form.fields = FIELDS;
    form.values = { 'core.title': 'T', 'core.authors': [{ family: 'A' }, { family: 'B' }] };
    const root = /** @type {ShadowRoot} */ (form.shadowRoot);
    assert.strictEqual(/** @type {HTMLInputElement} */ (root.querySelector('#f-core_title')).value, 'T');
    assert.strictEqual(root.querySelectorAll('.field[data-id="core.authors"] .row').length, 2);
  });

  it('hides derived fields and fields whose condition does not hold, without their values', () => {
    const fields = [
      { id: 'core.title', label: 'Title', kind: 'text', derived: true },
      { id: 'x.type', label: 'Type', kind: 'text', section: 'A', order: 1 },
      { id: 'x.recipient', label: 'Recipient', kind: 'text', section: 'Letters', order: 2, required: true, visible_when: { field: 'x.type', values: ['Letter'] } },
      { id: 'x.pages', label: 'Pages', kind: 'text', section: 'A', order: 3, read_only: true },
    ];
    assert.strictEqual(isVisible(fields[0], {}), false);
    assert.strictEqual(isVisible(fields[2], { 'x.type': ' letter ' }), true);
    const form = /** @type {InstanceType<typeof PteMetadataForm>} */ (document.createElement('pte-metadata-form'));
    form.fields = fields;
    form.values = { 'x.recipient': 'R', 'core.title': 'T' };
    const root = /** @type {ShadowRoot} */ (form.shadowRoot);
    assert.strictEqual(root.querySelector('.field[data-id="core.title"]'), null);
    const recipient = /** @type {HTMLElement} */ (root.querySelector('.field[data-id="x.recipient"]'));
    assert.ok(recipient.hidden);
    assert.ok(/** @type {HTMLElement} */ (recipient.closest('section')).hidden);
    assert.deepStrictEqual(form.sections.map(section => [section.title, section.hidden]), [['A', false], ['Letters', true]]);
    assert.deepStrictEqual(form.values, {});
    assert.deepStrictEqual(form.validate(), []);

    const typeInput = /** @type {HTMLInputElement} */ (root.querySelector('#f-x_type'));
    type(typeInput, 'letter');
    assert.strictEqual(root.querySelector('#f-x_type'), typeInput, 'typing does not re-render the form');
    assert.ok(!recipient.hidden);
    assert.deepStrictEqual(form.values, { 'x.type': 'letter', 'x.recipient': 'R' });
    assert.ok(/** @type {HTMLInputElement} */ (root.querySelector('#f-x_pages')).disabled);
  });

  it('offers the choices of free text fields as suggestions', () => {
    const form = /** @type {InstanceType<typeof PteMetadataForm>} */ (document.createElement('pte-metadata-form'));
    form.fields = [{ id: 'x.kind', label: 'Kind', kind: 'text', choices: ['letter', 'note'] }];
    const root = /** @type {ShadowRoot} */ (form.shadowRoot);
    const input = /** @type {HTMLInputElement} */ (root.querySelector('#f-x_kind'));
    const list = root.getElementById(/** @type {string} */ (input.getAttribute('list')));
    assert.deepStrictEqual([...(list?.querySelectorAll('option') ?? [])].map(option => option.value), ['letter', 'note']);
    type(input, 'other: invitation');
    assert.deepStrictEqual(form.values, { 'x.kind': 'other: invitation' });
  });
});

describe('pte-metadata-form texts', () => {
  it('uses the translator for the fixed texts, English without one', () => {
    const form = /** @type {InstanceType<typeof PteMetadataForm>} */ (document.createElement('pte-metadata-form'));
    form.fields = [...FIELDS, { id: 'x.note', label: 'Note', kind: 'text', order: 20 }];
    const root = /** @type {ShadowRoot} */ (form.shadowRoot);
    assert.strictEqual(root.querySelector('button.add')?.textContent, 'Add another');
    assert.strictEqual(form.sections.at(-1)?.title, 'General');

    form.translate = (key, params = {}) => key === 'general' ? 'Allgemein' : key === 'name_part' ? `${params.part} ${params.number} (${params.field})` : key === 'given_name' ? 'Vorname' : undefined;
    assert.strictEqual(form.sections.at(-1)?.title, 'Allgemein');
    assert.strictEqual(root.querySelector('button.add')?.textContent, 'Add another', 'a text the translator lacks stays English');
    const given = /** @type {HTMLInputElement} */ (root.querySelector('[data-id="core.authors"] input'));
    assert.strictEqual(given.placeholder, 'Vorname');
    assert.strictEqual(given.getAttribute('aria-label'), 'Vorname 1 (Authors)');
  });
});
