/**
 * Splash screen on the first load of the application in a browser session
 *
 * @testCovers app/src/modules/splash.js
 * @testCovers app/public/bootstrap.js
 * @testCovers app/public/index.html
 */

import { readFileSync } from 'node:fs';
import { test, expect } from '../fixtures/debug-on-failure.js';
import { performLogin } from './helpers/login-helper.js';

const { version } = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf-8'));

test.describe('Splash screen', () => {
  test('shows on the first load, closes before the login dialog and is skipped on reloads', async ({ page }) => {
    // whether the splash screen was on the page whenever the login dialog opened
    await page.addInitScript(() => {
      new MutationObserver(() => {
        const dialog = document.querySelector('sl-dialog[name="loginDialog"][open]');
        if (dialog) /** @type {any} */ (window).splashWhenLoginOpened ??= Boolean(document.getElementById('splash'));
      }).observe(document, { subtree: true, attributes: true, attributeFilter: ['open'] });
    });

    await page.goto('/');
    const splash = page.locator('#splash');
    await expect(splash.locator('.splash-name')).toHaveText('PDF-TEI Editor');
    await expect(splash.locator('.splash-credit')).toContainText('Designed by Christian Boulanger');

    await page.waitForSelector('sl-dialog[name="loginDialog"][open]', { timeout: 15000 });
    await expect(splash).toHaveCount(0);
    expect(await page.evaluate(() => /** @type {any} */ (window).splashWhenLoginOpened)).toBe(false);

    await performLogin(page);

    // a reload in the same browser session: the splash screen is hidden from the start and removed
    const hiddenAtStart = page.waitForEvent('domcontentloaded').then(() => page.evaluate(() =>
      document.documentElement.classList.contains('no-splash')));
    await page.reload();
    expect(await hiddenAtStart).toBe(true);
    await expect(splash).toHaveCount(0);
  });

  test('shows the version from version.js', async ({ page }) => {
    // keep the splash screen on the page: its version line is filled in before the startup completes
    await page.route('**/api/v1/config/state', async route => {
      await new Promise(resolve => setTimeout(resolve, 3000));
      await route.continue();
    });
    await page.goto('/');
    await expect(page.locator('#splash .splash-version')).toHaveText(`Version ${version}`);
  });

  test('shows a startup error with a Reload button', async ({ page }) => {
    await page.route('**/api/v1/config/state', route => route.fulfill({ status: 500, body: 'Internal Server Error' }));
    await page.goto('/');
    await expect(page.locator('#splash .splash-message')).toContainText('An error occurred while the application was starting');
    await expect(page.locator('#splash .splash-reload')).toBeVisible();
    await expect(page.locator('#splash .splash-progress')).toHaveCount(0);
  });
});
