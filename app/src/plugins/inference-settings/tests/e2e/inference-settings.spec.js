/**
 * Inference model submenu E2E tests
 *
 * Covers the admin-only button in each model entry of the Tools menu's
 * inference submenu that copies the full "<provider id>/<model id>" to the
 * clipboard without selecting the model, and the favorites (star button,
 * "Favorites" group, stored per user on the server). The provider list is
 * mocked, since the test installation has no LLM provider configured.
 *
 * @testCovers app/src/plugins/inference-settings/plugin.js
 */

/**
 * @import { Page } from '@playwright/test'
 */

import { test, expect } from '#e2e-fixtures/debug-on-failure.js';
import { setupTestConsoleCapture, setupErrorFailure } from '#e2e-helpers/test-logging.js';
import { navigateAndLogin, performLogout } from '#e2e-helpers/login-helper.js';

const ALLOWED_ERROR_PATTERNS = [
  'Failed to load resource.*401.*UNAUTHORIZED', // will always be thrown when first loading without a saved state
];

const PROVIDERS = [{
  id: 'e2e-provider',
  label: 'E2E Provider',
  models: [
    { id: 'gemma-3-27b-it', label: 'Gemma 3 27B Instruct', capabilities: ['chat'], status: null },
    { id: 'glm-4.7', label: 'GLM 4.7', capabilities: ['chat'], status: { availability: 'busy', detail: 'demand: 3' } },
  ],
  key_required: false,
  secret_service: null,
  error: null,
}];

/**
 * Serve the mocked provider list and no configured default model. Also report no plugin
 * updates: the update check after an admin login reads the real plugin repositories, and the
 * resulting toast would cover the Tools menu button.
 * @param {Page} page
 */
async function mockProviders(page) {
  await page.route('**/api/v1/llm/providers', route => route.fulfill({ json: PROVIDERS }));
  await page.route('**/api/v1/llm/default-model', route => route.fulfill({ json: null }));
  await page.route('**/api/v1/plugins/admin/available*', route => route.fulfill({
    json: { fetched_at: Date.now() / 1000, errors: {}, trusted_owners: [], trusted_only: false, plugins: [] }
  }));
}

/**
 * Open the Tools menu and the inference submenu.
 * @param {Page} page
 */
async function openInferenceSubmenu(page) {
  await page.click('sl-dropdown[name="aiDropdown"] sl-button[name="aiBtn"]');
  const parent = page.locator('sl-menu[name="aiMenu"] sl-menu-item:has(> sl-menu[slot="submenu"] [data-model-id])');
  await expect(parent).toBeVisible();
  await parent.hover();
  await expect(page.locator('sl-menu-item[data-model-id="gemma-3-27b-it"]').first()).toBeVisible();
}

test.describe('Inference model submenu', () => {

  test('admins can copy the full model id without selecting the model', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'clipboard permissions are only grantable in Chromium');
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);

    try {
      await mockProviders(page);
      await navigateAndLogin(page, 'testadmin', 'adminpass');
      await openInferenceSubmenu(page);

      const item = page.locator('sl-menu-item:not(.inference-favorite)[data-model-id="gemma-3-27b-it"]');
      const copyButton = item.locator('sl-icon-button[data-copy-model-id]');
      await expect(copyButton).toBeVisible();
      await expect(copyButton).toHaveAttribute('data-copy-model-id', 'e2e-provider/gemma-3-27b-it');
      // The button must not make the rows taller than a row without it
      const heightWithButton = (await item.boundingBox())?.height;
      const heightWithout = await page.evaluate(() => {
        const plain = /** @type {HTMLElement} */ (document.querySelector('sl-menu-item[data-model-id="glm-4.7"]').cloneNode(true));
        plain.querySelectorAll('sl-icon-button').forEach(button => button.remove());
        plain.querySelector('sl-tooltip')?.remove();
        document.querySelector('sl-menu-item[data-model-id="glm-4.7"]').after(plain);
        return new Promise(resolve => requestAnimationFrame(() => {
          const height = plain.getBoundingClientRect().height;
          plain.remove();
          resolve(height);
        }));
      });
      expect(heightWithButton).toBe(heightWithout);
      if (process.env.E2E_SCREENSHOT_DIR) {
        await page.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/inference-copy-model-id.png` });
      }

      await copyButton.click();
      await expect(page.locator('sl-alert[variant="success"]')).toContainText('e2e-provider/gemma-3-27b-it');
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('e2e-provider/gemma-3-27b-it');
      // Copying must not select the model, which would ask to change the default for all users
      await expect(page.locator('sl-dialog[name="dialog"]')).not.toHaveAttribute('open', '');
      await expect(item).not.toHaveAttribute('checked', '');

      await page.keyboard.press('Escape');
      await performLogout(page);
    } finally {
      stopErrorMonitoring();
    }
  });

  test('other users see no copy button', async ({ page }) => {
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);

    try {
      await mockProviders(page);
      await navigateAndLogin(page, 'testuser', 'testpass');
      await openInferenceSubmenu(page);
      await expect(page.locator('sl-menu-item[data-model-id] [data-copy-model-id]')).toHaveCount(0);

      await page.keyboard.press('Escape');
      await performLogout(page);
    } finally {
      stopErrorMonitoring();
    }
  });

  test('users add favorites with the star, select and remove them, and keep them across sessions', async ({ page }) => {
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);
    const providerItem = page.locator('sl-menu-item:not(.inference-favorite)[data-model-id="glm-4.7"]');
    const favoriteItem = page.locator('sl-menu-item.inference-favorite[data-model-id="glm-4.7"]');

    try {
      await mockProviders(page);
      await navigateAndLogin(page, 'testuser', 'testpass');
      // Start without favorites, whatever an earlier run left behind
      await page.evaluate(() => /** @type {any} */ (window).client.apiClient.userPreferencesDelete('inference-settings.favorites'));
      await performLogout(page);
      await navigateAndLogin(page, 'testuser', 'testpass');
      await openInferenceSubmenu(page);
      await expect(page.locator('sl-menu[slot="submenu"] > small', { hasText: 'Favorites' })).toHaveCount(0);

      // The star adds the model to the Favorites group without selecting it
      await providerItem.hover();
      const star = providerItem.locator('.inference-favorite-toggle');
      await expect(star).toHaveAttribute('title', 'Add to favorites');
      await star.click();
      await expect(favoriteItem).toBeVisible();
      await expect(favoriteItem).toContainText('E2E Provider');
      await expect(providerItem.locator('.inference-favorite-toggle')).toHaveClass(/is-favorite/);
      await expect(providerItem).not.toHaveAttribute('checked', '');
      if (process.env.E2E_SCREENSHOT_DIR) {
        await page.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/inference-favorites.png` });
      }
      await page.keyboard.press('Escape');

      // Stored on the server: still there in a new session
      await performLogout(page);
      await navigateAndLogin(page, 'testuser', 'testpass');
      await openInferenceSubmenu(page);
      await expect(favoriteItem).toBeVisible();

      // Selecting the favorite checks it in both groups
      await favoriteItem.click();
      await expect(page.locator('sl-alert', { hasText: 'Inference model for this session' })).toContainText('GLM 4.7');
      await openInferenceSubmenu(page);
      await expect(favoriteItem).toHaveAttribute('checked', '');
      await expect(providerItem).toHaveAttribute('checked', '');

      // The filled star in the Favorites group removes it; the entry stays until the submenu is reopened
      await favoriteItem.locator('.inference-favorite-toggle').click();
      await expect(favoriteItem.locator('.inference-favorite-toggle')).not.toHaveClass(/is-favorite/);
      await expect(providerItem.locator('.inference-favorite-toggle')).not.toHaveClass(/is-favorite/);
      await page.keyboard.press('Escape');
      await expect(page.locator('sl-menu[name="aiMenu"]')).toBeHidden();
      await openInferenceSubmenu(page);
      await expect(favoriteItem).toHaveCount(0);
      await page.keyboard.press('Escape');
      const stored = await page.evaluate(() => /** @type {any} */ (window).client.apiClient.userPreferencesGet('inference-settings.favorites'));
      expect(stored.value).toEqual([]);

      await performLogout(page);
    } finally {
      stopErrorMonitoring();
    }
  });
});
