/**
 * Playwright fixture for debug-on-failure functionality
 *
 * When E2E_DEBUG_ON_FAILURE=true, this fixture will:
 * 1. Capture console messages and page errors during test execution
 * 2. Take a screenshot on failure
 * 3. Save all debugging information to test-results/
 * 4. Work with test runner's --debug-on-failure flag to stop after first failure
 *
 * Debug artifacts are saved to: tests/e2e/test-results/<test-name>/
 *
 * For interactive debugging, use:
 *   npm run test:e2e:debug -- --grep "test name"
 */

/**
 * @import { BrowserContext } from '@playwright/test'
 */

import { test as base, expect } from '@playwright/test';
import { writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';
import { IS_CLOUD_SANDBOX, prepareSandboxContext } from '../../lib/cloud-sandbox.js';

const DEBUG_ON_FAILURE = process.env.E2E_DEBUG_ON_FAILURE === 'true';

/** URL pattern of the "Refresh document rules" preview, see muteDocumentRulesDriftCheck() */
export const DOCUMENT_RULES_REFRESH_PREVIEW = '**/api/v1/document-rules/refresh/preview';

/** Marks contexts that muteDocumentRulesDriftCheck() already handled */
const DRIFT_CHECK_MUTED = Symbol('drift-check-muted');

/**
 * Answer the "Refresh document rules" preview with "nothing to change" in
 * `context`. The document-rules plugin calls the preview shortly after a
 * document is loaded (its drift check). For a document that a rules provider
 * is registered for, e.g. one produced by GROBID when the grobid plugin is
 * installed, the server resolves the rule references against GitHub, which
 * can block it for many seconds, and the fixtures' outdated rules open the
 * "Document rules outdated" dialog over the page. A test that exercises the
 * preview routes it on its page (page routes take precedence over context
 * routes) or calls `context.unroute(DOCUMENT_RULES_REFRESH_PREVIEW)`.
 * @param {BrowserContext} context
 * @returns {Promise<void>}
 */
async function muteDocumentRulesDriftCheck(context) {
  if (context[DRIFT_CHECK_MUTED]) return;
  context[DRIFT_CHECK_MUTED] = true;
  await context.route(DOCUMENT_RULES_REFRESH_PREVIEW, route => route.fulfill({
    json: { available: true, changed: false, entry_count: 0, variant_id: null, message: 'Document rules are already up to date.' }
  }));
}

/**
 * Extended test fixture that captures comprehensive failure information
 */
export const test = base.extend({
  // The cloud sandbox's older Chromium lacks APIs that PDF.js needs (see tests/lib/cloud-sandbox.js),
  // and no test should see the document rules drift check (see muteDocumentRulesDriftCheck()).
  // Patch newContext() as well, for tests that create their own contexts.
  browser: [async ({ browser }, use) => {
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async options => {
      const context = await newContext(options);
      await prepareSandboxContext(context);
      await muteDocumentRulesDriftCheck(context);
      return context;
    };
    await use(browser);
  }, { scope: 'worker' }],

  context: async ({ context }, use) => {
    await prepareSandboxContext(context);
    await muteDocumentRulesDriftCheck(context);
    await use(context);
  },

  page: async ({ page }, use, testInfo) => {
    const consoleMessages = [];
    const pageErrors = [];
    const networkLog = [];

    if (DEBUG_ON_FAILURE) {
      // Capture console messages
      page.on('console', msg => {
        consoleMessages.push({
          type: msg.type(),
          text: msg.text(),
          location: msg.location(),
          timestamp: new Date().toISOString()
        });
      });

      // Capture page errors
      page.on('pageerror', error => {
        pageErrors.push({
          message: error.message,
          stack: error.stack,
          timestamp: new Date().toISOString()
        });
      });

      // Capture network requests
      page.on('request', request => {
        networkLog.push({
          type: 'request',
          timestamp: new Date().toISOString(),
          method: request.method(),
          url: request.url(),
          headers: request.headers(),
          postData: request.postData()
        });
      });

      // Capture network responses
      page.on('response', async response => {
        const request = response.request();
        let responseBody = null;
        let responseError = null;

        // Try to capture response body
        try {
          const contentType = response.headers()['content-type'] || '';
          if (contentType.includes('application/json') ||
              contentType.includes('text/') ||
              contentType.includes('application/xml')) {
            responseBody = await response.text();
          } else {
            responseBody = `<binary content, type: ${contentType}>`;
          }
        } catch (error) {
          responseError = error.message;
        }

        networkLog.push({
          type: 'response',
          timestamp: new Date().toISOString(),
          method: request.method(),
          url: response.url(),
          status: response.status(),
          statusText: response.statusText(),
          headers: response.headers(),
          body: responseBody,
          bodyError: responseError
        });
      });

      // Capture request failures
      page.on('requestfailed', request => {
        networkLog.push({
          type: 'request-failed',
          timestamp: new Date().toISOString(),
          method: request.method(),
          url: request.url(),
          failure: request.failure()?.errorText
        });
      });
    }

    // Provide page to test
    await use(page);

    // After test completes, check if it failed
    if (DEBUG_ON_FAILURE && testInfo.status !== 'passed') {
      console.log('\n🔍 Test failed - Capturing debug information');
      console.log(`   Test: ${testInfo.title}`);
      console.log(`   Status: ${testInfo.status}`);
      console.log(`   Error: ${testInfo.error?.message || 'Unknown error'}`);

      const outputDir = testInfo.outputDir;

      // Ensure output directory exists
      try {
        mkdirSync(outputDir, { recursive: true });
      } catch (error) {
        console.log(`   Could not create output directory: ${error.message}`);
        return;
      }

      // Save console messages
      if (consoleMessages.length > 0) {
        const consolePath = join(outputDir, 'console-messages.json');
        writeFileSync(consolePath, JSON.stringify(consoleMessages, null, 2));
        console.log(`   Console messages: ${consolePath}`);
      }

      // Save page errors
      if (pageErrors.length > 0) {
        const errorsPath = join(outputDir, 'page-errors.json');
        writeFileSync(errorsPath, JSON.stringify(pageErrors, null, 2));
        console.log(`   Page errors: ${errorsPath}`);
      }

      // Save network log
      if (networkLog.length > 0) {
        const networkPath = join(outputDir, 'network-log.json');
        writeFileSync(networkPath, JSON.stringify(networkLog, null, 2));
        console.log(`   Network log: ${networkPath}`);
      }

      console.log(`   Test output directory: ${outputDir}`);
      console.log('   Screenshots and videos (if any) are saved by Playwright automatically');
      console.log('\n   For interactive debugging, use:');
      console.log(`   npm run test:e2e:debug -- --grep "${testInfo.title}"\n`);
    }
  },
});

export { expect };
