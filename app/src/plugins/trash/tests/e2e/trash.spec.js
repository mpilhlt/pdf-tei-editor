/**
 * Trash (#126): a deleted version is listed in the trash, restored from it, and purged by an admin.
 *
 * @testCovers app/src/plugins/trash/plugin.js
 * @testCovers app/src/plugins/trash/trash-dialog.html
 * @testCovers fastapi_app/routers/files_trash.py
 */

import { test, expect } from '#e2e-fixtures/debug-on-failure.js';
import { setupTestConsoleCapture, setupErrorFailure } from '#e2e-helpers/test-logging.js';
import { navigateAndLogin, performLogout } from '#e2e-helpers/login-helper.js';

const TEST_ADMIN = { username: 'testadmin', password: 'adminpass' };

const ALLOWED_ERROR_PATTERNS = [
  'Failed to load resource.*401.*UNAUTHORIZED',
  'Failed to load resource.*404',
  'Failed to load autocomplete data.*No schema location found',
  'api/validate/autocomplete-data.*400.*BAD REQUEST'
];

test.describe('Trash', () => {
  test('restores a deleted version and purges it again', async ({ page }) => {
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);
    /** @type {string|null} */
    let stableId = null;

    try {
      await navigateAndLogin(page, TEST_ADMIN.username, TEST_ADMIN.password);
      await page.evaluate(() => document.querySelectorAll('sl-dialog[open]').forEach(d => /** @type {any} */ (d).hide?.()));

      // A new version of a fixture document, deleted at once
      stableId = await page.evaluate(async () => {
        const w = /** @type {any} */ (window);
        const api = w.client.apiClient;
        const { files } = await api.filesList({});
        const doc = files.find((/** @type {any} */ d) => d.source?.file_type === 'pdf' && d.artifacts.length > 0);
        const xml = await w.client.getFileContent(doc.artifacts[0].id);
        const res = await api.filesSave({ xml_string: xml, file_id: doc.artifacts[0].id, new_version: true });
        await api.filesReleaseLock({ file_id: res.file_id });
        await api.filesDelete({ files: [res.file_id] });
        await w.app.getDependency('filedata').reload({ refresh: true });
        return res.file_id;
      });

      // Open the trash from the file drawer
      await page.locator('sl-button[name="fileDrawerTrigger"]').click();
      const trashButton = page.locator('sl-button[name="trashButton"]');
      await expect(trashButton).toBeVisible();
      await trashButton.click();
      const dialog = page.locator('sl-dialog[name="trashDialog"]');
      await expect(dialog).toHaveAttribute('open', '');
      const row = dialog.locator('tbody tr').filter({ has: page.locator('li') }).first();
      await expect(row).toBeVisible();

      // Find the row of the deleted version and restore it
      const deletionId = await page.evaluate(async (id) => {
        const { groups } = await /** @type {any} */ (window).client.apiClient.filesTrash();
        return groups.find((/** @type {any} */ g) => g.files.some((/** @type {any} */ f) => f.stable_id === id))?.deletion_id ?? null;
      }, stableId);
      expect(deletionId).not.toBeNull();
      const versionRow = dialog.locator(`tr[data-deletion-id="${deletionId}"]`);
      await page.waitForTimeout(500);
      await versionRow.locator('sl-checkbox').click();
      await dialog.locator('sl-button[name="restoreBtn"]').click();
      await expect.poll(() => page.evaluate(async (id) => {
        const { files } = await /** @type {any} */ (window).client.apiClient.filesList({});
        return files.some((/** @type {any} */ d) => d.artifacts.some((/** @type {any} */ a) => a.id === id));
      }, stableId)).toBe(true);
      // Restoring a single delete request closes the dialog and opens the document
      await expect(dialog).not.toHaveAttribute('open', '');

      // Wait until the restored version is open, then delete another new version and purge it as admin
      await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).app.getDependency('xmleditor').getXML()?.length ?? 0)).toBeGreaterThan(0);
      const secondDeletionId = await page.evaluate(async (id) => {
        const w = /** @type {any} */ (window);
        const api = w.client.apiClient;
        const xml = await w.client.getFileContent(id);
        const res = await api.filesSave({ xml_string: xml, file_id: id, new_version: true });
        await api.filesReleaseLock({ file_id: res.file_id });
        await api.filesDelete({ files: [res.file_id] });
        const { groups } = await api.filesTrash();
        return groups.find((/** @type {any} */ g) => g.files.some((/** @type {any} */ f) => f.stable_id === res.file_id))?.deletion_id ?? null;
      }, stableId);
      expect(secondDeletionId).not.toBeNull();
      await page.evaluate(() => /** @type {any} */ (window).app.getDependency('trash').show());
      await expect(dialog).toHaveAttribute('open', '');
      await page.waitForTimeout(500);
      await dialog.locator(`tr[data-deletion-id="${secondDeletionId}"] sl-checkbox`).click();
      await dialog.locator('sl-button[name="purgeBtn"]').click();
      const confirmDialog = page.locator('sl-dialog[name="dialog"]');
      await expect(confirmDialog).toHaveAttribute('open', '');
      await page.waitForTimeout(500);
      await confirmDialog.locator('sl-button[name="confirmBtn"]').click();
      await expect(dialog.locator(`tr[data-deletion-id="${secondDeletionId}"]`)).toHaveCount(0);

      await page.waitForTimeout(500);
      await dialog.locator('sl-button[name="closeBtn"]').click();

      // Remove the restored version again
      await page.evaluate(async (id) => {
        const w = /** @type {any} */ (window);
        await w.app.getDependency('services').unload();
        await w.client.apiClient.filesDelete({ files: [id] });
        await w.client.apiClient.filesPurge({ stable_ids: [id] });
      }, stableId);
      stableId = null;
      await performLogout(page);
    } finally {
      if (stableId) {
        await page.evaluate(async (id) => {
          const api = /** @type {any} */ (window).client.apiClient;
          try { await api.filesDelete({ files: [id] }); } catch { /* already deleted */ }
          try { await api.filesPurge({ stable_ids: [id] }); } catch { /* gone */ }
        }, stableId).catch(() => {});
      }
      stopErrorMonitoring();
    }
  });
});
