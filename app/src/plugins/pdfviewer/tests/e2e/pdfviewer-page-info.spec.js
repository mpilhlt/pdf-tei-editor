/**
 * PDF viewer page counter end-to-end test
 *
 * Checks that the page counter in the PDF toolbar shows the current page and
 * the number of pages as soon as a document is loaded, before any navigation.
 *
 * @testCovers app/src/plugins/pdfviewer/plugin.js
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

test.describe('PDF viewer page counter', () => {
  test('shows the first page and the page count after loading', async ({ page }) => {
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);

    try {
      await navigateAndLogin(page, 'testannotator', 'annotatorpass');
      const loadResult = await selectFirstDocuments(page);
      expect(loadResult.success).toBe(true);

      const numPages = await page.evaluate(async () => {
        const viewer = /** @type {any} */ (window).app.getDependency('pdfviewer');
        await viewer.pagesLoadedPromise;
        return viewer.pdfDoc.numPages;
      });
      expect(numPages).toBeGreaterThan(0);
      await expect(page.locator('[name="pageInfoWidget"]')).toHaveAttribute('text', new RegExp(`^\\d+ / ${numPages}$`));
      await expect(page.locator('[name="pageInfoWidget"]')).not.toHaveAttribute('text', /^0 /);
    } finally {
      stopErrorMonitoring();
      await releaseAllLocks(page);
      await performLogout(page);
    }
  });
});
