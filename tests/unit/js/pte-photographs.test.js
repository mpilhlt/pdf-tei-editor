#!/usr/bin/env node

/**
 * `<pte-photographs>`, the photographs card of upload pages that build a PDF from images:
 * natural order, label schemes, ZIP archives unpacked in the browser, and the form data for
 * `POST /api/v1/files/from-images`.
 *
 * @testCovers app/public/components/pte-photographs.js
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import { deflateRawSync } from 'node:zlib';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>');
global.window = dom.window;
global.document = dom.window.document;
global.HTMLElement = dom.window.HTMLElement;
global.customElements = dom.window.customElements;
global.CustomEvent = dom.window.CustomEvent;

const { naturalCompare, schemeLabels, readZip, PtePhotographs } = await import('../../../app/public/components/pte-photographs.js');

/**
 * A ZIP archive with the given entries; `deflate` entries are compressed
 * @param {Array<{name: string, data: string, deflate?: boolean}>} entries
 * @returns {Blob}
 */
function makeZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, data, deflate } of entries) {
    const nameBytes = Buffer.from(name);
    const raw = Buffer.from(data);
    const body = deflate ? deflateRawSync(raw) : raw;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(deflate ? 8 : 0, 10);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, body);
    centrals.push(central, nameBytes);
    offset += local.length + nameBytes.length + body.length;
  }
  const centralSize = centrals.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return new Blob([...locals, ...centrals, end]);
}

describe('pte-photographs helpers', () => {
  it('orders names naturally', () => {
    assert.deepStrictEqual(['p10.jpg', 'P1.jpg', 'p2.jpg'].sort(naturalCompare), ['P1.jpg', 'p2.jpg', 'p10.jpg']);
  });

  it('creates labels from schemes', () => {
    assert.deepStrictEqual(schemeLabels('recto-verso', 3), ['1r', '1v', '2r']);
    assert.deepStrictEqual(schemeLabels('numbers', 2), ['1', '2']);
    assert.deepStrictEqual(schemeLabels('none', 2), ['', '']);
  });

  it('reads stored and deflated ZIP entries and skips others', async () => {
    const zip = makeZip([
      { name: 'scans/', data: '' },
      { name: 'scans/p2.jpg', data: 'two' },
      { name: 'scans/p10.png', data: 'ten ten ten ten', deflate: true },
      { name: '__MACOSX/._p2.jpg', data: 'x' },
      { name: 'notes.txt', data: 'n' },
    ]);
    const { files, skipped } = await readZip(zip);
    assert.deepStrictEqual(files.map(f => f.name), ['scans/p2.jpg', 'scans/p10.png']);
    assert.strictEqual(await files[1].file.text(), 'ten ten ten ten');
    assert.deepStrictEqual(skipped, [
      { name: '__MACOSX/._p2.jpg', reason: 'hidden or system file', code: 'reason_hidden' },
      { name: 'notes.txt', reason: 'not an image', code: 'reason_not_image' },
    ]);
  });

  it('rejects data that is no ZIP archive', async () => {
    await assert.rejects(readZip(new Blob(['nothing'])), { message: 'not a readable ZIP archive', code: 'error_unreadable' });
  });
});

describe('<pte-photographs>', () => {
  it('orders, labels and rotates pages and fills the form data', async () => {
    const element = /** @type {InstanceType<typeof PtePhotographs>} */ (document.createElement('pte-photographs'));
    document.body.append(element);
    let changes = 0;
    element.addEventListener('change', () => changes++);
    await element.addFiles([
      new File(['b'], 'p10.jpg'),
      new File(['a'], 'p2.jpg'),
      /** @type {File} */ (/** @type {unknown} */ (Object.assign(makeZip([{ name: 'p1.png', data: 'z' }]), { name: 'more.zip' }))),
      new File(['x'], 'notes.pdf'),
    ]);
    assert.deepStrictEqual(element.pages.map(p => [p.name, p.label]), [['more.zip/p1.png', '1r'], ['p2.jpg', '1v'], ['p10.jpg', '2r']]);
    assert.ok(changes > 0);

    element.setLabel(2, '2r-3v');
    // a label set from outside (a loaded draft) shows in the row's input
    const labelInput = /** @type {HTMLInputElement} */ (element.shadowRoot.querySelector('tr[data-index="2"] td.label input'));
    assert.strictEqual(labelInput.value, '2r-3v');
    element.move(0, 2);
    element.rotate(0, -90);
    assert.deepStrictEqual(element.pages.map(p => [p.name, p.label, p.rotation]), [
      ['p2.jpg', '1r', 270], ['p10.jpg', '2r-3v', 0], ['more.zip/p1.png', '2r', 0],
    ]);

    element.labelScheme = 'numbers';
    assert.deepStrictEqual(element.pages.map(p => p.label), ['1', '2r-3v', '3']);
    element.applyScheme(true);
    assert.deepStrictEqual(element.pages.map(p => p.label), ['1', '2', '3']);

    const form = new FormData();
    element.appendTo(form);
    assert.deepStrictEqual(form.getAll('files').map(f => /** @type {File} */ (f).name), ['p2.jpg', 'p10.jpg', 'p1.png']);
    assert.strictEqual(form.get('order'), 'given');
    assert.strictEqual(form.get('labels'), '["1","2","3"]');
    assert.strictEqual(form.get('rotations'), '[270,0,0]');

    element.labelScheme = 'none';
    const unlabelled = new FormData();
    element.appendTo(unlabelled);
    assert.strictEqual(unlabelled.get('labels'), null);

    element.clear();
    assert.strictEqual(element.pages.length, 0);
  });
});

describe('<pte-photographs> texts', () => {
  /**
   * A translator that marks every text it translates
   * @param {string} key
   * @param {Record<string, string|number>} [params]
   * @returns {string|undefined}
   */
  const translate = (key, params = {}) => key === 'drop' ? `DE drop ${params.browse} here` : `DE ${key}${Object.keys(params).length ? ' ' + JSON.stringify(params) : ''}`;

  it('shows the English texts without a translator', () => {
    const element = /** @type {InstanceType<typeof PtePhotographs>} */ (document.createElement('pte-photographs'));
    const root = /** @type {ShadowRoot} */ (element.shadowRoot);
    assert.match(root.querySelector('.drop')?.textContent ?? '', /Drop photographs or a ZIP archive here, or browse/);
    assert.strictEqual(root.querySelector('.sort')?.textContent, 'Sort by name');
    assert.strictEqual(root.querySelector('.segmented')?.getAttribute('aria-label'), 'Page label scheme');
  });

  it('translates the fixed texts, rows and messages', async () => {
    const element = /** @type {InstanceType<typeof PtePhotographs>} */ (document.createElement('pte-photographs'));
    document.body.append(element);
    element.translate = translate;
    const root = /** @type {ShadowRoot} */ (element.shadowRoot);
    const prompt = /** @type {HTMLElement} */ (root.querySelector('.prompt'));
    assert.strictEqual(prompt.textContent, 'DE drop DE browse here');
    assert.strictEqual(prompt.querySelector('button.choose')?.textContent, 'DE browse');
    assert.strictEqual(root.querySelector('.sort')?.getAttribute('title'), 'DE sort_title');
    assert.strictEqual(root.querySelector('[data-scheme="none"]')?.textContent, 'DE scheme_none');
    assert.strictEqual(root.querySelector('[data-scheme="numbers"]')?.textContent, '1, 2, 3 …');

    /** @type {string[]} */
    const errors = [];
    element.addEventListener('error', event => errors.push(/** @type {CustomEvent} */ (event).detail.message));
    await element.addFiles([
      new File(['a'], 'p1.jpg'),
      new File(['x'], 'notes.pdf'),
      /** @type {File} */ (/** @type {unknown} */ (Object.assign(new Blob(['nothing']), { name: 'broken.zip' }))),
    ]);
    assert.deepStrictEqual(errors, [
      'DE not_image_or_zip {"file":"notes.pdf"}',
      'DE file_error {"file":"broken.zip","error":"DE error_unreadable"}',
    ]);
    assert.strictEqual(root.querySelector('tr[data-index="0"] button[aria-label="DE remove"]')?.getAttribute('title'), 'DE remove');
    assert.strictEqual(root.querySelector('tr[data-index="0"] td.label input')?.getAttribute('aria-label'), 'DE page_label {"number":1}');
    element.remove();
  });
});
