/**
 * The layout of the shared UI containers must not depend on the order of the plugin registry.
 *
 * Loads the application once as is and then with `#shufflePlugins=<seed>`, which registers the
 * plugins in a shuffled order (keeping the dependency order), and compares the order of the
 * contributions in the toolbar, its menus, the help menu, the bars of the XML editor and the PDF
 * viewer and the XML editor context menu.
 *
 * @testCovers app/src/app.js
 * @testCovers app/src/modules/seeded-shuffle.js
 * @testCovers app/src/modules/contributions.js
 */

import { test, expect } from '../fixtures/debug-on-failure.js';
import { setupTestConsoleCapture, setupErrorFailure } from './helpers/test-logging.js';
import { performLogin } from './helpers/login-helper.js';

/** @import { Browser } from '@playwright/test' */

const TEST_ADMIN = { username: 'testadmin', password: 'adminpass' };

const SEEDS = ['1', '2', '3'];

const ALLOWED_ERROR_PATTERNS = [
  'Failed to load resource.*401.*UNAUTHORIZED'
];

/**
 * Loads the application in a new browser context, logs in and returns the order of the
 * contributions in the shared containers.
 * @param {Browser} browser
 * @param {string} hash - URL hash, e.g. `#shufflePlugins=1`, or empty
 * @returns {Promise<Record<string, string[] | null>>}
 */
async function captureLayout(browser, hash) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const consoleLogs = setupTestConsoleCapture(page);
  const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);
  try {
    await page.goto(`/${hash}`);
    await performLogin(page, TEST_ADMIN.username, TEST_ADMIN.password);
    await page.waitForLoadState('networkidle');
    return await page.evaluate(() => {
      /**
       * An element's identity: tag, name, test id and slot, or its own text if it has no name
       * @param {Element} el
       * @returns {string}
       */
      const identity = el => {
        const htmlEl = /** @type {HTMLElement} */ (el);
        const parts = [el.tagName.toLowerCase(), el.getAttribute('name'), htmlEl.dataset?.testid, el.getAttribute('slot')];
        if (!el.getAttribute('name') && !htmlEl.dataset?.testid) {
          const ownText = [...el.childNodes].filter(n => n.nodeType === Node.TEXT_NODE).map(n => n.textContent?.trim()).join(' ').trim();
          parts.push(ownText.slice(0, 40));
        }
        return parts.filter(Boolean).join(':');
      };
      /** @param {Element|null|undefined} el */
      const children = el => el ? [...el.children].map(identity) : [];

      const ui = /** @type {any} */ (window).ui;
      /** @type {Record<string, string[] | null>} */
      const layout = {
        toolbar: children(ui.toolbar),
        xmlEditorToolbar: children(ui.xmlEditor.toolbar),
        xmlEditorHeaderGroup: children(ui.xmlEditor.toolbar.headerGroup),
        xmlEditorStatusbar: children(ui.xmlEditor.statusbar),
        xmlEditorHeaderbar: children(ui.xmlEditor.headerbar),
        pdfViewerStatusbar: children(ui.pdfViewer.statusbar),
        // null without the (removable) help plugin
        helpTopics: /** @type {any} */ (window).app.hasDependency('help')
          ? /** @type {any} */ (window).app.getDependency('help').topics.map((/** @type {{label: string}} */ t) => t.label)
          : null,
      };
      // the menus of the toolbar (user menu, task menus), without submenus filled at runtime
      ui.toolbar.querySelectorAll('sl-menu:not([slot="submenu"])').forEach((/** @type {Element} */ menu, /** @type {number} */ index) => {
        const dropdown = menu.closest('sl-dropdown');
        layout[`menu ${dropdown?.getAttribute('name') ?? index}`] = children(menu);
      });
      document.querySelectorAll('.xml-editor-context-menu').forEach((menu, index) => {
        layout[`contextMenu ${index}`] = [...menu.querySelectorAll(':scope > *, :scope sl-menu > *')].map(identity);
      });
      return layout;
    });
  } finally {
    stopErrorMonitoring();
    await context.close();
  }
}

test.describe('Plugin order', () => {
  test('the layout does not depend on the order of the plugin registry', async ({ browser }) => {
    test.setTimeout(180000);
    const reference = await captureLayout(browser, '');
    expect(reference.toolbar?.length ?? 0, 'toolbar captured').toBeGreaterThan(3);
    if (reference.helpTopics) expect(reference.helpTopics.length, 'help topics captured').toBeGreaterThan(0);
    for (const seed of SEEDS) {
      const shuffled = await captureLayout(browser, `#shufflePlugins=${seed}`);
      expect(shuffled, `layout with #shufflePlugins=${seed}`).toEqual(reference);
    }
  });
});
