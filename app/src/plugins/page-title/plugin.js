/**
 * The browser tab title. Renders `state.titleTemplate` with slot values that plugins contribute
 * through `ep.title.updateSlots` (e.g. the XML editor's unsaved/blocked marker). The `appTitle`
 * slot is the initial document title, the `username` slot follows `state.user`.
 */

/**
 * @import { ApplicationState } from '../../state.js'
 * @import { PluginContext } from '../../modules/plugin-context.js'
 */

import { Plugin } from '../../modules/plugin-base.js'
import ep from '../../extension-points.js'
import { renderTitleTemplate } from '../../modules/browser-utils.js'

class PageTitlePlugin extends Plugin {
  static extensionPoints = [ep.title.updateSlots];

  /** @type {Record<string, string>} */
  #titleSlots = { appTitle: document.title, status: '', username: '' }

  /** @param {PluginContext} context */
  constructor(context) {
    super(context, { name: 'page-title', deps: [] })
  }

  /**
   * @param {ApplicationState} state
   */
  async install(state) {
    await super.install(state)
    this.updateSlots({ username: state.user?.username ?? '' })
  }

  /**
   * @param {ApplicationState['user']} user
   */
  onUserChange(user) {
    this.updateSlots({ username: user?.username ?? '' })
  }

  /**
   * Extension point handler for `ep.title.updateSlots`.
   * Called by any plugin that contributes part of the title (e.g. XmlEditorPlugin for the
   * unsaved/blocked status marker).
   * Delegates to {@link PageTitlePlugin#updateSlots}.
   * @param {Record<string, string>} slots
   * @returns {void}
   */
  [ep.title.updateSlots](slots) {
    this.updateSlots(slots)
  }

  /**
   * Merges the given slot values into the title and re-renders `document.title`. Slot names not
   * present in the current template are ignored.
   * @param {Record<string, string>} slots
   */
  updateSlots(slots) {
    Object.assign(this.#titleSlots, slots)
    const title = renderTitleTemplate(this.state?.titleTemplate, this.#titleSlots)
    if (document.title !== title) document.title = title
  }
}

export default PageTitlePlugin
