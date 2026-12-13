/**
 * E2E tests for export, import and collection deletion of the file selection drawer, and the
 * client helpers they use instead of hard-coded routes.
 *
 * @testCovers app/src/plugins/file-selection-drawer/plugin.js
 * @testCovers app/src/plugins/client/plugin.js
 * @testCovers app/src/modules/api-client-v1.js
 */

import { test, expect } from '#e2e-fixtures/debug-on-failure.js';
import { setupTestConsoleCapture, setupErrorFailure } from '#e2e-helpers/test-logging.js';
import { navigateAndLogin, performLogout } from '#e2e-helpers/login-helper.js';

const ALLOWED_ERROR_PATTERNS = [
  'Failed to load resource.*404',
  'Failed to load resource.*401.*UNAUTHORIZED',
  'Failed to load resource.*ERR_NETWORK_IO_SUSPENDED',
  'offsetParent is not set.*cannot scroll'
];

const TEST_ADMIN = { username: 'testadmin', password: 'adminpass' };

test.describe('File Drawer Export and Import', () => {

  test('exports the selected collections as a zip archive and imports it again', async ({ page }, testInfo) => {
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);

    try {
      await navigateAndLogin(page, TEST_ADMIN.username, TEST_ADMIN.password);

      await page.locator('sl-button[name="fileDrawerTrigger"]').click();
      await expect(page.locator('sl-drawer[name="fileDrawer"]')).toHaveAttribute('open', '');

      const collectionCheckboxes = page.locator('.collection-item sl-checkbox');
      await expect(collectionCheckboxes.first()).toBeVisible();
      await page.locator('sl-checkbox[name="selectAllCheckbox"]').click();

      const exportButton = page.locator('sl-button[name="exportButton"]');
      await expect(exportButton).not.toHaveAttribute('disabled');
      await exportButton.click();

      const downloadPromise = page.waitForEvent('download');
      await page.locator('sl-menu-item[name="exportTeiOnly"]').click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toBe('export.zip');
      const zipPath = testInfo.outputPath('export.zip');
      await download.saveAs(zipPath);

      const importResponse = page.waitForResponse(
        response => response.url().includes('/api/v1/import') && response.request().method() === 'POST'
      );
      await page.locator('input[name="importFileInput"]').setInputFiles(zipPath);
      const response = await importResponse;
      expect(response.status()).toBe(200);
      const stats = await response.json();
      expect(stats.files_imported + stats.files_skipped).toBeGreaterThan(0);

      await performLogout(page);
    } finally {
      stopErrorMonitoring();
    }
  });

  test('client helpers serve file content and delete collections', async ({ page }) => {
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);

    try {
      await navigateAndLogin(page, TEST_ADMIN.username, TEST_ADMIN.password);

      const result = await page.evaluate(async () => {
        // @ts-ignore - exposed by app.js
        const client = window.client;
        const { files } = await client.apiClient.filesList();
        const tei = files.flatMap(doc => doc.artifacts || []).find(artifact => artifact.file_type === 'tei');
        const content = tei ? await client.getFileContent(tei.id) : null;

        const collectionId = `e2e_delete_${Date.now()}`;
        await client.apiClient.createCollections({ id: collectionId, name: collectionId, description: '' });
        const deleted = await client.apiClient.collectionsDelete(collectionId);

        let missingStatus = null;
        try {
          await client.getFileContent('does-not-exist');
        } catch (error) {
          missingStatus = error.statusCode;
        }

        return {
          fileUrl: client.getFileUrl('abc'),
          eventStreamUrl: await client.getEventStreamUrl(),
          hasTei: Boolean(tei),
          contentStartsWithXml: content ? content.trimStart().startsWith('<') : null,
          deleted,
          collectionId,
          missingStatus
        };
      });

      expect(result.fileUrl).toBe('/api/v1/files/abc');
      expect(result.eventStreamUrl).toMatch(/^\/api\/v1\/sse\/subscribe\?stream_token=[\w-]+$/);
      if (result.hasTei) {
        expect(result.contentStartsWithXml).toBe(true);
      }
      expect(result.deleted.success).toBe(true);
      expect(result.deleted.collection_id).toBe(result.collectionId);
      expect(result.missingStatus).toBe(404);

      await performLogout(page);
    } finally {
      stopErrorMonitoring();
    }
  });
});
