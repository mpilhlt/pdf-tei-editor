/**
 * Helpers for E2E tests that depend on removable frontend plugins (#1113).
 *
 * The `isolation` CI job runs the core specs with every removable plugin deleted. A spec that tests a
 * removable plugin's feature declares it with `@requiresPlugins` (the whole file is skipped); a single
 * test of a core spec that needs one calls skipWithoutPlugins() instead (see
 * docs/development/plugin-isolation.md#verifying-isolation).
 *
 * @import { Page } from '@playwright/test'
 */

import { test } from '../../fixtures/debug-on-failure.js';

/**
 * Skip the running test when one of the frontend plugins is not installed.
 * @param {Page} page - A page that has loaded the app
 * @param {...string} names - Plugin names
 * @returns {Promise<void>}
 */
export async function skipWithoutPlugins(page, ...names) {
  await page.waitForFunction(() => typeof (/** @type {any} */ (window)).app?.hasDependency === 'function');
  const missing = await page.evaluate(
    (/** @type {string[]} */ list) => list.filter(name => !(/** @type {any} */ (window)).app.hasDependency(name)), names);
  test.skip(missing.length > 0, `plugins not installed: ${missing.join(', ')}`);
}
