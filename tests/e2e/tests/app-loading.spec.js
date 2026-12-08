/**
 * End-to-end tests for application loading and basic functionality.
 * These tests ensure the application loads without critical errors.
 *
 * @testCovers app/src/*
 * @testCovers app/public/bootstrap.js
 * @testCovers app/public/index.html
 *
 */

import { test, expect } from '../fixtures/debug-on-failure.js';
/** @import { namedElementsTree } from '../../../app/src/ui.js' */

test.describe('Application Loading', () => {
  // bootstrap.js chooses the URLs of sources, generated and third-party files by mode; the app
  // stylesheet imports the third-party CSS into the `vendor` cascade layer (scripts/build/generate-css.js)
  for (const [mode, url, appStylesheet, vendorPrefix] of [
    ['production', '/', '/app.css', '/third-party/'],
    ['development', '/?dev', '/src/generated/styles.css', '/node_modules/'],
  ]) {
    test(`loads all scripts and stylesheets in ${mode} mode`, async ({ page }) => {
      /** @type {string[]} */
      const failed = [];
      page.on('response', response => {
        const type = response.request().resourceType();
        if (['script', 'stylesheet'].includes(type) && response.status() >= 400) failed.push(`${response.status()} ${response.url()}`);
      });
      page.on('requestfailed', request => failed.push(`failed ${request.url()}`));
      /** @type {string[]} */
      const pageErrors = [];
      page.on('pageerror', error => pageErrors.push(error.message));

      await page.goto(url);
      await page.waitForFunction(() => /** @type {any} */(window).ui?.loginDialog, null, { timeout: 30000 });

      const result = await page.evaluate(() => {
        const links = /** @type {HTMLLinkElement[]} */ ([...document.querySelectorAll('link[rel="stylesheet"]')]);
        return {
          hljs: typeof (/** @type {any} */ (window).hljs?.highlight) === 'function',
          unloaded: links.filter(link => !link.sheet).map(link => link.getAttribute('href') ?? link.outerHTML),
          app: links.filter(link => link.dataset.stylesheet === 'app').map(link => link.sheet?.href ?? ''),
          // vendor-layer imports of the app stylesheet, with whether their sheet loaded
          vendor: links.filter(link => link.dataset.stylesheet === 'app').flatMap(link =>
            [...(link.sheet?.cssRules ?? [])]
              .filter(rule => rule instanceof CSSImportRule && rule.layerName === 'vendor')
              .map(rule => /** @type {CSSImportRule} */ (rule))
              .map(rule => ({ href: rule.styleSheet?.href ?? rule.href, loaded: !!rule.styleSheet?.cssRules.length })),
          ),
        };
      });
      expect(failed, 'scripts and stylesheets that failed to load').toEqual([]);
      expect(pageErrors).toEqual([]);
      expect(result.unloaded, 'stylesheets without a loaded sheet').toEqual([]);
      expect(result.app.map(href => new URL(href).pathname)).toEqual([appStylesheet]);
      expect(result.vendor.length).toBeGreaterThan(0);
      for (const { href, loaded } of result.vendor) {
        // app/public/css/pdfjs-viewer.css is in the vendor layer too, with the same URL in both modes
        if (!href.includes('/css/pdfjs-viewer.css')) expect(href).toContain(vendorPrefix);
        expect(loaded, `${href} is loaded`).toBe(true);
      }
      expect(result.hljs, 'highlight.js is loaded').toBe(true);
    });
  }

  test('should load application without critical console errors', async ({ page }) => {
    // Set up console error tracking
    /**
     * @type {any[]}
     */
    const consoleErrors = [];
    /**
     * @type {string[]}
     */
    const consoleWarnings = [];

    page.on('console', msg => {
      if (msg.type() === 'error') {
        const errorText = msg.text();
        // Filter out expected/non-critical errors
        if (!errorText.includes('offsetParent is not set') &&
            !errorText.includes('Failed to load resource: the server responded with a status of 404') &&
            !errorText.includes('Failed to load resource: the server responded with a status of 401')) {
          consoleErrors.push(errorText);
        }
      } else if (msg.type() === 'warning') {
        consoleWarnings.push(msg.text());
      }
    });

    // Track uncaught exceptions
    /**
     * @type {any[]}
     */
    const pageErrors = [];
    page.on('pageerror', error => {
      pageErrors.push(error.message);
    });

    // Navigate to application
    await page.goto('/');

    // Wait for application to be ready - look for the main application container
    await expect(page.locator('body')).toBeVisible();

    // Wait until the UI is built (slow machines need more than the fixed wait below)
    await page.waitForFunction(() => /** @type {any} */(window).ui?.loginDialog, null, { timeout: 30000 });

    // Wait a bit for any async loading to complete
    await page.waitForTimeout(2000);

    // Check that no critical console errors occurred
    expect(consoleErrors, `Critical console errors found: ${consoleErrors.join(', ')}`).toHaveLength(0);

    // Check that no page errors occurred
    expect(pageErrors, `Page errors found: ${pageErrors.join(', ')}`).toHaveLength(0);

    // Verify basic application structure is present
    // The app should have loaded and show either the login form or main interface

    const hasLoginForm = await page.evaluate(() => {
      /** @type {namedElementsTree} */ 
      const ui = /** @type {any} */(window).ui;
      return ui.loginDialog.hidden === false;
    });
    
    expect(hasLoginForm, `Application should show login form`).toBeTruthy();

    // Log any warnings for informational purposes (but don't fail the test)
    if (consoleWarnings.length > 0) {
      console.log(`Console warnings (informational): ${consoleWarnings.join(', ')}`);
    }
  });

});