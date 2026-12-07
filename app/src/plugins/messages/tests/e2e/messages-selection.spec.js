/**
 * Messages dialog end-to-end tests: selecting messages with their checkboxes and "Select all",
 * marking the selected messages read and unread, deleting them after confirmation, and the
 * "Older than 1 month" filter.
 *
 * @testCovers app/src/plugins/messages/plugin.js
 * @testCovers app/src/plugins/messages/messages-dialog.html
 * @testCovers fastapi_app/routers/messages.py
 */

/**
 * @import { Page } from '@playwright/test'
 */

import { test, expect } from '#e2e-fixtures/debug-on-failure.js';
import { setupTestConsoleCapture, setupErrorFailure, waitForTestMessage } from '#e2e-helpers/test-logging.js';
import { navigateAndLogin, performLogout, releaseAllLocks } from '#e2e-helpers/login-helper.js';
import { selectFirstDocuments } from '#e2e-helpers/extraction-helper.js';

const ALLOWED_ERROR_PATTERNS = [
  'Failed to load resource.*401.*UNAUTHORIZED',
  'Failed to load autocomplete data.*No schema location found',
  'api/validate/autocomplete-data.*400.*BAD REQUEST',
  'Failed to load resource.*423.*LOCKED'
];

/**
 * The read state of messages of the logged-in user, by key (missing keys are not listed).
 * @param {Page} page
 * @param {string[]} keys
 * @returns {Promise<Record<string, boolean>>}
 */
async function readStates(page, keys) {
  return page.evaluate(async (keys) => {
    const list = await /** @type {any} */ (window).client.apiClient.messagesList({ status: 'all', limit: 200 });
    /** @type {Record<string, boolean>} */
    const states = {};
    for (const item of list.items) if (keys.includes(item.key)) states[item.key] = item.read;
    return states;
  }, keys);
}

/**
 * Sets the value of one of the dialog's filters.
 * @param {Page} page
 * @param {string} name
 * @param {string} value
 */
async function setFilter(page, name, value) {
  await page.evaluate(({ name, value }) => {
    const select = /** @type {any} */ (document.querySelector(`sl-dialog[name="messagesDialog"] [name="${name}"]`));
    select.value = value;
    select.dispatchEvent(new CustomEvent('sl-change', { bubbles: true }));
  }, { name, value });
}

test.describe('Messages dialog', () => {

  test('selected messages can be marked read and unread and deleted', async ({ page }) => {
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);
    /** @type {string[]} */
    let keys = [];

    try {
      await navigateAndLogin(page, 'testreviewer', 'reviewerpass');
      const loadResult = await selectFirstDocuments(page);
      expect(loadResult.success).toBe(true);
      keys = await page.evaluate(async () => {
        const w = /** @type {any} */ (window);
        const stableId = w.app.getCurrentState().xml;
        const sent = [];
        for (const text of ['Selection test one', 'Selection test two']) {
          sent.push((await w.client.apiClient.messagesSendDirect({ stable_id: stableId, recipient: 'testannotator', text })).key);
        }
        return sent;
      });
    } finally {
      await releaseAllLocks(page);
      await performLogout(page);
    }

    try {
      await navigateAndLogin(page, 'testannotator', 'annotatorpass');
      await page.evaluate(() => /** @type {any} */ (window).app.getDependency('messages').show());
      const dialog = page.locator('sl-dialog[name="messagesDialog"]');
      await expect(dialog).toHaveAttribute('open', '');
      await page.waitForTimeout(500);
      await setFilter(page, 'statusFilter', 'all');
      await setFilter(page, 'kindFilter', 'direct');
      for (const key of keys) await expect(dialog.locator(`[data-key="${key}"]`)).toBeVisible();

      // "Select all" selects every listed message and deselects them again
      const rows = dialog.locator('[data-testid="message-row"]');
      const rowCount = await rows.count();
      await dialog.locator('[data-testid="messages-select-all"]').click();
      await expect(dialog.locator('[name="selectionCount"]')).toHaveText(`${rowCount} selected`);
      await dialog.locator('[data-testid="messages-select-all"]').click();
      await expect(dialog.locator('[name="selectionCount"]')).toHaveText('');
      await expect(dialog.locator('[data-testid="messages-delete"]')).toHaveAttribute('disabled', '');

      // select the two messages of this test
      for (const key of keys) await dialog.locator(`[data-key="${key}"] [data-testid="message-select"]`).click();
      await expect(dialog.locator('[name="selectionCount"]')).toHaveText('2 selected');

      await dialog.locator('[data-testid="messages-mark-read"]').click();
      await waitForTestMessage(consoleLogs, 'MESSAGES_MARKED');
      expect(await readStates(page, keys)).toEqual({ [keys[0]]: true, [keys[1]]: true });
      // the selection survives the reload of the list
      await expect(dialog.locator('[name="selectionCount"]')).toHaveText('2 selected');

      await dialog.locator('[data-testid="messages-mark-unread"]').click();
      await expect.poll(() => readStates(page, keys)).toEqual({ [keys[0]]: false, [keys[1]]: false });

      // deleting asks for confirmation
      await dialog.locator('[data-testid="messages-delete"]').click();
      const confirmDialog = page.locator('sl-dialog[name="dialog"]');
      await expect(confirmDialog).toHaveAttribute('open', '');
      await page.waitForTimeout(500);
      await confirmDialog.locator('sl-button[name="confirmBtn"]').click();
      await waitForTestMessage(consoleLogs, 'MESSAGES_DELETED');
      expect(await readStates(page, keys)).toEqual({});
      for (const key of keys) await expect(dialog.locator(`[data-key="${key}"]`)).toHaveCount(0);

      // messages sent just now are not older than a month
      await setFilter(page, 'kindFilter', 'any');
      await setFilter(page, 'ageFilter', 'month');
      const old = await page.evaluate(async () =>
        /** @type {any} */ (window).client.apiClient.messagesList({ status: 'all', older_than_days: 30 }));
      await expect(rows).toHaveCount(Math.min(old.items.length, 50));
    } finally {
      await performLogout(page);
      stopErrorMonitoring();
    }
  });
});
