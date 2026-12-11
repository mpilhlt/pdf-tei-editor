/**
 * Unloading a document with the clear (X) buttons of the source and target selectboxes (#1056).
 *
 * The clear button of the target selectbox unloads the XML document and releases its lock, the
 * PDF stays. The clear button of the source selectbox unloads the PDF and the XML document.
 *
 * @testCovers app/src/plugins/file-selection/plugin.js
 * @testCovers app/src/plugins/services/plugin.js
 * @testCovers app/src/plugins/file-selection/file-selection.html
 * @testCovers app/src/modules/xmleditor.js
 * @testCovers app/src/plugins/xmleditor/plugin.js
 * @testCovers app/src/plugins/pdfviewer/plugin.js
 * @testCovers app/src/plugins/backend-plugins/plugin.js
 * @testCovers app/src/plugins/document-rules/plugin.js
 */

import { test, expect } from '../fixtures/debug-on-failure.js';
import { setupTestConsoleCapture, setupErrorFailure, waitForTestMessage } from './helpers/test-logging.js';
import { navigateAndLogin, performLogout, releaseAllLocks } from './helpers/login-helper.js';
import { selectFirstDocuments } from './helpers/extraction-helper.js';

const ALLOWED_ERROR_PATTERNS = [
  'Failed to load resource.*401.*UNAUTHORIZED',
  'Failed to load autocomplete data.*No schema location found',
  'api/validate/autocomplete-data.*400.*BAD REQUEST',
  'offsetParent is not set.*cannot scroll',
];

/**
 * Returns the document state and the server's locks
 * @param {import('@playwright/test').Page} page
 */
async function documentState(page) {
  return page.evaluate(async () => {
    const win = /** @type {any} */ (window);
    const state = win.app.getCurrentState();
    const locks = await win.client.apiClient.filesLocks();
    return {
      pdf: state.pdf,
      xml: state.xml,
      locked: locks.locked_files,
      pdfValue: win.ui.toolbar.pdf.value,
      pdfShown: !!win.app.getDependency('pdfviewer').pdfDoc,
      xmlValue: win.ui.toolbar.xml.value,
      // without a document the editor shows neither line numbers nor an empty active line
      xmlShown: win.app.getDependency('xmleditor').hasDocument(),
      xmlToolbarInert: win.ui.xmlEditor.toolbar.inert,
      pdfToolbarInert: win.ui.pdfViewer.toolbar.inert,
      // enabled entries of the toolbar menus (frontend and backend plugins) that act on the open document
      // (the task menus belong to the removable `tools` plugin)
      hasTools: win.app.hasDependency('tools'),
      enabledDocumentMenuItems: (win.app.hasDependency('tools') ? ['ai', 'tools', 'reports', 'admin'] : [])
        .flatMap(id => Array.from(win.app.getDependency('tools').getMenu(id).querySelectorAll('sl-menu-item'))).filter(item => !item.disabled && /refresh document rules|analyze current xml/i.test(item.textContent))
        .map(item => item.textContent.trim()),
      editorScrollerVisible: getComputedStyle(document.querySelector('#codemirror-container .cm-scroller')).visibility !== 'hidden',
    };
  });
}

test.describe('Unloading a document from the file selection', () => {

  test('the clear button of the source selectbox unloads the PDF and the XML', async ({ page }) => {
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);

    try {
      await navigateAndLogin(page, 'testreviewer', 'reviewerpass');
      const loadResult = await selectFirstDocuments(page);
      expect(loadResult.success).toBe(true);
      const loaded = await documentState(page);
      expect(loaded.pdfShown).toBe(true);

      await page.locator('sl-select[name="pdf"] [part~="clear-button"]').click();
      await waitForTestMessage(consoleLogs, 'DOCUMENT_UNLOADED', 10000);
      const unloaded = await documentState(page);
      expect(unloaded.pdf).toBeNull();
      expect(unloaded.xml).toBeNull();
      expect(unloaded.pdfShown).toBe(false);
      expect(unloaded.locked).not.toContain(loaded.xml);
      // the toolbars and menu entries that need a document are disabled
      expect(unloaded.xmlToolbarInert).toBe(true);
      expect(unloaded.pdfToolbarInert).toBe(true);
      expect(unloaded.enabledDocumentMenuItems).toEqual([]);
    } finally {
      stopErrorMonitoring();
      await releaseAllLocks(page);
      await performLogout(page);
    }
  });

  test('the clear buttons unload the XML, then the PDF', async ({ page }) => {
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);

    try {
      await navigateAndLogin(page, 'testreviewer', 'reviewerpass');
      const loadResult = await selectFirstDocuments(page);
      expect(loadResult.success).toBe(true);

      const loaded = await documentState(page);
      expect(loaded.pdf).toBeTruthy();
      expect(loaded.xml).toBeTruthy();
      expect(loaded.locked).toContain(loaded.xml);
      expect(loaded.xmlShown).toBe(true);
      expect(loaded.xmlToolbarInert).toBe(false);
      expect(loaded.pdfToolbarInert).toBe(false);
      if (loaded.hasTools) expect(loaded.enabledDocumentMenuItems.length).toBeGreaterThan(0);
      expect(loaded.editorScrollerVisible).toBe(true);

      // target selectbox: only the XML goes, its lock is released
      await page.locator('sl-select[name="xml"] [part~="clear-button"]').click();
      await waitForTestMessage(consoleLogs, 'DOCUMENT_UNLOADED', 10000);
      await expect.poll(async () => (await documentState(page)).locked).not.toContain(loaded.xml);
      const xmlUnloaded = await documentState(page);
      expect(xmlUnloaded.xml).toBeNull();
      expect(xmlUnloaded.pdf).toBe(loaded.pdf);
      expect(xmlUnloaded.pdfShown).toBe(true);
      expect(xmlUnloaded.xmlValue).toBe('');
      expect(xmlUnloaded.xmlShown).toBe(false);
      expect(xmlUnloaded.xmlToolbarInert).toBe(true);
      expect(xmlUnloaded.pdfToolbarInert).toBe(false);
      expect(xmlUnloaded.editorScrollerVisible).toBe(false);

      // source selectbox: the PDF goes too
      consoleLogs.length = 0;
      await page.locator('sl-select[name="pdf"] [part~="clear-button"]').click();
      await waitForTestMessage(consoleLogs, 'DOCUMENT_UNLOADED', 10000);
      const pdfUnloaded = await documentState(page);
      expect(pdfUnloaded.pdf).toBeNull();
      expect(pdfUnloaded.pdfShown).toBe(false);
      expect(pdfUnloaded.xml).toBeNull();
      expect(pdfUnloaded.pdfValue).toBe('');
    } finally {
      stopErrorMonitoring();
      await releaseAllLocks(page);
      await performLogout(page);
    }
  });
});
