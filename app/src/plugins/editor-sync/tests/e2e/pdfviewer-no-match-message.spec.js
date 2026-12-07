/**
 * PDF viewer no-match message end-to-end tests
 *
 * Checks that a PDF text search without a match shows its message in the PDF
 * viewer statusbar next to the "Locate in PDF" toggle button, not as a toast, and that the
 * message is removed again after 5 seconds. Also checks the message shown while a search takes
 * longer than a moment, e.g. the first one in a document while the PDF text is extracted.
 *
 * @testCovers app/src/plugins/pdfviewer/plugin.js
 * @testCovers app/src/plugins/services/plugin.js
 * @testCovers app/src/plugins/editor-sync/plugin.js
 */

/**
 * @import { PDFJSViewer } from '../../../../modules/pdfviewer.js'
 * @import { Page } from '@playwright/test'
 */

import { test, expect } from '#e2e-fixtures/debug-on-failure.js';
import { setupTestConsoleCapture, setupErrorFailure } from '#e2e-helpers/test-logging.js';
import { navigateAndLogin, performLogout, releaseAllLocks } from '#e2e-helpers/login-helper.js';
import { selectFirstDocuments } from '#e2e-helpers/extraction-helper.js';

const ALLOWED_ERROR_PATTERNS = [
  'Failed to load resource.*401.*UNAUTHORIZED',
  'Failed to load resource.*400.*BAD REQUEST',
  'Failed to load autocomplete data.*No schema location found',
  'api/validate/autocomplete-data.*400.*BAD REQUEST',
  'Failed to load resource.*423.*LOCKED'
];

const MESSAGE = 'No sufficiently similar text found in the PDF';
const NO_MATCH_TEXT = 'qzxv wjkq pfzx vbnq mlkj zzqx ywqv';

/**
 * Searches the PDF for a `<p>` in `/TEI/text` with the given text, as the "Locate in PDF" toggle button does.
 * @param {Page} page
 * @param {string} text
 */
async function searchText(page, text) {
  await page.evaluate(async (text) => {
    const ns = 'http://www.tei-c.org/ns/1.0';
    const doc = document.implementation.createDocument(ns, 'TEI', null);
    const p = doc.createElementNS(ns, 'p');
    p.textContent = text;
    doc.documentElement.appendChild(doc.createElementNS(ns, 'text')).appendChild(p);
    await /** @type {any} */ (window).app.getDependency('services').searchNodeContentsInPdf(p);
  }, text);
}

/**
 * Returns a line of text from the loaded PDF.
 * @param {Page} page
 * @returns {Promise<string>}
 */
async function pickPdfText(page) {
  return page.evaluate(async () => {
    /** @type {PDFJSViewer} */
    const viewer = /** @type {any} */ (window).app.getDependency('pdfviewer');
    const models = await viewer._getPageModels();
    const items = models.flatMap(m => m.items).filter(it => it.str.trim().length > 40);
    return items[Math.floor(items.length / 2)].str.trim();
  });
}

test.describe('PDF viewer no-match message', () => {

  test('shows the message in the statusbar and hides it after 5 seconds', async ({ page }) => {
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);

    try {
      await navigateAndLogin(page, 'testannotator', 'annotatorpass');
      const loadResult = await selectFirstDocuments(page);
      expect(loadResult.success).toBe(true);

      // Search for a text in /TEI/text that does not occur in the PDF
      await searchText(page, NO_MATCH_TEXT);

      const message = page.locator('#pdf-viewer status-bar status-text[name="statusMessage"]');
      await expect(message).toHaveAttribute('text', MESSAGE);
      await expect(message).toHaveAttribute('variant', 'warning');

      // Placed directly after the "Locate in PDF" toggle button
      const precededBySwitch = await message.evaluate(el => {
        const bar = /** @type {any} */ (el.parentElement);
        const ids = bar.positions.left.map(/** @param {{id: string}} w */ w => w.id);
        const toggleEl = bar.querySelector('[name="syncToggle"]');
        return ids.indexOf(el.id) === ids.indexOf(toggleEl.id) + 1;
      });
      expect(precededBySwitch).toBe(true);

      // No toast
      expect(await page.locator('sl-alert', { hasText: MESSAGE }).count()).toBe(0);

      // Removed after 5 seconds
      await expect(message).toHaveCount(0, { timeout: 7000 });
    } finally {
      stopErrorMonitoring();
      await releaseAllLocks(page);
      await performLogout(page);
    }
  });

  test('removes the message when a subsequent search finds a match', async ({ page }) => {
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);

    try {
      await navigateAndLogin(page, 'testannotator', 'annotatorpass');
      const loadResult = await selectFirstDocuments(page);
      expect(loadResult.success).toBe(true);

      await searchText(page, NO_MATCH_TEXT);
      const message = page.locator('#pdf-viewer status-bar status-text[name="statusMessage"]');
      await expect(message).toHaveAttribute('text', MESSAGE);

      const shownAt = Date.now();
      await searchText(page, await pickPdfText(page));
      await expect(message).toHaveCount(0, { timeout: 1000 });
      expect(Date.now() - shownAt).toBeLessThan(5000);
    } finally {
      stopErrorMonitoring();
      await releaseAllLocks(page);
      await performLogout(page);
    }
  });

  test('shows a message while a slow search runs and removes it when the match is found', async ({ page }) => {
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);

    try {
      await navigateAndLogin(page, 'testannotator', 'annotatorpass');
      const loadResult = await selectFirstDocuments(page);
      expect(loadResult.success).toBe(true);

      const text = await pickPdfText(page);

      // Simulate the slow extraction of the PDF text before the first search of a document
      /** @type {(() => void)} */
      let release = () => {};
      await page.exposeFunction('waitForTestRelease', () => new Promise(resolve => { release = () => resolve(undefined); }));
      await page.evaluate((text) => {
        /** @type {any} */
        const viewer = /** @type {any} */ (window).app.getDependency('pdfviewer');
        const models = viewer._pageModels;
        viewer._pageModels = null;
        viewer._searchCache.clear();
        const original = viewer._getPageModels.bind(viewer);
        viewer._getPageModels = async () => {
          await /** @type {any} */ (window).waitForTestRelease();
          viewer._getPageModels = original;
          viewer._pageModels = models;
          return models;
        };
        const ns = 'http://www.tei-c.org/ns/1.0';
        const doc = document.implementation.createDocument(ns, 'TEI', null);
        const p = doc.createElementNS(ns, 'p');
        p.textContent = text;
        doc.documentElement.appendChild(doc.createElementNS(ns, 'text')).appendChild(p);
        /** @type {any} */ (window).testSearch = /** @type {any} */ (window).app.getDependency('services').searchNodeContentsInPdf(p);
      }, text);

      const message = page.locator('#pdf-viewer status-bar status-text[name="statusMessage"]');
      await expect(message).toHaveAttribute('text', 'Searching for the selection in the PDF, please wait...');

      release();
      await page.evaluate(() => /** @type {any} */ (window).testSearch);
      await expect(message).toHaveCount(0, { timeout: 1000 });
    } finally {
      stopErrorMonitoring();
      await releaseAllLocks(page);
      await performLogout(page);
    }
  });
});
