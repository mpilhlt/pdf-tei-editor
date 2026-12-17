/**
 * Unit Review Plugin
 *
 * Lets reviewers mark the review units of a document (e.g. each `<bibl>`) as OK or not OK, shows
 * the combined result of all reviewers as a status strip left of the XML editor's line numbers,
 * and stores the marks stand-off in `TEI/standOff/listAnnotation[@type="unit-review"]`.
 * See docs/history/2026-10/2026-10-23-unit-review-marking.md for the design and
 * docs/user-manual/unit-review.md for the user documentation.
 *
 * The marks are part of the document text: marking a unit edits the `standOff` element, so undo,
 * saving and versions work as for any other edit. Reviewers also review documents they cannot edit
 * (unless the version is frozen): the save sends the text to the server, which takes only the
 * reviewer's own review from it (`PUT /api/v1/files/{stable_id}/standoff`).
 *
 * Other plugins (e.g. the LLM Reviewer) record reviews with {@link UnitReviewPlugin#setMarks} and
 * read the units with {@link UnitReviewPlugin#getUnits}.
 *
 * Zone documents (variants whose extractor declares `zoneLabels` and the unit path `pages`) are
 * reviewed by page: the pages come from the document's line layout
 * (`GET /api/v1/files/{stable_id}/layout`), which is loaded with the document. Without a layout,
 * the document has no units and the meter shows a warning.
 *
 * @import { PluginContext } from '../../modules/plugin-context.js'
 * @import { ApplicationState } from '../../state.js'
 * @import { EditorView, BlockInfo, ViewUpdate } from '@codemirror/view'
 * @import { ChangeSet, EditorState } from '@codemirror/state'
 * @import { Diagnostic } from '@codemirror/lint'
 * @import { FixableDiagnostic, DrawerAction } from '../../modules/lint-utils.js'
 * @import { Unit, UnitScan, ReviewData, CombinedUnit, ReviewSummary, MarkState, Mark, Reviewer } from '../../modules/unit-review.js'
 * @import { LineMark, LineMarkState, BubbleKind } from './unit-review-gutter.js'
 * @import { PopoverReview } from '../../modules/unit-review-popover.js'
 * @import { MentionCandidate } from '../../modules/mention-autocomplete.js'
 * @import { ZoneLabel } from '../../modules/zone-lines.js'
 */

import { Plugin } from '../../modules/plugin-base.js'
import ep from '../../extension-points.js'
import { keymap, EditorView as View } from '@codemirror/view'
import { Prec } from '@codemirror/state'
import { PanelUtils } from '../../modules/panels/index.js'
import { notify } from '../../modules/sl-utils.js'
import { isFrozenFile, standOffContributions, userHasRole } from '../../modules/acl-utils.js'
import { testLog } from '../../modules/test-log.js'
import * as tei_utils from '../../modules/tei-utils.js'
import { unescapeXml } from '../../modules/xml-utils.js'
import { readStandOffList, writeStandOffList, ensureUserRespStmt, TEI_NS } from '../../modules/standoff-list.js'
import { applyMergedDiagnostics, collectDiagnostics, replacesDiagnostics, drawerOnlyDiagnostics, markClassGutterLines, appliedFixRange, addDismissListener, addDeleteListener } from '../../modules/lint-utils.js'
import {
  LIST_TYPE, DEFAULT_UNIT_PATH, PAGES_UNIT_PATH, findUnits, readReviewData, serializeReviewData, combineReviews,
  setMark, reconcileReviewData, emptyReviewData, renumberMarks, baseFingerprint, findUnitElements
} from '../../modules/unit-review.js'
import { unitReviewGutter, buildUnitReviewMarkers, setUnitReviewMarkersEffect } from './unit-review-gutter.js'
import { openReviewPopover, openCommentPrompt, closePopover, formatWhen } from '../../modules/unit-review-popover.js'
import { mentionCandidates } from '../../modules/mention-autocomplete.js'
import { getFileDataById } from '../../modules/file-data-utils.js'
import { isRemoteUpdate } from '../../modules/xmleditor.js'
import { reviewMessageRenderer } from './review-message.js'
import { t } from '../../modules/i18n.js'

/** Diagnostic source tag of this plugin's diagnostics */
const SOURCE = 'unit-review'

/** Source tag of the LLM Reviewer's diagnostics (pte-plugins annotation-review) */
const LLM_REVIEW_SOURCE = 'annotation-review'

/**
 * Whether a unit was edited after it was marked not OK and has no current mark: the reviewer
 * should check whether the edit fixed it.
 * @param {CombinedUnit|undefined} combined
 * @returns {boolean}
 */
const needsRecheck = combined => combined?.state === 'stale' && combined.was.some(r => r.mark.state === 'not-ok')

/**
 * The fixes of the LLM Reviewer's diagnostics in a state.
 * @param {EditorState} state
 * @returns {{from: number, to: number, replacement: string}[]}
 */
const llmFixesOf = state => collectDiagnostics(state)
  .filter(d => d.source === LLM_REVIEW_SOURCE && typeof (/** @type {FixableDiagnostic} */ (d)).replacement === 'string')
  .map(d => ({ from: d.from, to: d.to, replacement: /** @type {string} */ ((/** @type {FixableDiagnostic} */ (d)).replacement) }))

/** Delay after the last edit before units are recomputed */
const REFRESH_DELAY_MS = 250

const IS_MAC = /Mac/.test(navigator.userAgent)

/** @param {string} shortcut */
const key = shortcut => IS_MAC ? shortcut.replace('Ctrl+', '⌘').replace('Alt+', '⌥') : shortcut

/**
 * Tooltip of the toolbar toggle
 * @returns {string}
 */
const reviewTooltip = () => t('unit-review:toggle_tooltip', {
  ok: key('Ctrl+Enter'),
  notOk: key('Ctrl+Shift+Enter'),
  finalOk: key('Ctrl+Alt+Enter'),
  finalNotOk: key('Ctrl+Alt+Shift+Enter'),
  remove: key('Ctrl+Shift+Backspace')
})

/**
 * A mark set through {@link UnitReviewPlugin#setMarks}
 * @typedef {object} ExternalMark
 * @property {string} fingerprint
 * @property {MarkState|null} state - null removes the reviewer's mark
 * @property {string} [comment]
 */

/**
 * A reviewer setting marks through {@link UnitReviewPlugin#setMarks}
 * @typedef {object} ExternalReviewer
 * @property {string} id - e.g. `llm-kisski-llama-3.3`; ids starting with `llm-` are LLM reviewers
 * @property {string} [name] - Display name, e.g. `KISSKI / Llama 3.3`
 */

class UnitReviewPlugin extends Plugin {
  /** @param {PluginContext} context */
  constructor(context) {
    super(context, { name: 'unit-review', deps: ['xmleditor', 'logger', 'sse', 'client'], lazyDeps: ['config', 'extraction'] })
  }

  get #xmlEditor() { return this.getDependency('xmleditor') }
  get #logger() { return this.getDependency('logger') }

  /** @type {{ reconfigure: (ext: any) => void }|null} */
  #slot = null

  /** Review mode: strip, shortcuts and menu entries are active */
  #enabled = false

  /** Review mode was switched on because the loaded document has units marked not OK */
  #autoEnabled = false

  /** @type {any} */
  #toggle = null

  /** @type {HTMLElement|null} */
  #meter = null

  /** @type {'majority'|'final'} */
  #mode = 'majority'

  #llmVote = true

  /** @type {Record<string, string>} Unit path by variant id, from the extractors */
  #variantPaths = {}

  /** @type {Record<string, ZoneLabel[]>} Zone labels by variant id, from the extractors */
  #zoneLabels = {}

  /**
   * @type {{stableId: string, linePages: number[]|null, message: string, loading: boolean}|null} Line
   *   layout of the loaded zone document (null while none is loaded); linePages is null if it has none
   */
  #layout = null

  /** @type {UnitScan} */
  #scan = { units: [], looseText: [], complete: true, path: null }

  /** The unit path used for the current scan */
  #unitPath = DEFAULT_UNIT_PATH

  /** @type {ReviewData} */
  #data = emptyReviewData()

  /** @type {Map<string, CombinedUnit>} */
  #combined = new Map()

  /** @type {ReviewSummary} */
  #summary = { units: 0, ok: 0, notOk: 0, disputed: 0, open: 0 }

  /** Fingerprint cache by raw unit text */
  #fpCache = new Map()

  /** @type {ChangeSet|null} Document changes since the last scan */
  #pendingChanges = null

  /** @type {Map<string, string>} Original fingerprint by fingerprint of a unit edited in this session */
  #carry = new Map()
  /**
   * @type {Set<string>} Fingerprints of units that an edit in this session changed or removed: their
   *   marks are kept, so that undoing the edit restores them
   */
  #gone = new Set()

  /** @type {ReturnType<typeof setTimeout>|undefined} */
  #timer = undefined

  /** The marks of units edited by the user still have to be written as carried-over marks */
  #carryPending = false

  /** @type {string} Key of the diagnostics last applied, to avoid redundant dispatches */
  #diagnosticsKey = ''

  /** @type {{startLine: number, endLine: number, notOk: boolean}|null} */
  #drag = null

  #writing = false

  /** @type {Map<string, string>} Names of reviewers whose marks arrived through SSE, by user name */
  #liveNames = new Map()

  /** True while this plugin dispatches its own diagnostics */
  #renderingDiagnostics = false

  /**
   * @type {{from: number, to: number, replacement: string}[]} The fixes of the LLM Reviewer's
   *   diagnostics in the current text, kept after the diagnostics are dismissed: the diagnostics
   *   drawer dismisses a diagnostic just before it applies its fix
   */
  #llmFixes = []

  /** @type {{from: number, to: number}[]} Ranges where the user applied an LLM fix, not yet accepted */
  #appliedFixes = []

  /**
   * @type {Set<string>} Diagnostics a reviewer dismissed in the diagnostics drawer, by unit
   *   fingerprint and message: they stay hidden until the document is loaded again or their
   *   message changes
   */
  #dismissed = new Set()

  /** @param {ApplicationState} state */
  async install(state) {
    await super.install(state)
    this.#slot = this.#xmlEditor.createExtensionSlot([])
    // the review diagnostics are listed in the diagnostics drawer and the strip shows the state, also
    // while review mode is off: no hover tooltip, which would repeat the context menu's review
    // buttons, and no lint gutter marker. Instead, the lint gutter marker of other diagnostics on the
    // line (e.g. LLM findings) takes the review's color (see unit-review.override.css)
    this.#xmlEditor.createExtensionSlot([drawerOnlyDiagnostics(SOURCE), markClassGutterLines()])

    this.#toggle = PanelUtils.createToggleButton({
      name: 'unitReviewToggle',
      icon: 'clipboard-check',
      tooltip: reviewTooltip(),
      appearance: 'flat'
    })
    this.#toggle.addEventListener('widget-change', () => this.setEnabled(Boolean(this.#toggle.checked)))
    this.#xmlEditor.addToolbarWidget(this.#toggle, 93, 'review', 1)

    this.#meter = this.#createMeter()
    this.#xmlEditor.addStatusbarWidget(this.#meter, 'right', 4, 10)

    this.#xmlEditor.addUpdateListener(update => this.#onEditorUpdate(update))
    this.#xmlEditor.on('editorAfterLoad', () => this.#onDocumentLoaded())
    addDismissListener(dismissed => this.#onDismissed(dismissed))
    addDeleteListener(deleted => this.#onDeleted(deleted))
    // fixes accepted in the merge view are marked OK once it is closed
    this.#xmlEditor.on('editorHideMergeView', () => { if (this.#appliedFixes.length) this.#refresh() })
    document.addEventListener('mouseup', () => this.#endDrag())
    this.getDependency('sse').addEventListener('reviewMarksChanged', (/** @type {MessageEvent} */ event) => {
      try {
        this.#onReviewMarksChanged(JSON.parse(event.data))
      } catch (error) {
        this.#logger.warn('Cannot merge review marks: ' + String(error))
      }
    })
  }

  async start() {
    await this.#loadConfig()
    if (this.uiStorage.get('enabled') === true) await this.setEnabled(true)
    this.#refresh()
  }

  static extensionPoints = [ep.xmlEditor.contextMenuItems];

  /**
   * Extension point handler for `ep.xmlEditor.contextMenuItems`.
   * Called by the XmlEditorPlugin during start() to collect context menu contributions.
   * Delegates to {@link UnitReviewPlugin#getContextMenuItems}.
   * @returns {Array<{element: HTMLElement, section: 'rows', order: number, onBeforeShow: (ctx: {readOnly: boolean, pos: number}) => void}>}
   */
  [ep.xmlEditor.contextMenuItems]() { return this.getContextMenuItems() }

  /**
   * @param {ApplicationState|null} newUser
   */
  async onUserChange(newUser) {
    if (newUser) await this.#loadConfig()
    this.#refresh()
  }

  /**
   * Loads the line layout of a newly selected document that is reviewed by page; the editor may
   * have loaded it before the document's id and variant reached the state.
   * @param {string|null} xml
   */
  async onXmlChange(xml) {
    if (xml) await this.#loadLayout()
  }

  /**
   * See {@link UnitReviewPlugin#onXmlChange}.
   * @param {string|null} variant
   */
  async onVariantChange(variant) {
    if (variant) await this.#loadLayout()
  }

  // ── Public API ──────────────────────────────────────────────────────

  /**
   * Switches review mode on or off.
   * @param {boolean} enabled
   * @param {{remember?: boolean}} [options] - remember: false does not store the choice for later
   *   sessions (default true)
   */
  async setEnabled(enabled, { remember = true } = {}) {
    this.#enabled = enabled
    this.#autoEnabled = false
    if (this.#toggle) this.#toggle.checked = enabled
    if (remember) this.uiStorage.set('enabled', enabled)
    this.#slot?.reconfigure(enabled ? this.#extensions() : [])
    if (!enabled) closePopover()
    this.#refresh()
    if (enabled && remember) this.#warnMissingLayout()
    testLog('UNIT_REVIEW_MODE', { enabled })
  }

  /**
   * Returns whether review mode is on.
   * @returns {boolean}
   */
  isEnabled() {
    return this.#enabled
  }

  /**
   * Returns the review units of the current document, after recomputing them.
   * @returns {Unit[]}
   */
  getUnits() {
    this.#refresh()
    return this.#scan.units.map(u => ({ ...u }))
  }

  /**
   * Returns the combined review counts of the current document.
   * @returns {ReviewSummary}
   */
  getSummary() {
    this.#refresh()
    return { ...this.#summary }
  }

  /**
   * Records marks of a reviewer that is not the current user, e.g. the LLM Reviewer. Units that
   * no longer exist are ignored.
   * @param {ExternalReviewer} reviewer
   * @param {ExternalMark[]} marks
   * @returns {Promise<boolean>} False if the marks could not be written (e.g. read-only document)
   */
  async setMarks(reviewer, marks) {
    this.#refresh()
    if (!this.#canWrite(false)) return false
    // the server keeps only the user's own review in documents the user cannot edit
    if (this.state?.editorReadOnly && reviewer.id !== this.state.user?.username) {
      notify(t('unit-review:error.others_need_edit_access'), 'warning', 'exclamation-triangle')
      return false
    }
    const who = { id: reviewer.id, name: reviewer.name ?? null, isLlm: reviewer.id.startsWith('llm-') }
    const current = new Set(this.#scan.units.map(u => u.fingerprint))
    const data = this.#readData(this.#view().state)
    for (const mark of marks) {
      if (!current.has(mark.fingerprint)) continue
      setMark(data, who, mark.fingerprint, mark.state, { comment: mark.comment ?? '' })
    }
    this.#write(data, true)
    return true
  }

  // ── Editor integration ─────────────────────────────────────────────

  /** @returns {EditorView} */
  #view() {
    return this.#xmlEditor.getView()
  }

  /**
   * The CodeMirror extensions of review mode.
   * @returns {any[]}
   */
  #extensions() {
    return [
      unitReviewGutter({
        mousedown: (view, line, event) => this.#onStripMouseDown(view, line, event),
        mouseover: (view, line) => this.#onStripMouseOver(view, line)
      }),
      Prec.high(keymap.of([
        { key: 'Mod-Enter', run: () => this.#markAtCursor('ok', false) },
        { key: 'Mod-Shift-Enter', run: () => this.#markAtCursor('not-ok', false) },
        { key: 'Mod-Alt-Enter', run: () => this.#markAtCursor('ok', true) },
        { key: 'Mod-Alt-Shift-Enter', run: () => this.#markAtCursor('not-ok', true) },
        { key: 'Mod-Shift-Backspace', run: () => this.#markAtCursor(null, false) },
        { key: 'F7', run: () => this.goToNext('open') },
        { key: 'Shift-F7', run: () => this.goToNext('not-ok') }
      ]))
    ]
  }

  /**
   * @param {ViewUpdate} update
   */
  #onEditorUpdate(update) {
    this.#trackLlmFixes(update)
    if (update.docChanged && isRemoteUpdate(update)) {
      // another user's saved text already holds their marks, carried over or renumbered: read
      // them as after a reload
      this.#pendingChanges = null
      this.#carryPending = false
      this.#carry = new Map()
      this.#gone = new Set()
      this.#scan = { units: [], looseText: [], complete: true, path: null }
      clearTimeout(this.#timer)
      this.#timer = setTimeout(() => this.#refresh(), REFRESH_DELAY_MS)
    } else if (update.docChanged) {
      this.#pendingChanges = this.#pendingChanges ? this.#pendingChanges.compose(update.changes) : update.changes
      this.#carryPending = true
      clearTimeout(this.#timer)
      this.#timer = setTimeout(() => this.#refresh(), REFRESH_DELAY_MS)
    } else if (replacesDiagnostics(update) && this.#diagnosticsKey && !this.#renderingDiagnostics
      && !collectDiagnostics(update.state).some(d => d.source === SOURCE)) {
      // another source replaced the diagnostics without ours: merge ours in again (not from inside
      // the update); a merge that kept them needs nothing, or two plugins would re-merge in turn
      this.#diagnosticsKey = ''
      setTimeout(() => this.#updateDiagnostics(), 0)
    }
  }

  /**
   * Takes over the review marks that another user saved into the open document (from a document
   * they cannot edit, SSE event `reviewMarksChanged`), without reloading it. Read-only documents
   * take over the saved text instead (XML editor plugin).
   * @param {{stable_id: string, reviewer: string, reviewer_name: string, annotation_xml: string|null}} event
   */
  #onReviewMarksChanged(event) {
    if (event.stable_id !== this.state?.xml || this.state?.editorReadOnly || !this.#canWrite(true)) return
    this.#refresh()
    const data = this.#readData(this.#view().state)
    if (event.annotation_xml) {
      const parsed = new DOMParser().parseFromString(
        `<listAnnotation xmlns="${TEI_NS}" xmlns:xml="http://www.w3.org/XML/1998/namespace">${event.annotation_xml}</listAnnotation>`,
        'application/xml'
      )
      const reviewer = readReviewData(parsed.documentElement).reviewers.get(event.reviewer)
      if (!reviewer) return
      data.reviewers.set(event.reviewer, reviewer)
    } else if (!data.reviewers.delete(event.reviewer)) {
      return
    }
    this.#liveNames.set(event.reviewer, event.reviewer_name || event.reviewer)
    this.#write(data, false)
    if (!this.#enabled) {
      this.setEnabled(true, { remember: false })
      this.#autoEnabled = true
    }
    testLog('UNIT_REVIEW_MARKS_MERGED', { reviewer: event.reviewer, ...this.#summary })
  }

  #onDocumentLoaded() {
    clearTimeout(this.#timer)
    this.#llmFixes = []
    this.#appliedFixes = []
    this.#dismissed = new Set()
    closePopover()
    this.#pendingChanges = null
    this.#carryPending = false
    this.#carry = new Map()
    this.#gone = new Set()
    this.#scan = { units: [], looseText: [], complete: true, path: null }
    this.#fpCache = new Map()
    this.#loadLayout()
    this.#refresh()
    // a document with units marked not OK opens in review mode, to show the reviewers' feedback;
    // the next document without such units closes it again
    const notOk = this.#summary.notOk + this.#summary.disputed
      + this.#scan.units.filter(u => needsRecheck(this.#combined.get(u.fingerprint))).length
    if (!this.#enabled && notOk) {
      this.setEnabled(true, { remember: false })
      this.#autoEnabled = true
      testLog('UNIT_REVIEW_MODE_AUTO', { notOk })
    } else if (this.#autoEnabled && !notOk) {
      this.setEnabled(false, { remember: false })
    }
  }

  async #loadConfig() {
    const config = this.getDependency('config')
    try {
      const mode = await config.get('unit-review.mode', 'majority')
      this.#mode = mode === 'final' ? 'final' : 'majority'
      this.#llmVote = Boolean(await config.get('unit-review.llm-vote', true))
    } catch (e) {
      this.#logger.debug('[unit-review] config not available: ' + String(e))
    }
    try {
      const extractors = this.getDependency('extraction').extractorInfo() ?? await this.getDependency('client').apiClient.extractList()
      /** @type {Record<string, string>} */
      const paths = {}
      /** @type {Record<string, ZoneLabel[]>} */
      const zoneLabels = {}
      for (const ext of extractors ?? []) {
        Object.assign(paths, /** @type {any} */ (ext).reviewUnits ?? {})
        Object.assign(zoneLabels, /** @type {any} */ (ext).zoneLabels ?? {})
      }
      this.#variantPaths = paths
      this.#zoneLabels = zoneLabels
    } catch (e) {
      this.#logger.debug('[unit-review] extractor info not available: ' + String(e))
    }
  }

  /**
   * Loads the line layout of the loaded document if its variant is reviewed by page, and refreshes
   * the units once it is there.
   */
  async #loadLayout() {
    const stableId = this.state?.xml ?? null
    if (!stableId || this.#variantPaths[this.#documentVariant() ?? ''] !== PAGES_UNIT_PATH) {
      this.#layout = null
      return
    }
    if (this.#layout?.stableId === stableId) return
    this.#layout = { stableId, linePages: null, message: t('unit-review:layout.loading'), loading: true }
    let layout
    try {
      const response = await this.getDependency('client').apiClient.filesGetLayout(stableId)
      layout = {
        stableId,
        linePages: response.status === 'ok' ? response.pages : null,
        message: response.message || t('unit-review:layout.missing'),
        loading: false
      }
    } catch (e) {
      layout = { stableId, linePages: null, message: t('unit-review:layout.failed', { error: String(e) }), loading: false }
    }
    if (this.state?.xml !== stableId) return
    this.#layout = layout
    this.#refresh()
    if (this.#enabled) this.#warnMissingLayout()
    testLog('UNIT_REVIEW_LAYOUT', { stableId, pages: layout.linePages ? new Set(layout.linePages).size : 0 })
  }

  /**
   * Tells the user that the loaded document cannot be reviewed by page, once its layout was loaded
   * and found missing.
   */
  #warnMissingLayout() {
    const message = this.getMissingLayoutMessage()
    if (message && this.#layout && !this.#layout.loading) {
      notify(t('unit-review:layout.cannot_review_by_page', { message }), 'warning', 'exclamation-triangle')
    }
  }

  /**
   * Returns why the loaded document has no units because it is reviewed by page and has no line
   * layout, or null if it has a layout or is not reviewed by page.
   * @returns {string|null}
   */
  getMissingLayoutMessage() {
    return this.#scan.layoutMissing ? (this.#layout?.message ?? t('unit-review:layout.missing')) : null
  }

  /**
   * Returns the variant id of the loaded document: its extractor's `variant-id` label, else the
   * variant filter of the application state.
   * @returns {string|null}
   */
  getVariant() {
    return this.#documentVariant()
  }

  /**
   * Returns the review unit path configured for the variant of the loaded document by the
   * extractors (`reviewUnits`), without the unit path stored with the document's marks.
   * @returns {string|null} Null if the variant has no configured path or uses the `auto` default
   */
  getUnitPath() {
    const path = this.#variantPaths[this.#documentVariant() ?? '']
    return path && path !== DEFAULT_UNIT_PATH ? path : null
  }

  /**
   * Returns the review unit elements of a DOM document by a unit path, see the module's
   * `findUnitElements()`. Without units for the path (`auto`, `pages`, no match), returns none.
   * @param {Document} xmlDoc
   * @param {string|null} [unitPath] - Default: the path configured for the loaded document's variant
   * @returns {Element[]}
   */
  findUnitElements(xmlDoc, unitPath = this.getUnitPath()) {
    try {
      return findUnitElements(xmlDoc, unitPath)
    } catch (e) {
      this.#logger.warn('[unit-review] ' + String(e))
      return []
    }
  }

  /**
   * Returns the variant id of the loaded document.
   * @returns {string|null}
   */
  #documentVariant() {
    const xmlDoc = this.#xmlEditor.getXmlTree()
    const label = xmlDoc?.querySelector('application[type="extractor"] label[type="variant-id"]')
    return label?.textContent?.trim() || this.state?.variant || null
  }

  /**
   * Reads the review data stored in the document (a fresh copy that may be modified).
   * @param {EditorState} state
   * @returns {ReviewData}
   */
  #readData(state) {
    const list = readStandOffList(state, LIST_TYPE)
    return list ? readReviewData(list) : emptyReviewData()
  }

  /**
   * Recomputes units, reads the review data and updates the strip, the meter and the diagnostics.
   * After the user edited the document, the marks of the edited units are written to the document
   * as carried-over marks, by whichever refresh comes first (also one that cancels the delayed
   * refresh after the edit).
   */
  #refresh() {
    clearTimeout(this.#timer)
    const view = this.#xmlEditor.getView?.()
    if (!view) return
    const state = view.state
    const data = this.#readData(state)
    const variant = this.#documentVariant() ?? ''
    const variantPath = this.#variantPaths[variant] ?? DEFAULT_UNIT_PATH
    // a zone document is always reviewed by page; marks stored with another unit path are ignored
    this.#unitPath = variantPath === PAGES_UNIT_PATH ? PAGES_UNIT_PATH : data.unitPath ?? variantPath
    // the variant is known only once the document is parsed, which may be after it was loaded
    if (this.#unitPath === PAGES_UNIT_PATH && this.state?.xml && this.#layout?.stableId !== this.state.xml) this.#loadLayout()
    const linePages = this.#layout?.stableId === this.state?.xml ? this.#layout?.linePages ?? null : null
    let scan
    try {
      scan = findUnits(state, this.#unitPath, this.#fpCache, { labels: this.#zoneLabels[variant] ?? [], linePages })
    } catch (e) {
      this.#logger.warn('[unit-review] ' + String(e))
      scan = { units: [], looseText: [], complete: true, path: null }
    }
    if (this.#fpCache.size > 5000) this.#fpCache = new Map()
    const renames = this.#updateCarry(scan)
    this.#scan = scan
    this.#data = data
    const { byFingerprint, summary } = combineReviews(scan.units, data, { mode: this.#mode, llmVote: this.#llmVote })
    this.#combined = byFingerprint
    this.#summary = summary
    this.#updateStrip(view)
    this.#updateMeter()
    this.#updateDiagnostics()
    if (renames.size && data.reviewers.size && this.#canWrite(true)) {
      // at once: the marks would otherwise apply to another unit with the same content
      const copy = this.#readData(state)
      renumberMarks(copy, renames, this.#carry)
      this.#write(copy, false)
      return
    }
    if (this.#carryPending && (!this.#carry.size || !data.reviewers.size)) {
      this.#carryPending = false
    } else if (this.#carryPending && this.#canWrite(true)) {
      this.#carryPending = false
      const copy = this.#readData(state)
      if (reconcileReviewData(copy, scan.units, this.#carry, this.#gone)) this.#write(copy, false)
    }
    this.#acceptAppliedFixes()
  }

  /**
   * Records the fixes of the LLM Reviewer's diagnostics, and the places where a document change
   * applied one of them (from the diagnostics drawer or the merge view of "Propose fix").
   * @param {ViewUpdate} update
   */
  #trackLlmFixes(update) {
    if (update.docChanged && isRemoteUpdate(update)) {
      this.#llmFixes = []
      this.#appliedFixes = []
    } else if (update.docChanged) {
      const known = new Set(this.#llmFixes.map(f => `${f.from}:${f.to}:${f.replacement}`))
      const fixes = [...this.#llmFixes, ...llmFixesOf(update.startState).filter(f => !known.has(`${f.from}:${f.to}:${f.replacement}`))]
      const { changes, startState, state } = update
      this.#appliedFixes = this.#appliedFixes.map(r => ({ from: changes.mapPos(r.from, -1), to: changes.mapPos(r.to, 1) }))
      this.#llmFixes = []
      for (const fix of fixes) {
        const applied = appliedFixRange(changes, startState.doc, state.doc, fix)
        if (applied) {
          this.#appliedFixes.push(applied)
        } else if (!changes.touchesRange(fix.from, fix.to)) {
          this.#llmFixes.push({ ...fix, from: changes.mapPos(fix.from, 1), to: changes.mapPos(fix.to, -1) })
        }
      }
    }
    if (replacesDiagnostics(update)) {
      const known = new Set(this.#llmFixes.map(f => `${f.from}:${f.to}:${f.replacement}`))
      this.#llmFixes.push(...llmFixesOf(update.state).filter(f => !known.has(`${f.from}:${f.to}:${f.replacement}`)))
    }
  }

  /**
   * Marks the units in which a reviewer applied a fix of the LLM Reviewer as OK and removes the
   * LLM Reviewer's marks from them, if the units would otherwise need a new review because they
   * were marked not OK before the edit. Waits until the document can be written (e.g. the merge
   * view is closed). For other users the units keep the "Changed after a not-OK review" diagnostic.
   */
  #acceptAppliedFixes() {
    if (!this.#appliedFixes.length) return
    if (!this.#isReviewer() || this.state?.editorReadOnly) {
      this.#appliedFixes = []
      return
    }
    if (!this.#canWrite(true)) return
    const ranges = this.#appliedFixes
    this.#appliedFixes = []
    const state = this.#view().state
    // a unit with findings left, whose fix the reviewer did not apply, still needs a review; the
    // findings inside the applied ranges are those of the applied fixes, until they are removed
    const open = collectDiagnostics(state)
      .filter(d => d.source === LLM_REVIEW_SOURCE && !ranges.some(r => r.from <= d.from && d.to <= r.to))
    const overlaps = (/** @type {{from: number, to: number}} */ r, /** @type {Unit} */ u) => r.from < u.to && r.to > u.from || r.from === r.to && u.from <= r.from && r.from <= u.to
    // with the marks of the edited units carried over, which may not be written yet
    const data = this.#readData(state)
    reconcileReviewData(data, this.#scan.units, this.#carry, this.#gone)
    const { byFingerprint } = combineReviews(this.#scan.units, data, { mode: this.#mode, llmVote: this.#llmVote })
    const fps = this.#scan.units
      .filter(u => ranges.some(r => overlaps(r, u)) && needsRecheck(byFingerprint.get(u.fingerprint)) && !open.some(d => overlaps(d, u)))
      .map(u => u.fingerprint)
    if (!fps.length) return
    testLog('UNIT_REVIEW_FIX_ACCEPTED', { count: fps.length })
    // the reviewer agreed with the LLM Reviewer: its not-OK mark must not dispute the OK mark
    this.markUnits(fps, 'ok', { removeLlmMarks: true })
  }

  /**
   * Maps the units of the previous scan through the changes since then and records, for each unit
   * whose content changed, which fingerprint it had before.
   * @param {UnitScan} scan
   * @returns {Map<string, string>} New fingerprint by old fingerprint of the units whose content is
   *   unchanged but whose duplicate suffix changed
   */
  #updateCarry(scan) {
    /** @type {Map<string, string>} */
    const renames = new Map()
    const changes = this.#pendingChanges
    this.#pendingChanges = null
    if (!changes || !this.#scan.units.length) return renames
    const byStart = new Map(scan.units.map(u => [u.from, u]))
    for (const old of this.#scan.units) {
      const from = changes.mapPos(old.from, 1)
      let unit = byStart.get(from)
      if (!unit) unit = scan.units.find(u => u.from <= from && from < u.to)
      if (!unit) {
        // the unit's start was replaced, e.g. with its indentation by a merge view chunk: the only
        // unit within the replacement of the old unit
        const lo = changes.mapPos(old.from, -1)
        const hi = changes.mapPos(old.to, 1)
        const within = scan.units.filter(u => lo <= u.from && u.to <= hi)
        if (within.length === 1) unit = within[0]
      }
      if (!unit || unit.fingerprint === old.fingerprint) continue
      if (baseFingerprint(unit.fingerprint) === baseFingerprint(old.fingerprint)) {
        renames.set(old.fingerprint, unit.fingerprint)
        continue
      }
      const root = this.#carry.get(old.fingerprint) ?? old.fingerprint
      if (root !== unit.fingerprint) this.#carry.set(unit.fingerprint, root)
    }
    // units that disappeared, also those merged into another unit, which carries the marks of only
    // one of them over: their marks stay until the document is loaded again. Units created by an
    // edit in this session hold only carried-over marks, which go with them.
    const current = new Set(scan.units.map(u => u.fingerprint))
    for (const old of this.#scan.units) {
      const fp = old.fingerprint
      if (!current.has(fp) && !renames.has(fp) && !this.#carry.has(fp)) this.#gone.add(fp)
    }
    // a unit back in an earlier state (e.g. after undo) has its own marks again
    for (const fp of current) {
      if (this.#gone.delete(fp)) this.#carry.delete(fp)
    }
    return renames
  }

  /**
   * Whether the current user may change the document's review data.
   * @param {boolean} silent - Do not notify the user
   * @returns {boolean}
   */
  #canWrite(silent) {
    /** @param {string} message */
    const fail = message => {
      if (!silent) notify(message, 'warning', 'exclamation-triangle')
      return false
    }
    if (!this.#xmlEditor.getXmlTree()) return fail(t('unit-review:error.not_well_formed'))
    // not the editor's own read-only flag: annotation mode sets it to block typing only. In
    // documents they cannot edit, reviewers still review (saved by the server)
    if (this.state?.editorReadOnly && (this.state.connectionLost || !standOffContributions(this.state.user, this.state.xml).reviews)) {
      return fail(isFrozenFile(this.state.xml) ? t('unit-review:error.superseded') : t('unit-review:error.read_only'))
    }
    if (this.#xmlEditor.isMergeViewActive()) return fail(t('unit-review:error.merge_view'))
    if (!this.#scan.complete) return fail(t('unit-review:error.parsing'))
    return true
  }

  /**
   * Whether the current user may set review marks.
   * @returns {boolean}
   */
  #isReviewer() {
    return userHasRole(this.state?.user ?? null, ['admin', 'reviewer'])
  }

  /**
   * Writes the review data into the document, replacing the existing review list.
   * @param {ReviewData} data
   * @param {boolean} addToHistory - False for automatic changes the user should not undo separately
   */
  #write(data, addToHistory) {
    reconcileReviewData(data, this.#scan.units, this.#carry, this.#gone)
    // record the path the units were found with, so that the units stay the same for all reviewers
    if (!data.unitPath || data.unitPath === DEFAULT_UNIT_PATH || this.#unitPath === PAGES_UNIT_PATH) data.unitPath = this.#scan.path ?? this.#unitPath
    const { summary } = combineReviews(this.#scan.units, data, { mode: this.#mode, llmVote: this.#llmVote })
    this.#writing = true
    try {
      writeStandOffList(this.#view(), LIST_TYPE, (indent, unit) => data.reviewers.size ? serializeReviewData(data, summary, indent, unit) : null, addToHistory)
    } finally {
      this.#writing = false
    }
    this.#refresh()
    testLog('UNIT_REVIEW_WRITTEN', { ...this.#summary })
  }

  /**
   * Makes sure the current user has a respStmt in the header, so `@resp` points somewhere.
   */
  async #ensureRespStmt() {
    if (await ensureUserRespStmt(this.#xmlEditor, this.state?.user, 'Reviewer')) this.#refresh()
  }

  /**
   * Sets the current user's mark on the given units.
   * @param {string[]} fingerprints
   * @param {MarkState|null} state
   * @param {{comment?: string, final?: boolean, removeLlmMarks?: boolean}} [options] - With
   *   removeLlmMarks, the marks of the LLM Reviewer on the units are removed
   * @returns {Promise<boolean>}
   */
  async markUnits(fingerprints, state, options = {}) {
    if (!this.#isReviewer()) {
      notify(t('unit-review:error.only_reviewers'), 'warning', 'exclamation-triangle')
      return false
    }
    this.#refresh()
    if (!this.#canWrite(false) || !fingerprints.length) return false
    if (state !== null) await this.#ensureRespStmt()
    const user = /** @type {any} */ (this.state?.user)
    const data = this.#readData(this.#view().state)
    const final = Boolean(options.final) && this.#mode === 'final'
    for (const fp of fingerprints) {
      const comment = options.comment ?? (state === 'not-ok' ? data.reviewers.get(user.username)?.marks.get(fp)?.comment : '') ?? ''
      setMark(data, { id: user.username }, fp, state, { comment, final })
      if (options.removeLlmMarks) {
        // also from the fingerprint before the edit, from which they would be carried over again
        const root = this.#carry.get(fp)
        for (const reviewer of data.reviewers.values()) {
          if (!reviewer.isLlm) continue
          for (const key of root ? [fp, root] : [fp]) {
            reviewer.marks.delete(key)
            reviewer.was.delete(key)
          }
        }
      }
    }
    this.#write(data, true)
    return true
  }

  // ── Units, lines and navigation ────────────────────────────────────

  /**
   * Returns the units overlapping the given line range.
   * @param {number} fromLine
   * @param {number} toLine
   * @returns {Unit[]}
   */
  #unitsOnLines(fromLine, toLine) {
    const doc = this.#view().state.doc
    const from = doc.line(fromLine).from
    const to = doc.line(toLine).to
    return this.#scan.units.filter(u => u.from <= to && u.to >= from)
  }

  /**
   * Returns the unit containing a position, or the units on its line if none contains it.
   * @param {number} pos
   * @returns {Unit[]}
   */
  #unitsAt(pos) {
    const containing = this.#scan.units.filter(u => u.from <= pos && u.to >= pos)
    if (containing.length) return containing.slice(-1)
    const line = this.#view().state.doc.lineAt(Math.min(pos, this.#view().state.doc.length)).number
    return this.#unitsOnLines(line, line)
  }

  /**
   * Whether a position lies inside a non-empty selection range.
   * @param {number} pos
   * @returns {boolean}
   */
  #inSelection(pos) {
    return this.#view().state.selection.ranges.some(r => !r.empty && r.from <= pos && r.to >= pos)
  }

  /**
   * Returns the units touched by the selection, or the unit at the cursor (see {@link #unitsAt}).
   * @returns {Unit[]}
   */
  #selectedUnits() {
    const state = this.#view().state
    /** @type {Unit[]} */
    const result = []
    for (const range of state.selection.ranges) {
      const units = range.empty
        ? this.#unitsAt(range.head)
        : this.#unitsOnLines(state.doc.lineAt(range.from).number, state.doc.lineAt(range.to).number)
      for (const unit of units) {
        if (!result.includes(unit)) result.push(unit)
      }
    }
    return result
  }

  /**
   * Keyboard and context menu command: marks the selected units, or the unit at `pos`, and moves on.
   * @param {MarkState|null} state
   * @param {boolean} final
   * @param {number} [pos] - The right-clicked position; ignored when it lies inside the selection
   * @returns {boolean}
   */
  #markAtCursor(state, final, pos) {
    this.#refresh()
    const units = pos === undefined || this.#inSelection(pos) ? this.#selectedUnits() : this.#unitsAt(pos)
    if (!units.length) {
      notify(t('unit-review:no_unit_here'), 'primary', 'info-circle')
      return true
    }
    if (final && this.#mode !== 'final') {
      notify(t('unit-review:final_mode_only'), 'primary', 'info-circle')
      return true
    }
    const fps = units.map(u => u.fingerprint)
    const last = /** @type {Unit} */ (units[units.length - 1])
    this.markUnits(fps, state, { final }).then(done => {
      if (!done) return
      if (state === 'not-ok' && units.length === 1) {
        this.#promptComment(last, final)
      } else if (state !== null) {
        this.goToNext('open', undefined, this.#endOf(last))
      }
    })
    return true
  }

  /**
   * Shows the comment field for a unit just marked not OK.
   * @param {Unit} unit
   * @param {boolean} final
   */
  #promptComment(unit, final) {
    const view = this.#view()
    // writing the mark may have moved the unit: find it again by its fingerprint
    const index = this.#indexOfUnit(unit)
    const current = this.#scan.units[index] ?? unit
    const coords = view.coordsAtPos(current.from)
    if (!coords) return
    const line = view.state.doc.lineAt(current.from).number
    const user = /** @type {any} */ (this.state?.user)
    const existing = this.#data.reviewers.get(user.username)?.marks.get(current.fingerprint)?.comment ?? ''
    openCommentPrompt({ left: coords.left, bottom: coords.bottom }, t('unit-review:comment_prompt_title', { line }), existing, comment => {
      view.focus()
      if (comment === null) return
      this.#refresh()
      const fp = this.#scan.units[index]?.fingerprint ?? current.fingerprint
      this.markUnits([fp], 'not-ok', { comment, final }).then(() => this.goToNext('open', undefined, this.#endOf(current)))
    }, { mentions: this.#mentionCandidates() })
  }

  /**
   * The persons that can be mentioned in a mark's comment.
   * @returns {MentionCandidate[]}
   */
  #mentionCandidates() {
    return mentionCandidates(this.#xmlEditor.getXmlTree(), getFileDataById(this.state?.xml)?.item?.created_by ?? null)
  }

  /**
   * Returns the end position of a unit, found again in the current unit list by its fingerprint.
   * @param {Unit} unit
   * @returns {number}
   */
  #endOf(unit) {
    return (this.#scan.units[this.#indexOfUnit(unit)] ?? unit).to
  }

  /**
   * Returns the index of a unit in the current unit list, matching by fingerprint (positions
   * change when the review list above the units is rewritten).
   * @param {Unit} unit
   * @returns {number}
   */
  #indexOfUnit(unit) {
    return this.#scan.units.findIndex(u => u.fingerprint === unit.fingerprint)
  }

  /**
   * Moves the cursor to the next unit the current user has not marked (`open`), the next unit
   * nobody has reviewed yet (`unreviewed`, the units the meter counts as not reviewed) or the next
   * unit whose combined state is not OK or disputed, or that were changed after a not-OK review
   * (`not-ok`), wrapping around.
   * @param {'open'|'unreviewed'|'not-ok'} kind
   * @param {number} [afterLine] - Defaults to the cursor line
   * @param {number} [afterPos] - Instead of a line: the units starting at or after this position,
   *   e.g. the end of the unit just marked, which may share its line with the next unit
   * @returns {boolean}
   */
  goToNext(kind, afterLine, afterPos) {
    this.#refresh()
    const view = this.#view()
    const doc = view.state.doc
    const line = afterLine ?? doc.lineAt(view.state.selection.main.head).number
    const me = this.state?.user?.username ?? ''
    /** @param {Unit} unit */
    const wanted = unit => {
      const combined = this.#combined.get(unit.fingerprint)
      if (kind === 'not-ok') return combined?.state === 'not-ok' || combined?.state === 'disputed' || needsRecheck(combined)
      if (kind === 'unreviewed') return !['ok', 'not-ok', 'disputed'].includes(combined?.state ?? 'open')
      return !this.#data.reviewers.get(me)?.marks.has(unit.fingerprint)
    }
    const units = this.#scan.units
    const after = units.filter(u => (afterPos === undefined ? doc.lineAt(u.from).number > line : u.from >= afterPos) && wanted(u))
    const target = after[0] ?? units.find(wanted)
    if (!target) {
      notify(kind !== 'not-ok' ? t('unit-review:all_reviewed') : t('unit-review:none_not_ok'), 'success', 'check-circle')
      return true
    }
    const targetLine = doc.lineAt(target.from)
    const anchor = targetLine.from + (/^\s*/.exec(targetLine.text)?.[0].length ?? 0)
    view.dispatch({ selection: { anchor: Math.max(anchor, target.from) }, scrollIntoView: true })
    view.focus()
    return true
  }

  // ── Strip ──────────────────────────────────────────────────────────

  /**
   * Returns a reviewer's display name.
   * @param {Reviewer} reviewer
   * @returns {string}
   */
  #reviewerName(reviewer) {
    if (reviewer.name) return reviewer.name
    const user = this.state?.user
    if (user && reviewer.id === user.username) return user.fullname || user.username
    const xmlDoc = this.#xmlEditor.getXmlTree()
    const respStmt = xmlDoc ? tei_utils.getRespStmtById(xmlDoc, reviewer.id) : null
    const persName = respStmt?.getElementsByTagName('persName')[0]?.textContent?.trim()
    return persName || this.#liveNames.get(reviewer.id) || reviewer.id
  }

  /**
   * Describes a combined state.
   * @param {CombinedUnit} combined
   * @returns {string}
   */
  #describe(combined) {
    const ok = combined.reviews.filter(r => r.mark.state === 'ok').length
    const notOk = combined.reviews.length - ok
    switch (combined.state) {
      case 'ok': return combined.final ? t('unit-review:state.ok_final') : t('unit-review:state.ok', { ok, notOk })
      case 'not-ok': return combined.final ? t('unit-review:state.not_ok_final') : t('unit-review:state.not_ok', { ok, notOk })
      case 'disputed': return t('unit-review:state.disputed', { ok, notOk })
      case 'stale': return t('unit-review:state.stale')
      default: return t('common:unit_review.unreviewed')
    }
  }

  /**
   * Tooltip text for a unit.
   * @param {Unit} unit
   * @returns {string}
   */
  #unitTitle(unit) {
    const combined = this.#combined.get(unit.fingerprint)
    if (!combined) return ''
    const lines = [`${unit.label ?? `<${unit.name}>`} · ${this.#describe(combined)}`]
    for (const { reviewer, mark } of combined.reviews) {
      const sign = mark.state === 'ok' ? '✓' : '✕'
      lines.push(`${sign} ${this.#reviewerName(reviewer)}${mark.final ? ` (${t('common:unit_review.final_marker')})` : ''} · ${formatWhen(reviewer.when)}${mark.comment ? `: ${mark.comment}` : ''}`)
    }
    for (const { reviewer, mark } of combined.was) {
      const name = this.#reviewerName(reviewer)
      const before = mark.state === 'ok' ? t('unit-review:title.before_edit_ok', { reviewer: name }) : t('unit-review:title.before_edit_not_ok', { reviewer: name })
      lines.push(before + (mark.comment ? `: ${mark.comment}` : ''))
    }
    return lines.join('\n')
  }

  /**
   * The speech bubble of the strip tab for a unit whose review needs attention: not OK, disputed or
   * changed after a not-OK review.
   * @param {CombinedUnit} combined
   * @returns {BubbleKind|undefined}
   */
  #bubbleKind(combined) {
    if (combined.state === 'disputed') return 'dots'
    const recheck = needsRecheck(combined)
    if (combined.state !== 'not-ok' && !recheck) return undefined
    const notOk = (recheck ? combined.was : combined.reviews).filter(r => r.mark.state === 'not-ok')
    return notOk.some(r => r.mark.comment) ? 'comment' : 'plain'
  }

  /**
   * Computes the line marks and sets them in the editor.
   * @param {EditorView} view
   */
  #updateStrip(view) {
    if (!this.#enabled) return
    const doc = view.state.doc
    /** @type {Map<number, {states: Set<string>, titles: string[], loose: boolean, bubble?: BubbleKind}>} */
    const lines = new Map()
    const entry = (/** @type {number} */ n) => {
      let e = lines.get(n)
      if (!e) lines.set(n, e = { states: new Set(), titles: [], loose: false })
      return e
    }
    for (const unit of this.#scan.units) {
      if (unit.to > doc.length) continue
      const combined = this.#combined.get(unit.fingerprint)
      const state = combined?.state ?? 'open'
      const title = this.#unitTitle(unit)
      const first = doc.lineAt(unit.from).number
      const last = doc.lineAt(unit.to).number
      for (let n = first; n <= last; n++) {
        const e = entry(n)
        e.states.add(state)
        if (n === first) {
          e.titles.push(title)
          if (combined) e.bubble = this.#bubbleKind(combined)
        }
      }
    }
    for (const range of this.#scan.looseText) {
      if (range.to > doc.length) continue
      const first = doc.lineAt(range.from).number
      const last = doc.lineAt(range.to).number
      for (let n = first; n <= last; n++) if (lines.has(n)) entry(n).loose = true
    }
    /** @type {LineMark[]} */
    const marks = []
    for (const [line, e] of lines) {
      /** @type {LineMarkState|null} */
      let state = null
      if (e.states.size > 1 || (e.loose && [...e.states].some(s => s !== 'open'))) {
        state = 'uncertain'
      } else {
        const only = /** @type {string} */ ([...e.states][0])
        if (only !== 'open') state = /** @type {LineMarkState} */ (only)
      }
      if (this.#drag) {
        const lo = Math.min(this.#drag.startLine, this.#drag.endLine)
        const hi = Math.max(this.#drag.startLine, this.#drag.endLine)
        if (line >= lo && line <= hi) state = 'drag'
      }
      if (!state) continue
      let title = e.titles.join('\n\n')
      if (state === 'uncertain') title = t('unit-review:strip.uncertain') + '\n\n' + title
      // a tab with a speech bubble on the first line of a unit whose review needs attention
      const bubble = state !== 'uncertain' && state !== 'drag' ? e.bubble : undefined
      if (bubble) title += '\n\n' + t('unit-review:strip.click_to_open')
      marks.push({ line, state, title, bubble })
    }
    view.dispatch({ effects: setUnitReviewMarkersEffect.of(buildUnitReviewMarkers(doc, marks)) })
  }

  /**
   * @param {EditorView} view
   * @param {BlockInfo} line
   * @param {MouseEvent} event
   * @returns {boolean}
   */
  #onStripMouseDown(view, line, event) {
    if (event.button !== 0) return false
    const n = view.state.doc.lineAt(line.from).number
    this.#drag = { startLine: n, endLine: n, notOk: event.altKey }
    event.preventDefault()
    return true
  }

  /**
   * @param {EditorView} view
   * @param {BlockInfo} line
   * @returns {boolean}
   */
  #onStripMouseOver(view, line) {
    if (!this.#drag) return false
    const n = view.state.doc.lineAt(line.from).number
    if (n !== this.#drag.endLine) {
      this.#drag.endLine = n
      this.#updateStrip(view)
    }
    return true
  }

  #endDrag() {
    const drag = this.#drag
    if (!drag) return
    this.#drag = null
    const view = this.#view()
    if (drag.startLine === drag.endLine) {
      this.#updateStrip(view)
      this.openReview(drag.startLine)
      return
    }
    const units = this.#unitsOnLines(Math.min(drag.startLine, drag.endLine), Math.max(drag.startLine, drag.endLine))
    this.#updateStrip(view)
    if (units.length) this.markUnits(units.map(u => u.fingerprint), drag.notOk ? 'not-ok' : 'ok')
  }

  /**
   * Opens the review popover for the units on a line.
   * @param {number} line - 1-based line number
   */
  openReview(line) {
    this.#refresh()
    const view = this.#view()
    const units = this.#unitsOnLines(line, line)
    const unit = units[0]
    if (!unit) return
    const coords = view.coordsAtPos(view.state.doc.line(line).from)
    if (!coords) return
    const user = /** @type {any} */ (this.state?.user)
    const combined = /** @type {CombinedUnit} */ (this.#combined.get(unit.fingerprint))
    const mine = combined.reviews.find(r => r.reviewer.id === user?.username)
    /** @type {PopoverReview[]} */
    const others = [
      ...combined.reviews.filter(r => r !== mine).map(({ reviewer, mark }) => ({
        who: this.#reviewerName(reviewer), state: mark.state, comment: mark.comment,
        when: reviewer.when, final: mark.final, was: false
      })),
      ...combined.was.map(({ reviewer, mark }) => ({
        who: this.#reviewerName(reviewer), state: mark.state, comment: mark.comment,
        when: reviewer.when, final: false, was: true
      }))
    ]
    const text = unescapeXml(view.state.doc.sliceString(unit.from, Math.min(unit.to, unit.from + 200)).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim())
    const readOnly = !this.#isReviewer() || !this.#canWrite(true)
    openReviewPopover({
      at: { left: coords.left, bottom: coords.bottom },
      title: t('unit-review:popover.line', { line }),
      subtitle: `<${unit.name}> ${text.slice(0, 60)}`,
      state: mine?.mark.state ?? null,
      comment: mine?.mark.comment ?? '',
      final: Boolean(mine?.mark.final),
      canFinal: this.#mode === 'final' && this.#isReviewer(),
      others,
      combined: t('unit-review:popover.combined', { state: this.#describe(combined) }),
      note: units.length > 1 ? t('unit-review:popover.shared_line', { count: units.length }) : undefined,
      readOnly,
      hideOwn: !this.#isReviewer(),
      mentions: this.#mentionCandidates(),
      onSave: ({ state, comment, final }) => {
        const fps = this.#unitsOnLines(line, line).map(u => u.fingerprint)
        this.markUnits(fps, state, { comment, final }).then(() => view.focus())
      }
    })
  }

  /**
   * Scrolls to the unit with a fingerprint and opens its review popover (used by the Messages
   * dialog). Review mode must be on.
   * @param {string} fingerprint
   * @returns {Promise<boolean>} False if the document has no unit with this fingerprint
   */
  async openReviewAtUnit(fingerprint) {
    this.#refresh()
    const unit = this.#scan.units.find(u => u.fingerprint === fingerprint)
    if (!unit) return false
    const view = this.#view()
    view.dispatch({ selection: { anchor: unit.from }, effects: View.scrollIntoView(unit.from, { y: 'center' }) })
    // the popover is placed at the line's screen position, which is known after the scroll
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    this.openReview(view.state.doc.lineAt(unit.from).number)
    return true
  }

  // ── Meter, diagnostics, context menu ───────────────────────────────

  /** @returns {HTMLElement} */
  #createMeter() {
    const meter = document.createElement('span')
    meter.className = 'unit-review-meter'
    meter.dataset.testid = 'unit-review-meter'
    // clicking it expands the diagnostics drawer, which lists the units that are not OK or disputed
    meter.dataset.revealsDiagnostics = ''
    meter.style.cssText = 'display:none;align-items:center;cursor:pointer;padding:4px 6px'
    // The bar alone shows the progress; the counts are in the tooltip shown on hover. The tooltip
    // content needs a single wrapper: sl-tooltip anchors its popup to the first element in its
    // default slot, which would be the warning icon, hidden most of the time, so that the popup
    // would be placed in the top left corner of the window (#902).
    meter.innerHTML = '<sl-tooltip hoist placement="top"><div slot="content"><span class="ur-text"></span><br><small class="ur-hint"></small></div><span class="ur-anchor" style="display:inline-flex;align-items:center"><sl-icon class="ur-warning" name="exclamation-triangle" style="display:none;margin-right:4px;color:var(--sl-color-warning-600)"></sl-icon><span class="ur-bar" style="display:inline-flex;width:90px;height:7px;border-radius:4px;overflow:hidden;background:var(--sl-color-neutral-200,#e4e6ea)"><i style="background:#2f9e57"></i><i style="background:#d64545"></i><i style="background:#e0a020"></i></span></span></sl-tooltip>'
    // the units nobody has reviewed yet are not listed in the diagnostics drawer: without units
    // to list there, clicking goes to the next of them
    meter.addEventListener('click', () => {
      if (!this.#diagnosticsKey && this.getMissingLayoutMessage() === null) this.goToNext('unreviewed')
    })
    return meter
  }

  /**
   * Updates the tooltip hint on what clicking the meter does, which depends on whether the
   * diagnostics drawer lists review entries.
   */
  #updateMeterHint() {
    const hint = this.#meter?.querySelector('.ur-hint')
    if (!hint) return
    hint.textContent = this.getMissingLayoutMessage() !== null ? '' : this.#diagnosticsKey
      ? t('unit-review:meter.hint_drawer')
      : t('unit-review:meter.hint_next')
  }

  #updateMeter() {
    const meter = this.#meter
    if (!meter) return
    const s = this.#summary
    const missingLayout = this.getMissingLayoutMessage()
    const visible = this.#enabled && (s.units > 0 || missingLayout !== null)
    meter.style.display = visible ? 'inline-flex' : 'none'
    this.#updateMeterHint()
    ;/** @type {HTMLElement} */ (meter.querySelector('.ur-warning')).style.display = missingLayout !== null ? '' : 'none'
    if (!visible) return
    if (missingLayout !== null) {
      ;/** @type {HTMLElement} */ (meter.querySelector('.ur-text')).textContent = t('unit-review:meter.no_pages', { message: missingLayout })
      for (const bar of /** @type {HTMLElement[]} */ (Array.from(meter.querySelectorAll('.ur-bar i')))) bar.style.width = '0'
      return
    }
    const bars = /** @type {HTMLElement[]} */ (Array.from(meter.querySelectorAll('.ur-bar i')))
    const pct = (/** @type {number} */ n) => `${(n / s.units) * 100}%`
    ;/** @type {HTMLElement} */ (bars[0]).style.width = pct(s.ok)
    ;/** @type {HTMLElement} */ (bars[1]).style.width = pct(s.notOk)
    ;/** @type {HTMLElement} */ (bars[2]).style.width = pct(s.disputed)
    const parts = [t('unit-review:meter.ok', { count: s.ok }), t('unit-review:meter.not_ok', { count: s.notOk })]
    if (s.disputed) parts.push(t('unit-review:meter.disputed', { count: s.disputed }))
    parts.push(t('unit-review:meter.open', { count: s.open }))
    ;/** @type {HTMLElement} */ (meter.querySelector('.ur-text')).textContent = parts.join(' · ')
  }

  /**
   * Lists not-OK and disputed units in the diagnostics drawer.
   */
  #updateDiagnostics() {
    const view = this.#xmlEditor.getView?.()
    if (!view) return
    const state = view.state
    const llmRanges = collectDiagnostics(state).filter(d => d.source === LLM_REVIEW_SOURCE)
    /** @type {Diagnostic[]} */
    const own = []
    const reviewer = this.#isReviewer()
    const me = this.state?.user?.username
    for (const unit of this.#scan.units) {
      if (unit.to > state.doc.length) continue
      const combined = this.#combined.get(unit.fingerprint)
      const recheck = needsRecheck(combined)
      if (!combined || (combined.state !== 'not-ok' && combined.state !== 'disputed' && !recheck)) continue
      const humanNotOk = combined.reviews.some(r => !r.reviewer.isLlm && r.mark.state === 'not-ok')
      if (!humanNotOk && combined.state === 'not-ok' && llmRanges.some(d => d.from < unit.to && d.to > unit.from)) continue
      const notOkReviews = (recheck ? combined.was : combined.reviews).filter(r => r.mark.state === 'not-ok')
      const comments = notOkReviews.map(r => `${this.#reviewerName(r.reviewer)}${r.mark.comment ? `: ${r.mark.comment}` : ''}`)
      const what = recheck ? t('unit-review:diagnostic.changed') : combined.state === 'disputed' ? t('unit-review:diagnostic.disputed') : t('unit-review:diagnostic.not_ok')
      // the diagnostics drawer gives the entry the stripe the review gutter shows for the unit
      const kind = recheck ? 'changed' : combined.state === 'disputed' ? 'disputed' : 'not-ok'
      const line = state.doc.lineAt(unit.from)
      const fp = unit.fingerprint
      const params = { what, comments: comments.join('; ') }
      const message = recheck ? t('unit-review:diagnostic.message_recheck', params) : t('unit-review:diagnostic.message', params)
      if (this.#dismissed.has(`${fp}\u0000${message}`)) continue
      const ownNotOk = reviewer && !recheck && combined.reviews.some(r => r.reviewer.id === me && r.mark.state === 'not-ok')
      /** @type {DrawerAction[]} */
      const actions = [
        // only reviewers can mark units
        ...(reviewer ? [
          { name: t('common:unit_review.ok'), apply: () => { this.markUnits([fp], 'ok') } },
          { name: t('common:unit_review.not_ok'), apply: () => { this.markUnits([fp], 'not-ok') } }
        ] : []),
        { name: t('unit-review:action.view'), apply: (/** @type {EditorView} */ v, /** @type {number} */ from) => { this.openReview(v.state.doc.lineAt(from).number) } },
        ...(ownNotOk ? [{ name: t('unit-review:action.delete_mine'), icon: 'trash', apply: () => { this.markUnits([fp], null) } }] : [])
      ]
      own.push(/** @type {Diagnostic & {unitFingerprint: string}} */ ({
        from: unit.from,
        to: Math.min(unit.to, line.to),
        severity: 'info',
        markClass: `cm-unit-review-${kind}`,
        message,
        // the drawer shows the comments with the reviewers instead of the plain-text message; the
        // state is shown by the stripe colour (markClass)
        renderMessage: reviewMessageRenderer(
          notOkReviews.map(r => ({ reviewer: r.reviewer.id, reviewerName: this.#reviewerName(r.reviewer), comment: r.mark.comment || undefined })),
          recheck ? t('unit-review:diagnostic.recheck_hint') : undefined
        ),
        // for #onDeleted()
        unitFingerprint: fp,
        actions
      }))
    }
    // empty without diagnostics: #onEditorUpdate() re-merges only while the key is set, and
    // re-merging an empty set after every replacement by another source would make plugins that
    // always re-merge (e.g. the LLM review) and this one replace the diagnostics in turn forever
    const key = own.length ? `${reviewer}|` + own.map(d => `${d.from}:${d.to}:${d.message}:${d.actions?.length}`).join('|') : ''
    if (key === this.#diagnosticsKey) return
    this.#diagnosticsKey = key
    this.#updateMeterHint()
    // not from inside a dispatch
    setTimeout(() => {
      this.#renderingDiagnostics = true
      try {
        applyMergedDiagnostics(view, SOURCE, own)
      } finally {
        this.#renderingDiagnostics = false
      }
    }, 0)
  }

  /**
   * Hides the review diagnostics a reviewer dismissed in the diagnostics drawer. For other users
   * they come back, since they show the reviewers' feedback.
   * @param {Diagnostic[]} dismissed
   */
  #onDismissed(dismissed) {
    if (!this.#isReviewer()) return
    for (const d of dismissed) {
      if (d.source !== SOURCE) continue
      const unit = this.#scan.units.find(u => u.from === d.from)
      if (unit) this.#dismissed.add(`${unit.fingerprint}\u0000${d.message}`)
    }
  }

  /**
   * Deletes the not-OK marks behind the review diagnostics a reviewer deleted in the diagnostics
   * drawer, of all reviewers including the LLM Reviewer, also those from before an edit. OK marks
   * stay, so a disputed unit becomes OK.
   * @param {Diagnostic[]} deleted
   */
  #onDeleted(deleted) {
    const fps = deleted
      .filter(d => d.source === SOURCE)
      .map(d => /** @type {Diagnostic & {unitFingerprint?: string}} */ (d).unitFingerprint)
      .filter(fp => typeof fp === 'string')
    if (!fps.length || !this.#isReviewer()) return
    this.#refresh()
    if (!this.#canWrite(false)) return
    const data = this.#readData(this.#view().state)
    for (const fp of /** @type {string[]} */ (fps)) {
      // the marks before the edit, from which they would be carried over again
      const root = this.#carry.get(fp)
      for (const reviewer of data.reviewers.values()) {
        for (const key of root ? [fp, root] : [fp]) {
          if (reviewer.marks.get(key)?.state === 'not-ok') reviewer.marks.delete(key)
          if (reviewer.was.get(key)?.state === 'not-ok') reviewer.was.delete(key)
        }
      }
    }
    this.#write(data, true)
    testLog('UNIT_REVIEW_MARKS_DELETED', { count: fps.length })
  }

  /**
   * Context menu row of review mode: coloured icon buttons that act on the right-clicked unit
   * (or on the selected units, if the click was inside the selection).
   * @returns {Array<{element: HTMLElement, section: 'rows', order: number, onBeforeShow: (ctx: {readOnly: boolean, pos: number}) => void}>}
   */
  getContextMenuItems() {
    let pos = 0
    /** @type {Array<{icon: string, cls: string, title: string, run: () => void, final?: boolean, nav?: boolean}>} */
    const specs = [
      { icon: 'check-lg', cls: 'ok', title: t('unit-review:menu.ok', { shortcut: key('Ctrl+Enter') }), run: () => this.#markAtCursor('ok', false, pos) },
      { icon: 'x-lg', cls: 'not-ok', title: t('unit-review:menu.not_ok', { shortcut: key('Ctrl+Shift+Enter') }), run: () => this.#markAtCursor('not-ok', false, pos) },
      { icon: 'patch-check', cls: 'ok', final: true, title: t('unit-review:menu.final_ok', { shortcut: key('Ctrl+Alt+Enter') }), run: () => this.#markAtCursor('ok', true, pos) },
      { icon: 'patch-exclamation', cls: 'not-ok', final: true, title: t('unit-review:menu.final_not_ok', { shortcut: key('Ctrl+Alt+Shift+Enter') }), run: () => this.#markAtCursor('not-ok', true, pos) },
      { icon: 'eraser', cls: 'remove', title: t('unit-review:menu.remove', { shortcut: key('Ctrl+Shift+Backspace') }), run: () => this.#markAtCursor(null, false, pos) },
      { icon: 'check2-all', cls: 'ok-outline', title: t('unit-review:menu.mark_above'), run: () => this.#markAbove(pos) },
      { icon: 'arrow-down-circle', cls: 'nav', nav: true, title: t('unit-review:menu.next_open'), run: () => this.goToNext('open', this.#view().state.doc.lineAt(pos).number) },
      { icon: 'exclamation-circle', cls: 'nav', nav: true, title: t('unit-review:menu.next_not_ok'), run: () => this.goToNext('not-ok', this.#view().state.doc.lineAt(pos).number) }
    ]
    const row = document.createElement('div')
    row.className = 'xml-editor-context-menu__history-row unit-review-menu-row'
    row.dataset.testid = 'unit-review-menu-row'
    const label = document.createElement('span')
    label.className = 'xml-editor-context-menu__history-label'
    label.textContent = t('unit-review:menu.label')
    row.append(label)
    const buttons = specs.map(spec => {
      const btn = document.createElement('button')
      btn.className = `xml-editor-context-menu__history-btn unit-review-menu-btn unit-review-menu-btn--${spec.cls}`
      btn.title = spec.title
      btn.setAttribute('aria-label', spec.title)
      btn.dataset.testid = `unit-review-menu-${spec.icon}`
      const icon = document.createElement('sl-icon')
      icon.setAttribute('name', spec.icon)
      btn.append(icon)
      btn.addEventListener('click', () => spec.run())
      row.append(btn)
      return { btn, spec }
    })
    /** @param {{readOnly: boolean, pos: number}} ctx */
    const onBeforeShow = ctx => {
      pos = ctx.pos
      row.style.display = this.#enabled ? '' : 'none'
      if (!this.#enabled) return
      const canMark = this.#isReviewer() && this.#canWrite(true)
      for (const { btn, spec } of buttons) {
        btn.hidden = Boolean(spec.final) && this.#mode !== 'final'
        btn.disabled = !spec.nav && !canMark
      }
    }
    return [{ element: row, section: 'rows', order: 10, onBeforeShow }]
  }

  /**
   * Marks all units the current user has not marked, from the start of the document up to the
   * given position (default: the cursor), as OK.
   * @param {number} [pos]
   */
  #markAbove(pos) {
    this.#refresh()
    const view = this.#view()
    const line = view.state.doc.lineAt(Math.min(pos ?? view.state.selection.main.head, view.state.doc.length)).number
    const me = this.state?.user?.username ?? ''
    const units = this.#unitsOnLines(1, line).filter(u => !this.#data.reviewers.get(me)?.marks.has(u.fingerprint))
    if (units.length) this.markUnits(units.map(u => u.fingerprint), 'ok')
  }
}

export default UnitReviewPlugin
