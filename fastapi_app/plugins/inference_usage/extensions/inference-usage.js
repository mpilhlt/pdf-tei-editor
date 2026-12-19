/**
 * @file Frontend Extension: Inference Usage
 * Adds an "Inference usage" entry to the user menu, below "Access Tokens". The entry is shown once
 * the user has sent inference requests, and always to admins; it opens the plugin's usage page.
 *
 * @import { PluginContext } from '../../../../app/src/modules/plugin-context.js'
 * @import { ApplicationState } from '../../../../app/src/state.js'
 */

/**
 * @typedef {object} UsageSummary
 * @property {boolean} has_usage - Whether the user has recorded inference calls
 * @property {boolean} is_admin - Whether the user may see the usage of other users
 */

export default class InferenceUsageExtension extends FrontendExtensionPlugin {
  constructor(/** @type {PluginContext} */ context) {
    super(context, { name: 'inference-usage', deps: ['backend-plugins', 'i18n'] });
  }

  static extensionPoints = ['toolbar.menuItems'];

  /** @type {HTMLElement|null} */
  #menuItem = null;

  /** @type {boolean} Whether the menu's sl-show listener is attached */
  #listening = false;

  /**
   * @param {ApplicationState} state - Initial application state
   */
  async install(state) {
    await super.install(state);
    this.#menuItem = document.createElement('sl-menu-item');
    this.#menuItem.setAttribute('name', 'inferenceUsageMenuItem');
    this.#menuItem.dataset.testId = 'inference-usage-menu-item';
    this.#menuItem.innerHTML = '<sl-icon slot="prefix" name="bar-chart-line"></sl-icon>';
    this.#menuItem.append(this.getDependency('i18n').t('plugin.inference-usage:menu_item'));
    this.#menuItem.hidden = true;
    this.#menuItem.addEventListener('click', () => {
      this.getDependency('backend-plugins').execute('inference-usage', 'show', {});
    });
  }

  /**
   * Extension point handler for `toolbar.menuItems`.
   * Called by ToolbarPlugin during start() to collect this plugin's user-menu contribution.
   * Delegates to {@link InferenceUsageExtension#getMenuItems}.
   * @returns {Array<{element: HTMLElement, section: string, order: number}>}
   */
  ['toolbar.menuItems']() {
    return this.getMenuItems();
  }

  /**
   * The "Inference usage" entry of the user menu, below "Access Tokens".
   * @returns {Array<{element: HTMLElement, section: string, order: number}>}
   */
  getMenuItems() {
    return [{ element: this.#menuItem, section: 'account', order: 30 }];
  }

  /**
   * Startup phase `authenticated`: the summary request needs a login.
   */
  async authenticated() {
    await this.#updateVisibility();
  }

  /**
   * Updates the visibility of the menu entry when another user logs in.
   * @param {string[]} changedKeys
   */
  async onStateUpdate(changedKeys) {
    if (changedKeys.includes('user')) {
      await this.#updateVisibility();
    }
  }

  /**
   * Shows the menu entry if the user has sent requests (or is an admin). Also checks again
   * whenever the user menu opens, so that the entry appears after the first request.
   */
  async #updateVisibility() {
    if (!this.#menuItem) return;
    if (!this.state?.user) {
      this.#menuItem.hidden = true;
      return;
    }
    if (!this.#listening) {
      const dropdown = this.#menuItem.closest('sl-dropdown');
      if (dropdown) {
        dropdown.addEventListener('sl-show', () => {
          if (this.#menuItem?.hidden) this.#updateVisibility();
        });
        this.#listening = true;
      }
    }
    try {
      /** @type {UsageSummary} */
      const summary = await this.callPluginApi('/api/plugins/inference-usage/summary');
      this.#menuItem.hidden = !(summary.has_usage || summary.is_admin);
    } catch {
      this.#menuItem.hidden = true;
    }
  }
}
