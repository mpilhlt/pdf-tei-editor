/**
 * @file Frontend Extension: Hello World Test
 * Adds a test button that opens a Hello World dialog.
 *
 * @import { PluginContext } from '../../../../app/src/modules/plugin-context.js'
 */

export default class HelloWorldExtension extends FrontendExtensionPlugin {
  constructor(/** @type {PluginContext} */ context) {
    super(context, { name: 'hello-world-test', deps: ['dialog'] });
  }

  static extensionPoints = ['hello-world-test.greet', 'toolbar.contentItems'];

  /** @type {HTMLElement|null} */
  #button = null;

  /**
   * @param {Object} state - Initial application state
   */
  async install(state) {
    await super.install(state);

    const button = document.createElement('sl-button');
    button.variant = 'text';
    button.size = 'small';
    button.innerHTML = '<sl-icon name="info-circle"></sl-icon>';
    button.title = 'Hello World Test';
    button.dataset.testId = 'hello-world-toolbar-btn';

    button.addEventListener('click', () => {
      this.getDependency('dialog').info('Hello World from frontend extension!');
    });

    this.#button = button;
  }

  /**
   * Extension point handler for `toolbar.contentItems`.
   * Called by ToolbarPlugin.start() to collect the toolbar button (left section, after the
   * button of the reference plugin).
   * @returns {Array<{element: HTMLElement, section: 'left', order: number}>}
   */
  ['toolbar.contentItems']() {
    return [{ element: this.#button, section: 'left', order: 2 }];
  }

  /**
   * Extension point handler for `hello-world-test.greet`.
   * Called by other plugins via `app.invokePluginEndpoint('hello-world-test.greet', [msg])`.
   * @param {string} greeting
   * @returns {string}
   */
  ['hello-world-test.greet'](greeting) {
    this.getDependency('dialog').info(greeting || 'Hello!');
    return 'Greeting displayed';
  }
}
