/**
 * AI tools action "Find OCR errors": reviews the open TEI document page window by page window
 * with an LLM through the backend and shows the suggested corrections as diagnostics, each with a
 * "Propose fix" action that opens the merge view. In focus mode, the "OCR auto-corrections" button
 * reviews the pages of the focused node without asking (the review of the whole document asks for
 * confirmation). Once that review found errors, the button of the node becomes "Write text
 * corrections to PDF", which writes the corrections on these pages into the PDF without creating a
 * new version (see TextCorrectionsPlugin#writePages); afterwards the node gets "OCR
 * auto-corrections" again. The corrections of the whole document are written to the PDF with
 * Tools > Write text corrections to PDF (see text-corrections.js). Each accepted correction
 * is recorded in the document history (`teiHeader/revisionDesc`) by the user, naming the model that
 * suggested it; the corrections accepted one after another share one change. This covers fixes
 * accepted in the merge view ("Propose fix") and fixes applied in the diagnostics drawer.
 *
 * Requires the line layout of the document (`GET /api/v1/files/{stable_id}/layout`), which only
 * zone documents with a layout provider have.
 *
 * The review runs as the client job `ocr.llm-review`, whose progress widget the `jobs` plugin
 * shows. The findings of each page window are saved as step `window-<index>`; after a reload, the
 * job is resumed (`jobs.resume`) with the saved findings, and only the remaining windows are
 * reviewed. A resume is discarded if the XML of the document is no longer the one reviewed
 * (`xml_file_id`, its content hash).
 *
 * A page window whose request fails for a passing reason (the model does not answer in time, the
 * provider or a proxy fails, the network is down) is requested again after the delays of
 * {@link OcrReviewPlugin#retryDelays}, then page by page. Pages that still fail are skipped and
 * named when the review ends, so that one slow answer does not lose the run. The run stops after
 * {@link MAX_FAILED_WINDOWS_IN_A_ROW} windows failed in a row, since the provider is then likely
 * down. Errors that a retry does not fix (4xx: no access, no key, rate limit) stop it at once.
 *
 * @import { PluginContext } from '../../modules/plugin-context.js'
 * @import { Job, OcrReviewRequest, OcrReviewResponse } from '../../modules/api-client-v1.js'
 * @import { JobRun } from '../../modules/job-client.js'
 * @import { JobResumeContribution } from '../jobs/plugin.js'
 * @import { SlMenuItem } from '../../ui.js'
 * @import { ToolsMenuContribution } from '../../modules/contributions.js'
 * @import { Finding } from '../../modules/llm-findings.js'
 * @import { OcrCorrectionsRecord } from '../../modules/tei-utils.js'
 * @import { MergeViewHideEventData } from '../../modules/xmleditor.js'
 * @import { FixableDiagnostic } from '../../modules/lint-utils.js'
 * @import { FocusAction } from '../../modules/codemirror/focus-mode.js'
 */

import { Plugin } from '../../modules/plugin-base.js'
import { notify } from '../../modules/sl-utils.js'
import { testLog } from '../../modules/test-log.js'
import { FindingsDisplay, buildModifiedText } from '../../modules/llm-findings.js'
import { SessionStorage } from '../../modules/session-storage.js'
import * as lintUtils from '../../modules/lint-utils.js'
import { getRevisionStatus, recordOcrCorrections } from '../../modules/tei-utils.js'
import { prettyPrintXmlDom } from '../../modules/xml-utils.js'
import { JobCancelledError } from '../../modules/job-client.js'
import { sha256Hex } from '../../modules/sha256.js'
import ep from '../../extension-points.js'
import { t } from '../../modules/i18n.js'

/** Diagnostic source tag identifying this plugin's diagnostics */
const SOURCE = 'ocr-review'

/** The client job type of a review (registered in fastapi_app/lib/ocr/job_types.py) */
const JOB_TYPE = 'ocr.llm-review'

/** Milliseconds a resumed review waits for the reviewed document to be loaded */
const RESUME_LOAD_TIMEOUT = 20000

/** Page windows that may fail one after another before the review stops */
const MAX_FAILED_WINDOWS_IN_A_ROW = 3

/**
 * The parameters of an `ocr.llm-review` job. The XML is not among them: it is read from the
 * editor, also when the job is resumed.
 * @typedef {Object} OcrReviewJobParams
 * @property {string} stable_id - The TEI document
 * @property {string} xml_file_id - The content hash (SHA-256, hex) of the reviewed XML, checked on resume
 * @property {string} provider_id - The provider of the model
 * @property {string} model_id - The model
 * @property {string} [scope] - The XML of the node whose pages are reviewed; the whole document without it
 * @property {string} [xpath] - The XPath of that node
 */

/**
 * The saved result of the step of a page window.
 * @typedef {Object} OcrReviewWindowResult
 * @property {Finding[]} findings
 * @property {number} [window_count]
 * @property {number[]} [skipped_pages] - The pages (1-based) that could not be reviewed
 * @property {boolean} [skipped] - Whether (part of) the window could not be reviewed
 * @property {string} [error] - Why, if pages were skipped
 */

/** A page window of a review failed */
class ReviewWindowError extends Error {
  /**
   * @param {unknown} cause - The error of the request
   * @param {number} index - The 0-based index of the page window
   */
  constructor(cause, index) {
    super(/** @type {Error} */ (cause)?.message ?? String(cause))
    this.name = 'ReviewWindowError'
    this.index = index
  }
}

/**
 * The content hash (SHA-256, hex) of the XML, which is the file id of the XML as stored. Uses the
 * Web Crypto API if the page is a secure context.
 * @param {string} xml
 * @returns {Promise<string>}
 */
async function contentHash(xml) {
  if (!globalThis.crypto?.subtle) return sha256Hex(xml)
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(xml))
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('')
}


/**
 * "Page 5" or "Pages 5, 6", for the messages about skipped pages.
 * @param {number[]} pages - 1-based page numbers
 * @returns {string}
 */
function pageList(pages) {
  const sorted = [...new Set(pages)].sort((a, b) => a - b)
  return t('ocr-review:page_list', { count: sorted.length, pages: sorted.join(', ') })
}

/**
 * Escape text for use in the dialog's HTML message.
 * @param {string} text
 * @returns {string}
 */
function escapeHtml(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

class OcrReviewPlugin extends Plugin {
  /** @param {PluginContext} context */
  constructor(context) {
    super(context, { name: 'ocr-review', deps: ['client', 'xmleditor', 'logger', 'dialog', 'jobs', 'inference-settings', 'text-corrections'] })
  }

  static extensionPoints = [ep.jobs.resume, ep.tools.menuItems];

  /**
   * Extension point handler for `ep.tools.menuItems`.
   * Called by ToolsPlugin.start(), after all plugins are installed, to collect the "Find OCR errors" entry of the AI tools menu (OCR section).
   * Delegates to {@link OcrReviewPlugin#getToolsMenuItems}.
   * @returns {ToolsMenuContribution[]}
   */
  [ep.tools.menuItems]() {
    return this.getToolsMenuItems()
  }

  /**
   * The entries of this plugin in the task menus of the toolbar: the "Find OCR errors" entry of the AI tools menu (OCR section).
   * @returns {ToolsMenuContribution[]}
   */
  getToolsMenuItems() {
    return [{ element: this.#createMenuItem(), section: 'ocr', order: 10 }]
  }

  /**
   * Create the menu item, once.
   * @returns {SlMenuItem}
   */
  #createMenuItem() {
    if (this.#menuItem) return this.#menuItem
    const item = /** @type {SlMenuItem} */ (document.createElement('sl-menu-item'))
    item.textContent = t('ocr-review:menu_item')
    item.disabled = true
    item.addEventListener('click', () => {
      this.run({ wholeDocument: true }).catch(error => this.#fail(error))
    })
    this.#menuItem = item
    return item
  }

  /**
   * Extension point handler for `ep.jobs.resume`.
   * Called by JobsPlugin after login (also after a reload) to resume interrupted client jobs.
   * Delegates to {@link OcrReviewPlugin#getResumeContribution}.
   * @returns {JobResumeContribution}
   */
  [ep.jobs.resume]() { return this.getResumeContribution() }

  /**
   * The contribution that resumes interrupted `ocr.llm-review` jobs.
   * @returns {JobResumeContribution}
   */
  getResumeContribution() {
    return { type: JOB_TYPE, resume: (job) => this.#resume(job) }
  }

  get #client() { return this.getDependency('client') }

  /** @type {SlMenuItem|null} */
  #menuItem = null

  /** @type {FindingsDisplay|null} */
  #display = null

  /** Why the open document cannot be reviewed (no layout); null if it can */
  #layoutMissing = /** @type {string|null} */ (null)

  /** True once the layout of the open document is known to be there */
  #layoutOk = false

  /** True while a review runs */
  #busy = false

  /**
   * Milliseconds to wait before each repeated request of a page window that failed for a passing
   * reason; a window is requested `retryDelays.length + 1` times, then page by page (each page
   * twice). Tests shorten them.
   * @type {number[]}
   */
  retryDelays = [10000, 30000]

  /**
   * The fix shown in the merge view: the document it was proposed for, its text before and the
   * model that suggested it. `shown` is set once the merge view shows it.
   * @type {{stableId: string, before: string, model: string|null, shown: boolean}|null}
   */
  #pendingFix = null

  /**
   * Per document (stable_id): the revision change that records the corrections accepted in this
   * session, which later corrections update while it is the last change.
   * @type {Map<string, OcrCorrectionsRecord>}
   */
  #recorded = new Map()

  /**
   * The buttons shown on the focused node in the XML editor's focus mode, built on first use since
   * their texts are translated
   * @type {{focus: FocusAction, focusBusy: FocusAction, write: FocusAction, writeBusy: FocusAction}|null}
   */
  #focusActions = null

  /**
   * Returns the buttons of the focused node: `focus` finds OCR errors, `write` is shown instead on a
   * node whose pages were reviewed and not yet written to the PDF, and the `*Busy` variants are
   * shown disabled while a review or a write runs.
   * @returns {{focus: FocusAction, focusBusy: FocusAction, write: FocusAction, writeBusy: FocusAction}}
   */
  #getFocusActions() {
    if (this.#focusActions) return this.#focusActions
    /** @type {FocusAction} */
    const focus = {
      label: t('ocr-review:focus_action.label'),
      title: t('ocr-review:focus_action.title'),
      run: () => { this.run().catch(error => this.#fail(error)) }
    }
    /** @type {FocusAction} */
    const write = {
      label: t('ocr-review:write_action.label'),
      title: t('ocr-review:write_action.title'),
      run: () => { this.#writeUnit().catch(error => this.#failWrite(error)) }
    }
    this.#focusActions = {
      focus,
      focusBusy: { ...focus, disabled: true, busy: true, title: t('ocr-review:focus_action.busy') },
      write,
      writeBusy: { ...write, disabled: true, busy: true, title: t('ocr-review:write_action.busy') }
    }
    return this.#focusActions
  }

  /**
   * Per document (stable_id): the nodes (XPath) whose pages a review found errors in and whose
   * corrections have not been written to the PDF yet, with these pages (0-based).
   * @type {Map<string, Map<string, number[]>>}
   */
  #unwrittenUnits = new Map()

  /** True while the corrections of a node are written */
  #writing = false

  async start() {
    this.#createMenuItem()

    const xmlEditor = this.getDependency('xmleditor')
    this.#display = new FindingsDisplay({
      source: SOURCE,
      getXmleditor: () => this.getDependency('xmleditor'),
      getLintUtils: () => lintUtils,
      sessionStorage: new SessionStorage(SOURCE),
      proposeFix: (finding, from, to) => this.#proposeFix(finding, from, to),
      getDocId: () => this.state?.xml || null
    })
    this.#display.attach()
    this.#display.restore(this.state?.xml || null)
    xmlEditor.on('editorReady', () => this.#updateMenuState())
    xmlEditor.on('editorHideMergeView', (/** @type {MergeViewHideEventData} */ data) => this.#onMergeViewHidden(data))
    lintUtils.addFixListener(fixed => this.#onFixesApplied(fixed))
    this.#updateMenuState()
    await this.#checkLayout()
  }

  /**
   * A different document is loaded: keep the findings of the previous one in the session cache and
   * restore those of the new one.
   * @param {string|null} [_doc]
   */
  async onXmlChange(_doc) {
    this.#writing = false
    this.#display?.switchDocument(this.state?.xml || null)
    this.#layoutOk = false
    this.#layoutMissing = null
    this.#updateMenuState()
    await this.#checkLayout()
  }

  /**
   * Find out whether the open document has a line layout and update the menu item.
   * @returns {Promise<void>}
   */
  async #checkLayout() {
    const stableId = this.state?.xml || null
    let ok = false
    let missing = null
    if (stableId) {
      try {
        const layout = await this.#client.apiClient.filesGetLayout(stableId)
        ok = layout.status === 'ok'
        if (!ok) missing = layout.message || t('ocr-review:layout_missing')
      } catch (error) {
        missing = t('ocr-review:layout_failed', { error: /** @type {Error} */ (error)?.message ?? String(error) })
      }
    }
    if (this.state?.xml !== stableId) return
    this.#layoutOk = ok
    this.#layoutMissing = missing
    this.#updateMenuState()
  }

  /**
   * The focused node changed: show the button that fits it.
   * @param {string|null} [_xpath]
   */
  onXpathChange(_xpath) {
    this.#updateMenuState()
  }

  /**
   * The pages of the focused node if a review found errors on them that have not been written to
   * the PDF yet.
   * @returns {number[]|null}
   */
  #unwrittenPages() {
    const stableId = this.state?.xml
    const xpath = this.state?.xpath
    if (!stableId || !xpath) return null
    return this.#unwrittenUnits.get(stableId)?.get(xpath) ?? null
  }

  /**
   * The button of the focused node: "Write text corrections to PDF" if its pages were reviewed
   * and not written yet, otherwise "OCR auto-corrections"; disabled while a review or a write runs.
   * @returns {FocusAction}
   */
  #currentFocusAction() {
    const actions = this.#getFocusActions()
    if (this.#writing) return actions.writeBusy
    if (this.#busy) return actions.focusBusy
    return this.#unwrittenPages() ? actions.write : actions.focus
  }

  /**
   * Enable the menu item and the focus action when a document with a layout is open; while a
   * review runs, both are disabled.
   */
  #updateMenuState() {
    if (!this.#menuItem) return
    const enabled = Boolean(this.state?.xml) && this.#layoutOk
    this.#menuItem.disabled = !enabled || this.#busy
    const tooltip = t('ocr-review:menu_tooltip')
    this.#menuItem.title = enabled ? tooltip : `${tooltip} ${this.#layoutMissing ?? t('ocr-review:requires_document')}`
    try {
      this.getDependency('xmleditor').setFocusAction(SOURCE, enabled ? this.#currentFocusAction() : null)
    } catch {
      // the editor is not ready yet: editorReady calls again
    }
  }

  /**
   * Write the corrections on the pages of the focused node into the PDF. Afterwards, or if there
   * is nothing to write, the node gets the "OCR auto-corrections" button again.
   * @returns {Promise<void>}
   */
  async #writeUnit() {
    const stableId = this.state?.xml
    const xpath = this.state?.xpath
    const pages = this.#unwrittenPages()
    if (!stableId || !xpath || !pages || this.#writing) return
    this.#writing = true
    this.#updateMenuState()
    try {
      const status = await this.getDependency('text-corrections').writePages(pages)
      if (status !== 'failed') this.#unwrittenUnits.get(stableId)?.delete(xpath)
      testLog('OCR_UNIT_WRITE_DONE', { stableId, xpath, pages, status })
    } finally {
      this.#writing = false
      this.#updateMenuState()
    }
  }

  /**
   * Show an error of writing the corrections of a node.
   * @param {any} error
   */
  #failWrite(error) {
    const lines = error?.detail?.lines
    let message = error?.message ?? String(error)
    if (Array.isArray(lines) && lines.length) message += ` (${t('ocr-review:error_lines', { lines: lines.join(', ') })})`
    notify(t('ocr-review:write_failed', { message }), 'danger', 'exclamation-octagon', 10000)
    testLog('TEXT_CORRECTIONS_FAILED', { message })
  }

  /**
   * Open the merge view showing only the given finding's change.
   * @param {Finding} finding
   * @param {number} from
   * @param {number} to
   * @returns {Promise<void>}
   */
  async #proposeFix(finding, from, to) {
    const xmlEditor = this.getDependency('xmleditor')
    const modified = buildModifiedText(xmlEditor.getView().state.doc.toString(), from, to, finding)
    if (modified === null) {
      notify(t('ocr-review:finding_outdated'), 'warning', 'exclamation-triangle')
      return
    }
    const pending = { stableId: this.state?.xml || '', before: xmlEditor.getView().state.doc.toString(), model: finding.model ?? null, shown: false }
    this.#pendingFix = pending
    try {
      await xmlEditor.showMergeView(modified)
      pending.shown = true
    } catch (error) {
      if (this.#pendingFix === pending) this.#pendingFix = null
      notify(t('ocr-review:show_fix_failed', { error: /** @type {Error} */ (error).message }), 'danger', 'exclamation-octagon')
    }
  }

  /**
   * The merge view was closed. If it showed a fix of this plugin and the document changed, the fix
   * was accepted (wholly or in part): record it in the document history.
   * @param {MergeViewHideEventData} data
   */
  #onMergeViewHidden(data) {
    const pending = this.#pendingFix
    // a merge view replaced while showing the fix is that of another plugin or another fix
    if (!pending?.shown) return
    this.#pendingFix = null
    if (data?.replaced) return
    const xmlEditor = this.getDependency('xmleditor')
    if (this.state?.xml !== pending.stableId || xmlEditor.getView().state.doc.toString() === pending.before) return
    this.#recordAcceptedFixes(pending.stableId, [pending.model])
  }

  /**
   * Fixes of diagnostics were applied without the merge view (diagnostics drawer): record those of
   * this plugin. Called before the fixes are dispatched; the recording waits for the editor sync.
   * @param {FixableDiagnostic[]} fixed
   */
  #onFixesApplied(fixed) {
    const own = fixed.filter(d => d.source === SOURCE)
    const stableId = this.state?.xml
    if (!own.length || !stableId || !this.#display) return
    const findings = this.#display.findings
    const models = own.map(d => findings.find(f => f.rationale === d.message && f.new === d.replacement)?.model ?? null)
    this.#recordAcceptedFixes(stableId, models)
  }

  /**
   * Record accepted OCR corrections in the revision history of the open document, notifying the
   * user if that fails.
   * @param {string} stableId - The document the corrections were accepted in
   * @param {(string|null)[]} models - Per correction, the name of the model that suggested it
   */
  #recordAcceptedFixes(stableId, models) {
    // one at a time, so that each sees the change of the previous one
    this.#recording = this.#recording.then(() => this.#recordFixes(stableId, models)).catch(error => {
      notify(t('ocr-review:record_failed', { error: /** @type {Error} */ (error)?.message ?? String(error) }), 'warning', 'exclamation-triangle')
    })
  }

  /** The recording in progress */
  #recording = Promise.resolve()

  /**
   * Record accepted OCR corrections in the revision history of the open document.
   * @param {string} stableId - The document the corrections were accepted in
   * @param {(string|null)[]} models - Per correction, the name of the model that suggested it
   * @returns {Promise<void>}
   */
  async #recordFixes(stableId, models) {
    const xmlEditor = this.getDependency('xmleditor')
    await xmlEditor.syncIfChanged()
    if (this.state?.xml !== stableId) return
    const xmlDoc = xmlEditor.getXmlTree()
    if (!xmlDoc || !xmlEditor.isSynced()) {
      throw new Error('the XML in the editor is not well-formed')
    }
    const user = this.state?.user
    if (!user) throw new Error('no user is logged in')
    const record = recordOcrCorrections(xmlDoc, {
      persId: user.username,
      fullName: user.fullname,
      status: getRevisionStatus(xmlDoc) || 'draft',
      count: models.length,
      models,
      previous: this.#recorded.get(stableId) ?? null
    })
    this.#recorded.set(stableId, record)
    prettyPrintXmlDom(xmlDoc, 'teiHeader')
    await xmlEditor.updateEditorFromXmlTree()
    testLog('OCR_CORRECTION_RECORDED', { stableId, count: record.count, when: record.when })
  }

  /**
   * Confirm with the model's name, then review the document page window by page window as a
   * client job (see {@link OcrReviewPlugin#review}).
   * @param {{wholeDocument?: boolean}} [options] wholeDocument reviews the whole document even
   *   while node navigation has selected a node (the Tools menu item)
   * @returns {Promise<void>}
   */
  async run(options = {}) {
    const stableId = this.state?.xml
    if (!stableId || !this.#display) return
    if (this.#busy) {
      notify(t('ocr-review:already_running'), 'primary', 'info-circle')
      return
    }
    const inferenceSettings = this.getDependency('inference-settings')
    const model = inferenceSettings.getDefaultModel()
    if (!model) {
      notify(t('ocr-review:no_model'), 'warning', 'exclamation-triangle')
      return
    }
    const xpath = options.wholeDocument ? null : (this.state?.xpath || null)
    const label = inferenceSettings.getModelLabel(model.providerId, model.modelId)
    // only the review of the whole document asks; the pages of a node are reviewed right away
    if (!xpath) {
      const confirmed = await this.getDependency('dialog').confirm(
        t('ocr-review:confirm.message', { model: escapeHtml(label) }),
        t('ocr-review:menu_item')
      )
      if (!confirmed) return
    }

    const xmlEditor = this.getDependency('xmleditor')
    const xml = xmlEditor.getView().state.doc.toString()
    /** @type {{scope?: string}} */
    const scoped = {}
    if (xpath) {
      try {
        const { from, to } = xmlEditor.getRangeByXpath(xpath)
        scoped.scope = xml.slice(from, to)
      } catch (error) {
        notify(t('ocr-review:node_failed', { error: /** @type {Error} */ (error).message }), 'warning', 'exclamation-triangle')
        return
      }
    }

    /** @type {OcrReviewJobParams} */
    const params = {
      stable_id: stableId,
      xml_file_id: await contentHash(xml),
      provider_id: model.providerId,
      model_id: model.modelId,
      ...scoped,
      ...(xpath ? { xpath } : {})
    }
    await this.#review(params, xml)
  }

  /**
   * Resume an interrupted review once the reviewed document is loaded, or discard it if the
   * document is not loaded or its XML changed since the review started.
   * @param {Job} job
   * @returns {Promise<void>}
   */
  async #resume(job) {
    const params = /** @type {OcrReviewJobParams} */ (job.params)
    const xml = await this.#loadedXml(params.stable_id)
    if (xml === null || await contentHash(xml) !== params.xml_file_id) {
      await this.#discard(job)
      notify(t('ocr-review:discarded'), 'warning', 'exclamation-triangle')
      testLog('OCR_REVIEW_DISCARDED', { jobId: job.id })
      return
    }
    await this.#review(params, xml, job.id)
  }

  /**
   * Wait until the editor has loaded a document after a reload.
   * @param {string} stableId - The document the caller expects
   * @returns {Promise<string|null>} The XML in the editor if it is that document; null if
   *   another or no document was loaded within {@link RESUME_LOAD_TIMEOUT}
   */
  async #loadedXml(stableId) {
    const xmlEditor = this.getDependency('xmleditor')
    const deadline = Date.now() + RESUME_LOAD_TIMEOUT
    while (Date.now() < deadline) {
      const current = this.state?.xml
      const view = xmlEditor.getView()
      if (current && xmlEditor.isReady() && view && view.state.doc.length > 0) {
        return current === stableId ? view.state.doc.toString() : null
      }
      await new Promise(resolve => setTimeout(resolve, 250))
    }
    return null
  }

  /**
   * Finish an interrupted review as cancelled. The job is claimed and finished at once, since a
   * cancel request alone would leave a job whose lease this tab holds active until the lease expires.
   * @param {Job} job
   * @returns {Promise<void>}
   */
  async #discard(job) {
    const jobs = this.getDependency('jobs')
    try {
      await jobs.runClientJob(JOB_TYPE, job.params, async () => { throw new JobCancelledError() }, { jobId: job.id })
    } catch (error) {
      if (error instanceof JobCancelledError) return
      await jobs.cancel(job.id).catch((/** @type {unknown} */ cancelError) => {
        this.getDependency('logger').warn(`Could not discard OCR review job ${job.id}: ${cancelError}`)
      })
    }
  }

  /**
   * Review the document page window by page window as the client job `ocr.llm-review`, whose
   * widget the `jobs` plugin shows. The findings are shown as each window completes, so that a
   * failing or cancelled run keeps those found so far; the findings of the windows saved by an
   * interrupted run (`jobId`) are shown again without reviewing these windows again.
   * @param {OcrReviewJobParams} params
   * @param {string} xml - The XML of the document in the editor
   * @param {string} [jobId] - The job to resume
   * @returns {Promise<void>}
   */
  async #review(params, xml, jobId) {
    const display = this.#display
    if (!display) return
    if (this.#busy) {
      notify(t('ocr-review:already_running'), 'primary', 'info-circle')
      return
    }
    const stableId = params.stable_id
    const xpath = params.xpath ?? null
    const scoped = params.scope === undefined ? {} : { scope: params.scope }
    const label = this.getDependency('inference-settings').getModelLabel(params.provider_id, params.model_id)
    const heading = t('ocr-review:progress.using', { model: label })
    const documentChanged = () => this.state?.xml !== stableId
    let windowsDone = 0
    let total = 0
    let count = 0
    /** @type {number[]} */
    let pages = []
    /** @type {number[]} The pages (1-based) that could not be reviewed */
    const skippedPages = []
    /** @type {number[]} The page windows (1-based) that could not be reviewed, if their pages are unknown */
    const skippedWindows = []
    let lastError = ''
    const skippedText = () => [
      skippedPages.length ? pageList(skippedPages) : '',
      skippedWindows.length ? t('ocr-review:window_list', { count: skippedWindows.length, windows: skippedWindows.join(', ') }) : ''
    ].filter(Boolean).join(t('ocr-review:list_and'))

    /**
     * The body of the job.
     * @param {JobRun} run
     * @returns {Promise<{findings: number, windows: number}>}
     */
    const body = async (run) => {
      const plan = await this.#client.apiClient.ocrLlmReviewPlan({ stable_id: stableId, xml, ...scoped })
      total = plan.window_count
      pages = plan.pages ?? []
      const windows = plan.windows ?? []
      /** @type {Omit<OcrReviewRequest, 'window_index'>} */
      const request = { stable_id: stableId, xml, ...scoped, provider_id: params.provider_id, model_id: params.model_id }
      let failedInARow = 0
      for (let index = 0; index < total; index++) {
        // a review of another document is stopped
        if (documentChanged()) throw new JobCancelledError()
        await run.report({ phase: heading, done: index, total, unit: t('ocr-review:progress.unit'), value: Math.round((index / total) * 100) })
        /** @type {OcrReviewWindowResult} */
        let result
        try {
          result = await run.step(`window-${index}`, () => this.#reviewWindow(run, request, index, total, windows[index] ?? [], heading))
        } catch (error) {
          throw new ReviewWindowError(error, index)
        }
        total = result.window_count ?? total
        windowsDone = index + 1
        if (result.skipped) {
          const failedPages = result.skipped_pages ?? []
          if (failedPages.length) skippedPages.push(...failedPages)
          else skippedWindows.push(index + 1)
          lastError = result.error ?? lastError
          // a window of which only some pages failed shows that the model answers
          failedInARow = failedPages.length && failedPages.length < (windows[index]?.length ?? 1) ? 0 : failedInARow + 1
          if (failedInARow >= MAX_FAILED_WINDOWS_IN_A_ROW) {
            throw new ReviewWindowError(new Error(t('ocr-review:failed_in_a_row', { count: failedInARow, error: lastError })), index)
          }
        } else {
          failedInARow = 0
        }
        // findings of another document must not attach to the one now open
        if (documentChanged()) throw new JobCancelledError()
        // the findings of the previous review are replaced by those of this one
        if (index === 0) display.clear()
        // appended, so that findings dismissed or applied meanwhile do not come back; the drawer
        // opens for the first findings only
        // the model is kept with each finding, for the document history when the fix is accepted
        if (result.findings.length) count += display.append(result.findings.map(f => ({ ...f, model: label })), count === 0)
      }
      return { findings: count, windows: windowsDone }
    }

    this.#busy = true
    this.#updateMenuState()
    try {
      await this.getDependency('jobs').runClientJob(JOB_TYPE, params, body, jobId ? { jobId } : {})
    } catch (error) {
      if (documentChanged()) return
      if (error instanceof JobCancelledError) {
        notify(t('ocr-review:cancelled', { done: windowsDone, total, findings: count }), 'warning', 'exclamation-triangle')
        testLog('OCR_REVIEW_CANCELLED', { windows: windowsDone, findings: count })
      } else if (error instanceof ReviewWindowError) {
        const skipped = skippedText() ? ` ${t('ocr-review:skipped', { what: skippedText() })}` : ''
        this.getDependency('dialog').error(t('ocr-review:window_failed', { window: error.index + 1, total, error: error.message, findings: count }) + skipped)
        testLog('OCR_REVIEW_FAILED', { window: error.index + 1, message: error.message, findings: count, skippedPages, skippedWindows })
      } else {
        this.#fail(error)
      }
      return
    } finally {
      this.#busy = false
      this.#updateMenuState()
    }
    if (documentChanged()) return
    // the node gets the button that writes its corrections
    if (xpath && count && pages.length) {
      if (!this.#unwrittenUnits.has(stableId)) this.#unwrittenUnits.set(stableId, new Map())
      this.#unwrittenUnits.get(stableId)?.set(xpath, pages)
    }
    notify(
      count
        ? (xpath ? t('ocr-review:found.node', { count }) : t('ocr-review:found.document', { count }))
        : skippedText() ? t('ocr-review:none_found_reviewed') : t('ocr-review:none_found'),
      count ? 'primary' : 'success',
      count ? 'info-circle' : 'check-circle'
    )
    if (skippedText()) {
      notify(
        xpath
          ? t('ocr-review:skipped_retry.node', { what: skippedText(), error: lastError })
          : t('ocr-review:skipped_retry.document', { what: skippedText(), error: lastError }),
        'warning', 'exclamation-triangle', 30000
      )
    }
    testLog('OCR_REVIEW_DONE', { findings: count, windows: windowsDone, skippedPages, skippedWindows })
  }

  /**
   * Review a page window. A request that fails for a passing reason is repeated after the delays
   * of {@link OcrReviewPlugin#retryDelays}; if it still fails, the pages of the window are
   * reviewed one by one, and those that fail too are returned as skipped.
   * @param {JobRun} run - Reports the retries; throws {@link JobCancelledError} on a cancel
   * @param {Omit<OcrReviewRequest, 'window_index'>} request
   * @param {number} index - The 0-based index of the window
   * @param {number} total - The number of windows
   * @param {number[]} windowPages - The 0-based PDF page indices of the window (from the plan)
   * @param {string} heading - The phase of the progress reports
   * @returns {Promise<OcrReviewWindowResult>}
   * @throws {Error} the error of a request that a retry does not fix
   */
  async #reviewWindow(run, request, index, total, windowPages, heading) {
    const api = this.#client.apiClient
    const where = t('ocr-review:progress.window', { index: index + 1, total })
    let error = await this.#attempt(run, heading, where, this.retryDelays, () => api.ocrLlmReview({ ...request, window_index: index }))
    if (!(error instanceof Error)) return { findings: error.findings, window_count: error.window_count }
    const pageCount = Math.max(windowPages.length, 1)
    // a window of one page is not split
    if (pageCount === 1) {
      return { findings: [], skipped: true, skipped_pages: windowPages.map(p => p + 1), error: error.message }
    }
    /** @type {Finding[]} */
    const findings = []
    /** @type {number[]} */
    const skipped = []
    let windowCount = total
    for (let page = 0; page < pageCount; page++) {
      const pageNumber = windowPages[page] + 1
      const result = await this.#attempt(run, heading, t('ocr-review:progress.page', { page: pageNumber, where }), this.retryDelays.slice(0, 1), () => api.ocrLlmReview({ ...request, window_index: index, page }))
      if (result instanceof Error) {
        error = result
        skipped.push(pageNumber)
        continue
      }
      // the display numbers the findings anew when it appends them
      findings.push(...result.findings)
      windowCount = result.window_count
    }
    return skipped.length
      ? { findings, window_count: windowCount, skipped: true, skipped_pages: skipped, error: error.message }
      : { findings, window_count: windowCount }
  }

  /**
   * Send a review request, repeating it after each of `delays` while it fails for a passing reason.
   * @param {JobRun} run
   * @param {string} heading - The phase of the progress reports
   * @param {string} where - What is reviewed, for the progress reports
   * @param {number[]} delays - Milliseconds to wait before each repetition
   * @param {() => Promise<OcrReviewResponse>} send
   * @returns {Promise<OcrReviewResponse|Error>} The response, or the error of the last attempt
   * @throws {Error} an error that a repetition does not fix, or {@link JobCancelledError}
   */
  async #attempt(run, heading, where, delays, send) {
    for (let attempt = 0; ; attempt++) {
      try {
        return await send()
      } catch (error) {
        if (!this.#isPassing(error)) throw error
        const message = /** @type {Error} */ (error).message
        this.getDependency('logger').warn(`OCR review of ${where} failed: ${message}`)
        testLog('OCR_REVIEW_RETRY', { where, attempt, message })
        if (attempt >= delays.length) return /** @type {Error} */ (error)
        const seconds = Math.round(delays[attempt] / 1000)
        // reporting also stops the run if it was cancelled meanwhile
        await run.report({ phase: t('ocr-review:progress.retry_in', { heading, where, seconds }) })
        await new Promise(resolve => setTimeout(resolve, delays[attempt]))
        await run.report({ phase: t('ocr-review:progress.retrying', { heading, where }) })
      }
    }
  }

  /**
   * Whether a review request failed for a reason that may pass: a 5xx response (the model did
   * not answer in time, the provider failed, a proxy timed out) or a network error. A 4xx response
   * (no access, no key, rate limit, invalid request) fails again.
   * @param {unknown} error
   * @returns {boolean}
   */
  #isPassing(error) {
    const { ApiError, ConnectionError } = this.#client
    if (error instanceof JobCancelledError) return false
    if (error instanceof ConnectionError) return true
    return error instanceof Error && !(error instanceof ApiError)
  }

  /**
   * Show an error of a request.
   * @param {any} error
   */
  #fail(error) {
    const message = error?.message ?? String(error)
    this.getDependency('dialog').error(t('ocr-review:failed', { message }))
    testLog('OCR_REVIEW_FAILED', { message })
  }
}

export default OcrReviewPlugin
export { OcrReviewPlugin }
