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
 * Types of the core containers. The global `ui` tree types only the containers that plugins
 * contribute to or that are shared app-wide. They belong to plugins that cannot be removed.
 * Every other plugin types its UI parts locally, from the `*.types.js` of its templates, and keeps
 * references to them; it does not reach into other plugins' parts (plugin-local UI parts, #364).
 *
 * @import {ToolBar} from './modules/panels/tool-bar.js'
 * @import {StatusBar} from './modules/panels/status-bar.js'
 */

/**
 * An editor panel (`index.html`): the PDF viewer and the XML editor, each with a headerbar, a
 * toolbar and a statusbar that plugins contribute to
 * @typedef {object} editorPanelPart
 * @property {StatusBar} headerbar
 * @property {ToolBar} toolbar
 * @property {StatusBar} statusbar
 */

/**
 * Generic UI element type that combines DOM element properties with navigation properties
 * @template {Element} T - The DOM element type
 * @template {Record<string, any>} N - The navigation properties type
 * @typedef {T & N} UIPart
 */


/**
 * The core containers of the UI. Elements that plugins create are reachable at runtime under
 * their `name` too, but are not typed here.
 * @typedef {object} namedElementsTree
 * @property {ToolBar} toolbar - The main toolbar
 * @property {UIPart<HTMLDivElement, editorPanelPart>} pdfViewer - The PDFJS-based PDF viewer panel
 * @property {UIPart<HTMLDivElement, editorPanelPart>} xmlEditor - The codemirror-based XML editor panel
 * @property {Spinner} spinner - A spinner/blocker to inform the user about long-running processes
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
