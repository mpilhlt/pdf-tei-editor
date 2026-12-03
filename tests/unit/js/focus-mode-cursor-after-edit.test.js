#!/usr/bin/env node

/**
 * Verifies that in focus mode, the focus follows a cursor moved into another node right after an
 * edit, before the DOM tree is synced with the text (issue #1042: review shortcuts write the mark
 * into the header and move the cursor to the next unit).
 *
 * @testCovers app/src/modules/xmleditor.js
 * @testCovers app/src/modules/navigatable-xmleditor.js
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import { JSDOM } from 'jsdom';

// Set up jsdom globals BEFORE importing CodeMirror.
const dom = new JSDOM('<!DOCTYPE html><html><head></head><body><div id="editor"></div></body></html>');
dom.window.requestAnimationFrame = (cb) => setTimeout(cb, 0);
dom.window.cancelAnimationFrame = (id) => clearTimeout(id);
global.window = dom.window;
global.Window = dom.window.Window;
global.document = dom.window.document;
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
if (!global.XMLSerializer) global.XMLSerializer = dom.window.XMLSerializer;
if (!global.DOMParser) global.DOMParser = dom.window.DOMParser;
global.Node = dom.window.Node;
global.XPathResult = dom.window.XPathResult;

const { NavXmlEditor } = await import('../../../app/src/modules/navigatable-xmleditor.js');
const { focusRangeField } = await import('../../../app/src/modules/codemirror/focus-mode.js');

const BIBLS = [1, 2, 3, 4].map(i => `  <bibl><author>A${i}</author> <title>T${i}</title></bibl>`).join('\n');
const DOC = `<TEI><teiHeader/><text><body><listBibl>\n${BIBLS}\n</listBibl></body></text></TEI>`;

/** @returns {Promise<NavXmlEditor>} editor with focus mode on and the second bibl focused */
async function focusedEditor() {
  const div = document.createElement('div');
  div.id = `editor-${Date.now()}-${Math.random()}`;
  document.body.appendChild(div);
  const editor = new NavXmlEditor(div.id, null);
  await editor.loadXml(DOC);
  editor.parentPath = '//bibl';
  editor.setFocusMode(true);
  editor.selectByIndex(2);
  // let the selection changes of the setup be handled
  await new Promise(resolve => setTimeout(resolve, 50));
  return editor;
}

describe('focus mode and cursor moves right after an edit', () => {
  it('moves the focus to the node the cursor moves to, although the DOM is not synced yet', async () => {
    const editor = await focusedEditor();
    const view = editor.getView();
    // an edit above the nodes, like a review shortcut writing its mark into the header, shifts
    // all positions; the DOM tree is only synced 1 s later
    const header = view.state.doc.toString().indexOf('<teiHeader/>');
    view.dispatch({ changes: { from: header, to: header + '<teiHeader/>'.length, insert: '<teiHeader><listAnnotation/></teiHeader>' } });
    const text = view.state.doc.toString();

    const selected = new Promise(resolve => editor.once('selectionChanged', resolve));
    view.dispatch({ selection: { anchor: text.indexOf('<author>A3') + '<author>'.length } });
    await selected;
    await new Promise(resolve => setTimeout(resolve, 0));
    const third = text.indexOf('<bibl><author>A3');
    const range = view.state.field(focusRangeField);
    assert.strictEqual(range?.from, third, 'the focus is on the third bibl');
    assert.strictEqual(editor.selectedXpath, '(//bibl)[3]');
  });
});
