/**
 * The main views in German and in the pseudo-locale show no catalog keys and no English text.
 *
 * In the pseudo-locale `en-XA` every message is accented and in brackets (`[Šåvé··]`), so a text
 * outside brackets was not taken from a catalog. The spec serves the pseudo-locale itself (the build
 * writes it only with `I18N_PSEUDO=1`). In German, a text that is the English message of a key with
 * a German translation was translated before the locale was set, or not at all.
 *
 * @testCovers app/src/modules/i18n.js
 * @testCovers app/src/modules/codemirror/phrases.js
 * @testCovers app/src/app.js
 */

/** @import { Page, APIRequestContext } from '@playwright/test' */

import { test, expect } from '#e2e-fixtures/debug-on-failure.js';
import { performLogin, waitForAppReady } from '#e2e-helpers/login-helper.js';
import { selectFirstDocuments } from '#e2e-helpers/extraction-helper.js';
import { pseudoLocalize } from '../../../scripts/build/generate-locales.js';

const PSEUDO = 'en-XA';

/**
 * Elements whose text is document data or comes from a library with its own translations; their
 * attributes are still checked.
 */
const DATA_SELECTORS = [
  '.cm-content', // the XML document
  '.pdfViewer', // the PDF and the labels of PDF.js
  'status-text[name="titleWidget"]', // document title, artifact label
  'status-text[name="filenameWidget"]',
  'status-text[name="titlePrefixWidget"] + status-text', // label after "Gold:"/"Version:"
  '.collection-item', '.pdf-item', // collection and document names in the file drawer
  'sl-option', // collections, documents and versions in the selection boxes
  'sl-menu-item[name="userFullnameMenuItem"]'
];

/**
 * Texts not from this repository: the test fixtures (tests/fixtures/plugins) and the plugins of
 * the pte-plugins repository that the CI image installs. Remove the pte-plugins texts once those
 * plugins use catalogs (#1227).
 */
const FIXTURE_TEXTS = new Set([
  'Reference Plugin',
  'Revision Feeds' // pte-plugins: revision-feed
]);

/** An i18next key as `t()` returns it when the key is missing: `namespace:key.path` */
const RAW_KEY = /^[a-z][\w.-]*:[a-z_][\w.-]*$/i;

/**
 * @param {Record<string, string>} catalog
 * @returns {Record<string, string>}
 */
function pseudoCatalog(catalog) {
  return Object.fromEntries(Object.entries(catalog).map(([key, message]) => [key, pseudoLocalize(message)]));
}

/**
 * Serve the pseudo-locale: add it to the list of locales and derive its catalogs (frontend and
 * server) from the English ones.
 * @param {Page} page
 */
async function servePseudoLocale(page) {
  await page.route('**/locales/index.json', async route => {
    const index = await (await route.fetch()).json();
    await route.fulfill({ json: { ...index, locales: [...index.locales, PSEUDO] } });
  });
  await page.route(`**/locales/${PSEUDO}.json`, async route => {
    const response = await route.fetch({ url: route.request().url().replace(`${PSEUDO}.json`, 'en.json') });
    await route.fulfill({ json: pseudoCatalog(await response.json()) });
  });
  await page.route(`**/i18n/catalogs/${PSEUDO}`, async route => {
    const response = await route.fetch({ url: route.request().url().replace(`/${PSEUDO}`, '/en') });
    await route.fulfill({ json: pseudoCatalog(await response.json()) });
  });
}

/**
 * The catalog of a locale, frontend and server merged. Production builds serve the frontend
 * catalogs at `/locales/`.
 * @param {APIRequestContext} request
 * @param {string} locale
 * @returns {Promise<Record<string, string>>}
 */
async function loadCatalog(request, locale) {
  const frontend = await (await request.get(`/locales/${locale}.json`)).json();
  const server = await (await request.get(`/api/v1/i18n/catalogs/${locale}`)).json();
  return { ...frontend, ...server };
}

/**
 * The visible texts of the page: text nodes and the attributes that are shown to the user, in the
 * light DOM and in the shadow roots of the application's own components (Shoelace translates its
 * own strings).
 * @param {Page} page
 * @returns {Promise<string[]>}
 */
async function visibleTexts(page) {
  return page.evaluate(dataSelectors => {
    /** @type {Set<string>} */
    const texts = new Set();
    const dataSelector = dataSelectors.join(', ');
    /**
     * @param {Element | ShadowRoot} root
     * @param {boolean} inData
     */
    const walk = (root, inData) => {
      for (const child of root.childNodes) {
        if (child.nodeType === Node.TEXT_NODE) {
          const text = child.textContent?.trim();
          if (text && !inData && child.parentElement?.checkVisibility()) texts.add(text);
        } else if (child instanceof Element) {
          if (['SCRIPT', 'STYLE', 'TEMPLATE'].includes(child.tagName) || !child.checkVisibility()) continue;
          const isData = inData || child.matches(dataSelector);
          for (const attr of ['title', 'placeholder', 'label', 'aria-label', 'help-text']) {
            const value = child.getAttribute(attr)?.trim();
            if (value && !(isData && child.closest('.pdfViewer'))) texts.add(value);
          }
          walk(child, isData);
          if (child.shadowRoot && !child.tagName.startsWith('SL-')) walk(child.shadowRoot, isData);
        }
      }
    };
    walk(document.body, false);
    return [...texts];
  }, DATA_SELECTORS);
}

/**
 * The texts of a view that are catalog keys or English.
 * @param {string[]} texts
 * @param {(text: string) => boolean} isEnglish
 * @returns {string[]}
 */
function untranslated(texts, isEnglish) {
  return texts.filter(text => !FIXTURE_TEXTS.has(text) && (RAW_KEY.test(text) || text.includes('{{') || isEnglish(text)));
}

/**
 * Collect the untranslated texts of the main views: the login dialog, the main window with a
 * document, the toolbar menu and the file drawer.
 * @param {Page} page
 * @param {string} locale
 * @param {(text: string) => boolean} isEnglish
 * @returns {Promise<Record<string, string[]>>}
 */
async function checkViews(page, locale, isEnglish) {
  /** @type {Record<string, string[]>} */
  const found = {};
  /** @param {string} view */
  const check = async view => {
    const texts = untranslated(await visibleTexts(page), isEnglish);
    if (texts.length) found[view] = texts;
  };

  await page.addInitScript(value => localStorage.setItem('i18n.locale', value), locale);
  await page.goto('/');
  await page.waitForSelector('sl-dialog[name="loginDialog"][open]', { timeout: 10000 });
  await expect(page.locator('html')).toHaveAttribute('lang', locale);
  await check('login');

  await performLogin(page);
  await waitForAppReady(page);
  const loaded = await selectFirstDocuments(page);
  expect(loaded.success, loaded.reason).toBe(true);
  await page.waitForSelector('.cm-content .cm-line');
  await check('main');

  // the toolbar menu and the file drawer belong to removable plugins (core-e2e runs without them)
  const menuOpened = await page.evaluate(() => {
    const button = /** @type {any} */ (window).ui.toolbar.toolbarMenu?.menuBtn;
    button?.click();
    return Boolean(button);
  });
  if (menuOpened) {
    await page.waitForTimeout(300);
    await check('toolbar menu');
    await page.keyboard.press('Escape');
  }

  const drawerTrigger = page.locator('sl-button[name="fileDrawerTrigger"]');
  if (await drawerTrigger.count()) {
    await drawerTrigger.click();
    await expect(page.locator('sl-drawer[name="fileDrawer"]')).toHaveAttribute('open', '');
    await page.waitForTimeout(300);
    await check('file drawer');
  }
  return found;
}

test.describe('Translated interface', () => {
  test.afterEach(async ({ page }) => {
    await page.evaluate(() => localStorage.removeItem('i18n.locale')).catch(() => {});
  });

  test('shows no keys and no English text in German', async ({ page, request }) => {
    const english = await loadCatalog(request, 'en');
    const german = await loadCatalog(request, 'de');
    // English messages without placeholders that have a German translation of their own
    const translatedEnglish = new Set(Object.entries(english)
      .filter(([key, message]) => !message.includes('{{') && german[key] && german[key] !== message)
      .map(([, message]) => message));
    const found = await checkViews(page, 'de', text => translatedEnglish.has(text));
    expect(found).toEqual({});
  });

  test('shows only catalog messages in the pseudo-locale', async ({ page }) => {
    await servePseudoLocale(page);
    // outside the bracketed messages, only digits, punctuation and single letters
    const found = await checkViews(page, PSEUDO, text => /[A-Za-z]{2,}/.test(text.replace(/\[[^\]]*\]/g, '')));
    expect(found).toEqual({});
  });
});
