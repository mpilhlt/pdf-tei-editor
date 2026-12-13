/**
 * A plugin page shows another endpoint's result in the result dialog, and Back returns to it
 *
 * The page of the "open_page" endpoint of the fixture plugin test-plugin
 * (tests/fixtures/plugins/test_plugin/) calls `sandbox.executePlugin()` for the
 * plugin's "info" endpoint.
 *
 * @testCovers app/src/plugins/backend-plugins/plugin.js
 * @testCovers app/src/modules/backend-plugin-sandbox.js
 */

import { test, expect } from '../fixtures/debug-on-failure.js';
import { setupTestConsoleCapture, setupErrorFailure } from './helpers/test-logging.js';
import { navigateAndLogin, performLogout } from './helpers/login-helper.js';

/**
 * @import { Page, Frame } from '@playwright/test'
 */

const PAGE_URL = /\/api\/plugins\/test-plugin\/whoami-page\?source=dialog$/;
const DIALOG = 'sl-dialog[name="pluginResultDialog"]';

const ALLOWED_ERROR_PATTERNS = [
  'Failed to load resource.*401' // auth status check before login
];

/**
 * Open the fixture plugin page in the result dialog and return its frame
 * @param {Page} page
 * @returns {Promise<Frame>}
 */
async function openPluginPage(page) {
  await page.evaluate(() => { window.location.hash = 'plugin=test-plugin/open_page'; });
  const iframeHandle = await page.waitForSelector(`${DIALOG}[open] iframe`);
  const frame = await iframeHandle.contentFrame();
  if (!frame) throw new Error('Plugin iframe has no frame');
  await expect.poll(() => frame.url()).toMatch(PAGE_URL);
  await frame.waitForFunction(() => typeof (/** @type {any} */(window).sandbox?.executePlugin) === 'function');
  return frame;
}

test.describe('Plugin result dialog navigation', () => {

  test('a page opens another endpoint in the dialog and Back returns to the page', async ({ page }) => {
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);
    const backBtn = page.locator(`${DIALOG} sl-button[name="backBtn"]`);

    try {
      await navigateAndLogin(page, 'testuser', 'testpass');

      const frame = await openPluginPage(page);
      await expect(backBtn).toBeHidden();

      // The page opens the "info" endpoint, whose result replaces the page in the dialog. Not
      // awaited: the page is removed before the command's answer could reach it
      await frame.evaluate(() => { /** @type {any} */(window).sandbox.executePlugin('test-plugin', 'info', {}); });
      await expect(page.locator(`${DIALOG}[open]`)).toHaveAttribute('label', 'Test Plugin Result');
      await expect(page.locator(`${DIALOG} [name="content"]`)).toContainText('Test plugin ready');
      await expect(page.locator(`${DIALOG} iframe`)).toHaveCount(0);
      await expect(backBtn).toBeVisible();

      // Back shows the page again
      await backBtn.click();
      await expect(page.locator(`${DIALOG}[open]`)).toHaveAttribute('label', 'Test Plugin');
      const iframeHandle = await page.waitForSelector(`${DIALOG}[open] iframe`);
      const backFrame = await iframeHandle.contentFrame();
      await expect.poll(() => backFrame?.url()).toMatch(PAGE_URL);
      await expect(backBtn).toBeHidden();

      // Closing the dialog forgets the history. The dialog opens again only after its hide animation
      const hidden = page.evaluate((selector) => new Promise(resolve => {
        document.querySelector(selector)?.addEventListener('sl-after-hide', () => resolve(true), { once: true });
      }), DIALOG);
      await page.locator(`${DIALOG} sl-button[name="closeBtn"]`).click();
      await hidden;
      await openPluginPage(page);
      await expect(backBtn).toBeHidden();
      await page.locator(`${DIALOG} sl-button[name="closeBtn"]`).click();

      await performLogout(page);
    } finally {
      stopErrorMonitoring();
    }
  });
});
