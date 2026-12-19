/**
 * Authentication workflow end-to-end tests
 *
 * @testCovers app/src/plugins/authentication/plugin.js
 * @testCovers fastapi_app/routers/auth.py
 *
 */

/** @import { namedElementsTree } from '../../app/src/ui.js' */

import { test, expect } from '../fixtures/debug-on-failure.js';
import { skipWithoutPlugins } from './helpers/plugin-helper.js';

test.describe('Authentication Workflow', () => {

  test('should complete full login and logout cycle', async ({ page }) => {
    // Set up console logging capture
    /**
     * @type {Record<string,string>[]}
     */
    const consoleLogs = [];
    page.on('console', msg => {
      if (msg.type() === 'log' || msg.type() === 'info') {
        consoleLogs.push({
          type: msg.type(),
          text: msg.text()
        });
      }
    });

    // Navigate to application
    await page.goto('/');

    // Wait for application to load and show login dialog
    await page.waitForSelector('sl-dialog[name="loginDialog"][open]', { timeout: 10000 });

    // the user name in the tab title and the logout menu item come from removable plugins
    await skipWithoutPlugins(page, 'page-title', 'user-account');

    // Verify login dialog is visible using UI navigation system
    const loginDialogVisible = await page.evaluate(() => {
      /** @type {namedElementsTree} */
      const ui = /** @type {any} */(window).ui;
      return ui.loginDialog.open === true;
    });
    expect(loginDialogVisible).toBe(true);

    // Fill in login credentials using UI navigation system
    await page.evaluate(() => {
      /** @type {namedElementsTree} */
      const ui = /** @type {any} */(window).ui;
      ui.loginDialog.username.value = 'testuser';
      ui.loginDialog.password.value = 'testpass';
    });

    // Verify credentials were set
    const credentials = await page.evaluate(() => {
      /** @type {namedElementsTree} */
      const ui = /** @type {any} */(window).ui;
      return {
        username: ui.loginDialog.username.value,
        password: ui.loginDialog.password.value
      };
    });
    expect(credentials.username).toBe('testuser');
    expect(credentials.password).toBe('testpass');

    // Submit login form
    await page.evaluate(() => {
      /** @type {namedElementsTree} */
      const ui = /** @type {any} */(window).ui;
      ui.loginDialog.submit.click();
    });

    // Wait for login to complete and dialog to hide
    await page.waitForSelector('sl-dialog[name="loginDialog"]:not([open])', { state: 'attached', timeout: 5000 });

    // Verify login dialog is now hidden
    const loginDialogHidden = await page.evaluate(() => {
      /** @type {namedElementsTree} */
      const ui = /** @type {any} */(window).ui;
      return ui.loginDialog.open === false;
    });
    expect(loginDialogHidden).toBe(true);

    // Verify successful login message in console logs
    await page.waitForTimeout(1000); // Give time for console logs
    const loginSuccessLog = consoleLogs.find(log =>
      log.text.includes('Login successful for user: testuser')
    );
    expect(loginSuccessLog).toBeDefined();

    // Wait for toolbar menu button to be enabled
    await page.waitForTimeout(2000);

    // Verify toolbar menu button is now enabled
    const toolbarMenuButtonEnabled = await page.evaluate(() => {
      /** @type {namedElementsTree} */
      const ui = /** @type {any} */(window).ui;
      return !ui.toolbar.toolbarMenu.menuBtn.disabled;
    });
    expect(toolbarMenuButtonEnabled).toBe(true);

    // Verify the browser tab title now includes the username
    const titleAfterLogin = await page.title();
    expect(titleAfterLogin).toContain('testuser');

    // Put an xpath into the state, which the url-hash-state plugin reflects in the URL hash
    await page.evaluate(() => /** @type {any} */ (window).app.updateState({ xpath: '(//tei:p)[1]' }));
    await expect.poll(() => page.evaluate(() => window.location.hash)).toContain('xpath=');

    // Clear console logs for logout test
    consoleLogs.length = 0;

    // Perform logout using UI navigation system
    // First, open the toolbar menu
    await page.evaluate(() => {
      /** @type {namedElementsTree} */
      const ui = /** @type {any} */(window).ui;
      ui.toolbar.toolbarMenu.menuBtn.click();
    });

    // Wait for menu to open
    await page.waitForTimeout(500);

    // Click logout menu item
    await page.evaluate(() => {
      /** @type {namedElementsTree} */
      const ui = /** @type {any} */(window).ui;
      ui.toolbar.toolbarMenu.menu.logoutMenuItem.click();
    });

    // Wait for logout to complete and login dialog to reappear
    await page.waitForSelector('sl-dialog[open]', { timeout: 5000 });

    // Verify login dialog is visible again after logout
    const loginDialogVisibleAgain = await page.evaluate(() => {
      /** @type {namedElementsTree} */
      const ui = /** @type {any} */(window).ui;
      return ui.loginDialog.open === true;
    });
    expect(loginDialogVisibleAgain).toBe(true);

    // Verify the browser tab title no longer includes the username after logout
    const titleAfterLogout = await page.title();
    expect(titleAfterLogout).not.toContain('testuser');

    // Verify the xpath was removed from the state and the URL hash (#1211)
    expect(await page.evaluate(() => /** @type {any} */ (window).app.getCurrentState().xpath)).toBeNull();
    expect(await page.evaluate(() => window.location.hash)).not.toContain('xpath=');

    // Verify successful logout message in console logs
    await page.waitForTimeout(1000);
    const logoutSuccessLog = consoleLogs.find(log =>
      log.text.includes('User logged out successfully')
    );
    expect(logoutSuccessLog).toBeDefined();

  });

  test('should handle invalid login credentials', async ({ page }) => {
    // Set up console logging capture
    /** @type {{type:string,text:string}[]} */
    const consoleLogs = [];
    page.on('console', msg => {
      if (msg.type() === 'error') {
        consoleLogs.push({
          type: msg.type(),
          text: msg.text()
        });
      }
    });

    // Navigate to application
    await page.goto('/');

    // Wait for login dialog
    await page.waitForSelector('sl-dialog[open]', { timeout: 10000 });

    // Fill in invalid credentials
    await page.evaluate(() => {
      /** @type {namedElementsTree} */
      const ui = /** @type {any} */(window).ui;
      ui.loginDialog.username.value = 'invaliduser';
      ui.loginDialog.password.value = 'invalidpass';
    });

    // Submit login form
    await page.evaluate(() => {
      /** @type {namedElementsTree} */
      const ui = /** @type {any} */(window).ui;
      ui.loginDialog.submit.click();
    });

    // Wait for error message to appear
    await page.waitForTimeout(2000);

    // Verify error message is displayed
    const errorMessage = await page.evaluate(() => {
      /** @type {namedElementsTree} */
      const ui = /** @type {any} */(window).ui;
      return ui.loginDialog.message.textContent;
    });
    expect(errorMessage).toBe('Wrong username or password');

    // Verify login dialog remains open
    const loginDialogStillOpen = await page.evaluate(() => {
      /** @type {namedElementsTree} */
      const ui = /** @type {any} */(window).ui;
      return ui.loginDialog.open === true;
    });
    expect(loginDialogStillOpen).toBe(true);

  });

  test('should expose the login fields to password managers', async ({ page }) => {
    // Password managers find native inputs in a form outside shadow DOM (#1179)
    await page.goto('/');
    await page.waitForSelector('sl-dialog[name="loginDialog"][open]', { timeout: 10000 });

    const fields = await page.evaluate(() => {
      const form = document.querySelector('sl-dialog[name="loginDialog"] form');
      return [...(form?.querySelectorAll('input') ?? [])].map(input => `${input.name}:${input.type}:${input.autocomplete}`);
    });
    expect(fields).toEqual(['username:text:username', 'password:password:current-password']);
  });

  test('should handle Enter key navigation in login form', async ({ page }) => {
    // Navigate to application
    await page.goto('/');

    // Wait for login dialog
    await page.waitForSelector('sl-dialog[open]', { timeout: 10000 });

    // Type the username and press Enter: the focus moves to the empty password field
    // (real key presses, since synthetic keydown events do not submit a form)
    const username = page.locator('sl-dialog[name="loginDialog"] input[name="username"]');
    const password = page.locator('sl-dialog[name="loginDialog"] input[name="password"]');
    await username.fill('testuser');
    await username.press('Enter');
    await expect(password).toBeFocused();

    // Type the password and press Enter to submit the form
    await page.keyboard.type('testpass');
    await page.keyboard.press('Enter');

    // Wait for login dialog to close
    await page.waitForSelector('sl-dialog[name="loginDialog"]', { state: 'hidden', timeout: 5000 });

    // Verify login was successful
    const loginDialogHidden = await page.evaluate(() => {
      /** @type {namedElementsTree} */
      const ui = /** @type {any} */(window).ui;
      return ui.loginDialog.open === false;
    });
    expect(loginDialogHidden).toBe(true);
  });

  test('should preserve login dialog state during failed attempts', async ({ page }) => {
    // Navigate to application
    await page.goto('/');

    // Wait for login dialog
    await page.waitForSelector('sl-dialog[open]', { timeout: 10000 });

    // Try to close dialog (should be prevented)
    await page.evaluate(() => {
      /** @type {namedElementsTree} */
      const ui = /** @type {any} */(window).ui;
      const event = new CustomEvent('sl-request-close');
      ui.loginDialog.dispatchEvent(event);
    });

    // Verify dialog remains open
    const dialogStillOpen = await page.evaluate(() => {
      /** @type {namedElementsTree} */
      const ui = /** @type {any} */(window).ui;
      return ui.loginDialog.open === true;
    });
    expect(dialogStillOpen).toBe(true);

    // Attempt login with invalid credentials
    await page.evaluate(() => {
      /** @type {namedElementsTree} */
      const ui = /** @type {any} */(window).ui;
      ui.loginDialog.username.value = 'wrong';
      ui.loginDialog.password.value = 'wrong';
      ui.loginDialog.submit.click();
    });

    // Wait for error message
    await page.waitForTimeout(2000);

    // Verify form field behavior after failed attempt
    const fieldValues = await page.evaluate(() => {
      /** @type {namedElementsTree} */
      const ui = /** @type {any} */(window).ui;
      return {
        username: ui.loginDialog.username.value,
        password: ui.loginDialog.password.value
      };
    });

    // Username should remain for user to retry, but password should be cleared for security
    expect(fieldValues.username).toBe('wrong');
    expect(fieldValues.password).toBe('');

    // Verify dialog is still open for retry
    const dialogOpenForRetry = await page.evaluate(() => {
      /** @type {namedElementsTree} */
      const ui = /** @type {any} */(window).ui;
      return ui.loginDialog.open === true;
    });
    expect(dialogOpenForRetry).toBe(true);
  });
});