/**
 * The extraction options of an extractor that declares `inference.capabilities` offer the models
 * of every provider that has them, grouped by provider with whose key it runs on, preselect the
 * model of AI tools > Model and send the chosen model as the provider_id/model_id options.
 *
 * The extractor list, the providers and the default model are mocked; the job submit is answered
 * with an error, since the extractor does not exist on the server.
 *
 * @testCovers app/src/plugins/extraction/plugin.js
 * @testCovers app/src/plugins/extraction/inference-models.js
 * @testCovers app/src/plugins/inference-settings/plugin.js
 */

/** @import { namedElementsTree } from '../../../../ui.js' */

import { test, expect } from '#e2e-fixtures/debug-on-failure.js';
import { setupTestConsoleCapture, waitForTestMessage, setupErrorFailure } from '#e2e-helpers/test-logging.js';
import { navigateAndLogin, performLogout, releaseAllLocks } from '#e2e-helpers/login-helper.js';
import { selectFirstDocuments } from '#e2e-helpers/extraction-helper.js';

const VISION_EXTRACTOR = {
  id: 'vision-test',
  name: 'Vision test extractor',
  description: 'Needs a model with image input',
  input: ['pdf'],
  output: ['xml'],
  available: true,
  inference: { capabilities: ['chat', 'vision'] },
  uses_inference_model: true,
  options: {}
};

/**
 * @param {string} id
 * @param {string[]} capabilities
 */
const model = (id, capabilities) => ({ id, label: `${id} model`, capabilities, status: null, free: true });

const PROVIDERS = [
  { id: 'own', label: 'Own', key_source: 'user_key', models: [model('own-vision', ['chat', 'vision']), model('own-text', ['chat'])] },
  { id: 'shared', label: 'Shared', key_source: 'shared', models: [model('shared-text', ['chat']), model('shared-vision', ['chat', 'vision'])] },
  { id: 'account', label: 'Account', key_source: 'user_account', models: [model('account-text', ['chat'])] }
];

test.describe('Extraction model capabilities', () => {
  test('offers only models with the required capabilities and sends the chosen one', async ({ page }) => {
    test.setTimeout(60000);
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, [
      'Failed to load resource.*401.*UNAUTHORIZED',
      'Failed to load resource.*400',
      'Stopped by the test'
    ]);
    await page.route('**/api/v1/extract/list', async route => {
      const response = await route.fetch();
      const extractors = await response.json();
      // before the login, the list is refused (401)
      await route.fulfill(Array.isArray(extractors) ? { json: [VISION_EXTRACTOR, ...extractors] } : { response });
    });
    await page.route('**/api/v1/llm/providers', route => route.fulfill({ json: PROVIDERS }));
    await page.route('**/api/v1/llm/default-model', route => route.fulfill({ json: { provider_id: 'shared', model_id: 'shared-vision' } }));
    /** @type {any[]} */
    const submitted = [];
    await page.route('**/api/v1/extract/job', async route => {
      submitted.push(route.request().postDataJSON());
      await route.fulfill({ status: 400, json: { detail: 'Stopped by the test' } });
    });

    try {
      await navigateAndLogin(page, 'testreviewer', 'reviewerpass');
      await page.evaluate(() => /** @type {any} */(window).app.getDependency('inference-settings')._refresh());

      // extract again from the PDF of the first document, so that no file is added
      const loadResult = await selectFirstDocuments(page);
      expect(loadResult.success).toBe(true);
      await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        ui.toolbar.extractionActions.extractCurrent.click();
      });
      await waitForTestMessage(consoleLogs, 'EXTRACTION_OPTIONS_DIALOG_STARTING', 15000);
      await page.waitForSelector('sl-dialog[name="extractionOptions"][open]', { timeout: 5000 });
      // the extractor of the document's variant may be preselected
      await page.evaluate(() => {
        const select = /** @type {any} */(window).ui.extractionOptions.modelIndex;
        select.value = 'vision-test';
        select.dispatchEvent(new CustomEvent('sl-change'));
      });

      const modelSelect = page.locator('sl-dialog[name="extractionOptions"] [name="dynamicOptions"] sl-select.inference-model');
      await expect(modelSelect).toHaveCount(1);
      await expect.poll(() => modelSelect.evaluate(select => ({
        headers: [...select.querySelectorAll('small.model-group-header')].map(h => h.textContent),
        options: [...select.querySelectorAll('sl-option')].map(o => /** @type {HTMLElement} */(o).textContent),
        selected: /** @type {any} */(select).selectedOptions?.[0]?.textContent ?? null
      }))).toEqual({
        headers: ['Own (your key)', 'Shared (shared key)'],
        options: ['own-vision model', 'shared-vision model'],
        // the model of AI tools > Model qualifies
        selected: 'shared-vision model'
      });

      // the user picks the other model and submits
      await modelSelect.click();
      await page.locator('sl-option', { hasText: 'own-vision model' }).click();
      await page.evaluate(() => /** @type {any} */(window).ui.extractionOptions.submit.click());
      const options = await waitForTestMessage(consoleLogs, 'EXTRACTION_OPTIONS_SUBMITTED', 10000);
      expect(options.value.extractor).toBe('vision-test');
      expect({ provider_id: options.value.provider_id, model_id: options.value.model_id }).toEqual({ provider_id: 'own', model_id: 'own-vision' });
      await expect.poll(() => submitted.length, { timeout: 10000 }).toBe(1);
      expect(submitted[0].options).toMatchObject({ provider_id: 'own', model_id: 'own-vision' });
    } finally {
      stopErrorMonitoring();
      await releaseAllLocks(page);
      await performLogout(page);
    }
  });
});
