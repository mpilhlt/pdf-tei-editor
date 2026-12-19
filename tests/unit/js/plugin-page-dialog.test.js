/**
 * Unit tests for `window.pteDialog`, the modal dialogs of backend plugin pages that the sandbox client
 * script provides (`_DIALOG_SCRIPT` in fastapi_app/lib/plugins/plugin_tools.py).
 *
 * @testCovers fastapi_app/lib/plugins/plugin_tools.py
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'fs';
import path from 'path';
import { JSDOM } from 'jsdom';
import { projectRoot } from '../../../scripts/build/lib/paths.js';

/** The script as the server sends it, read from plugin_tools.py */
function dialogScript() {
  const source = readFileSync(path.join(projectRoot, 'fastapi_app', 'lib', 'plugins', 'plugin_tools.py'), 'utf8');
  const start = source.indexOf('_DIALOG_SCRIPT = r"""') + '_DIALOG_SCRIPT = r"""'.length;
  const end = source.indexOf('"""', start);
  assert.ok(start > 20 && end > start, 'the script is found in plugin_tools.py');
  return source.slice(start, end);
}

/**
 * A page with the script; jsdom has no showModal()/close() of <dialog>, so they are stubbed.
 * @returns {any} the window
 */
function loadPage() {
  const dom = new JSDOM('<!DOCTYPE html><html><head></head><body></body></html>', { runScripts: 'outside-only' });
  const { window } = dom;
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  window.HTMLDialogElement.prototype.close = function (value) {
    this.returnValue = value ?? '';
    this.open = false;
    this.dispatchEvent(new window.Event('close'));
  };
  window.eval(dialogScript());
  return window;
}

/**
 * Click a button of the open dialog.
 * @param {any} window
 * @param {number} index - 0: Cancel (if any), last: OK
 */
function press(window, index) {
  const buttons = [...window.document.querySelectorAll('dialog.pte-dialog button')];
  const button = index < 0 ? buttons[buttons.length + index] : buttons[index];
  if (button.value === 'ok') button.closest('dialog').close('ok');
  else button.click();
}

describe('pteDialog of plugin pages', () => {
  it('confirm() shows the message with Cancel and OK and resolves with the choice', async () => {
    const window = loadPage();
    const confirmed = window.pteDialog.confirm('Publish?');
    const dialog = window.document.querySelector('dialog.pte-dialog');
    assert.ok(dialog, 'the dialog is shown');
    assert.strictEqual(dialog.querySelector('h2').textContent, 'Confirm');
    assert.strictEqual(dialog.querySelector('.pte-dialog-message').textContent, 'Publish?');
    assert.deepStrictEqual([...dialog.querySelectorAll('button')].map(b => b.textContent), ['Cancel', 'OK']);
    press(window, -1);
    assert.strictEqual(await confirmed, true);

    const cancelled = window.pteDialog.confirm('Again?', 'Title');
    press(window, 0);
    assert.strictEqual(await cancelled, false);
    assert.strictEqual(window.document.querySelector('dialog.pte-dialog'), null, 'the dialog is removed');
  });

  it('prompt() resolves with the input, alert() has OK only', async () => {
    const window = loadPage();
    const answer = window.pteDialog.prompt('Name?', 'Input', 'abc');
    assert.strictEqual(window.document.querySelector('dialog.pte-dialog input').value, 'abc');
    press(window, -1);
    assert.strictEqual(await answer, 'abc');

    const alerted = window.pteDialog.alert('Done');
    assert.deepStrictEqual([...window.document.querySelectorAll('dialog.pte-dialog button')].map(b => b.textContent), ['OK']);
    press(window, -1);
    assert.strictEqual(await alerted, undefined);
  });
});
