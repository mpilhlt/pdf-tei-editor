/**
 * The information tooltips of the "Model Variant" selectbox: showing and hiding a tooltip must
 * not be taken for the listbox closing, which dropped the listbox behind the other toolbars and
 * kept further tooltips from showing.
 *
 * @testCovers app/src/modules/variant-options.js
 * @testCovers app/src/plugins/file-selection/plugin.js
 * @testCovers app/src/plugins/toolbar/plugin.js
 */

import { test, expect } from '#e2e-fixtures/debug-on-failure.js';
import { setupTestConsoleCapture, setupErrorFailure } from '#e2e-helpers/test-logging.js';
import { navigateAndLogin, performLogout } from '#e2e-helpers/login-helper.js';

const ALLOWED_ERROR_PATTERNS = [
  'Failed to load resource.*401.*UNAUTHORIZED',
  'Failed to load autocomplete data.*No schema location found',
  'api/validate/autocomplete-data.*400.*BAD REQUEST',
];

const VARIANT = 'grobid.training.segmentation';

/**
 * Returns the state of the variant selectbox, its toolbar and the tooltip of the variant
 * @param {import('@playwright/test').Page} page
 */
async function menuState(page) {
  return page.evaluate(variant => {
    const select = /** @type {any} */ (document.querySelector('sl-select[name="variant"]'));
    const tooltip = /** @type {any} */ (select.querySelector(`sl-option[value="${variant}"] sl-tooltip`));
    const icon = tooltip.querySelector('sl-icon');
    const rect = icon.getBoundingClientRect();
    // the topmost element at the icon: the icon itself unless something covers the listbox
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return {
      selectOpen: select.open,
      tooltipOpen: tooltip.open,
      toolbarRaised: select.closest('tool-bar').classList.contains('dropdown-open'),
      iconOnTop: hit === icon || icon.contains(hit) || tooltip.contains(hit)
    };
  }, VARIANT);
}

test.describe('Model Variant information tooltips', () => {

  test('a tooltip shows again after hiding and the listbox stays above the toolbars', async ({ page }) => {
    // declare a label and a description for the variant of the fixtures
    await page.route('**/api/v1/extract/list', async route => {
      const response = await route.fetch();
      if (!response.ok()) return route.fulfill({ response });
      const extractors = await response.json();
      extractors.unshift({
        id: 'test-extractor', name: 'Test Extraction', description: '', input: ['pdf'], output: ['xml'], available: true,
        variants: [VARIANT],
        variantInfo: { [VARIANT]: { label: 'Document segmentation', description: 'Test description' } }
      });
      await route.fulfill({ response, json: extractors });
    });

    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);

    try {
      await navigateAndLogin(page, 'testreviewer', 'reviewerpass');
      const select = page.locator('sl-select[name="variant"]');
      const icon = select.locator(`sl-option[value="${VARIANT}"] sl-tooltip sl-icon`);
      await expect(icon).toHaveCount(1, { timeout: 15000 });

      await select.click();
      await expect.poll(async () => (await menuState(page)).selectOpen).toBe(true);
      expect((await menuState(page)).toolbarRaised).toBe(true);

      for (let round = 0; round < 2; round++) {
        await icon.hover();
        await expect.poll(async () => (await menuState(page)).tooltipOpen).toBe(true);
        // move to the label of the option: the tooltip hides, the listbox stays open and on top
        await select.locator(`sl-option[value="${VARIANT}"]`).hover({ position: { x: 10, y: 5 } });
        await expect.poll(async () => (await menuState(page)).tooltipOpen).toBe(false);
        const state = await menuState(page);
        expect(state.selectOpen).toBe(true);
        expect(state.toolbarRaised).toBe(true);
        expect(state.iconOnTop).toBe(true);
      }

      await page.keyboard.press('Escape');
      await expect.poll(async () => (await menuState(page)).toolbarRaised).toBe(false);
    } finally {
      stopErrorMonitoring();
      await performLogout(page);
    }
  });
});
