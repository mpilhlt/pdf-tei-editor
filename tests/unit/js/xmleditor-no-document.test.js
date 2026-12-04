#!/usr/bin/env node

/**
 * Verifies that XMLEditor hides its gutters and content while no document is loaded (before the
 * first loadXml() and after clear()), so that no line number and no empty active line show.
 *
 * @testCovers app/src/modules/xmleditor.js
 */


import { describe, it } from 'node:test';
import assert from 'node:assert';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!DOCTYPE html><html><body><div id="editor"></div></body></html>');
dom.window.requestAnimationFrame = (cb) => setTimeout(cb, 0);
dom.window.cancelAnimationFrame = (id) => clearTimeout(id);
global.window = dom.window;
global.Window = dom.window.Window;
global.document = dom.window.document;
global.Node = dom.window.Node;
global.DOMParser = dom.window.DOMParser;
global.XMLSerializer = dom.window.XMLSerializer;
global.XPathResult = dom.window.XPathResult;
global.MutationObserver = dom.window.MutationObserver;
global.requestAnimationFrame = dom.window.requestAnimationFrame;
global.cancelAnimationFrame = dom.window.cancelAnimationFrame;
if (!global.window.getSelection) {
  global.window.getSelection = () => ({
    rangeCount: 0, addRange() {}, removeAllRanges() {},
    getRangeAt() { return { startContainer: null, startOffset: 0, endContainer: null, endOffset: 0 }; }
  });
}
if (!global.document.getSelection) global.document.getSelection = global.window.getSelection;
if (!global.Range) global.Range = dom.window.Range;
// jsdom has no layout; CodeMirror measures ranges when scrolling and drawing the selection
dom.window.Range.prototype.getClientRects = () => /** @type {any} */ ([]);
dom.window.Range.prototype.getBoundingClientRect = () => /** @type {any} */ ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 });
if (!global.StaticRange) global.StaticRange = dom.window.StaticRange;

const { XMLEditor } = await import('../../../app/src/modules/xmleditor.js');

const XML = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body><p>Hello</p></body></text></TEI>';

/**
 * Creates a fresh XMLEditor in the editor div.
 * @returns {XMLEditor}
 */
function createEditor() {
  const parent = document.getElementById('editor');
  parent.innerHTML = '';
  return new XMLEditor('editor');
}

describe('XMLEditor without a document', () => {
  it('is hidden before the first document is loaded', () => {
    const editor = createEditor();
    assert.strictEqual(editor.hasDocument(), false);
    assert.ok(editor.getView().dom.classList.contains('cm-no-document'));
  });

  it('is shown once a document is loaded', async () => {
    const editor = createEditor();
    await editor.loadXml(XML);
    assert.strictEqual(editor.hasDocument(), true);
    assert.ok(!editor.getView().dom.classList.contains('cm-no-document'));
  });

  it('is hidden again after clear()', async () => {
    const editor = createEditor();
    await editor.loadXml(XML);
    editor.clear();
    assert.strictEqual(editor.hasDocument(), false);
    assert.ok(editor.getView().dom.classList.contains('cm-no-document'));
    // a later state update (here: a selection change) keeps the class, which CodeMirror manages
    editor.getView().dispatch({ selection: { anchor: 0 } });
    assert.ok(editor.getView().dom.classList.contains('cm-no-document'));
  });
});
