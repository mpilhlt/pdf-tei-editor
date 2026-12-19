/**
 * E2E test for the label filter of the file selection drawer (#409): while a filter is
 * active, only collections with matching documents are listed, expanded, with only the
 * matching documents.
 *
 * @testCovers app/src/plugins/file-selection-drawer/plugin.js
 * @testCovers app/src/modules/file-data-utils.js
 */

import { test, expect } from '#e2e-fixtures/debug-on-failure.js';
import { setupTestConsoleCapture, setupErrorFailure } from '#e2e-helpers/test-logging.js';
import { navigateAndLogin, performLogout } from '#e2e-helpers/login-helper.js';

const ALLOWED_ERROR_PATTERNS = [
  'Failed to load resource.*404',
  'Failed to load resource.*401.*UNAUTHORIZED',
  'Failed to load resource.*ERR_NETWORK_IO_SUSPENDED'
];

const TEST_USER = { username: 'testannotator', password: 'annotatorpass' };

/**
 * Sets the value of the label filter and lets the drawer rebuild the tree.
 * @param {import('@playwright/test').Page} page
 * @param {string} text
 */
async function setLabelFilter(page, text) {
  await page.locator('sl-input[name="labelFilter"]').evaluate((el, value) => {
    /** @type {any} */ (el).value = value;
    el.dispatchEvent(new CustomEvent('sl-input', { bubbles: true, composed: true }));
  }, text);
  await page.waitForTimeout(500);
}

/**
 * Reads the visible structure of the file tree.
 * @param {import('@playwright/test').Page} page
 */
async function readTree(page) {
  return page.locator('sl-drawer[name="fileDrawer"]').evaluate(drawer => ({
    projectsExpanded: [...drawer.querySelectorAll('.project-item')].map(el => /** @type {any} */ (el).expanded),
    collections: [...drawer.querySelectorAll('.collection-item')].map(el => ({
      id: /** @type {HTMLElement} */ (el).dataset.collection,
      expanded: /** @type {any} */ (el).expanded,
      labels: [...el.querySelectorAll(':scope > .pdf-item > span')].map(s => s.textContent || '')
    }))
  }));
}

test.describe('File Drawer Label Filter', () => {

  test('shows only expanded collections with matching documents', async ({ page }) => {
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);

    try {
      await navigateAndLogin(page, TEST_USER.username, TEST_USER.password);
      await page.waitForTimeout(1000);

      await page.locator('sl-button[name="fileDrawerTrigger"]').click();
      await expect(page.locator('sl-drawer[name="fileDrawer"]')).toHaveAttribute('open', '');
      await page.waitForTimeout(300);

      const unfiltered = await readTree(page);
      const allLabels = unfiltered.collections.flatMap(c => c.labels);
      expect(allLabels.length).toBeGreaterThan(1);
      // Collections without documents (the core fixture has some; with external plugin tests
      // staged there may be none) must be hidden by the filter, see the checks below

      const term = allLabels[0].slice(0, 12).toLowerCase();
      await setLabelFilter(page, term.toUpperCase());

      const filtered = await readTree(page);
      expect(filtered.collections.length).toBeGreaterThan(0);
      const nonMatching = unfiltered.collections.filter(c => !c.labels.some(l => l.toLowerCase().includes(term)));
      expect(filtered.collections.length).toBe(unfiltered.collections.length - nonMatching.length);
      for (const collection of filtered.collections) {
        expect(collection.labels.length, `collection ${collection.id} has matches`).toBeGreaterThan(0);
        expect(collection.expanded, `collection ${collection.id} is expanded`).toBe(true);
        for (const label of collection.labels) expect(label.toLowerCase()).toContain(term);
      }
      expect(filtered.projectsExpanded.every(Boolean)).toBe(true);

      // clearing the filter lists the empty collections again
      await setLabelFilter(page, '');
      const cleared = await readTree(page);
      expect(cleared.collections.length).toBe(unfiltered.collections.length);

      await page.locator('sl-button[name="closeDrawer"]').click();
      await page.waitForTimeout(300);
      await performLogout(page);
    } finally {
      stopErrorMonitoring();
    }
  });
});
