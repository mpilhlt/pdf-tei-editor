/**
 * Unit review end-to-end tests
 *
 * Switches on review mode for an editable copy of a document whose <text> holds three
 * <bibl> units, marks them with the keyboard, the comment prompt and the review popover,
 * checks the stand-off storage, the status bar meter, the diagnostics and undo, the
 * carry-over of marks of an edited unit and their return when the edit is undone, and the "Clear reviews" option of the Save Revision
 * dialog, the automatic review mode for documents with not-OK units, and the reload of a
 * read-only document after another user saved it, the keyboard shortcuts in visual mode, and
 * the OK mark of units in which a reviewer applied an LLM fix (removing the LLM mark), and the
 * diagnostics dismissed or deleted by reviewers.
 *
 * @testCovers app/src/plugins/unit-review/plugin.js
 * @testCovers app/src/modules/unit-review.js
 * @testCovers app/src/modules/unit-review-popover.js
 * @testCovers app/src/plugins/unit-review/unit-review-gutter.js
 * @testCovers app/src/plugins/document-actions/plugin.js
 * @testCovers app/src/plugins/xmleditor/plugin.js
 * @testCovers app/src/plugins/unit-comments/plugin.js
 * @testCovers app/src/plugins/xml-annotation/plugin.js
 * @testCovers app/src/plugins/tei-tools/plugin.js
 * @testCovers app/src/modules/xmleditor.js
 * @testCovers app/src/plugins/document-actions/save-document-dialog.html
 * @testCovers app/src/modules/lint-utils.js
 * @testCovers app/src/plugins/diagnostics-drawer/plugin.js
 */

/**
 * @import { Page } from '@playwright/test'
 */

import { test, expect } from '../fixtures/debug-on-failure.js';
import { setupTestConsoleCapture, setupErrorFailure, waitForTestMessage } from './helpers/test-logging.js';
import { navigateAndLogin, performLogout, releaseAllLocks } from './helpers/login-helper.js';
import { selectFirstDocuments } from './helpers/extraction-helper.js';
import { skipWithoutPlugins } from './helpers/plugin-helper.js';

const ALLOWED_ERROR_PATTERNS = [
  'Failed to load resource.*401.*UNAUTHORIZED',
  'Failed to load resource.*400.*BAD REQUEST',
  'Failed to load autocomplete data.*No schema location found',
  'api/validate/autocomplete-data.*400.*BAD REQUEST',
  'Failed to load resource.*423.*LOCKED'
];

const TEXT = `<text>
    <listBibl>
      <bibl>Alpha 2001</bibl>
      <bibl>Beta 2002</bibl>
      <bibl>Gamma 2003</bibl>
    </listBibl>
  </text>`;

const STAND_OFF = `<standOff>
    <listAnnotation type="unit-review" subtype="fp-sha256-8-v1">
      <note type="unit-xpath">./listBibl/*</note>
    </listAnnotation>
  </standOff>`;

/**
 * Loads an editable copy of the first document with the test <text>. The copy carries a unique
 * comment: saving a new version whose content equals an existing file returns that file, which may
 * belong to another user of an earlier test (403 on acquire_lock) or still be locked by them.
 * @param {Page} page
 * @param {string} [standOff] - Inserted after the teiHeader
 * @param {string} [text] - The <text> element
 * @returns {Promise<string>} The stable id of the copy
 */
async function loadReviewDocument(page, standOff = '', text = TEXT) {
  const stableId = await page.evaluate(async ({ text, standOff }) => {
    const w = /** @type {any} */ (window);
    const xml = w.app.getDependency('xmleditor').getXML()
      .replace(/<standOff[\s\S]*?<\/standOff>\s*/, '')
      .replace(/<text[\s>][\s\S]*<\/text>/, text)
      .replace('</teiHeader>', `</teiHeader><!-- probe ${Date.now()}-${Math.random().toString(36).slice(2)} -->${standOff}`);
    const res = await w.client.apiClient.filesSave({ xml_string: xml, file_id: 'unit-review-probe', new_version: true });
    await w.app.getDependency('services').load({ xml: res.file_id });
    return res.file_id;
  }, { text, standOff });
  await page.waitForFunction((expectedXml) => {
    const app = /** @type {any} */ (window).app;
    return app.getCurrentState().xml === expectedXml && app.getCurrentState().editorReadOnly === false;
  }, stableId, { timeout: 20000 });
  return stableId;
}

/**
 * @param {Page} page
 * @returns {Promise<string>}
 */
async function editorText(page) {
  return page.evaluate(() => (/** @type {any} */ (window)).app.getDependency('xmleditor').getView().state.doc.toString());
}

/**
 * Puts the cursor on the line containing the given text.
 * @param {Page} page
 * @param {string} needle
 * @returns {Promise<number>} The 1-based line number
 */
async function cursorTo(page, needle) {
  return page.evaluate((needle) => {
    const view = (/** @type {any} */ (window)).app.getDependency('xmleditor').getView();
    const pos = view.state.doc.toString().indexOf(needle);
    if (pos === -1) throw new Error(`"${needle}" not in document`);
    view.dispatch({ selection: { anchor: pos }, scrollIntoView: true });
    view.focus();
    return view.state.doc.lineAt(pos).number;
  }, needle);
}

/**
 * @param {Page} page
 * @returns {Promise<{units: number, ok: number, notOk: number, disputed: number, open: number}>}
 */
async function summary(page) {
  return page.evaluate(() => (/** @type {any} */ (window)).app.getDependency('unit-review').getSummary());
}

/**
 * The diagnostics drawer entries of the unit review in a state, optionally only those showing
 * `comment`. The entries show the comments with the reviewers' ids, the state only by their stripe.
 * @param {Page} page
 * @param {'not-ok'|'disputed'|'changed'} kind
 * @param {string} [comment]
 */
function reviewEntries(page, kind, comment) {
  const entries = page.locator(`.diagnostics-drawer-item.cm-unit-review-${kind}`);
  return comment ? entries.filter({ hasText: comment }) : entries;
}

/**
 * Applies the checked diagnostics of the drawer until the editor contains `expected`. The finding
 * of {@link addLlmFinding} is merged in again after another source replaced the diagnostics
 * (`setTimeout(render, 0)`); `applyChecked()` in that gap finds no checked fix and applies nothing,
 * so it is called again until the fix is in the text.
 * @param {Page} page
 * @param {string} expected
 * @returns {Promise<void>}
 */
async function applyCheckedUntil(page, expected) {
  await expect.poll(async () => {
    await page.evaluate(() => (/** @type {any} */ (window)).app.getDependency('diagnostics-drawer').applyChecked());
    return editorText(page);
  }, { timeout: 5000 }).toContain(expected);
}

/**
 * Marks the unit containing `unitText` not OK by the LLM Reviewer and adds an LLM Reviewer
 * diagnostic whose fix replaces `old` with `fixed` inside that unit.
 * @param {Page} page
 * @param {string} unitText
 * @param {string} old
 * @param {string} fixed
 * @returns {Promise<void>}
 */
async function addLlmFinding(page, unitText, old, fixed) {
  await page.evaluate(async ({ unitText, old, fixed }) => {
    const app = (/** @type {any} */ (window)).app;
    const review = app.getDependency('unit-review');
    const view = app.getDependency('xmleditor').getView();
    const text = view.state.doc.toString();
    const unit = review.getUnits().find((/** @type {any} */ u) => text.slice(u.from, u.to).includes(unitText));
    await review.setMarks({ id: 'llm-probe', name: 'Probe LLM' }, [{ fingerprint: unit.fingerprint, state: 'not-ok', comment: 'Tag the year' }]);
    const lintUtils = app.getDependency('lint-utils');
    // like the LLM Reviewer, merge the finding in again whenever another source replaces the
    // diagnostics, while its text is still there
    let rendering = false;
    const render = () => {
      const doc = view.state.doc.toString();
      const at = doc.indexOf(unitText);
      const own = at === -1 ? [] : [{ from: at + unitText.indexOf(old), to: at + unitText.indexOf(old) + old.length, severity: 'info', message: `LLM: tag ${old}`, replacement: fixed }];
      rendering = true;
      try {
        lintUtils.applyMergedDiagnostics(view, 'annotation-review', own);
      } finally {
        rendering = false;
      }
    };
    app.getDependency('xmleditor').addUpdateListener((/** @type {any} */ update) => {
      if (lintUtils.replacesDiagnostics(update) && !rendering && view.state.doc.toString().includes(unitText)) setTimeout(render, 0);
    });
    render();
  }, { unitText, old, fixed });
}

test.describe('Unit review', () => {

  test('marks units, stores them stand-off and clears them in a new version', async ({ page }) => {
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);

    try {
      await navigateAndLogin(page, 'testreviewer', 'reviewerpass');
      await skipWithoutPlugins(page, 'tei-tools'); // folds the header and the standOff
      const loadResult = await selectFirstDocuments(page);
      expect(loadResult.success).toBe(true);
      await loadReviewDocument(page);

      // review mode: toolbar toggle shows the strip and the meter
      await page.locator('[name="unitReviewToggle"]').click();
      await waitForTestMessage(consoleLogs, 'UNIT_REVIEW_MODE');
      await expect(page.locator('.cm-unit-review-gutter')).toBeVisible();
      await expect(page.getByTestId('unit-review-meter')).toContainText('0 OK · 0 not OK · 3 not reviewed');

      // the tooltip of the meter is placed at the meter, not in the top left corner (#902)
      await page.getByTestId('unit-review-meter').hover();
      await expect.poll(() => page.evaluate(() => {
        const meter = /** @type {HTMLElement} */ (document.querySelector('[data-testid="unit-review-meter"]'));
        const tooltip = /** @type {any} */ (meter.querySelector('sl-tooltip'));
        const popup = tooltip?.shadowRoot?.querySelector('sl-popup')?.popup;
        if (!tooltip?.open || !popup) return null;
        const m = meter.getBoundingClientRect();
        const p = popup.getBoundingClientRect();
        return p.width > 0 && p.bottom <= m.top + 1 && m.top - p.bottom < 40 && p.left < m.right && p.right > m.left;
      })).toBe(true);
      await expect(page.getByTestId('unit-review-meter').locator('.ur-hint')).toHaveText(/Click to go to the next unit not reviewed yet/);
      await page.mouse.move(0, 0);

      // without units in the diagnostics drawer, clicking the meter goes to the next unit nobody
      // has reviewed yet (#902)
      await cursorTo(page, 'Beta');
      await page.getByTestId('unit-review-meter').click();
      await expect.poll(() => page.evaluate(() => {
        const view = (/** @type {any} */ (window)).app.getDependency('xmleditor').getView();
        return view.state.doc.lineAt(view.state.selection.main.head).text;
      })).toContain('Gamma');

      // Mod-Enter marks the unit OK and moves to the next one
      await cursorTo(page, 'Alpha');
      await page.keyboard.press('ControlOrMeta+Enter');
      await expect(page.getByTestId('unit-review-meter')).toContainText('1 OK · 0 not OK · 2 not reviewed');
      let text = await editorText(page);
      expect(text).toMatch(/<standOff>\s*<listAnnotation type="unit-review" subtype="fp-sha256-8-v1">/);
      expect(text).toContain('<note type="unit-xpath">');
      expect(text).toMatch(/<annotation xml:id="ur-testreviewer" motivation="assessing" target="#xpath\(\/\/text\)" resp="#testreviewer">/);
      expect(text).toMatch(/<respStmt>\s*<persName xml:id="testreviewer">/);
      // the marks are inserted above the units, so compare with the current line of the next unit
      const lines = await page.evaluate(() => {
        const view = (/** @type {any} */ (window)).app.getDependency('xmleditor').getView();
        return {
          cursor: view.state.doc.lineAt(view.state.selection.main.head).number,
          beta: view.state.doc.lineAt(view.state.doc.toString().indexOf('Beta')).number
        };
      });
      expect(lines.cursor).toBe(lines.beta);
      await expect(page.locator('.cm-ur-ok')).toHaveCount(1);

      // the first mark adds the reviewer's respStmt to the folded header: the header stays folded
      // and the toggle stays in sync (#660)
      const headerState = await page.evaluate(() => {
        const w = /** @type {any} */ (window);
        return {
          folded: w.app.getDependency('xmleditor').isFoldedByXpath('//tei:teiHeader'),
          toggleChecked: w.ui.xmlEditor.toolbar.headerGroup.headerFoldToggle.checked
        };
      });
      expect(headerState).toEqual({ folded: true, toggleChecked: false });

      // the new standOff is folded; a manual unfold lasts until the header is folded
      const content = page.locator('#codemirror-container .cm-content');
      await expect(content).not.toContainText('unit-xpath');
      await expect.poll(() => page.evaluate(() => {
        const xmleditor = (/** @type {any} */ (window)).app.getDependency('xmleditor');
        // unfoldByXpath works on the DOM tree, which is synced with a delay after edits
        if (!xmleditor.getXmlTree()?.querySelector('standOff > listAnnotation')) return false;
        try { xmleditor.unfoldByXpath('/tei:TEI/tei:standOff'); } catch { return false; }
        return !xmleditor.isFoldedByXpath('/tei:TEI/tei:standOff');
      })).toBe(true);
      await expect(content).toContainText('unit-xpath');
      const headerToggle = page.locator('[name="headerFoldToggle"]');
      await headerToggle.click();
      await headerToggle.click();
      await expect(content).not.toContainText('unit-xpath');

      // typing inside the standOff is rejected for non-admins
      const typed = await page.evaluate(() => {
        const view = (/** @type {any} */ (window)).app.getDependency('xmleditor').getView();
        const before = view.state.doc.toString();
        const pos = before.indexOf('<note type="summary">') + '<note type="summary">'.length;
        view.dispatch({ changes: { from: pos, insert: 'x' }, userEvent: 'input.type' });
        return view.state.doc.toString() === before;
      });
      expect(typed).toBe(true);

      // Mod-Shift-Enter marks it not OK and asks for a comment
      await cursorTo(page, 'Beta');
      await page.keyboard.press('ControlOrMeta+Shift+Enter');
      const prompt = page.getByTestId('unit-review-comment-prompt');
      await expect(prompt).toBeVisible();
      await prompt.locator('input').fill('wrong year');
      await prompt.locator('input').press('Enter');
      await expect(page.getByTestId('unit-review-meter')).toContainText('1 OK · 1 not OK · 1 not reviewed');
      // with the not-OK unit listed in the diagnostics drawer, clicking the meter shows the drawer
      await expect(page.getByTestId('unit-review-meter').locator('.ur-hint')).toHaveText(/in the diagnostics drawer/);
      // the strip shows a tab with a speech bubble on the not-OK unit, which opens its review (#1048)
      const tab = page.locator('.cm-ur-tab.cm-ur-not-ok.cm-ur-bubble-comment');
      await expect(tab).toHaveCount(1);
      await expect(tab).toHaveAttribute('title', /wrong year[\s\S]*Click to open the review/);
      await tab.locator('.cm-ur-bubble').click();
      const reviewPopover = page.getByTestId('unit-review-popover');
      await expect(reviewPopover.getByTestId('unit-review-comment')).toHaveValue('wrong year');
      await reviewPopover.getByTestId('unit-review-comment').press('Escape');
      await expect(reviewPopover).toHaveCount(0);
      text = await editorText(page);
      const betaFp = await page.evaluate(() => (/** @type {any} */ (window)).app.getDependency('unit-review').getUnits()[1].fingerprint);
      expect(text).toContain(`<note type="not-ok" n="${betaFp}">wrong year</note>`);
      expect(text).toContain('<note type="summary">units=3 ok=1 not-ok=1 disputed=0 open=1</note>');

      // the not-OK unit is listed as a diagnostic
      await expect.poll(async () => page.evaluate(() => {
        const app = /** @type {any} */ (window).app;
        const view = app.getDependency('xmleditor').getView();
        return app.getDependency('lint-utils').collectDiagnostics(view.state)
          .filter((/** @type {any} */ d) => d.source === 'unit-review').map((/** @type {any} */ d) => d.message);
      })).toEqual([expect.stringContaining('wrong year')]);

      // hovering the unit shows no lint tooltip: the context menu row has the review buttons
      const betaHover = await page.evaluate(() => {
        const view = (/** @type {any} */ (window)).app.getDependency('xmleditor').getView();
        const coords = view.coordsAtPos(view.state.doc.toString().indexOf('Beta') + 2);
        return { x: coords.left, y: (coords.top + coords.bottom) / 2 };
      });
      await page.mouse.move(betaHover.x, betaHover.y);
      await page.waitForTimeout(800);
      await expect(page.locator('.cm-tooltip-lint')).toHaveCount(0);

      // the drawer's actions open the review and mark the unit
      const drawerItem = page.locator('.diagnostics-drawer-item', { hasText: 'wrong year' });
      await drawerItem.locator('.diagnostics-drawer-action', { hasText: 'View' }).click();
      await expect(page.getByTestId('unit-review-popover')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('unit-review-popover')).toHaveCount(0);
      await drawerItem.locator('.diagnostics-drawer-action', { hasText: 'OK' }).first().click();
      await expect(page.getByTestId('unit-review-meter')).toContainText('2 OK · 0 not OK · 1 not reviewed');
      await cursorTo(page, 'Gamma');
      await page.keyboard.press('ControlOrMeta+z');
      await expect(page.getByTestId('unit-review-meter')).toContainText('1 OK · 1 not OK · 1 not reviewed');
      // the trash button deletes the reviewer's own review
      await page.locator('.diagnostics-drawer-item', { hasText: 'wrong year' }).locator('.diagnostics-drawer-icon-action[title="Delete my review"]').click();
      await expect(page.getByTestId('unit-review-meter')).toContainText('1 OK · 0 not OK · 2 not reviewed');
      await cursorTo(page, 'Gamma');
      await page.keyboard.press('ControlOrMeta+z');
      await expect(page.getByTestId('unit-review-meter')).toContainText('1 OK · 1 not OK · 1 not reviewed');

      // a click on the strip opens the popover; mark the third unit OK there
      await cursorTo(page, 'Gamma');
      const point = await page.evaluate(() => {
        const view = (/** @type {any} */ (window)).app.getDependency('xmleditor').getView();
        const coords = view.coordsAtPos(view.state.doc.toString().indexOf('Gamma'));
        const gutter = view.dom.querySelector('.cm-unit-review-gutter').getBoundingClientRect();
        return { x: gutter.left + gutter.width / 2, y: (coords.top + coords.bottom) / 2 };
      });
      await page.mouse.click(point.x, point.y);
      const popover = page.getByTestId('unit-review-popover');
      await expect(popover).toBeVisible();
      await popover.locator('button[data-state="ok"]').click();
      await popover.getByTestId('unit-review-save').click();
      await expect(popover).toHaveCount(0);
      await expect(page.getByTestId('unit-review-meter')).toContainText('2 OK · 1 not OK · 0 not reviewed');

      // undo removes the last mark
      await cursorTo(page, 'Gamma');
      await page.keyboard.press('ControlOrMeta+z');
      await expect(page.getByTestId('unit-review-meter')).toContainText('1 OK · 1 not OK · 1 not reviewed');

      // the context menu row marks the right-clicked unit, not the one at the cursor
      await cursorTo(page, 'Alpha');
      const gammaPoint = await page.evaluate(() => {
        const view = (/** @type {any} */ (window)).app.getDependency('xmleditor').getView();
        const coords = view.coordsAtPos(view.state.doc.toString().indexOf('Gamma') + 2);
        return { x: coords.left, y: (coords.top + coords.bottom) / 2 };
      });
      await page.mouse.click(gammaPoint.x, gammaPoint.y, { button: 'right' });
      const menuRow = page.getByTestId('unit-review-menu-row');
      await expect(menuRow).toBeVisible();
      await expect(menuRow.getByTestId('unit-review-menu-patch-check')).toBeHidden();
      await menuRow.getByTestId('unit-review-menu-check-lg').click();
      await expect(menuRow).toBeHidden();
      await expect(page.getByTestId('unit-review-meter')).toContainText('2 OK · 1 not OK · 0 not reviewed');
      await cursorTo(page, 'Gamma');
      await page.keyboard.press('ControlOrMeta+z');
      await expect(page.getByTestId('unit-review-meter')).toContainText('1 OK · 1 not OK · 1 not reviewed');

      // editing a reviewed unit keeps its marks as was- marks: the unit is stale
      await page.evaluate(() => {
        const view = (/** @type {any} */ (window)).app.getDependency('xmleditor').getView();
        const pos = view.state.doc.toString().indexOf('Alpha 2001') + 'Alpha '.length;
        view.dispatch({ changes: { from: pos, to: pos + 4, insert: '2011' } });
      });
      await expect.poll(async () => editorText(page)).toMatch(/<note type="was-ok">[0-9a-f]{8}<\/note>/);
      expect((await summary(page)).ok).toBe(0);
      await expect(page.locator('.cm-ur-stale')).toHaveCount(1);

      // setting "approved" with open reviews asks for confirmation; cancelling saves nothing
      const dialog = page.locator('sl-dialog[name="saveDocumentDialog"]');
      await page.locator('sl-button[name="saveRevision"]').click();
      await expect(dialog).toHaveAttribute('open', '');
      await dialog.locator('sl-select[name="status"]').evaluate((/** @type {any} */ el) => { el.value = 'approved'; });
      await dialog.locator('sl-button[name="submit"]').click();
      await waitForTestMessage(consoleLogs, 'UNIT_REVIEW_APPROVAL_WARNING');
      const confirmDialog = page.locator('sl-dialog[name="dialog"]');
      await expect(confirmDialog).toContainText('1 not OK, 2 not reviewed');
      await confirmDialog.locator('sl-button[name="cancelBtn"]').click();
      await expect(confirmDialog).not.toHaveAttribute('open', '');
      expect(await editorText(page)).not.toContain('status="approved"');

      // "Clear reviews" in the Save Revision dialog removes the marks from the new version
      await page.locator('sl-button[name="saveRevision"]').click();
      await expect(dialog).toHaveAttribute('open', '');
      const clearSection = dialog.locator('[name="clearReviewsSection"]');
      await expect(clearSection).toBeHidden();
      await dialog.locator('sl-checkbox[name="saveToNewCopy"]').click();
      await expect(clearSection).toBeVisible();
      await clearSection.locator('sl-checkbox[name="clearReviews"]').click();
      await dialog.locator('sl-input[name="changeDesc"] input').fill('Copy without reviews');
      await dialog.locator('sl-button[name="submit"]').click();
      await waitForTestMessage(consoleLogs, 'UNIT_REVIEWS_CLEARED');
      await waitForTestMessage(consoleLogs, 'NEW_VERSION_LOADED');
      await expect.poll(async () => editorText(page)).not.toContain('unit-review');
      expect(await editorText(page)).not.toContain('<standOff');
      await expect(page.getByTestId('unit-review-meter')).toContainText('0 OK · 0 not OK · 3 not reviewed');
      // the new version opens with the header folded, as the toggle shows
      const headerFoldState = () => page.evaluate(() => {
        const w = /** @type {any} */ (window);
        return {
          folded: w.app.getDependency('xmleditor').isFoldedByXpath('//tei:teiHeader'),
          toggleChecked: w.ui.xmlEditor.toolbar.headerGroup.headerFoldToggle.checked
        };
      });
      await expect.poll(headerFoldState).toEqual({ folded: true, toggleChecked: false });
      // a change that drops the header's fold without an unfold effect folds it again
      await page.evaluate(() => {
        const view = (/** @type {any} */ (window)).app.getDependency('xmleditor').getView();
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: view.state.doc.toString() } });
      });
      await waitForTestMessage(consoleLogs, 'TEI_HEADER_REFOLDED');
      await expect.poll(headerFoldState).toEqual({ folded: true, toggleChecked: false });
    } finally {
      await page.evaluate(() => (/** @type {any} */ (window)).app.getDependency('unit-review')?.setEnabled(false)).catch(() => {});
      await releaseAllLocks(page);
      await performLogout(page);
      stopErrorMonitoring();
    }
  });

  test('opens documents with units marked not OK in review mode, showing annotators only the reviews', async ({ page }) => {
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);

    try {
      await navigateAndLogin(page, 'testannotator', 'annotatorpass');
      const loadResult = await selectFirstDocuments(page);
      expect(loadResult.success).toBe(true);
      const stableId = await loadReviewDocument(page, STAND_OFF);
      // a not-OK mark of the LLM Reviewer (an annotator's save keeps only their own and LLM marks)
      await page.evaluate(async () => {
        const app = (/** @type {any} */ (window)).app;
        const review = app.getDependency('unit-review');
        const unit = review.getUnits().find((/** @type {any} */ u) => u.name === 'bibl');
        await review.setMarks({ id: 'llm-probe', name: 'Probe LLM' }, [{ fingerprint: unit.fingerprint, state: 'not-ok', comment: 'Wrong year' }]);
        await review.setEnabled(false);
        await app.getDependency('xmleditor').saveIfDirty();
      });
      expect(await page.evaluate(() => (/** @type {any} */ (window)).app.getDependency('unit-review').isEnabled())).toBe(false);

      await page.evaluate(async (xml) => (/** @type {any} */ (window)).app.getDependency('services').load({ xml }), stableId);
      await waitForTestMessage(consoleLogs, 'UNIT_REVIEW_MODE_AUTO', 15000);
      expect(await page.evaluate(() => (/** @type {any} */ (window)).app.getDependency('unit-review').isEnabled())).toBe(true);

      const line = await cursorTo(page, 'Alpha');
      await page.evaluate((line) => (/** @type {any} */ (window)).app.getDependency('unit-review').openReview(line), line);
      const popover = page.getByTestId('unit-review-popover');
      await expect(popover).toBeVisible();
      await expect(popover).toContainText('Wrong year');
      await expect(popover).not.toContainText('Your review');
      await expect(popover.getByTestId('unit-review-comment')).toHaveCount(0);
      await expect(popover.getByTestId('unit-review-save')).toHaveCount(0);
      await page.keyboard.press('Escape');
      // the diagnostic offers annotators only to open the review
      const entry = reviewEntries(page, 'not-ok');
      await expect(entry.getByRole('button', { name: 'View', exact: true })).toHaveCount(1);
      await expect(entry.locator('.diagnostics-drawer-icon-action[title="Delete my review"]')).toHaveCount(0);
      await expect(entry.getByText('✓ OK')).toHaveCount(0);
      await expect(entry.getByText('✕ Not OK')).toHaveCount(0);
      // its stripe has the not-OK color of the review gutter
      await expect(page.locator('.diagnostics-drawer-item.cm-unit-review-not-ok')).toHaveCount(1);
      // the lint gutter element of its line gets the class coloring a lint marker there red
      await expect(page.locator('.cm-gutter-lint .cm-gutterElement.cm-lint-line-cm-unit-review-not-ok')).toHaveCount(1);
    } finally {
      await page.evaluate(() => (/** @type {any} */ (window)).app.getDependency('unit-review')?.setEnabled(false)).catch(() => {});
      await releaseAllLocks(page);
      await performLogout(page);
      stopErrorMonitoring();
    }
  });

  test('a reviewer\'s read-only view follows the annotator\'s changes, and the annotator\'s copy the reviewer\'s', async ({ page, browser }) => {
    test.setTimeout(90000);
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);
    const reviewerContext = await browser.newContext();
    const reviewerPage = await reviewerContext.newPage();
    const reviewerLogs = setupTestConsoleCapture(reviewerPage);
    /** @type {string[]} */
    const reviewerDialogs = [];
    reviewerPage.on('dialog', dialog => { reviewerDialogs.push(dialog.message()); dialog.dismiss(); });

    try {
      await navigateAndLogin(page, 'testannotator', 'annotatorpass');
      await skipWithoutPlugins(page, 'messages'); // shows the unread badge
      const loadResult = await selectFirstDocuments(page);
      expect(loadResult.success).toBe(true);
      const stableId = await loadReviewDocument(page, STAND_OFF);
      await page.evaluate(async () => {
        const app = (/** @type {any} */ (window)).app;
        const review = app.getDependency('unit-review');
        const unit = review.getUnits().find((/** @type {any} */ u) => u.name === 'bibl');
        await review.setMarks({ id: 'llm-probe', name: 'Probe LLM' }, [{ fingerprint: unit.fingerprint, state: 'not-ok', comment: 'Wrong year' }]);
        await app.getDependency('xmleditor').saveIfDirty();
      });

      // the annotator holds the lock, so the document is read-only for the reviewer
      await navigateAndLogin(reviewerPage, 'testreviewer', 'reviewerpass');
      await reviewerPage.evaluate(async (xml) => (/** @type {any} */ (window)).app.getDependency('services').load({ xml }), stableId);
      await reviewerPage.waitForFunction((xml) => {
        const app = /** @type {any} */ (window).app;
        return app.getCurrentState().xml === xml && app.getCurrentState().editorReadOnly === true
          && app.getDependency('xmleditor').getView().state.doc.toString().includes('Alpha 2001');
      }, stableId, { timeout: 20000 });

      const reviewerLoads = () => reviewerLogs.filter(l => l.message === 'XML_EDITOR_DOCUMENT_LOADED').length;
      const reviewerLoadsBefore = reviewerLoads();
      await page.evaluate(async () => {
        const xmlEditor = (/** @type {any} */ (window)).app.getDependency('xmleditor');
        const view = xmlEditor.getView();
        const pos = view.state.doc.toString().indexOf('Alpha 2001');
        view.dispatch({ changes: { from: pos, to: pos + 'Alpha 2001'.length, insert: 'Alpha 2011' } });
        await xmlEditor.saveIfDirty();
      });

      const followed = await waitForTestMessage(reviewerLogs, 'XML_EDITOR_FOLLOWED_SAVE', 20000);
      expect(await editorText(reviewerPage)).toContain('Alpha 2011');
      // only the changed range was applied, the document was not reloaded
      expect(followed.value?.incremental).toBe(true);
      expect(reviewerLoads()).toBe(reviewerLoadsBefore);
      expect(await reviewerPage.evaluate(() => (/** @type {any} */ (window)).app.getDependency('xmleditor').isDirty())).toBe(false);
      // no offer to restore a local draft: the reviewer had no unsaved work
      expect(reviewerDialogs).toEqual([]);
      expect(await reviewerPage.evaluate(() => (/** @type {any} */ (window)).app.getCurrentState().editorReadOnly)).toBe(true);
      // the corrected unit asks the reviewer to check it again
      await expect(reviewEntries(reviewerPage, 'changed', 'Wrong year')).toBeVisible({ timeout: 10000 });
      await expect(reviewEntries(reviewerPage, 'changed', 'Wrong year')).toContainText('please check again');
      await expect(reviewEntries(reviewerPage, 'changed', 'Wrong year').locator('.review-message-reviewer')).toHaveText('llm-probe');
      expect(await reviewerPage.evaluate(() => (/** @type {any} */ (window)).app.getDependency('unit-review').isEnabled())).toBe(true);

      // the reviewer marks the corrected unit not OK again: the annotator gets a new message
      const unreadBefore = await page.evaluate(async () => (await (/** @type {any} */ (window)).client.apiClient.messagesCount()).unread);
      await reviewerPage.evaluate(async () => {
        const app = (/** @type {any} */ (window)).app;
        const review = app.getDependency('unit-review');
        const unit = review.getUnits().find((/** @type {any} */ u) => u.name === 'bibl');
        await review.markUnits([unit.fingerprint], 'not-ok', { comment: 'Still wrong' });
        await app.getDependency('xmleditor').saveIfDirty();
      });
      // the badge on the user menu updates live
      await expect(page.getByTestId('toolbar-menu-badge')).toHaveText(String(unreadBefore + 1), { timeout: 10000 });

      // the reviewer's marks reach the annotator's open (editable) copy without a reload
      const summaryNow = async () => summary(page);
      await expect.poll(async () => (await summaryNow()).notOk, { timeout: 10000 }).toBe(1);
      const loadsBefore = consoleLogs.filter(l => l.message === 'XML_EDITOR_DOCUMENT_LOADED').length;
      await reviewerPage.evaluate(async () => {
        const app = (/** @type {any} */ (window)).app;
        const review = app.getDependency('unit-review');
        const unit = review.getUnits().find((/** @type {any} */ u) => u.name === 'bibl');
        await review.markUnits([unit.fingerprint], 'ok');
        await app.getDependency('xmleditor').saveIfDirty();
      });
      await expect.poll(async () => (await summaryNow()).ok, { timeout: 10000 }).toBe(1);
      expect((await summaryNow()).notOk).toBe(0);
      expect(consoleLogs.filter(l => l.message === 'XML_EDITOR_DOCUMENT_LOADED').length).toBe(loadsBefore);

      // so does a new comment thread of the reviewer
      await reviewerPage.evaluate(() => {
        const app = (/** @type {any} */ (window)).app;
        const view = app.getDependency('xmleditor').getView();
        app.getDependency('unit-comments').addComment(view.state.doc.toString().indexOf('Beta 2002'));
      });
      const prompt = reviewerPage.getByTestId('unit-comment-prompt');
      await expect(prompt).toBeVisible();
      await prompt.locator('input').fill('Check the year');
      await prompt.locator('input').press('Enter');
      await reviewerPage.evaluate(async () => (/** @type {any} */ (window)).app.getDependency('xmleditor').saveIfDirty());
      const threadsNow = async () => page.evaluate(() => (/** @type {any} */ (window)).app.getDependency('unit-comments').getThreads());
      await expect.poll(async () => (await threadsNow()).map((/** @type {any} */ t) => t.text), { timeout: 10000 }).toEqual(['Check the year']);
      expect(consoleLogs.filter(l => l.message === 'XML_EDITOR_DOCUMENT_LOADED').length).toBe(loadsBefore);
    } finally {
      await releaseAllLocks(reviewerPage).catch(() => {});
      await performLogout(reviewerPage).catch(() => {});
      await reviewerContext.close();
      await releaseAllLocks(page);
      await performLogout(page);
      stopErrorMonitoring();
    }
  });

  test('keeps a mark with its unit when an identical unit before it is edited', async ({ page }) => {
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);

    try {
      await navigateAndLogin(page, 'testannotator', 'annotatorpass');
      const loadResult = await selectFirstDocuments(page);
      expect(loadResult.success).toBe(true);
      await loadReviewDocument(page, STAND_OFF, TEXT.replace('<bibl>Beta 2002</bibl>', '<bibl>Ibid.</bibl>').replace('<bibl>Gamma 2003</bibl>', '<bibl>Ibid.</bibl>'));
      // a not-OK mark on the first <bibl>Ibid.</bibl>
      await page.evaluate(async () => {
        const review = (/** @type {any} */ (window)).app.getDependency('unit-review');
        const units = review.getUnits();
        await review.setMarks({ id: 'llm-probe', name: 'Probe LLM' }, [{ fingerprint: units[1].fingerprint, state: 'not-ok', comment: 'Tag it' }]);
      });
      const firstIbid = await cursorTo(page, 'Ibid.');
      expect((await summary(page)).notOk).toBe(1);

      // the annotator tags it: the mark must not move to the second <bibl>Ibid.</bibl>
      await page.evaluate(() => {
        const view = (/** @type {any} */ (window)).app.getDependency('xmleditor').getView();
        const pos = view.state.doc.toString().indexOf('Ibid.');
        view.dispatch({ changes: [{ from: pos, insert: '<ref type="precedingWork">' }, { from: pos + 'Ibid.'.length, insert: '</ref>' }] });
      });
      await expect.poll(async () => (await summary(page)).notOk, { timeout: 5000 }).toBe(0);
      const entry = reviewEntries(page, 'changed');
      await expect(entry).toContainText(`Line ${firstIbid}`);
      // its stripe is dotted grey, like the stale unit in the review gutter
      await expect(page.locator('.diagnostics-drawer-item.cm-unit-review-changed')).toHaveCount(1);
      await expect(reviewEntries(page, 'not-ok')).toHaveCount(0);
    } finally {
      await releaseAllLocks(page);
      await performLogout(page);
      stopErrorMonitoring();
    }
  });

  test('restores the marks of two units when an edit across both is undone', async ({ page }) => {
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);

    try {
      await navigateAndLogin(page, 'testannotator', 'annotatorpass');
      const loadResult = await selectFirstDocuments(page);
      expect(loadResult.success).toBe(true);
      await loadReviewDocument(page, STAND_OFF);
      // not-OK marks with comments on all units, as recorded by the annotation transfer
      await page.evaluate(async () => {
        const review = (/** @type {any} */ (window)).app.getDependency('unit-review');
        const marks = review.getUnits().map((/** @type {any} */ u, /** @type {number} */ i) => ({ fingerprint: u.fingerprint, state: 'not-ok', comment: `Doubt ${i + 1}` }));
        await review.setMarks({ id: 'llm-probe', name: 'Probe LLM' }, marks);
      });
      expect((await summary(page)).notOk).toBe(3);

      // replacing a selection from Alpha into Beta merges the two units into one
      await page.evaluate(() => {
        const view = (/** @type {any} */ (window)).app.getDependency('xmleditor').getView();
        const doc = view.state.doc.toString();
        const from = doc.indexOf('ha 2001');
        view.dispatch({ changes: { from, to: doc.indexOf('ta 2002'), insert: 'x' }, selection: { anchor: from + 1 } });
      });
      await expect.poll(async () => editorText(page)).toMatch(/<note type="was-not-ok" n="[0-9a-f]{8}">/);
      expect((await summary(page)).units).toBe(2);

      await cursorTo(page, 'Alpx');
      await page.keyboard.press('ControlOrMeta+z');
      await expect.poll(async () => (await summary(page)).notOk, { timeout: 5000 }).toBe(3);
      const text = await editorText(page);
      for (const comment of ['Doubt 1', 'Doubt 2', 'Doubt 3']) expect(text).toContain(`>${comment}</note>`);
      expect(text).not.toContain('type="was-not-ok"');
    } finally {
      await releaseAllLocks(page);
      await performLogout(page);
      stopErrorMonitoring();
    }
  });

  test('marks a unit OK when a reviewer applies an LLM fix to it', async ({ page }) => {
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);

    try {
      await navigateAndLogin(page, 'testreviewer', 'reviewerpass');
      const loadResult = await selectFirstDocuments(page);
      expect(loadResult.success).toBe(true);
      await loadReviewDocument(page, STAND_OFF);

      // fix applied from the diagnostics drawer
      await addLlmFinding(page, 'Beta 2002', '2002', '<date>2002</date>');
      expect((await summary(page)).notOk).toBe(1);
      await expect(page.locator('.diagnostics-drawer-item', { hasText: 'LLM: tag 2002' }).locator('sl-checkbox')).toHaveJSProperty('checked', true);
      await applyCheckedUntil(page, '<bibl>Beta <date>2002</date></bibl>');
      await expect.poll(async () => (await summary(page)).ok, { timeout: 5000 }).toBe(1);
      expect((await summary(page)).notOk).toBe(0);

      // fix accepted in the merge view of "Propose fix": marked OK once the merge view is closed
      await addLlmFinding(page, 'Gamma 2003', '2003', '<date>2003</date>');
      await page.evaluate(async () => {
        const xmleditor = (/** @type {any} */ (window)).app.getDependency('xmleditor');
        const doc = xmleditor.getView().state.doc.toString();
        await xmleditor.showMergeView(doc.replace('Gamma 2003', 'Gamma <date>2003</date>'));
        xmleditor.acceptAllDiffs();
      });
      expect(await editorText(page)).toContain('<bibl>Gamma <date>2003</date>');
      await expect.poll(async () => (await summary(page)).ok, { timeout: 5000 }).toBe(2);

      // fix applied with the drawer's "Apply fix" button, without checking it first
      await addLlmFinding(page, 'Alpha 2001', '2001', '<date>2001</date>');
      const alpha = page.locator('.diagnostics-drawer-item', { hasText: 'LLM: tag 2001' });
      await alpha.locator('sl-checkbox').click();
      await expect(alpha.locator('sl-checkbox')).toHaveJSProperty('checked', false);
      await alpha.locator('.diagnostics-drawer-apply-fix').click();
      await expect.poll(async () => editorText(page)).toContain('<bibl>Alpha <date>2001</date></bibl>');
      await expect.poll(async () => (await summary(page)).ok, { timeout: 5000 }).toBe(3);
      await expect(reviewEntries(page, 'changed')).toHaveCount(0);
      // the reviewer agreed with the LLM Reviewer: its marks are removed, so nothing is disputed
      expect((await summary(page)).disputed).toBe(0);
      expect(await editorText(page)).not.toContain('ur-llm-probe');
    } finally {
      await releaseAllLocks(page);
      await performLogout(page);
      stopErrorMonitoring();
    }
  });

  test('asks for a new review when an annotator applies an LLM fix', async ({ page }) => {
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);

    try {
      await navigateAndLogin(page, 'testannotator', 'annotatorpass');
      const loadResult = await selectFirstDocuments(page);
      expect(loadResult.success).toBe(true);
      await loadReviewDocument(page, STAND_OFF);
      await addLlmFinding(page, 'Beta 2002', '2002', '<date>2002</date>');
      expect((await summary(page)).notOk).toBe(1);
      await expect(page.locator('.diagnostics-drawer-item', { hasText: 'LLM: tag 2002' }).locator('sl-checkbox')).toHaveJSProperty('checked', true);
      await applyCheckedUntil(page, '<bibl>Beta <date>2002</date></bibl>');
      await expect.poll(async () => (await summary(page)).notOk, { timeout: 5000 }).toBe(0);
      await expect(reviewEntries(page, 'changed', 'Tag the year')).toHaveCount(1);
      expect((await summary(page)).ok).toBe(0);
    } finally {
      await releaseAllLocks(page);
      await performLogout(page);
      stopErrorMonitoring();
    }
  });

  for (const { role, user, password, hidden } of [
    { role: 'reviewer', user: 'testreviewer', password: 'reviewerpass', hidden: true },
    { role: 'annotator', user: 'testannotator', password: 'annotatorpass', hidden: false }
  ]) {
    test(`${hidden ? 'removes' : 'keeps'} review diagnostics dismissed by ${role === 'reviewer' ? 'a' : 'an'} ${role}`, async ({ page }) => {
      const consoleLogs = setupTestConsoleCapture(page);
      const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);

      try {
        await navigateAndLogin(page, user, password);
        const loadResult = await selectFirstDocuments(page);
        expect(loadResult.success).toBe(true);
        await loadReviewDocument(page, STAND_OFF);
        await page.evaluate(async () => {
          const review = (/** @type {any} */ (window)).app.getDependency('unit-review');
          const [, beta, gamma] = review.getUnits();
          await review.setMarks({ id: 'llm-probe', name: 'Probe LLM' }, [{ fingerprint: beta.fingerprint, state: 'not-ok', comment: 'Wrong year' }]);
          await review.setMarks({ id: 'llm-probe', name: 'Probe LLM' }, [{ fingerprint: gamma.fingerprint, state: 'not-ok', comment: 'Wrong name' }]);
        });
        const list = page.locator('.diagnostics-drawer-list');
        await expect(reviewEntries(page, 'not-ok', 'Wrong year')).toHaveCount(1);

        await page.locator('sl-checkbox[name="selectAll"]').click();
        await page.locator('sl-button[name="dismissBtn"]').click();
        // another change of the review data recomputes the diagnostics
        await page.evaluate(async () => {
          const review = (/** @type {any} */ (window)).app.getDependency('unit-review');
          await review.setMarks({ id: 'llm-probe', name: 'Probe LLM' }, [{ fingerprint: review.getUnits()[0].fingerprint, state: 'ok' }]);
        });
        if (hidden) {
          await page.waitForTimeout(500);
          await expect(reviewEntries(page, 'not-ok')).toHaveCount(0);
          // a changed message shows the entry again
          await page.evaluate(async () => {
            const review = (/** @type {any} */ (window)).app.getDependency('unit-review');
            await review.setMarks({ id: 'llm-probe', name: 'Probe LLM' }, [{ fingerprint: review.getUnits()[1].fingerprint, state: 'not-ok', comment: 'Year missing' }]);
          });
          await expect(reviewEntries(page, 'not-ok', 'Year missing')).toHaveCount(1);
          await expect(list).not.toContainText('Wrong name');
        } else {
          await expect(page.locator('.diagnostics-drawer-footer sl-button[name="deleteBtn"]')).toBeHidden();
          await expect(reviewEntries(page, 'not-ok', 'Wrong year')).toHaveCount(1);
          await expect(reviewEntries(page, 'not-ok', 'Wrong name')).toHaveCount(1);
        }
      } finally {
        await releaseAllLocks(page);
        await performLogout(page);
        stopErrorMonitoring();
      }
    });
  }

  test('removes comment diagnostics dismissed by a reviewer until the thread changes', async ({ page }) => {
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);

    try {
      await navigateAndLogin(page, 'testreviewer', 'reviewerpass');
      const loadResult = await selectFirstDocuments(page);
      expect(loadResult.success).toBe(true);
      await loadReviewDocument(page, STAND_OFF);
      await page.evaluate(() => {
        const app = (/** @type {any} */ (window)).app;
        const view = app.getDependency('xmleditor').getView();
        app.getDependency('unit-comments').addComment(view.state.doc.toString().indexOf('Beta'));
      });
      const prompt = page.getByTestId('unit-comment-prompt');
      await prompt.locator('input').fill('check the year');
      await prompt.locator('input').press('Enter');
      await waitForTestMessage(consoleLogs, 'UNIT_COMMENT_ADDED');
      const list = page.locator('.diagnostics-drawer-list');
      await expect(list).toContainText('check the year');

      await page.locator('sl-checkbox[name="selectAll"]').click();
      await page.locator('sl-button[name="dismissBtn"]').click();
      // an edit recomputes the diagnostics
      await page.evaluate(() => {
        const view = (/** @type {any} */ (window)).app.getDependency('xmleditor').getView();
        const pos = view.state.doc.toString().indexOf('Gamma');
        view.dispatch({ changes: { from: pos, insert: 'X' } });
      });
      await page.waitForTimeout(800);
      await expect(list).not.toContainText('check the year');
      expect(await page.evaluate(() => (/** @type {any} */ (window)).app.getDependency('unit-comments').getThreads()[0]?.status)).toBe('open');

      // a reply changes the entry: it is listed again
      await page.locator('.cm-uc-open').click();
      const popover = page.getByTestId('unit-comment-popover');
      await popover.getByTestId('unit-comment-reply').fill('looked at it');
      await popover.getByTestId('unit-comment-reply-save').click();
      await expect(list).toContainText('check the year (+1 reply)');
    } finally {
      await releaseAllLocks(page);
      await performLogout(page);
      stopErrorMonitoring();
    }
  });

  test('deletes the review marks and comments of the entries a reviewer deletes in the drawer', async ({ page }) => {
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);

    try {
      await navigateAndLogin(page, 'testreviewer', 'reviewerpass');
      const loadResult = await selectFirstDocuments(page);
      expect(loadResult.success).toBe(true);
      await loadReviewDocument(page, STAND_OFF);
      await page.evaluate(async () => {
        const app = (/** @type {any} */ (window)).app;
        const review = app.getDependency('unit-review');
        const [alpha, beta, gamma] = review.getUnits();
        await review.setMarks({ id: 'llm-probe', name: 'Probe LLM' }, [{ fingerprint: beta.fingerprint, state: 'not-ok', comment: 'Wrong year' }]);
        // disputed: the reviewer's OK against the LLM's not OK
        await review.setMarks({ id: 'llm-probe', name: 'Probe LLM' }, [{ fingerprint: gamma.fingerprint, state: 'not-ok', comment: 'Wrong name' }]);
        await review.markUnits([gamma.fingerprint, alpha.fingerprint], 'ok');
      });
      await page.evaluate(() => {
        const app = (/** @type {any} */ (window)).app;
        app.getDependency('unit-comments').addComment(app.getDependency('xmleditor').getView().state.doc.toString().indexOf('Alpha'));
      });
      const prompt = page.getByTestId('unit-comment-prompt');
      await prompt.locator('input').fill('check the year');
      await prompt.locator('input').press('Enter');
      await waitForTestMessage(consoleLogs, 'UNIT_COMMENT_ADDED');
      const list = page.locator('.diagnostics-drawer-list');
      await expect(reviewEntries(page, 'not-ok', 'Wrong year')).toHaveCount(1);
      await expect(reviewEntries(page, 'disputed')).toHaveCount(1);
      await expect(list).toContainText('check the year');

      // the entries must have settled: a re-render after the click would uncheck them
      await page.waitForTimeout(500);
      await page.locator('sl-checkbox[name="selectAll"]').click();
      await expect(page.locator('sl-checkbox[name="selectAll"]')).toHaveJSProperty('checked', true);
      const deleteBtn = page.locator('.diagnostics-drawer-footer sl-button[name="deleteBtn"]');
      await expect(deleteBtn).toBeVisible();
      await expect(deleteBtn).toHaveJSProperty('disabled', false);
      await deleteBtn.click();
      await expect.poll(async () => summary(page)).toMatchObject({ ok: 2, notOk: 0, disputed: 0, open: 1 });
      await expect.poll(async () => page.evaluate(() => (/** @type {any} */ (window)).app.getDependency('unit-comments').getThreads().length)).toBe(0);
      const text = await editorText(page);
      expect(text).not.toContain('Wrong year');
      expect(text).not.toContain('check the year');
      await expect(reviewEntries(page, 'not-ok')).toHaveCount(0);
      await expect(list).not.toContainText('check the year');
    } finally {
      await releaseAllLocks(page);
      await performLogout(page);
      stopErrorMonitoring();
    }
  });

  test('marks only the unit at the cursor when units share a line', async ({ page }) => {
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);

    try {
      await navigateAndLogin(page, 'testreviewer', 'reviewerpass');
      const loadResult = await selectFirstDocuments(page);
      expect(loadResult.success).toBe(true);
      await loadReviewDocument(page, '', `<text>
    <listBibl>
      <bibl>Alpha 2001</bibl> <bibl>Beta 2002</bibl>
      <bibl>Gamma 2003</bibl>
      <bibl>Delta 2004</bibl>
    </listBibl>
  </text>`);
      await page.locator('[name="unitReviewToggle"]').click();
      await waitForTestMessage(consoleLogs, 'UNIT_REVIEW_MODE');
      await expect(page.getByTestId('unit-review-meter')).toContainText('0 OK · 0 not OK · 4 not reviewed');

      // the cursor is in the first unit of the line: only it is marked, the cursor moves to the
      // second unit on the same line
      await cursorTo(page, 'Alpha');
      await page.keyboard.press('ControlOrMeta+Enter');
      await expect(page.getByTestId('unit-review-meter')).toContainText('1 OK · 0 not OK · 3 not reviewed');
      const cursor = await page.evaluate(() => {
        const view = (/** @type {any} */ (window)).app.getDependency('xmleditor').getView();
        return { head: view.state.selection.main.head, beta: view.state.doc.toString().indexOf('<bibl>Beta') };
      });
      expect(cursor.head).toBe(cursor.beta);

      // a selection marks all units it touches
      await page.evaluate(() => {
        const view = (/** @type {any} */ (window)).app.getDependency('xmleditor').getView();
        const text = view.state.doc.toString();
        view.dispatch({ selection: { anchor: text.indexOf('Gamma'), head: text.indexOf('Delta') } });
        view.focus();
      });
      await page.keyboard.press('ControlOrMeta+Enter');
      // Alpha, Gamma and Delta: Beta is still open
      await expect(page.getByTestId('unit-review-meter')).toContainText('3 OK · 0 not OK · 1 not reviewed');
    } finally {
      await page.evaluate(() => (/** @type {any} */ (window)).app.getDependency('unit-review')?.setEnabled(false)).catch(() => {});
      await releaseAllLocks(page);
      await performLogout(page);
      stopErrorMonitoring();
    }
  });

  test('marks units with the keyboard in visual mode', async ({ page }) => {
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);

    // visual mode needs annotation tags for the variant: no extractor of the test setup has any
    await page.route('**/api/v1/extract/list', async route => {
      const response = await route.fetch();
      const extractors = await response.json();
      if (!Array.isArray(extractors)) return route.fulfill({ response });
      const tags = [{ tag: 'bibl', label: 'Bibl', color: '#cc6600' }];
      // the variant of the test documents
      const variant = 'grobid.training.segmentation';
      extractors[0].variants = [...(extractors[0].variants ?? []), variant];
      extractors[0].annotationTags = { ...extractors[0].annotationTags, [variant]: tags };
      await route.fulfill({ response, json: extractors });
    });

    try {
      await navigateAndLogin(page, 'testreviewer', 'reviewerpass');
      await skipWithoutPlugins(page, 'xml-annotation'); // switches to annotation mode
      const loadResult = await selectFirstDocuments(page);
      expect(loadResult.success).toBe(true);
      await loadReviewDocument(page);
      await page.locator('[name="unitReviewToggle"]').click();
      await waitForTestMessage(consoleLogs, 'UNIT_REVIEW_MODE');
      await expect(page.locator('[name="annotationModeSwitch"]')).toBeVisible();
      await page.evaluate(() => (/** @type {any} */ (window)).app.getDependency('xml-annotation').dispatchStateChange({ view: 'annotation' }));
      await page.waitForFunction(() => (/** @type {any} */ (window)).app.getDependency('xmleditor').isReadOnly());
      // the header stays folded in annotation mode: its toggle is hidden, not just disabled (#660)
      await expect(page.locator('[name="headerFoldToggle"]')).toBeHidden();

      // a click puts the cursor into the unit and the keyboard focus into the editor
      const alpha = await page.evaluate(() => {
        const view = (/** @type {any} */ (window)).app.getDependency('xmleditor').getView();
        const coords = view.coordsAtPos(view.state.doc.toString().indexOf('Alpha') + 2);
        return { x: coords.left, y: (coords.top + coords.bottom) / 2 };
      });
      await page.mouse.click(alpha.x, alpha.y);
      await page.keyboard.press('ControlOrMeta+Enter');
      await expect(page.getByTestId('unit-review-meter')).toContainText('1 OK · 0 not OK · 2 not reviewed');
      const lines = await page.evaluate(() => {
        const view = (/** @type {any} */ (window)).app.getDependency('xmleditor').getView();
        return {
          cursor: view.state.doc.lineAt(view.state.selection.main.head).number,
          beta: view.state.doc.lineAt(view.state.doc.toString().indexOf('Beta')).number
        };
      });
      expect(lines.cursor).toBe(lines.beta);

      // the text cannot be edited with the keyboard (whitespace editing: xml-annotation-undo.spec.js)
      const before = await editorText(page);
      for (const key of ['Delete', 'x']) await page.keyboard.press(key);
      expect(await editorText(page)).toBe(before);
    } finally {
      await page.evaluate(() => (/** @type {any} */ (window)).app.getDependency('xml-annotation')?.dispatchStateChange({ view: null })).catch(() => {});
      await page.evaluate(() => (/** @type {any} */ (window)).app.getDependency('unit-review')?.setEnabled(false)).catch(() => {});
      await releaseAllLocks(page);
      await performLogout(page);
      stopErrorMonitoring();
    }
  });

  test('is read-only for annotators', async ({ page }) => {
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);

    try {
      await navigateAndLogin(page, 'testannotator', 'annotatorpass');
      await skipWithoutPlugins(page, 'tei-tools'); // folds the header and the standOff
      const loadResult = await selectFirstDocuments(page);
      expect(loadResult.success).toBe(true);
      await loadReviewDocument(page, STAND_OFF);
      // standOff is folded on load
      await expect(page.locator('#codemirror-container .cm-content')).toContainText('Alpha 2001');
      await expect(page.locator('#codemirror-container .cm-content')).not.toContainText('unit-xpath');
      await page.locator('[name="unitReviewToggle"]').click();
      await expect(page.getByTestId('unit-review-meter')).toContainText('3 not reviewed');
      await cursorTo(page, 'Alpha');
      await page.keyboard.press('ControlOrMeta+Enter');
      await expect(page.locator('sl-alert', { hasText: 'Only reviewers can mark units.' })).toHaveCount(1);
      expect(await editorText(page)).not.toContain('<annotation');
      // the context menu row offers only navigation
      const betaPoint = await page.evaluate(() => {
        const view = (/** @type {any} */ (window)).app.getDependency('xmleditor').getView();
        const coords = view.coordsAtPos(view.state.doc.toString().indexOf('Beta') + 2);
        return { x: coords.left, y: (coords.top + coords.bottom) / 2 };
      });
      await page.mouse.click(betaPoint.x, betaPoint.y, { button: 'right' });
      const menuRow = page.getByTestId('unit-review-menu-row');
      await expect(menuRow).toBeVisible();
      await expect(menuRow.getByTestId('unit-review-menu-check-lg')).toBeDisabled();
      await expect(menuRow.getByTestId('unit-review-menu-arrow-down-circle')).toBeEnabled();
      await page.keyboard.press('Escape');
    } finally {
      await page.evaluate(() => (/** @type {any} */ (window)).app.getDependency('unit-review')?.setEnabled(false)).catch(() => {});
      await releaseAllLocks(page);
      await performLogout(page);
      stopErrorMonitoring();
    }
  });
});
