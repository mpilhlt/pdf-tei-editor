/**
 * Choosing a language in the user menu reloads the page in that language and keeps it for the user.
 *
 * @testCovers app/src/plugins/language/plugin.js
 * @testCovers app/src/modules/i18n.js
 */

/** @import { Page } from '@playwright/test' */

import { test, expect } from '#e2e-fixtures/debug-on-failure.js';
import { navigateAndLogin, waitForAppReady } from '#e2e-helpers/login-helper.js';

/**
 * Choose a locale in the "Language" submenu of the user menu and wait for the reload.
 * @param {Page} page
 * @param {string} locale
 */
async function chooseLanguage(page, locale) {
  await Promise.all([
    page.waitForEvent('load'),
    page.evaluate(value => {
      const item = /** @type {HTMLElement} */ (document.querySelector(`sl-menu[name="languageSubmenu"] sl-menu-item[value="${value}"]`));
      item.click();
    }, locale)
  ]);
  await waitForAppReady(page);
}

test.describe('Language chooser', () => {
  test('switches the interface to German and back', async ({ page }) => {
    await navigateAndLogin(page);
    try {
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      const menuItem = page.locator('sl-menu-item[name="languageMenuItem"]');
      await expect(menuItem).toContainText('Language');

      await chooseLanguage(page, 'de');
      await expect(page.locator('html')).toHaveAttribute('lang', 'de');
      await expect(menuItem).toContainText('Sprache');
      await expect(page.locator('sl-menu-item[value="de"]')).toHaveAttribute('checked', '');

      // the choice is the user's preference
      const preference = await page.evaluate(() => /** @type {any} */ (window).client.apiClient.userPreferencesGet('i18n.locale'));
      expect(preference.value).toBe('de');

      await chooseLanguage(page, 'en');
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await expect(menuItem).toContainText('Language');
    } finally {
      await page.evaluate(() => /** @type {any} */ (window).client.apiClient.userPreferencesDelete('i18n.locale'));
    }
  });
});
