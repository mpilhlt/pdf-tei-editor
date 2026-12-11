/**
 * Taking over the editing of a document from another window or session of the same user (#1022).
 *
 * When the user opens a document that they edit in another session, a dialog asks whether to edit
 * it here instead. Confirming takes over the lock and makes the other window read-only;
 * cancelling opens it read-only. When the other session releases the lock, the read-only window
 * becomes editable. In both cases, the validation diagnostics of the document are shown.
 *
 * @testCovers app/src/plugins/services/plugin.js
 * @testCovers app/src/plugins/client/plugin.js
 * @testCovers fastapi_app/routers/files_locks.py
 * @testCovers fastapi_app/lib/core/locking.py
 */

/**
 * @import { Page } from '@playwright/test'
 */

import { test, expect } from '../fixtures/debug-on-failure.js';
import { setupTestConsoleCapture, setupErrorFailure, waitForTestMessage } from './helpers/test-logging.js';
import { navigateAndLogin, performLogout, releaseAllLocks } from './helpers/login-helper.js';
import { selectFirstDocuments } from './helpers/extraction-helper.js';

const ALLOWED_ERROR_PATTERNS = [
  'Failed to load resource.*401.*UNAUTHORIZED',
  'Failed to load resource.*423.*LOCKED',
  'Failed to load autocomplete data.*No schema location found',
  'api/validate/autocomplete-data.*400.*BAD REQUEST',
  'offsetParent is not set.*cannot scroll',
  // the heartbeat of the window that lost or released the lock
  'Failed to load resource.*409.*Conflict',
];

/** Schema declaration, validated against the bundled core schema */
const XML_MODEL = '<?xml-model href="https://raw.githubusercontent.com/mpilhlt/pdf-tei-editor/main/schema/rng/tei-bib.rng" type="application/xml" schematypens="http://relaxng.org/ns/structure/1.0"?>';

/** An element the TEI schema does not allow, so that validation reports a diagnostic */
const INVALID_ELEMENT = '<lockTakeOverProbe/>';

/**
 * Saves the document open in the page, with an invalid element, as a new version of the user and
 * loads it.
 * @param {Page} page
 * @returns {Promise<string>} The stable_id of the new version
 */
async function loadInvalidVersion(page) {
  const stableId = await page.evaluate(async ({ invalid, MODEL }) => {
    const w = /** @type {any} */ (window);
    const xml = w.app.getDependency('xmleditor').getXML()
      .replace(/<TEI[\s>]/, model => `${MODEL}\n${model}`)
      .replace(/<body>/, `<body>${invalid}`);
    const res = await w.client.apiClient.filesSave({ xml_string: xml, file_id: 'lock-take-over-probe', new_version: true });
    await w.app.getDependency('services').load({ xml: res.file_id });
    return res.file_id;
  }, { invalid: INVALID_ELEMENT, MODEL: XML_MODEL });
  await waitForEditable(page, stableId, false);
  return stableId;
}

/**
 * Waits until the page shows the document, editable or read-only.
 * @param {Page} page
 * @param {string} stableId
 * @param {boolean} readOnly
 * @returns {Promise<void>}
 */
async function waitForEditable(page, stableId, readOnly) {
  await page.waitForFunction(({ stableId, readOnly }) => {
    const state = /** @type {any} */ (window).app.getCurrentState();
    return state.xml === stableId && state.editorReadOnly === readOnly;
  }, { stableId, readOnly }, { timeout: 20000 });
}

/**
 * Waits until the editor shows a validation diagnostic for the invalid element, and the expanded
 * diagnostics drawer lists it.
 * @param {Page} page
 * @returns {Promise<void>}
 */
async function waitForValidationDiagnostic(page) {
  await page.waitForFunction(() => {
    const w = /** @type {any} */ (window);
    const view = w.app.getDependency('xmleditor').getView();
    const at = view.state.doc.toString().indexOf('<lockTakeOverProbe');
    const inEditor = w.app.getDependency('lint-utils').collectDiagnostics(view.state)
      .some((/** @type {any} */ d) => !d.source && d.from <= at + 20 && d.to >= at);
    const drawer = w.ui.pdfViewer.diagnosticsDrawer;
    const listed = !drawer.classList.contains('empty') && !drawer.classList.contains('retracted')
      && /lockTakeOverProbe/.test(drawer.list.textContent);
    return inEditor && listed;
  }, null, { timeout: 30000 });
}

/**
 * Starts loading the document in the page without waiting for the load, which waits for the
 * take-over dialog, and answers the dialog.
 * @param {Page} page
 * @param {string} stableId
 * @param {boolean} confirm
 * @returns {Promise<void>}
 */
async function openAndAnswer(page, stableId, confirm) {
  await page.evaluate((stableId) => {
    const w = /** @type {any} */ (window);
    w.app.getDependency('services').load({ xml: stableId });
  }, stableId);
  await page.waitForFunction(() => /** @type {any} */ (window).ui.dialog.open, null, { timeout: 20000 });
  const message = await page.evaluate(() => /** @type {any} */ (window).ui.dialog.message.textContent);
  expect(message).toBe('You have this document open for editing in another window or session. Edit here instead?');
  await page.waitForTimeout(500);
  await page.evaluate((confirm) => {
    const dialog = /** @type {any} */ (window).ui.dialog;
    (confirm ? dialog.confirmBtn : dialog.cancelBtn).click();
  }, confirm);
}

test.describe('Taking over the editing of a document', () => {

  test('confirming the dialog takes over the lock, the other window becomes read-only', async ({ page, browser }) => {
    test.setTimeout(120000);
    const logsA = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(logsA, ALLOWED_ERROR_PATTERNS);
    const contextB = await browser.newContext();
    const pageB = await contextB.newPage();
    const logsB = setupTestConsoleCapture(pageB);

    try {
      await navigateAndLogin(page, 'testreviewer', 'reviewerpass');
      expect((await selectFirstDocuments(page)).success).toBe(true);
      const stableId = await loadInvalidVersion(page);
      await waitForValidationDiagnostic(page);

      await navigateAndLogin(pageB, 'testreviewer', 'reviewerpass');
      expect((await selectFirstDocuments(pageB)).success).toBe(true);
      await openAndAnswer(pageB, stableId, true);

      await waitForEditable(pageB, stableId, false);
      await waitForTestMessage(logsA, 'LOCK_TAKEN_OVER', 15000);
      await waitForEditable(page, stableId, true);
      await waitForValidationDiagnostic(pageB);

      const locks = await pageB.evaluate(async () => (await /** @type {any} */ (window).client.apiClient.filesLocks()).locked_files);
      expect(locks).toContain(stableId);
      expect(logsB.some(log => log.text.includes('LOCK_TAKE_OVER_ASKED'))).toBe(true);
    } finally {
      stopErrorMonitoring();
      await releaseAllLocks(pageB);
      await performLogout(pageB);
      await contextB.close();
      await releaseAllLocks(page);
      await performLogout(page);
    }
  });

  test('a read-only window becomes editable with diagnostics when the other session releases the lock', async ({ page, browser }) => {
    test.setTimeout(120000);
    const logsA = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(logsA, ALLOWED_ERROR_PATTERNS);
    const contextB = await browser.newContext();
    const pageB = await contextB.newPage();
    setupTestConsoleCapture(pageB);

    try {
      await navigateAndLogin(page, 'testreviewer', 'reviewerpass');
      expect((await selectFirstDocuments(page)).success).toBe(true);
      const stableId = await loadInvalidVersion(page);
      await waitForValidationDiagnostic(page);

      await navigateAndLogin(pageB, 'testreviewer', 'reviewerpass');
      expect((await selectFirstDocuments(pageB)).success).toBe(true);
      await openAndAnswer(pageB, stableId, false);
      await waitForEditable(pageB, stableId, true);

      // the other session closes the document
      await page.evaluate(async (stableId) => {
        await /** @type {any} */ (window).client.apiClient.filesReleaseLock({ file_id: stableId });
      }, stableId);

      await waitForEditable(pageB, stableId, false);
      await waitForValidationDiagnostic(pageB);
    } finally {
      stopErrorMonitoring();
      await releaseAllLocks(pageB);
      await performLogout(pageB);
      await contextB.close();
      await releaseAllLocks(page);
      await performLogout(page);
    }
  });
});
