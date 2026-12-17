/**
 * AI tools action "Correct OCR errors in PDF without review": lets the default language model correct the OCR
 * errors of the text layer of the open PDF, without running text recognition again. This is the
 * correction pass of text recognition on its own, e.g. to run it again after it was cancelled.
 *
 * The run is a job of the server (type `ocr.llm-correction`), whose progress widget the `jobs`
 * plugin shows. Cancelling it leaves the PDF unchanged. When it is finished, the corrected PDF is
 * loaded if the user still has the same documents open; otherwise the user is asked first.
 *
 * @import { PluginContext } from '../../modules/plugin-context.js'
 * @import { SlMenuItem } from '../../ui.js'
 * @import { ToolsMenuContribution } from '../../modules/contributions.js'
 */

import { Plugin } from '../../modules/plugin-base.js'
import ep from '../../extension-points.js'
import { notify } from '../../modules/sl-utils.js'
import { testLog } from '../../modules/test-log.js'
import { loadWhenFinished } from '../../modules/background-result.js'
import { OcrCancelledError } from '../../modules/ocr-errors.js'
import { t } from '../../modules/i18n.js'


/**
 * Escape text for use in the dialog's HTML message.
 * @param {string} text
 * @returns {string}
 */
function escapeHtml(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

class OcrCorrectionPlugin extends Plugin {
  /** @param {PluginContext} context */
  constructor(context) {
    super(context, { name: 'ocr-correction', deps: ['ocr', 'dialog', 'services', 'file-selection', 'inference-settings'] })
  }

  /** @type {SlMenuItem|null} */
  #menuItem = null

  /** stable_ids of the PDFs being corrected */
  #running = new Set()

  static extensionPoints = [ep.tools.menuItems];

  /**
   * Extension point handler for `ep.tools.menuItems`.
   * Called by ToolsPlugin.start(), after all plugins are installed, to collect the "Correct OCR errors in PDF without review" entry of the AI tools menu (OCR section).
   * Delegates to {@link OcrCorrectionPlugin#getToolsMenuItems}.
   * @returns {ToolsMenuContribution[]}
   */
  [ep.tools.menuItems]() {
    return this.getToolsMenuItems()
  }

  /**
   * The entries of this plugin in the task menus of the toolbar: the "Correct OCR errors in PDF without review" entry of the AI tools menu (OCR section).
   * @returns {ToolsMenuContribution[]}
   */
  getToolsMenuItems() {
    return [{ element: this.#createMenuItem(), section: 'ocr', order: 20 }]
  }

  async start() {
    this.#createMenuItem()
    this.#updateMenuItem()
  }

  /**
   * Create the menu item, once.
   * @returns {SlMenuItem}
   */
  #createMenuItem() {
    if (this.#menuItem) return this.#menuItem
    const item = /** @type {SlMenuItem} */ (document.createElement('sl-menu-item'))
    item.textContent = t('ocr-correction:menu_item')
    item.addEventListener('click', () => {
      this.run().catch(error => this.#fail(error))
    })
    this.#menuItem = item
    return item
  }

  onPdfChange() {
    this.#updateMenuItem()
  }

  /** Enable the menu item when a PDF is open. */
  #updateMenuItem() {
    if (!this.#menuItem) return
    const enabled = Boolean(this.state?.pdf)
    this.#menuItem.disabled = !enabled
    const tooltip = t('ocr-correction:menu_tooltip')
    this.#menuItem.title = enabled ? tooltip : `${tooltip} ${t('ocr-correction:requires_pdf')}`
  }

  /**
   * Confirm with the model's name, then correct the OCR errors of the open PDF in the background.
   * @returns {Promise<void>}
   */
  async run() {
    const stableId = this.state?.pdf
    if (!stableId) return
    if (this.#running.has(stableId)) {
      notify(t('ocr-correction:already_running'), 'primary', 'info-circle')
      return
    }
    const inferenceSettings = this.getDependency('inference-settings')
    const model = inferenceSettings.getDefaultModel()
    if (!model) {
      notify(t('ocr-correction:no_model'), 'warning', 'exclamation-triangle')
      return
    }
    const label = inferenceSettings.getModelLabel(model.providerId, model.modelId)
    const confirmed = await this.getDependency('dialog').confirm(
      t('ocr-correction:confirm.message', { model: escapeHtml(label) }),
      t('ocr-correction:confirm.title')
    )
    if (!confirmed) return

    const started = { pdf: this.state.pdf, xml: this.state.xml }
    this.#running.add(stableId)
    let result
    try {
      // the jobs plugin shows the progress widget of the job, whose cancel button cancels it
      result = await this.getDependency('ocr').correct(stableId)
    } catch (error) {
      if (error instanceof OcrCancelledError) {
        notify(t('ocr-correction:cancelled'), 'primary', 'info-circle')
        return
      }
      throw error
    } finally {
      this.#running.delete(stableId)
    }
    if (!result.changed) return
    await loadWhenFinished({
      started,
      current: { pdf: this.state.pdf, xml: this.state.xml },
      finishedMessage: t('ocr-correction:finished.message'),
      confirm: message => this.getDependency('dialog').confirm(message, t('ocr-correction:finished.title')),
      refreshFileList: () => this.getDependency('file-selection').reload({ refresh: true }),
      // the corrected PDF is a new PDF of the document, which no version is attached to yet (#944)
      load: () => this.getDependency('services').load({ pdf: result.stable_id, xml: null })
    })
  }

  /**
   * Show an error of the run.
   * @param {any} error
   */
  #fail(error) {
    const message = error?.message ?? String(error)
    notify(t('ocr-correction:failed', { message }), 'danger', 'exclamation-octagon', 10000)
    testLog('OCR_CORRECTION_FAILED', { message })
  }
}

export default OcrCorrectionPlugin
export { OcrCorrectionPlugin }
