/**
 * Tools action "Write text corrections to PDF": shows the corrections a reviewer made in the TEI
 * document compared with the OCR text layer of the PDF and writes them into the text layer through
 * the backend, which saves the updated TEI as a new version based on the corrected PDF. The new
 * version and the corrected PDF are then loaded. The dialog closes when the user confirms; the
 * write then runs in the background, shown by the progress widget of its job.
 *
 * {@link TextCorrectionsPlugin#writePages} writes only the corrections on some pages (the focus
 * action "Write text corrections to PDF" of the OCR review, see ocr-review.js): the open version is
 * attached to the corrected PDF instead of a new version being created, the backend records the
 * write in its revision history, and the editor and the viewer are updated in place. The dialog is
 * only shown if some changes cannot be written.
 *
 * The preview and the write run as a client job (type `ocr.text-corrections`) that is driven by the
 * request: the plugin submits the job and passes its id (`job_id`) to the route, which reports its
 * steps and the pages it has done to the job. The `jobs` plugin shows the job's progress widget;
 * its cancel button cancels the job, which makes the route stop at its next page or step and answer
 * 409 `cancelled`, without changing the PDF or the document. A write that has already stored its
 * result finishes as usual. The response of the route is the result; the plugin does not wait for
 * the job. If the request fails before the route takes the job, the plugin cancels the job.
 *
 * @import { ToolsMenuContribution } from '../../modules/contributions.js'
 * @import { PluginContext } from '../../modules/plugin-context.js'
 * @import { SlDialog, SlMenuItem } from '../../ui.js'
 * @import { textCorrectionsDialogPart } from './text-corrections-dialog.types.js'
 * @import { TextCorrectionsPreview, TextCorrectionsResult } from '../../modules/api-client-v1.js'
 * @import { UserData } from '../../modules/user-data.js'
 */

import { Plugin } from '../../modules/plugin-base.js'
import ep from '../../extension-points.js'
import { registerTemplate, createSingleFromTemplate } from '../../modules/ui-system.js'
import { notify } from '../../modules/sl-utils.js'
import { testLog } from '../../modules/test-log.js'
import { userHasReviewerRole } from '../../modules/acl-utils.js'
import { summarizePreview } from '../../modules/text-corrections.js'

export { summarizePreview }

await registerTemplate('text-corrections-dialog', new URL('./text-corrections-dialog.html', import.meta.url))
await registerTemplate('text-corrections-menu-item', new URL('./text-corrections-menu-item.html', import.meta.url))

/** Shown when the action is chosen while it runs */
const BUSY_MESSAGE = 'Text corrections are being written to the PDF. Please wait until this is finished.'

/** Shown when the document is open read-only */
const READ_ONLY_MESSAGE = 'The document is open read-only (it is edited in another session, or you cannot edit it). Text corrections can only be written from a document you are editing.'

/** Note of the dialog when the whole document is written */
const VERSION_NOTE = 'The corrections are written into a copy of the PDF, which the new version is attached to. This version and its PDF are not changed.'

/** Note of the dialog when the corrections of some pages are written */
const PAGES_NOTE = 'The corrections are written into a copy of the PDF, which this version is then attached to. Other versions keep their PDF.'

/** Title of the progress widget of loading the result */
const PROGRESS_TITLE = 'Writing text corrections to PDF'

/** Shown when the user cancelled the preview or the write */
const CANCELLED_MESSAGE = 'Writing the text corrections was cancelled. The PDF and the document are unchanged.'

/**
 * Whether an error of a preview or write request says that the user cancelled it.
 * @param {any} error
 * @returns {boolean}
 */
function isCancelledError(error) {
  return error?.statusCode === 409 && error?.detail?.code === 'cancelled'
}

/** Shown when the editor content could not be saved */
const UNSAVED_MESSAGE = 'The document has changes that could not be saved, for example because the XML is not well-formed. Fix and save the document before writing text corrections.'

class TextCorrectionsPlugin extends Plugin {
  /** @param {PluginContext} context */
  constructor(context) {
    super(context, { name: 'text-corrections', deps: ['client', 'progress', 'jobs', 'logger'], lazyDeps: ['file-selection', 'services', 'xmleditor'] })
  }

  static extensionPoints = [ep.tools.menuItems];

  /**
   * Extension point handler for `ep.tools.menuItems`.
   * Called by ToolsPlugin.start(), after all plugins are installed, to collect the "Write text corrections to PDF" entry of the Tools menu (PDF text layer section).
   * Delegates to {@link TextCorrectionsPlugin#getToolsMenuItems}.
   * @returns {ToolsMenuContribution[]}
   */
  [ep.tools.menuItems]() {
    return this.getToolsMenuItems()
  }

  /**
   * The entries of this plugin in the task menus of the toolbar: the "Write text corrections to PDF" entry of the Tools menu (PDF text layer section).
   * @returns {ToolsMenuContribution[]}
   */
  getToolsMenuItems() {
    return [{ element: this.#menuItem, section: 'text-layer', order: 10 }]
  }

  get #client() { return this.getDependency('client') }

  get #progress() { return this.getDependency('progress') }

  get #jobs() { return this.getDependency('jobs') }

  /** @type {SlDialog & textCorrectionsDialogPart} */
  #dialogUi = null

  /** @type {SlMenuItem} */
  #menuItem = null

  /** True while a preview or write request runs */
  #busy = false

  async install(state) {
    await super.install(state)
    this.#dialogUi = this.createUi(createSingleFromTemplate('text-corrections-dialog', document.body))
    this.#menuItem = /** @type {SlMenuItem} */ (createSingleFromTemplate('text-corrections-menu-item'))
    this.#menuItem.addEventListener('click', () => {
      this.run().catch(error => this.#fail(error))
    })
  }

  async start() {
    this.#updateMenuItem()
  }

  /** @param {UserData|null} _newUser */
  onUserChange(_newUser) {
    this.#updateMenuItem()
  }

  onXmlChange() {
    this.#updateMenuItem()
  }

  /** Show the item for reviewers, enable it when a TEI document is open. */
  #updateMenuItem() {
    if (!this.#menuItem) return
    this.#menuItem.style.display = userHasReviewerRole(this.state?.user ?? null) ? '' : 'none'
    this.#menuItem.disabled = !this.state?.xml
  }

  /**
   * Preview the corrections of the open document and, after confirmation, write them and load the
   * new version.
   * @returns {Promise<void>}
   */
  async run() {
    const stableId = this.state.xml
    if (!stableId) return
    if (this.#busy) {
      notify(BUSY_MESSAGE, 'primary', 'info-circle')
      return
    }
    if (this.state.editorReadOnly) {
      notify(READ_ONLY_MESSAGE, 'warning', 'lock')
      testLog('TEXT_CORRECTIONS_REFUSED', { reason: 'read-only' })
      return
    }
    this.#busy = true
    try {
      const preview = await this.#preview(stableId)
      if (!preview) return
      testLog('TEXT_CORRECTIONS_PREVIEW', {
        corrections: preview.corrections.length,
        unwritable: preview.unwritable.length,
        reason: preview.reason ?? null
      })
      const choice = await this.#showDialog(preview, stableId)
      if (!choice) return
      const result = await this.#write(stableId, choice.skipUnwritable, null)
      if (result) await this.#loadResult(result)
    } finally {
      this.#busy = false
    }
  }

  /**
   * Write the corrections on the given pages of the open document into the PDF, without creating
   * a new version: the open version is attached to the corrected PDF, which the viewer then shows.
   * Writes without asking unless some changes cannot be written; then the dialog asks to skip them.
   * @param {number[]} pages - 0-based page indices of the PDF
   * @returns {Promise<'written'|'nothing'|'failed'>} 'nothing' if there is nothing to write on
   *   these pages, 'failed' if the corrections were not written for another reason (including
   *   that the user cancelled)
   */
  async writePages(pages) {
    const stableId = this.state.xml
    if (!stableId) return 'failed'
    if (this.#busy) {
      notify(BUSY_MESSAGE, 'primary', 'info-circle')
      return 'failed'
    }
    if (this.state.editorReadOnly) {
      notify(READ_ONLY_MESSAGE, 'warning', 'lock')
      testLog('TEXT_CORRECTIONS_REFUSED', { reason: 'read-only' })
      return 'failed'
    }
    this.#busy = true
    try {
      const preview = await this.#preview(stableId, pages)
      if (!preview) return 'failed'
      testLog('TEXT_CORRECTIONS_PREVIEW', {
        corrections: preview.corrections.length,
        unwritable: preview.unwritable.length,
        reason: preview.reason ?? null,
        pages
      })
      /** @type {TextCorrectionsResult|null} */
      let result
      if (preview.reason) {
        notify(summarizePreview(preview).text, 'warning', 'exclamation-triangle')
        return 'nothing'
      } else if (preview.unwritable.length) {
        const choice = await this.#showDialog(preview, stableId, pages)
        if (!choice) return 'failed'
        result = await this.#write(stableId, choice.skipUnwritable, pages)
      } else {
        result = await this.#write(stableId, false, pages)
      }
      if (!result) return 'failed'
      await this.#loadResult(result)
      return 'written'
    } finally {
      this.#busy = false
    }
  }

  /**
   * Run a request of a text corrections job: submit the job, which the `jobs` plugin shows as a
   * progress widget, and call the route with its id. The route finishes the job with the request.
   * The plugin waits for the job only so that its error is not notified a second time (the error of
   * the route is reported by the caller). Unless the request finished the job (success, or the
   * route's answer to the user's cancel), the job is cancelled in `finally`: this finishes a job
   * that the route has not taken (e.g. after a validation error), and does nothing to a job that is
   * finished. If this fails too, the server cancels the job after UNCLAIMED_CLIENT_JOB_MAX_AGE.
   * @template T
   * @param {string} stableId
   * @param {'preview'|'apply'} mode
   * @param {(jobId: string) => Promise<T>} request - Calls the route with the job id
   * @returns {Promise<T>}
   */
  async #runJob(stableId, mode, request) {
    const jobs = this.#jobs
    const job = await jobs.submit('ocr.text-corrections', { stable_id: stableId, mode })
    jobs.wait(job.id).catch(() => {})
    let finished = false
    try {
      const result = await request(job.id)
      finished = true
      return result
    } catch (error) {
      // the route finishes its job as cancelled when the user cancelled it
      finished = isCancelledError(error)
      throw error
    } finally {
      if (!finished) {
        await jobs.cancel(job.id).catch(cancelError => {
          this.getDependency('logger').warn(`Could not cancel text corrections job ${job.id}: ${cancelError}`)
        })
      }
    }
  }

  /** Tell the user that the preview or the write was cancelled. */
  #notifyCancelled() {
    notify(CANCELLED_MESSAGE, 'primary', 'info-circle')
    testLog('TEXT_CORRECTIONS_CANCELLED', {})
  }

  /**
   * Write the corrections as a job, whose progress widget cancels the write.
   * @param {string} stableId
   * @param {boolean} skipUnwritable
   * @param {number[]|null} pages - Only the corrections on these pages; null for the whole document
   * @returns {Promise<TextCorrectionsResult|null>} The result, or null if the user cancelled the write
   */
  async #write(stableId, skipUnwritable, pages) {
    testLog('TEXT_CORRECTIONS_WRITING', { stableId, pages })
    try {
      return await this.#runJob(stableId, 'apply', jobId => this.#client.apiClient.ocrTextCorrectionsApply({ stable_id: stableId, skip_unwritable: skipUnwritable, job_id: jobId, pages }))
    } catch (error) {
      if (isCancelledError(error)) {
        this.#notifyCancelled()
        return null
      }
      throw error
    }
  }

  /**
   * Save the document and find the corrections that can be written, as a job.
   * @param {string} stableId
   * @param {number[]|null} [pages] - Only the corrections on these pages; null for the whole document
   * @returns {Promise<TextCorrectionsPreview|null>} The preview, or null if the document could not
   *   be saved or the user cancelled
   */
  async #preview(stableId, pages = null) {
    testLog('TEXT_CORRECTIONS_PROGRESS', { step: 'preview' })
    try {
      const xmlEditor = this.getDependency('xmleditor')
      await xmlEditor.saveIfDirty()
      // the preview and the write use the stored document: refuse if the editor content is not it
      if (xmlEditor.isDirty() || !xmlEditor.getXmlTree()) {
        notify(UNSAVED_MESSAGE, 'warning', 'exclamation-triangle')
        testLog('TEXT_CORRECTIONS_REFUSED', { reason: 'unsaved' })
        return null
      }
      return await this.#runJob(stableId, 'preview', jobId => this.#client.apiClient.ocrTextCorrectionsPreview({ stable_id: stableId, job_id: jobId, pages }))
    } catch (error) {
      if (isCancelledError(error)) {
        this.#notifyCancelled()
        return null
      }
      throw error
    }
  }

  /**
   * Fill and show the dialog, and wait until the user confirms or closes it. The dialog closes when
   * the user confirms, so that the window is not blocked while the corrections are written; the
   * caller then writes them as a job (see `#write`), whose progress widget shows the write.
   * @param {TextCorrectionsPreview} preview
   * @param {string} stableId
   * @param {number[]|null} [pages] - Only the corrections on these pages; null for the whole document
   * @returns {Promise<{skipUnwritable: boolean}|null>} The user's choice, or null if the user did
   *   not confirm
   */
  async #showDialog(preview, stableId, pages = null) {
    const dlg = this.#dialogUi
    const summary = summarizePreview(preview)
    dlg.summary.textContent = summary.text
    fillList(dlg.correctionsSection.corrections, preview.corrections.map(c => `Page ${c.page + 1} · ${c.old} → ${c.new || "(removed)"}`))
    dlg.correctionsSection.style.display = preview.corrections.length ? '' : 'none'
    fillList(dlg.unwritableSection.unwritable, preview.unwritable.map(u => {
      const tei = u.tei_text ? ` → ${u.tei_text}` : ''
      return `Page ${u.page + 1} · ${u.layer_text}${tei} (${u.reason})`
    }))
    dlg.unwritableSection.style.display = preview.unwritable.length ? '' : 'none'
    dlg.unwritableSection.skipUnwritable.checked = false
    dlg.unwritableSection.skipUnwritable.style.display = summary.needsSkip ? '' : 'none'
    dlg.write.style.display = summary.canApply ? '' : 'none'
    dlg.write.disabled = summary.needsSkip
    dlg.versionNote.textContent = pages ? PAGES_NOTE : VERSION_NOTE

    const skipBox = dlg.unwritableSection.skipUnwritable
    const controller = new AbortController()
    const { signal } = controller
    skipBox.addEventListener('sl-change', () => { dlg.write.disabled = !skipBox.checked }, { signal })
    dlg.show()
    testLog('TEXT_CORRECTIONS_DIALOG_OPENED', { stableId, canApply: summary.canApply, needsSkip: summary.needsSkip })
    try {
      return await new Promise(resolve => {
        dlg.addEventListener('sl-request-close', () => resolve(null), { signal })
        dlg.close.addEventListener('click', () => resolve(null), { signal })
        dlg.write.addEventListener('click', () => {
          if (dlg.write.disabled) return
          resolve({ skipUnwritable: skipBox.checked })
        }, { signal })
      })
    } finally {
      controller.abort()
      dlg.hide()
    }
  }

  /**
   * Load the new version created by the backend, with the corrected PDF.
   * @param {TextCorrectionsResult} result
   * @returns {Promise<void>}
   */
  async #loadResult(result) {
    if (result.new_version === false) {
      await this.#loadPageResult(result)
      return
    }
    const progressId = `text-corrections-load-${result.tei_stable_id}`
    this.#progress.show(progressId, { title: PROGRESS_TITLE, label: 'Loading the new version and the corrected PDF…', value: null, cancellable: false })
    try {
      await this.getDependency('file-selection').reload({ refresh: true })
      // passing the PDF reloads it in the viewer, although its stable_id did not change
      await this.getDependency('services').load({ pdf: result.pdf_stable_id, xml: result.tei_stable_id })
      notify('Corrections written to the PDF. You are now editing a new version based on the corrected PDF.', 'success', 'check-circle')
      testLog('TEXT_CORRECTIONS_APPLIED', { newFileId: result.tei_stable_id, pdf: result.pdf_stable_id, corrections: result.corrections })
    } catch (error) {
      const reason = /** @type {Error} */ (error)?.message ?? String(error)
      notify(`The corrections were written to the PDF and a new version based on the corrected PDF was created, but it could not be opened (${reason}). Open the newest version of the document from the file selection.`, 'danger', 'exclamation-octagon', 15000)
      testLog('TEXT_CORRECTIONS_FAILED', { message: reason, afterApply: true })
    } finally {
      this.#progress.hide(progressId)
    }
  }

  /**
   * Show the version updated by writing the corrections of some pages, which is still the open
   * one, and the corrected PDF it is now attached to.
   * @param {TextCorrectionsResult} result
   * @returns {Promise<void>}
   */
  async #loadPageResult(result) {
    const progressId = `text-corrections-load-${result.tei_stable_id}`
    this.#progress.show(progressId, { title: PROGRESS_TITLE, label: 'Loading the corrected PDF…', value: null, cancellable: false })
    try {
      const xmlEditor = this.getDependency('xmleditor')
      // the editor keeps its position and folds; if the changes cannot be applied, the version is loaded again
      const applied = this.state.xml === result.tei_stable_id && await xmlEditor.applyRemoteContent(result.xml)
      await this.getDependency('file-selection').reload({ refresh: true })
      const services = this.getDependency('services')
      if (applied) {
        xmlEditor.markAsClean()
        await services.showPdf(result.pdf_stable_id)
      } else {
        await services.load({ pdf: result.pdf_stable_id, xml: result.tei_stable_id })
      }
      notify(`${result.corrections} correction${result.corrections === 1 ? '' : 's'} written to the PDF.`, 'success', 'check-circle')
      testLog('TEXT_CORRECTIONS_APPLIED', { newFileId: result.tei_stable_id, pdf: result.pdf_stable_id, corrections: result.corrections, newVersion: false })
    } catch (error) {
      const reason = /** @type {Error} */ (error)?.message ?? String(error)
      notify(`The corrections were written to the PDF, but the corrected PDF could not be shown (${reason}). Open the document again from the file selection.`, 'danger', 'exclamation-octagon', 15000)
      testLog('TEXT_CORRECTIONS_FAILED', { message: reason, afterApply: true })
    } finally {
      this.#progress.hide(progressId)
    }
  }

  /**
   * Show an error of a request, with the line numbers of a feature-file mismatch (422).
   * @param {any} error
   */
  #fail(error) {
    const lines = error?.detail?.lines
    let message = error?.message ?? String(error)
    if (Array.isArray(lines) && lines.length) message += ` (lines: ${lines.join(', ')})`
    notify(message, 'danger', 'exclamation-octagon', 10000)
    testLog('TEXT_CORRECTIONS_FAILED', { message })
  }
}

/**
 * Replace the items of a list.
 * @param {HTMLElement} list
 * @param {string[]} texts
 */
function fillList(list, texts) {
  list.replaceChildren(...texts.map(text => {
    const li = document.createElement('li')
    li.textContent = text
    return li
  }))
}

export default TextCorrectionsPlugin
export { TextCorrectionsPlugin }
