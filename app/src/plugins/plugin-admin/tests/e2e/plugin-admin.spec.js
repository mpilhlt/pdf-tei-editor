/**
 * Plugin manager end-to-end tests
 *
 * @testCovers app/src/plugins/plugin-admin/plugin.js
 * @testCovers fastapi_app/routers/plugins_admin.py
 * @testCovers fastapi_app/lib/plugins/plugin_manager.py
 */

import { test, expect } from '#e2e-fixtures/debug-on-failure.js';
import { setupTestConsoleCapture, setupErrorFailure } from '#e2e-helpers/test-logging.js';
import { navigateAndLogin, performLogout } from '#e2e-helpers/login-helper.js';

const TEST_ADMIN = { username: 'testadmin', password: 'adminpass' };

const ALLOWED_ERROR_PATTERNS = [
  'Failed to load resource.*401.*UNAUTHORIZED',
  'Failed to load resource.*404.*NOT FOUND' // requests to a plugin disabled by this test
];

/**
 * Open the plugin manager dialog through its Tools menu item
 * @param {import('@playwright/test').Page} page
 */
async function openPluginManager(page) {
  await page.evaluate(() => {
    const menuItem = document.querySelector('sl-menu-item[name="pluginAdminMenuItem"]');
    if (!(menuItem instanceof HTMLElement)) throw new Error('Manage Plugins menu item not found');
    menuItem.click();
  });
  await page.waitForSelector('sl-dialog[name="pluginAdminDialog"][open]');
  await page.waitForSelector('sl-switch[data-id="test-base-plugin"]');
}

/**
 * Fetch plugin admin list via the API client
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<Record<string, string>>} plugin id -> status
 */
async function pluginStatuses(page) {
  return page.evaluate(async () => {
    const client = /** @type {any} */(window).client;
    const { plugins } = await client.apiClient.pluginsAdmin();
    return Object.fromEntries(plugins.map((/** @type {any} */ p) => [p.id, p.status]));
  });
}

test.describe('Plugin manager', () => {

  // Uses the fixture plugins test-base-plugin and test-dependent-plugin (tests/fixtures/plugins/),
  // where the second depends on the first
  test('admin can disable a plugin with dependents and re-enable it', async ({ page }) => {
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);

    try {
      await navigateAndLogin(page, TEST_ADMIN.username, TEST_ADMIN.password);
      await openPluginManager(page);

      const before = await pluginStatuses(page);
      expect(before['test-base-plugin']).toBe('active');
      expect(before['test-dependent-plugin']).toBe('active');

      // Disabling the base plugin warns about its dependents; cancelling changes nothing
      await page.locator('sl-switch[data-id="test-base-plugin"]').click();
      const confirm = page.locator('sl-dialog[name="pluginAdminConfirmDialog"]');
      await expect(confirm).toHaveAttribute('open', '');
      await expect(confirm.locator('ul[name="affectedList"]')).toContainText('test-dependent-plugin');
      await page.waitForTimeout(500);
      await confirm.locator('sl-button[name="cancelBtn"]').click();
      expect((await pluginStatuses(page))['test-base-plugin']).toBe('active');

      // Confirming disables the base plugin and deactivates its dependents
      await page.waitForTimeout(500);
      await page.locator('sl-switch[data-id="test-base-plugin"]').click();
      await page.waitForTimeout(500);
      await confirm.locator('sl-button[name="okBtn"]').click();
      await expect(page.locator('sl-alert[name="reloadBanner"]')).toBeVisible();

      await expect.poll(() => pluginStatuses(page)).toMatchObject({
        'test-base-plugin': 'disabled',
        'test-dependent-plugin': 'inactive'
      });

      // Disabled plugin's endpoints are no longer offered
      const offered = await page.evaluate(async () => {
        const client = /** @type {any} */(window).client;
        const result = await client.apiClient.plugins({});
        return result.plugins.map((/** @type {any} */ p) => p.id);
      });
      expect(offered).not.toContain('test-base-plugin');
      expect(offered).not.toContain('test-dependent-plugin');
    } finally {
      // Restore state so other tests are not affected
      await page.evaluate(async () => {
        const client = /** @type {any} */(window).client;
        await client.apiClient.pluginsAdminEnable('test-base-plugin', { cascade: false });
      });
      expect(await pluginStatuses(page)).toMatchObject({ 'test-base-plugin': 'active', 'test-dependent-plugin': 'active' });
      stopErrorMonitoring();
      try {
        await performLogout(page);
      } catch {
        // ignore logout errors
      }
    }
  });

  // The E2E server does not enable runtime install, so the admin API is mocked:
  // the list reports install_enabled, the Available tab lists a trusted and an untrusted plugin
  test('admin installs a plugin from the Available tab, confirming an untrusted repository', async ({ page }) => {
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);
    /** @type {any[]} */
    const installRequests = [];

    try {
      await page.route('**/api/v1/plugins/admin', async route => {
        const response = await route.fetch();
        const json = await response.json();
        await route.fulfill({ response, json: { ...json, install_enabled: true } });
      });
      await page.route('**/api/v1/plugins/admin/available*', route => route.fulfill({
        json: {
          fetched_at: Date.now() / 1000,
          errors: {},
          trusted_owners: ['mpilhlt'],
          trusted_only: false,
          plugins: [
            {
              id: 'demo-plugin', repository: 'mpilhlt/pte-plugins', description: 'A trusted plugin', index_version: '1.0.0',
              readme_url: 'https://github.com/mpilhlt/pte-plugins/tree/main/plugins/demo-plugin#readme',
              latest_version: '1.0.0', latest_tag: 'demo-plugin-v1.0.0', versions: ['1.0.0'], installed_version: null,
              installed_source: null, requires: [], unmet_requirements: [], trusted: true, compatible: true, incompatible_reason: null,
              installable: true, update_available: false
            },
            {
              id: 'stranger-plugin', repository: 'stranger/plugins', description: 'An unverified plugin', index_version: '0.1.0',
              latest_version: '0.1.0', latest_tag: 'stranger-plugin-v0.1.0', versions: ['0.1.0'], installed_version: null,
              installed_source: null, requires: [], unmet_requirements: [], trusted: false, compatible: true, incompatible_reason: null,
              installable: true, update_available: false
            }
          ]
        }
      }));
      /** @type {() => void} */
      let releaseInstall = () => {};
      const installHeld = new Promise(resolve => { releaseInstall = () => resolve(undefined); });
      await page.route('**/api/v1/plugins/admin/install', async route => {
        installRequests.push(route.request().postDataJSON());
        await installHeld;
        await route.fulfill({ json: { plugin: 'stranger-plugin', version: '0.1.0', action: 'install', restart_required: false, generation: 1 } });
      });

      await navigateAndLogin(page, TEST_ADMIN.username, TEST_ADMIN.password);
      await openPluginManager(page);

      const availableTab = page.locator('sl-tab[name="availableTab"]');
      await expect(availableTab).toBeVisible();
      await availableTab.click();
      await expect(page.locator('[data-available="demo-plugin"]')).toContainText('Trusted');
      await expect(page.locator('[data-available="stranger-plugin"]')).toContainText('Unverified');
      await expect(page.locator('[data-available="demo-plugin"] sl-button[href]', { hasText: 'README' }))
        .toHaveAttribute('href', 'https://github.com/mpilhlt/pte-plugins/tree/main/plugins/demo-plugin#readme');
      await expect(page.locator('[data-available="stranger-plugin"] sl-button[href]')).toHaveCount(0);

      // Installing from an untrusted repository requires typing its name
      await page.locator('sl-button[data-install="stranger-plugin"]').click();
      const confirm = page.locator('sl-dialog[name="pluginAdminConfirmDialog"]');
      await expect(confirm).toHaveAttribute('open', '');
      const okBtn = confirm.locator('sl-button[name="okBtn"]');
      await expect(okBtn).toHaveAttribute('disabled', '');
      await confirm.locator('sl-input[name="confirmInput"] input').fill('stranger/plugins');
      await expect(okBtn).not.toHaveAttribute('disabled', '');
      await page.waitForTimeout(500);
      await okBtn.click();

      await expect.poll(() => installRequests.length).toBe(1);
      expect(installRequests[0]).toMatchObject({ repository: 'stranger/plugins', id: 'stranger-plugin', version: '0.1.0', confirm: 'stranger/plugins' });

      // While the install runs, the button is disabled with a spinner and no toast is shown
      const installBtn = page.locator('sl-button[data-install="stranger-plugin"]');
      await expect(installBtn).toHaveAttribute('loading', '');
      await expect(installBtn).toHaveAttribute('disabled', '');
      const toast = page.locator('sl-alert', { hasText: 'Installed stranger-plugin' });
      await expect(toast).toHaveCount(0);

      releaseInstall();
      await expect(toast).toHaveCount(1);
      await expect(installBtn).not.toHaveAttribute('loading', '');
    } finally {
      stopErrorMonitoring();
      try {
        await performLogout(page);
      } catch {
        // ignore logout errors
      }
    }
  });

  // Mocked like the test above: two installed plugins have a newer release
  test('admin is told about plugin updates on login and upgrades all installed plugins', async ({ page }) => {
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);
    /** @type {any[]} */
    const installRequests = [];
    /** @type {Set<string>} */
    const upgraded = new Set();
    let restartRequests = 0;
    /** @type {() => void} */
    let releaseSecondInstall = () => {};
    const secondInstallReleased = new Promise(resolve => { releaseSecondInstall = () => resolve(undefined); });

    try {
      await page.route('**/api/v1/plugins/admin', async route => {
        const response = await route.fetch();
        const json = await response.json();
        await route.fulfill({ response, json: { ...json, install_enabled: true, restart_supported: true } });
      });
      await page.route('**/api/v1/plugins/admin/restart', async route => {
        restartRequests++;
        await route.fulfill({ json: { status: 'ok' } });
      });
      await page.route('**/api/v1/plugins/admin/restart/jobs', route => route.fulfill({
        json: {
          jobs: [
            { id: 'j1', type: 'ocr.text-corrections', title: 'Text corrections', owner: 'alice', resumes: false },
            { id: 'j2', type: 'extract', title: 'Extraction', owner: 'bob', resumes: true }
          ]
        }
      }));
      await page.route('**/api/v1/plugins/admin/available*', route => route.fulfill({
        json: {
          fetched_at: Date.now() / 1000,
          errors: {},
          trusted_owners: ['mpilhlt'],
          trusted_only: false,
          plugins: [
            {
              id: 'demo-plugin', repository: 'mpilhlt/pte-plugins', description: 'An installed plugin with an update', index_version: '1.1.0',
              latest_version: '1.1.0', latest_tag: 'demo-plugin-v1.1.0', versions: ['1.1.0', '1.0.0'],
              installed_version: upgraded.has('demo-plugin') ? '1.1.0' : '1.0.0', installed_source: 'site', requires: [], unmet_requirements: [],
              trusted: true, compatible: true, incompatible_reason: null, installable: true, update_available: !upgraded.has('demo-plugin')
            },
            {
              id: 'other-plugin', repository: 'mpilhlt/pte-plugins', description: 'A second installed plugin with an update', index_version: '3.1.0',
              latest_version: '3.1.0', latest_tag: 'other-plugin-v3.1.0', versions: ['3.1.0', '3.0.0'],
              installed_version: upgraded.has('other-plugin') ? '3.1.0' : '3.0.0', installed_source: 'site', requires: [], unmet_requirements: [],
              trusted: true, compatible: true, incompatible_reason: null, installable: true, update_available: !upgraded.has('other-plugin')
            },
            {
              id: 'current-plugin', repository: 'mpilhlt/pte-plugins', description: 'An installed plugin without an update', index_version: '2.0.0',
              latest_version: '2.0.0', latest_tag: 'current-plugin-v2.0.0', versions: ['2.0.0'], installed_version: '2.0.0',
              installed_source: 'site', requires: [], unmet_requirements: [], trusted: true, compatible: true, incompatible_reason: null,
              installable: true, update_available: false
            }
          ]
        }
      }));
      await page.route('**/api/v1/plugins/admin/install', async route => {
        const request = route.request().postDataJSON();
        installRequests.push(request);
        // The second upgrade waits, so that the list can be checked in between
        if (installRequests.length === 2) await secondInstallReleased;
        upgraded.add(request.id);
        await route.fulfill({ json: { plugin: request.id, version: request.version, action: 'upgrade', restart_required: true, generation: installRequests.length } });
      });

      await navigateAndLogin(page, TEST_ADMIN.username, TEST_ADMIN.password);

      // The update check after login shows a toast that opens the "Available" tab
      const updateAlert = page.locator('sl-alert[name="pluginUpdateAlert"]');
      await expect(updateAlert).toContainText('demo-plugin (v1.0.0 → v1.1.0)');
      await expect(updateAlert).toContainText('other-plugin (v3.0.0 → v3.1.0)');
      await expect(updateAlert).not.toContainText('current-plugin');
      await page.waitForTimeout(500);
      await updateAlert.locator('sl-button[name="openBtn"]').click();
      await expect(page.locator('sl-dialog[name="pluginAdminDialog"]')).toHaveAttribute('open', '');
      await expect(page.locator('sl-tab-panel[name="available"]')).toHaveAttribute('active', '');

      const upgradeAllBtn = page.locator('sl-button[name="upgradeAllBtn"]');
      await expect(upgradeAllBtn).toBeVisible();
      await page.waitForTimeout(500);
      await upgradeAllBtn.click();
      const confirm = page.locator('sl-dialog[name="pluginAdminConfirmDialog"]');
      await expect(confirm).toHaveAttribute('open', '');
      await expect(confirm).toContainText('demo-plugin v1.0.0 → v1.1.0');
      // The jobs that the restart interrupts are listed
      await expect(confirm).toContainText('This running job fails and must be started again: Text corrections (alice).');
      await expect(confirm).toContainText('This running job is resumed after the restart: Extraction (bob).');
      const okBtn = confirm.locator('sl-button[name="okBtn"]');
      await expect(okBtn).not.toHaveAttribute('disabled', '');
      await page.waitForTimeout(500);
      await okBtn.click();

      await expect.poll(() => installRequests.length).toBe(2);
      expect(installRequests[0]).toMatchObject({ repository: 'mpilhlt/pte-plugins', id: 'demo-plugin', version: '1.1.0' });
      expect(installRequests[1]).toMatchObject({ repository: 'mpilhlt/pte-plugins', id: 'other-plugin', version: '3.1.0' });
      // The upgraded plugin no longer offers an upgrade while the other one is installed
      const demoRow = page.locator('[data-available="demo-plugin"]');
      await expect(demoRow).toContainText('Installed v1.1.0');
      await expect(demoRow.locator('sl-button[data-install]')).toHaveCount(0);
      // Nothing restarts before all upgrades are installed
      expect(restartRequests).toBe(0);
      releaseSecondInstall();

      await expect(page.locator('sl-alert', { hasText: 'Upgraded demo-plugin v1.1.0, other-plugin v3.1.0' })).toHaveCount(1);
      await expect(upgradeAllBtn).toBeHidden();
      await expect(page.locator('[data-available="other-plugin"] sl-button[data-install]')).toHaveCount(0);
      // The server processes restart once, after all upgrades
      await expect.poll(() => restartRequests).toBe(1);
      await expect(page.locator('sl-alert', { hasText: 'Plugin changes applied' })).toHaveCount(1);
      expect(restartRequests).toBe(1);
    } finally {
      stopErrorMonitoring();
      try {
        await performLogout(page);
      } catch {
        // ignore logout errors
      }
    }
  });

  test('non-admin does not see the Manage Plugins menu item', async ({ page }) => {
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);

    try {
      await navigateAndLogin(page, 'testuser', 'testpass');
      const display = await page.evaluate(() => {
        const item = document.querySelector('sl-menu-item[name="pluginAdminMenuItem"]');
        return item instanceof HTMLElement ? item.style.display : 'missing';
      });
      // hidden, or not in the page at all when the Admin menu has no visible entry
      expect(['none', 'missing']).toContain(display);
    } finally {
      stopErrorMonitoring();
      try {
        await performLogout(page);
      } catch {
        // ignore logout errors
      }
    }
  });
});
