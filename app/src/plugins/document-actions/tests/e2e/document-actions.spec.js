/**
 * Document actions end-to-end tests
 *
 * @testCovers app/src/plugins/xmleditor/plugin.js
 * @testCovers app/src/plugins/document-actions/plugin.js
 * @testCovers app/src/plugins/services/plugin.js
 * @testCovers server/api/files.py
 *
 */

/**
 * @import { namedElementsTree } from '../../app/src/ui.js'
 */

// Use custom test fixture for debug-on-failure support
import { test, expect } from '#e2e-fixtures/debug-on-failure.js';
import { setupTestConsoleCapture, waitForTestMessage, setupErrorFailure } from '#e2e-helpers/test-logging.js';
import { navigateAndLogin, performLogout, releaseAllLocks } from '#e2e-helpers/login-helper.js';
import { selectFirstDocuments } from '#e2e-helpers/extraction-helper.js';
import { debugLog } from '#e2e-helpers/debug-helpers.js';

// Define allowed error patterns for document actions
const ALLOWED_ERROR_PATTERNS = [
  'Failed to load resource.*401.*UNAUTHORIZED', // will always be thrown when first loading without a saved state
  'Failed to load resource.*400.*BAD REQUEST', // Autocomplete validation errors
  'Failed to load autocomplete data.*No schema location found', // Expected validation warnings
  'api/validate/autocomplete-data.*400.*BAD REQUEST', // Schema validation API errors
  'offsetParent is not set.*cannot scroll', // UI scrolling errors in browser automation
  'Failed to load resource.*403.*FORBIDDEN', // Access control errors - temporarily allowed
  'Failed to load resource.*423.*LOCKED', // File locking conflicts between tests
  'Error while saving XML.*Only users with reviewer role.*', // Role permission errors
  'Error.*Could not save XML.*Failed to acquire lock', // File locking conflicts
  'Error while saving XML.*Failed to acquire lock' // Alternative file locking error format
];

test.describe('Document Actions', () => {

  test('should create a new copy via saveToNewCopy checkbox', async ({ page }) => {
    // Set up enhanced console log capture for TEST messages
    const consoleLogs = setupTestConsoleCapture(page);

    // Set up automatic error failure detection
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);

    try {
      // Navigate and login as reviewer (required for document actions)
      await navigateAndLogin(page, 'testreviewer', 'reviewerpass');

      // Wait a moment for state to update
      await page.waitForTimeout(1000);

      // Select the first available PDF and XML documents (should exist from previous tests)
      const loadResult = await selectFirstDocuments(page);
      expect(loadResult.success).toBe(true)

      // Debug: Check button state and available documents
      const debugInfo = await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        /** @type {any} */
        const app = /** @type {any} */(window).app;
        const state = app.getCurrentState();
        return {
          pdfOptionsCount: ui.toolbar.pdf.querySelectorAll('sl-option').length,
          xmlOptionsCount: ui.toolbar.xml.querySelectorAll('sl-option').length,
          pdfValue: ui.toolbar.pdf.value,
          xmlValue: ui.toolbar.xml.value,
          saveRevisionEnabled: !ui.toolbar.documentActions.saveRevision.disabled,
          stateXml: state.xml,
          statePdf: state.pdf
        };
      });
      debugLog(debugInfo);

      // Verify button is enabled before clicking
      const isButtonEnabled = await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        return !ui.toolbar.documentActions.saveRevision.disabled;
      });

      expect(isButtonEnabled).toBe(true);

      // Click save revision button
      await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        ui.toolbar.documentActions.saveRevision.click();
      });

      // Wait for save document dialog to open
      await page.waitForSelector('sl-dialog[name="saveDocumentDialog"][open]', { timeout: 5000 });

      // Check the saveToNewCopy checkbox and fill in copy details
      await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        ui.saveDocumentDialog.options.saveToNewCopySection.saveToNewCopy.checked = true;
        ui.saveDocumentDialog.options.saveToNewCopySection.copyLabel.value = 'Test Version E2E';
        ui.saveDocumentDialog.changeDesc.value = 'Initial revision';
      });

      await page.waitForTimeout(500);

      // Submit the dialog
      await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        ui.saveDocumentDialog.submit.click();
      });

      // Wait for new version creation to complete
      const newVersionLog = await waitForTestMessage(consoleLogs, 'NEW_VERSION_CREATED', 10000);
      expect(newVersionLog.value).toHaveProperty('oldFileId');
      expect(newVersionLog.value).toHaveProperty('newFileId');

      // Wait for the new version to be loaded and state fully updated
      const versionLoadedLog = await waitForTestMessage(consoleLogs, 'NEW_VERSION_LOADED', 10000);
      expect(versionLoadedLog.value).toHaveProperty('fileId');

      // Wait for buttons to be enabled (state update propagation to UI)
      await page.waitForFunction(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        return !ui.toolbar.documentActions.saveRevision.disabled
              //  && !ui.toolbar.documentActions.editMetadata.disabled;
      }, { timeout: 5000 });

      // Verify that buttons are enabled after creating new version
      const buttonsEnabledAfterCreate = await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        return {
          saveRevision: !ui.toolbar.documentActions.saveRevision.disabled //,
          //editMetadata: !ui.toolbar.documentActions.editMetadata.disabled
        };
      });

      expect(buttonsEnabledAfterCreate.saveRevision).toBe(true);
      //expect(buttonsEnabledAfterCreate.editMetadata).toBe(true);

      debugLog('New version creation test completed successfully');

    } finally {
      // Release all locks before logout
      await releaseAllLocks(page);
      await performLogout(page);
      // Clean up error monitoring
      stopErrorMonitoring();
      await page.close();
    }
  });

  test('should mark new copy as gold when saveToNewCopy and saveAsGold are both checked', async ({ page }) => {
    // Regression test for issue #462: marking a newly created copy as gold silently
    // had no effect because the gold-standard API call was only wired into the
    // in-place save branch, not the "save to new copy" branch.
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);

    try {
      await navigateAndLogin(page, 'testreviewer', 'reviewerpass');
      await page.waitForTimeout(1000);

      const loadResult = await selectFirstDocuments(page);
      expect(loadResult.success).toBe(true);

      await page.waitForFunction(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        return !ui.toolbar.documentActions.saveRevision.disabled;
      }, { timeout: 5000 });

      await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        ui.toolbar.documentActions.saveRevision.click();
      });

      await page.waitForSelector('sl-dialog[name="saveDocumentDialog"][open]', { timeout: 5000 });
      await page.waitForTimeout(1500);

      // Check both saveToNewCopy AND saveAsGold, as reported in the issue
      await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        ui.saveDocumentDialog.options.saveToNewCopySection.saveToNewCopy.checked = true;
        ui.saveDocumentDialog.options.saveToNewCopySection.copyLabel.value = 'Test Gold Copy E2E';
        ui.saveDocumentDialog.changeDesc.value = 'E2E new copy marked as gold';
        ui.saveDocumentDialog.options.saveAsGoldSection.saveAsGold.checked = true;
      });

      await page.waitForTimeout(500);

      await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        ui.saveDocumentDialog.submit.click();
      });

      const newVersionLog = await waitForTestMessage(consoleLogs, 'NEW_VERSION_CREATED', 10000);
      const newFileId = newVersionLog.value.newFileId;

      await waitForTestMessage(consoleLogs, 'NEW_VERSION_LOADED', 10000);

      // The gold-standard API call must fire for the newly created copy, not be silently skipped
      const goldLog = await waitForTestMessage(consoleLogs, 'GOLD_STANDARD_SET', 10000);
      expect(goldLog.value).toHaveProperty('fileId', newFileId);

      await page.waitForTimeout(1500);

      const finalGoldStatus = await page.evaluate((expectedId) => {
        /** @type {any} */
        const app = /** @type {any} */(window).app;
        const state = app.getCurrentState();
        for (const doc of state.fileData) {
          if (doc.artifacts) {
            const artifact = doc.artifacts.find(a => a.id === expectedId);
            if (artifact) return artifact.is_gold_standard === true;
          }
        }
        return false;
      }, newFileId);

      expect(finalGoldStatus).toBe(true);

      // The "Target XML" menu marks the gold version with a medal inside the version tree,
      // without separate "Gold" and "Versions" groups
      await page.waitForFunction((expectedId) => {
        /** @type {any} */
        const fileSelection = /** @type {any} */(window).app.getDependency('file-selection');
        return fileSelection.getOptionValues('xml').some(o => o.value === expectedId && o.isGold);
      }, newFileId, { timeout: 5000 });
      const xmlMenu = await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        /** @type {any} */
        const fileSelection = /** @type {any} */(window).app.getDependency('file-selection');
        return {
          headings: Array.from(ui.toolbar.xml.querySelectorAll('small')).map(el => el.textContent),
          goldOptions: fileSelection.getOptionValues('xml').filter(o => o.isGold),
          defaultVersion: fileSelection.getDefaultVersion()
        };
      });
      expect(xmlMenu.headings).toEqual([]);
      const newGold = xmlMenu.goldOptions.find(o => o.value === newFileId);
      expect(newGold?.label).toBe('Test Gold Copy E2E');
      expect(xmlMenu.goldOptions.map(o => o.value)).toContain(xmlMenu.defaultVersion);

      debugLog('New copy marked as gold test completed successfully');
    } finally {
      await releaseAllLocks(page);
      await performLogout(page);
      stopErrorMonitoring();
      await page.close();
    }
  });

  test('should ask for confirmation before copying an outdated version', async ({ page }) => {
    // Issue #205: a copy of a version from which newer versions were already copied lacks their changes
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);

    try {
      await navigateAndLogin(page, 'testreviewer', 'reviewerpass');
      await page.waitForTimeout(1000);

      const loadResult = await selectFirstDocuments(page);
      expect(loadResult.success).toBe(true);

      const saveButtonEnabled = () => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        return !ui.toolbar.documentActions.saveRevision.disabled;
      };
      const clickSave = () => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        ui.toolbar.documentActions.saveRevision.click();
      };

      // create a new version, which freezes the current one
      await page.waitForFunction(saveButtonEnabled, { timeout: 5000 });
      await page.evaluate(clickSave);
      await page.waitForSelector('sl-dialog[name="saveDocumentDialog"][open]', { timeout: 5000 });
      await page.waitForTimeout(1000);
      await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        ui.saveDocumentDialog.options.saveToNewCopySection.saveToNewCopy.checked = true;
        ui.saveDocumentDialog.options.saveToNewCopySection.copyLabel.value = 'Newer version E2E';
        ui.saveDocumentDialog.changeDesc.value = 'E2E newer version';
        ui.saveDocumentDialog.submit.click();
      });
      const { value: { oldFileId, newFileId } } = await waitForTestMessage(consoleLogs, 'NEW_VERSION_CREATED', 10000);
      await waitForTestMessage(consoleLogs, 'NEW_VERSION_LOADED', 10000);

      // load the now outdated version and try to save a new version from it
      await page.evaluate((id) => /** @type {any} */(window).app.getDependency('services').load({ xml: id }), oldFileId);
      await page.waitForFunction(saveButtonEnabled, { timeout: 5000 });
      await page.evaluate(clickSave);

      const warning = await waitForTestMessage(consoleLogs, 'OUTDATED_VERSION_COPY_WARNING', 5000);
      expect(warning.value.fileId).toBe(oldFileId);
      expect(warning.value.newerVersions).toContain(newFileId);

      await page.waitForSelector('sl-dialog[name="dialog"][open]', { timeout: 5000 });
      const message = await page.evaluate(() => /** @type {any} */(window).ui.dialog.message.textContent);
      expect(message).toContain('Newer version E2E');

      // cancelling stops before the save dialog
      await page.evaluate(() => /** @type {any} */(window).ui.dialog.cancelBtn.click());
      await page.waitForTimeout(1000);
      expect(await page.locator('sl-dialog[name="saveDocumentDialog"][open]').count()).toBe(0);

      // confirming opens the save dialog
      await page.evaluate(clickSave);
      await page.waitForSelector('sl-dialog[name="dialog"][open]', { timeout: 5000 });
      await page.evaluate(() => /** @type {any} */(window).ui.dialog.confirmBtn.click());
      await page.waitForSelector('sl-dialog[name="saveDocumentDialog"][open]', { timeout: 5000 });
      await page.evaluate(() => /** @type {any} */(window).ui.saveDocumentDialog.cancel.click());
    } finally {
      await releaseAllLocks(page);
      await performLogout(page);
      stopErrorMonitoring();
      await page.close();
    }
  });

  test('should save revision for existing document', async ({ page }) => {

    // Set up enhanced console log capture for TEST messages
    const consoleLogs = setupTestConsoleCapture(page);

    // Set up automatic error failure detection (excluding file lock errors for this test)
    const allowedErrorsForRevision = [
      ...ALLOWED_ERROR_PATTERNS
    ];
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, allowedErrorsForRevision);

    try {
      // Navigate and login as reviewer (required for document actions)
      await navigateAndLogin(page, 'testreviewer', 'reviewerpass');

      // Select the first available PDF and XML documents (should exist from previous tests)
      const loadResult = await selectFirstDocuments(page);
      expect(loadResult.success).toBe(true);

      // Wait a moment for state to update
      await page.waitForTimeout(1000);

      // Debug: Check button state and available documents
      const uiState1 = await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        /** @type {any} */
        const app = /** @type {any} */(window).app;
        const state = app.getCurrentState();
        return {
          pdfOptionsCount: ui.toolbar.pdf.querySelectorAll('sl-option').length,
          xmlOptionsCount: ui.toolbar.xml.querySelectorAll('sl-option').length,
          pdfValue: ui.toolbar.pdf.value,
          xmlValue: ui.toolbar.xml.value,
          userRoles: state.user?.roles,
          saveRevisionEnabled: !ui.toolbar.documentActions.saveRevision.disabled
        };
      });
      debugLog(uiState1);

      // Verify button is enabled before clicking
      const uiState2 = await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        /** @type {any} */
        const app = /** @type {any} */(window).app;
        const state = app.getCurrentState();
        return {
          saveRevisionButtonEnabled: !ui.toolbar.documentActions.saveRevision.disabled,
          hasXml: Boolean(state.xml),
          editorReadOnly: state.editorReadOnly,
          xmlValue: ui.toolbar.xml.value,
          pdfValue: ui.toolbar.pdf.value
        };
      });
      debugLog(uiState2)
      expect(uiState2.saveRevisionButtonEnabled).toBe(true);

      await page.waitForTimeout(500);

      // Click save revision button
      await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        ui.toolbar.documentActions.saveRevision.click();
      });

      // Wait for save document dialog to open
      await page.waitForSelector('sl-dialog[name="saveDocumentDialog"][open]', { timeout: 5000 });

      // Fill out the revision change description (leave saveToNewCopy unchecked for in-place save)
      await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        ui.saveDocumentDialog.changeDesc.value = 'E2E test revision description';
      });

      await page.waitForTimeout(500);

      // Submit the revision dialog
      await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        ui.saveDocumentDialog.submit.click();
      });

      // Wait a moment for dialog to close and processing to start
      await page.waitForTimeout(500);

      // Wait for revision to be saved
      const revisionLog = await waitForTestMessage(consoleLogs, 'REVISION_SAVED', 20000);
      expect(revisionLog.value).toHaveProperty('changeDescription');
      expect(revisionLog.value.changeDescription).toBe('E2E test revision description');

      // Wait for verification that revision exists in XML document
      const xmlVerificationLog = await waitForTestMessage(consoleLogs, 'REVISION_IN_XML_VERIFIED', 5000);
      expect(xmlVerificationLog.value).toHaveProperty('changeDescription', 'E2E test revision description');
      expect(xmlVerificationLog.value).toHaveProperty('xmlContainsRevision', true);

      debugLog('Revision save test completed successfully');
    } finally {
      // Release all locks before logout
      await releaseAllLocks(page);
      await performLogout(page);
      // Clean up error monitoring
      stopErrorMonitoring();
      await page.close();
    }
  });

  test('should save revision as gold version (reviewer only)', async ({ page }) => {
    // Set up enhanced console log capture for TEST messages
    const consoleLogs = setupTestConsoleCapture(page);

    // Set up automatic error failure detection
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);

    try {
      // Navigate and login as reviewer (required for gold version actions)
      await navigateAndLogin(page, 'testreviewer', 'reviewerpass');

      // Select the first available PDF and XML documents
      const loadResult = await selectFirstDocuments(page);
      expect(loadResult.success).toBe(true);

      // Wait a moment for state to update
      await page.waitForTimeout(1000);

      // Get initial file ID and gold status for later verification
      const initialFileInfo = await page.evaluate(() => {
        /** @type {any} */
        const app = /** @type {any} */(window).app;
        const state = app.getCurrentState();
        const xmlId = state.xml;

        // Check if current file is gold
        let isCurrentlyGold = false;
        for (const doc of state.fileData) {
          if (doc.artifacts) {
            const artifact = doc.artifacts.find(a => a.id === xmlId);
            if (artifact) {
              isCurrentlyGold = artifact.is_gold_standard === true;
              break;
            }
          }
        }

        return { xmlId, isCurrentlyGold };
      });
      debugLog('Initial file info:', initialFileInfo);

      // Click save revision button
      await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        ui.toolbar.documentActions.saveRevision.click();
      });

      // Wait for save document dialog to open
      await page.waitForSelector('sl-dialog[name="saveDocumentDialog"][open]', { timeout: 5000 });

      // Allow background loads triggered by file selection to settle
      await page.waitForTimeout(1500);

      // Verify the "Save as Gold Version" checkbox is visible for reviewers
      const checkboxState = await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        return {
          exists: Boolean(ui.saveDocumentDialog.options.saveAsGoldSection),
          visible: ui.saveDocumentDialog.options.saveAsGoldSection.style.display !== 'none',
          checked: ui.saveDocumentDialog.options.saveAsGoldSection.saveAsGold.checked
        };
      });
      debugLog('Checkbox state:', checkboxState);
      expect(checkboxState.exists).toBe(true);
      expect(checkboxState.visible).toBe(true);
      // Checkbox should be checked if the current file is already gold, unchecked otherwise
      expect(checkboxState.checked).toBe(initialFileInfo.isCurrentlyGold);

      // Fill out the revision form and check the gold checkbox
      await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        ui.saveDocumentDialog.changeDesc.value = 'E2E test gold revision';
        ui.saveDocumentDialog.options.saveAsGoldSection.saveAsGold.checked = true;
      });

      // Submit the revision dialog
      await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        ui.saveDocumentDialog.submit.click();
      });

      // Wait for revision to be saved
      const revisionLog = await waitForTestMessage(consoleLogs, 'REVISION_SAVED', 20000);
      expect(revisionLog.value).toHaveProperty('changeDescription', 'E2E test gold revision');

      // Wait for gold standard to be set
      const goldLog = await waitForTestMessage(consoleLogs, 'GOLD_STANDARD_SET', 10000);
      expect(goldLog.value).toHaveProperty('fileId');
      expect(goldLog.value.fileId).toBe(initialFileInfo.xmlId);

      // Verify the file is now marked as gold in the UI
      // Wait a moment for file data to reload
      await page.waitForTimeout(2000);

      const finalGoldStatus = await page.evaluate(() => {
        /** @type {any} */
        const app = /** @type {any} */(window).app;
        const state = app.getCurrentState();
        const xmlId = state.xml;

        // Access fileData and check is_gold_standard property directly
        const fileData = state.fileData;

        // Find the artifact with matching ID
        for (const doc of fileData) {
          if (doc.artifacts) {
            const artifact = doc.artifacts.find(a => a.id === xmlId);
            if (artifact) {
              return {
                xmlId: xmlId,
                isGold: artifact.is_gold_standard === true
              };
            }
          }
        }

        return { xmlId: xmlId, isGold: false };
      });
      debugLog('Final gold status:', finalGoldStatus);
      expect(finalGoldStatus.isGold).toBe(true);

      debugLog('Save revision as gold test completed successfully');
    } finally {
      // Release all locks before logout
      await releaseAllLocks(page);
      await performLogout(page);
      // Clean up error monitoring
      stopErrorMonitoring();
      await page.close();
    }
  });

  test('should hide gold checkbox for non-reviewers', async ({ page }) => {
    // Set up enhanced console log capture for TEST messages
    const consoleLogs = setupTestConsoleCapture(page);

    // Set up automatic error failure detection
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);

    try {
      // Navigate and login as annotator (not a reviewer)
      await navigateAndLogin(page, 'testannotator', 'annotatorpass');

      // Select first document
      const loadResult = await selectFirstDocuments(page);
      expect(loadResult.success).toBe(true);
      await page.waitForTimeout(1000);

      // Click save revision button
      await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        ui.toolbar.documentActions.saveRevision.click();
      });

      // Wait for save document dialog to open
      await page.waitForSelector('sl-dialog[name="saveDocumentDialog"][open]', { timeout: 5000 });

      // Verify the "Save as Gold Version" checkbox is hidden for non-reviewers
      const checkboxState = await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        return {
          exists: Boolean(ui.saveDocumentDialog.options.saveAsGoldSection),
          visible: ui.saveDocumentDialog.options.saveAsGoldSection.style.display !== 'none'
        };
      });
      debugLog('Checkbox state for annotator:', checkboxState);
      expect(checkboxState.exists).toBe(true);
      expect(checkboxState.visible).toBe(false);

      // Close the dialog
      await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        ui.saveDocumentDialog.cancel.click();
      });

      debugLog('Gold checkbox visibility test completed successfully');
    } finally {
      // Release all locks before logout
      await releaseAllLocks(page);
      await performLogout(page);
      // Clean up error monitoring
      stopErrorMonitoring();
      await page.close();
    }
  });

  test('should pre-fill status from last change element', async ({ page }) => {
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);

    try {
      // Login as reviewer
      await navigateAndLogin(page, 'testreviewer', 'reviewerpass');

      // Select documents
      const loadResult = await selectFirstDocuments(page);
      expect(loadResult.success).toBe(true);
      await page.waitForTimeout(1000);

      // Click save revision button
      await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        ui.toolbar.documentActions.saveRevision.click();
      });

      // Wait for dialog to open
      await page.waitForSelector('sl-dialog[name="saveDocumentDialog"][open]', { timeout: 5000 });

      // Verify status select is present and has a value
      const statusState = await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        return {
          exists: Boolean(ui.saveDocumentDialog.status),
          value: ui.saveDocumentDialog.status.value,
          optionsCount: ui.saveDocumentDialog.status.querySelectorAll('sl-option').length
        };
      });
      debugLog('Status select state:', statusState);
      expect(statusState.exists).toBe(true);
      expect(statusState.optionsCount).toBe(6); // extraction, draft, checked, approved, candidate, published
      expect(['extraction', 'draft', 'checked', 'approved', 'candidate', 'published']).toContain(statusState.value);

      // Close the dialog
      await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        ui.saveDocumentDialog.cancel.click();
      });

      debugLog('Status pre-fill test completed successfully');
    } finally {
      await releaseAllLocks(page);
      await performLogout(page);
      stopErrorMonitoring();
      await page.close();
    }
  });

  test('should restrict status options for annotators', async ({ page }) => {
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);

    try {
      // Login as annotator (not reviewer)
      await navigateAndLogin(page, 'testannotator', 'annotatorpass');

      // Select first document
      const loadResult = await selectFirstDocuments(page);
      expect(loadResult.success).toBe(true);
      await page.waitForTimeout(1000);

      // Click save revision button
      await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        ui.toolbar.documentActions.saveRevision.click();
      });

      // Wait for dialog to open
      await page.waitForSelector('sl-dialog[name="saveDocumentDialog"][open]', { timeout: 5000 });

      // Check which options are disabled
      const optionStates = await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        const options = Array.from(ui.saveDocumentDialog.status.querySelectorAll('sl-option'));
        return options.map(opt => ({
          value: opt.value,
          disabled: opt.disabled
        }));
      });
      debugLog('Status options for annotator:', optionStates);

      // Verify restricted options are disabled
      const approvedOpt = optionStates.find(o => o.value === 'approved');
      const candidateOpt = optionStates.find(o => o.value === 'candidate');
      const publishedOpt = optionStates.find(o => o.value === 'published');
      const draftOpt = optionStates.find(o => o.value === 'draft');
      const checkedOpt = optionStates.find(o => o.value === 'checked');

      expect(approvedOpt?.disabled).toBe(true);
      expect(candidateOpt?.disabled).toBe(true);
      expect(publishedOpt?.disabled).toBe(true);
      expect(draftOpt?.disabled).toBe(false);
      expect(checkedOpt?.disabled).toBe(false);

      // Close the dialog
      await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        ui.saveDocumentDialog.cancel.click();
      });

      debugLog('Status restriction test completed successfully');
    } finally {
      await releaseAllLocks(page);
      await performLogout(page);
      stopErrorMonitoring();
      await page.close();
    }
  });

  test('should allow all status options for reviewers', async ({ page }) => {
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);

    try {
      // Login as reviewer
      await navigateAndLogin(page, 'testreviewer', 'reviewerpass');

      // Select documents
      const loadResult = await selectFirstDocuments(page);
      expect(loadResult.success).toBe(true);
      await page.waitForTimeout(1000);

      // Click save revision button
      await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        ui.toolbar.documentActions.saveRevision.click();
      });

      // Wait for dialog to open
      await page.waitForSelector('sl-dialog[name="saveDocumentDialog"][open]', { timeout: 5000 });

      // Check all options are enabled
      const optionStates = await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        const options = Array.from(ui.saveDocumentDialog.status.querySelectorAll('sl-option'));
        return options.map(opt => ({
          value: opt.value,
          disabled: opt.disabled
        }));
      });
      debugLog('Status options for reviewer:', optionStates);

      // Verify we have all 6 status options
      expect(optionStates.length).toBe(6);

      // Verify all options are enabled (reviewers have both reviewer and annotator roles)
      // Expected:
      // - extraction => false
      // - draft, checked (annotator) => true
      // - approved, candidate, published (reviewer) = true
      optionStates.forEach(opt => {
        expect(opt.disabled).toBe(opt.value === "extraction");
      });

      // Close the dialog
      await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        ui.saveDocumentDialog.cancel.click();
      });

      debugLog('Status options test for reviewer completed successfully');
    } finally {
      await releaseAllLocks(page);
      await performLogout(page);
      stopErrorMonitoring();
      await page.close();
    }
  });

  test('should save status to change element', async ({ page }) => {
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);

    try {
      // Login as reviewer
      await navigateAndLogin(page, 'testreviewer', 'reviewerpass');

      // Select documents
      const loadResult = await selectFirstDocuments(page);
      expect(loadResult.success).toBe(true);
      await page.waitForTimeout(1000);

      // Click save revision button
      await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        ui.toolbar.documentActions.saveRevision.click();
      });

      // Wait for dialog to open
      await page.waitForSelector('sl-dialog[name="saveDocumentDialog"][open]', { timeout: 5000 });

      // Allow background loads triggered by file selection to settle
      await page.waitForTimeout(1500);

      // Fill out the form with a specific status
      await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        ui.saveDocumentDialog.changeDesc.value = 'E2E test status save';
        ui.saveDocumentDialog.status.value = 'checked';
      });

      // Submit the revision dialog
      await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        ui.saveDocumentDialog.submit.click();
      });

      // Wait for revision to be saved and verify status
      const revisionLog = await waitForTestMessage(consoleLogs, 'REVISION_SAVED', 20000);
      debugLog('Revision saved with status:', revisionLog.value);
      expect(revisionLog.value).toHaveProperty('changeDescription', 'E2E test status save');
      expect(revisionLog.value).toHaveProperty('status', 'checked');

      // The headerbar shows the new status
      await expect.poll(
        () => consoleLogs.some(log => log.message === 'DOCUMENT_STATUS_SHOWN' && log.value?.status === 'checked'),
        { timeout: 5000 }
      ).toBe(true);

      debugLog('Status save test completed successfully');
    } finally {
      await releaseAllLocks(page);
      await performLogout(page);
      stopErrorMonitoring();
      await page.close();
    }
  });

  test('should load the next version without error after deleting the current version', async ({ page }) => {
    // Regression test: the xml selectbox was repopulated after a delay, so the deleted version
    // was still its first option and was loaded again ("ApiError: File not found")
    const consoleLogs = setupTestConsoleCapture(page);
    const stopErrorMonitoring = setupErrorFailure(consoleLogs, ALLOWED_ERROR_PATTERNS);

    try {
      await navigateAndLogin(page, 'testreviewer', 'reviewerpass');
      await page.waitForTimeout(1000);
      const loadResult = await selectFirstDocuments(page);
      expect(loadResult.success).toBe(true);

      // Create a copy, which becomes the first option of the xml selectbox
      await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        ui.toolbar.documentActions.saveRevision.click();
      });
      await page.waitForSelector('sl-dialog[name="saveDocumentDialog"][open]', { timeout: 5000 });
      await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        ui.saveDocumentDialog.options.saveToNewCopySection.saveToNewCopy.checked = true;
        ui.saveDocumentDialog.options.saveToNewCopySection.copyLabel.value = 'Version to delete';
        // The dialog pre-checks "gold" for a gold document. Deleting a gold copy would leave the
        // document without a gold, and later specs would load another user's version.
        ui.saveDocumentDialog.options.saveAsGoldSection.saveAsGold.checked = false;
        ui.saveDocumentDialog.changeDesc.value = 'To be deleted';
      });
      await page.waitForTimeout(500);
      await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        ui.saveDocumentDialog.submit.click();
      });
      const versionLoadedLog = await waitForTestMessage(consoleLogs, 'NEW_VERSION_LOADED', 10000);
      const newFileId = versionLoadedLog.value.fileId;

      await page.waitForFunction(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        return !ui.toolbar.documentActions.deleteCurrentVersion.disabled;
      }, { timeout: 5000 });

      await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        ui.toolbar.documentActions.deleteCurrentVersion.click();
      });
      await page.waitForSelector('sl-dialog[name="dialog"][open]', { timeout: 5000 });
      await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        ui.dialog.confirmBtn.click();
      });

      const deletedLog = await waitForTestMessage(consoleLogs, 'VERSION_DELETED', 10000);
      expect(deletedLog.value.deletedId).toBe(newFileId);
      expect(deletedLog.value.loadedId).toBeTruthy();
      expect(deletedLog.value.loadedId).not.toBe(newFileId);

      const xmlOptions = await page.evaluate(() => {
        /** @type {namedElementsTree} */
        const ui = /** @type {any} */(window).ui;
        return Array.from(ui.toolbar.xml.querySelectorAll('sl-option')).map(o => /** @type {any} */(o).value);
      });
      expect(xmlOptions).not.toContain(newFileId);
    } finally {
      await releaseAllLocks(page);
      await performLogout(page);
      stopErrorMonitoring();
      await page.close();
    }
  });
});
