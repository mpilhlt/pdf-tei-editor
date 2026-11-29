/**
 * @registerModule
 */

/**
 * The UI of the application as a typed object structure, which can then be traversed.
 * In this structure, each named DOM element encapsulates all named descencdent elements.
 * This allows to access the elements via `ui.toolbar.pdf`, `ui.pdfViewer`, etc. The structure
 * is created by `createNavigableElement()`, which is called on the document
 * body at the end of this file. The JSDoc structure is used to document the UI elements and their
 * properties and allow autocompletion in IDEs that support JSDoc.
 */

import { createNavigableElement, createHtmlElements, registerTemplate, createFromTemplate, createSingleFromTemplate } from './modules/ui-system.js';

import { Spinner } from './modules/spinner.js'
import SlDialog from '@shoelace-style/shoelace/dist/components/dialog/dialog.js'
import SlDetails from '@shoelace-style/shoelace/dist/components/details/details.js'
import SlButton from '@shoelace-style/shoelace/dist/components/button/button.js'
import SlButtonGroup from '@shoelace-style/shoelace/dist/components/button-group/button-group.js'
import SlTextarea from '@shoelace-style/shoelace/dist/components/textarea/textarea.js'
import SlInput from '@shoelace-style/shoelace/dist/components/input/input.js'
import SlSelect from '@shoelace-style/shoelace/dist/components/select/select.js'
import SlOption from '@shoelace-style/shoelace/dist/components/option/option.js'
import SlIcon from '@shoelace-style/shoelace/dist/components/icon/icon.js'
import SlTooltip from '@shoelace-style/shoelace/dist/components/tooltip/tooltip.js'
import SlPopup from '@shoelace-style/shoelace/dist/components/popup/popup.js';
import SlDropdown from '@shoelace-style/shoelace/dist/components/dropdown/dropdown.js';
import SlMenu from '@shoelace-style/shoelace/dist/components/menu/menu.js'
import SlMenuItem from '@shoelace-style/shoelace/dist/components/menu-item/menu-item.js'
import SlCheckbox  from '@shoelace-style/shoelace/dist/components/checkbox/checkbox.js';
import SlDivider from '@shoelace-style/shoelace/dist/components/divider/divider.js';
import SlSwitch from '@shoelace-style/shoelace/dist/components/switch/switch.js';
import SlIconButton from '@shoelace-style/shoelace/dist/components/icon-button/icon-button.js';
import SlProgressBar from '@shoelace-style/shoelace/dist/components/progress-bar/progress-bar.js';
import SlProgressRing from '@shoelace-style/shoelace/dist/components/progress-ring/progress-ring.js';
import SlSpinner from '@shoelace-style/shoelace/dist/components/spinner/spinner.js';
import SlDrawer from '@shoelace-style/shoelace/dist/components/drawer/drawer.js';
import SlTree from '@shoelace-style/shoelace/dist/components/tree/tree.js';
import SlTreeItem from '@shoelace-style/shoelace/dist/components/tree-item/tree-item.js';
import SlSplitPanel from '@shoelace-style/shoelace/dist/components/split-panel/split-panel.js';
import SlBadge from '@shoelace-style/shoelace/dist/components/badge/badge.js';
import SlRadioGroup from '@shoelace-style/shoelace/dist/components/radio-group/radio-group.js';
import SlRadioButton from '@shoelace-style/shoelace/dist/components/radio-button/radio-button.js';
import SlTabGroup from '@shoelace-style/shoelace/dist/components/tab-group/tab-group.js'
import SlTab from '@shoelace-style/shoelace/dist/components/tab/tab.js'
import SlTabPanel from '@shoelace-style/shoelace/dist/components/tab-panel/tab-panel.js'

// Import panels components early so web components are defined
import './modules/panels/index.js';

/**
 * Import type definitions from plugins
 *
 * @import {ToolBar} from './modules/panels/tool-bar.js'
 * @import {dialogPart} from './plugins/dialog.js'
 * @import {saveDocumentDialogPart} from './templates/save-document-dialog.types.js'
 * @import {extractionActionsPart} from './templates/extraction-buttons.types.js'
 * @import {extractionOptionsPart} from './templates/extraction-dialog.types.js'
 * @import {ocrOptionsDialogPart} from './templates/ocr-dialog.types.js'
 * @import {textCorrectionsDialogPart} from './templates/text-corrections-dialog.types.js'
 * @import {syncPromptDialogPart} from './templates/sync-prompt-dialog.types.js'
 * @import {HelpWidgetElements} from './plugins/help.js'
 * @import {infoDrawerPart} from './plugins/info.js'
 * @import {annotationGuideDrawerPart} from './plugins/annotation-guide.js'
 * @import {loginDialog} from './plugins/authentication.js'
 * @import {messagesDialogPart} from './templates/messages-dialog.types.js'
 * @import {bookmarksDialogPart} from './templates/bookmarks-dialog.types.js'
 * @import {accessTokensDialogPart} from './templates/access-tokens-dialog.types.js'
 * @import {xpathNavigationDialogPart} from './templates/xpath-navigation-dialog.types.js'
 * @import {pdfViewerPart} from './plugins/pdfviewer.js'
 * @import {xmlEditorPart} from './plugins/xmleditor.js'
 * @import {toolbarPart} from './plugins/toolbar.js'
 * @import {teiRevisionHistoryDrawerPart} from './plugins/tei-tools.js'
 * @import {fileDrawerPart} from './plugins/file-selection-drawer.js'
 * @import {backendPluginsResultDialogPart} from './plugins/backend-plugins.js'
 * @import {userProfileDialog} from './plugins/user-account.js'
 * @import {configEditorDialogPart} from './plugins/config-editor.js'
 * @import {documentRulesEditorDialogPart} from './templates/document-rules-editor-dialog.types.js'
 * @import {documentRulesUpdateDialogPart} from './templates/document-rules-update-dialog.types.js'
 * @import {documentRulesProposeDialogPart} from './templates/document-rules-propose-dialog.types.js'
 * @import {teiHeaderEditorDialogPart} from './templates/tei-header-editor-dialog.types.js'
 * @import {pluginAdminDialogPart} from './templates/plugin-admin-dialog.types.js'
 * @import {pluginAdminConfirmDialogPart} from './templates/plugin-admin-confirm-dialog.types.js'
 * @import {progressWidgetPart} from './plugins/progress.js'
 */

/**
 * Generic UI element type that combines DOM element properties with navigation properties
 * @template {Element} T - The DOM element type
 * @template {Record<string, any>} N - The navigation properties type
 * @typedef {T & N} UIPart
 */


/**
 * The top-level UI parts
 * @typedef {object} namedElementsTree
 * @property {UIPart<ToolBar, toolbarPart>} toolbar - The main toolbar
 * @property {UIPart<HTMLDivElement, pdfViewerPart>} pdfViewer - The PDFJS-based PDF viewer with statusbar
 * @property {UIPart<HTMLDivElement, xmlEditorPart>} xmlEditor - The codemirror-based xml editor with statusbar
 * @property {Spinner} spinner - A spinner/blocker to inform the user about long-running processes
 * @property {HTMLDivElement} helpIcon - Help icon wrapper (added by help plugin)
 * @property {HTMLDivElement} topicsContainer - Help topics container (added by help plugin)
 * @property {UIPart<SlDrawer, infoDrawerPart>} infoDrawer - A drawer component to display information and help
 * @property {UIPart<SlDrawer, annotationGuideDrawerPart>} annotationGuideDrawer - Annotation guide drawer (added by annotation-guide plugin)
 * @property {UIPart<SlDrawer, fileDrawerPart>} fileDrawer - File selection drawer (added by file-selection-drawer plugin)
 * @property {UIPart<SlDrawer, teiRevisionHistoryDrawerPart>} teiRevisionHistoryDrawer - TEI revision history drawer (added by tei-tools plugin)
 * @property {UIPart<SlDialog, dialogPart>} dialog - A dialog to display messages or errors
 * @property {UIPart<SlDialog, extractionOptionsPart>} extractionOptions - A dialog to choose extraction options
 * @property {UIPart<SlDialog, ocrOptionsDialogPart>} ocrOptionsDialog - A dialog to configure text recognition (added by ocr plugin)
 * @property {UIPart<SlDialog, textCorrectionsDialogPart>} textCorrectionsDialog - A dialog to preview and write text corrections to the PDF (added by text-corrections plugin)
 * @property {UIPart<SlDialog, syncPromptDialogPart>} syncPromptDialog - A dialog asking to write text changes into the PDF (added by sync-prompt plugin)
 * @property {UIPart<SlDialog, loginDialog>} loginDialog - A dialog for login
 * @property {UIPart<SlDialog, saveDocumentDialogPart>} saveDocumentDialog - Save revision dialog (added by document-actions plugin)
 * @property {UIPart<SlDialog, backendPluginsResultDialogPart>} pluginResultDialog - Backend plugins result dialog (added by backend-plugins plugin)
 * @property {UIPart<SlDialog, userProfileDialog>} userProfileDialog - User profile dialog (added by user-account plugin)
 * @property {UIPart<SlDialog, messagesDialogPart>} [messagesDialog] - Messages dialog (added by messages plugin)
 * @property {UIPart<SlDialog, bookmarksDialogPart>} [bookmarksDialog] - Bookmarks dialog (added by bookmarks plugin)
 * @property {UIPart<SlDialog, accessTokensDialogPart>} [accessTokensDialog] - Access tokens dialog (added by access-tokens plugin)
 * @property {UIPart<SlDialog, xpathNavigationDialogPart>} [xpathNavigationDialog] - Navigation XPaths dialog (added by xpath-navigation plugin)
 * @property {UIPart<SlDialog, configEditorDialogPart>} [configEditorDialog] - Config editor dialog (added by config-editor plugin)
 * @property {UIPart<SlDialog, documentRulesEditorDialogPart>} [documentRulesEditorDialog] - Document rules resource editor dialog (added by document-rules plugin)
 * @property {UIPart<SlDialog, documentRulesUpdateDialogPart>} [documentRulesUpdateDialog] - "Update machine rules from guide" sub-dialog of the document rules editor (added by document-rules plugin)
 * @property {UIPart<SlDialog, documentRulesProposeDialogPart>} [documentRulesProposeDialog] - "Propose upstream" sub-dialog of the document rules editor for a human/machine pair (added by document-rules plugin)
 * @property {UIPart<SlDialog, teiHeaderEditorDialogPart>} [teiHeaderEditorDialog] - TEI header editor dialog (added by tei-header-editor plugin)
 * @property {UIPart<SlDialog, pluginAdminDialogPart>} [pluginAdminDialog] - Plugin manager dialog (added by plugin-admin plugin)
 * @property {UIPart<SlDialog, pluginAdminConfirmDialogPart>} [pluginAdminConfirmDialog] - Plugin manager confirmation dialog (added by plugin-admin plugin)
 * @property {UIPart<HTMLDivElement, progressWidgetPart>} progressWidget - Progress indicator widget (added by progress plugin)
 */

/**
 * This variable provides access to the top-level UI parts through named properties.
 * Each property gives direct access to the part and its navigation hierarchy.
 * @type {namedElementsTree}
 */
let ui = /** @type {namedElementsTree} */(/** @type {unknown} */(null));


/**
 * Updates the UI structure
 */
function updateUi() {
  ui = /** @type {namedElementsTree} */(/** @type {unknown} */(createNavigableElement(document)));
}

updateUi()

export {
  updateUi, createHtmlElements, registerTemplate, createFromTemplate, createSingleFromTemplate,
  SlDialog, SlButton, SlButtonGroup, SlTextarea, SlInput, SlOption, SlIcon, SlTooltip, SlMenu,
  SlMenuItem, SlSelect, SlDropdown, SlPopup, SlCheckbox, Spinner, SlDivider, SlSwitch, SlDrawer,
  SlTree, SlTreeItem, SlIconButton, SlProgressBar, SlProgressRing, SlSpinner, SlSplitPanel, SlBadge,
  SlTabGroup, SlTab, SlTabPanel, SlRadioGroup, SlRadioButton
}
export default ui;

// @ts-ignore
window.ui = ui; // for debugging
