/**
 * Editor Sync Plugin
 *
 * Synchronizes the XML editor and the PDF viewer in both directions while the "Locate in PDF"
 * toggle button (crosshair icon), which the plugin contributes to the PDF viewer's statusbar
 * (via `pdfViewer.statusbarItems`), is on:
 *
 * - XML -> PDF: when another node is selected in the XML editor, the PDF region the node was
 *   extracted from is looked up and highlighted. Other plugins request such a lookup via the
 *   `pdfSearch.searchNode` extension point (see ServicesPlugin.searchNodeContentsInPdf()).
 *   Nodes without text, and nodes whose text is not found, are passed to the
 *   `pdfSearch.fallback` handlers. In documents with page breaks (`<pb/>`), the text is first
 *   looked up only on the PDF page that the nearest preceding `<pb/>` points to, and in the
 *   whole PDF only if it is not found there. This finds short or repeated text such as running
 *   heads, footers and page numbers (`<note place="headnote">`, `<page>`) on the right page.
 * - PDF -> XML: when the user pages through the PDF (`pdfViewer.pageChanged`), the XML editor
 *   is scrolled to the `<pb/>` of that page, without changing the selection. If the node
 *   navigation steps through `<pb/>` elements, that `<pb/>` becomes the current node instead,
 *   and stepping through them shows the page of each `<pb/>` in the PDF.
 *
 * Cross-component behaviours (see docs/development/cross-component-behaviours.md):
 *
 * | Trigger | Conditions | Effect |
 * | --- | --- | --- |
 * | XML editor selection changed | toggle on, selected node is not a `<pb/>` | `searchNode()`: highlight the node in the PDF |
 * | XML editor selection changed (e.g. ‹ › in a `<pb/>` navigation) | toggle on, selected node is a `<pb/>` | PDF shows the page of the `<pb/>` |
 * | `pdfViewer.pageChanged`, user-initiated | toggle on, navigation xpath (`state.xpath`) selects the `<pb/>` of the page | `xpath` state set to that `<pb/>` (#1007) |
 * | `pdfViewer.pageChanged`, user-initiated | toggle on, otherwise | XML editor scrolled to the `<pb/>` of the page |
 *
 * A `<pb/>` points to a PDF page by its `n` attribute or, if it has none, by its position
 * among all `<pb/>` elements, shifted by the offset learned from earlier matches in the
 * document. Nothing depends on the document's variant.
 */

/**
 * @import { PluginContext } from '../../modules/plugin-context.js'
 * @import { RangeWithNode } from '../../modules/xmleditor.js'
 * @import { StatusToggleButton } from '../../modules/panels/widgets/status-toggle-button.js'
 * @import { PdfViewerStatusbarContribution } from '../pdfviewer/plugin.js'
 * @import { PDFJSViewer } from '../../modules/pdfviewer.js'
 * @import { NavXmlEditor } from '../../modules/navigatable-xmleditor.js'
 * @import PdfViewerPlugin from '../pdfviewer/plugin.js'
 * @import { PageBreakHint } from '../../modules/tei-utils.js'
 * @import { MatchResult } from '../../modules/pdf-text-matcher.js'
 */

/**
 * The API of the pdfviewer plugin (see PdfViewerPlugin.getApi())
 * @typedef {PDFJSViewer & Pick<PdfViewerPlugin, 'showStatusMessage'|'clearStatusMessage'>} PdfViewerApi
 */

import { Plugin } from '../../modules/plugin-base.js'
import ep from '../../extension-points.js'
import { PanelUtils } from '../../modules/panels/index.js'
import { UIStorage } from '../../modules/ui-storage.js'
import { isInTeiText, getPageBreakHint, findPageBreak, getPageBreakText, getPdfLookupNode } from '../../modules/tei-utils.js'
import { parseNavigationXpath, navigationXpath } from '../../modules/navigation-xpath-utils.js'

/** Storage key of the toggle state */
const STORAGE_KEY = 'enabled'

/** Minimum length of the text of a page for verifying that a `<pb/>` belongs to a PDF page */
const MIN_VERIFY_TEXT_LENGTH = 20

/** Delay in milliseconds after which a running lookup shows {@link SEARCHING_MESSAGE} */
const SEARCHING_MESSAGE_DELAY = 300

/** Statusbar message shown while a lookup takes longer than {@link SEARCHING_MESSAGE_DELAY} */
const SEARCHING_MESSAGE = 'Searching for the selection in the PDF, please wait...'

/** Tooltip of the "Locate in PDF" toggle button */
const TOGGLE_TOOLTIP = 'Locate in PDF: highlight the selected XML element in the PDF, and scroll the XML editor along when paging the PDF'

class EditorSyncPlugin extends Plugin {
  static extensionPoints = [ep.pdfViewer.statusbarItems, ep.pdfViewer.pageChanged, ep.pdfSearch.searchNode];

  /** @param {PluginContext} context */
  constructor(context) {
    super(context, {
      name: 'editor-sync',
      deps: ['logger', 'pdfviewer', 'xmleditor']
    })
  }

  get #logger() { return this.getDependency('logger') }
  /** @returns {PdfViewerApi} */
  get #pdfViewer() { return /** @type {PdfViewerApi} */ (/** @type {unknown} */ (this.getDependency('pdfviewer'))) }
  /** @returns {NavXmlEditor} */
  get #xmlEditor() { return /** @type {NavXmlEditor} */ (/** @type {unknown} */ (this.getDependency('xmleditor'))) }

  /** @type {StatusToggleButton|null} */
  #toggle = null

  /** @type {Node|null} The node looked up last on a selection change */
  #lastNode = null

  /**
   * Offsets between the PDF page of a match and the page break hint of its node, learned
   * from the matches in the current document; null while unknown
   * @type {{n: number|null, ordinal: number|null}}
   */
  #pageOffsets = { n: null, ordinal: null }

  /** @type {number} Counts the lookups, so that only the latest one updates the statusbar */
  #searchCount = 0

  /**
   * Whether the "Locate in PDF" toggle button is on.
   * @returns {boolean}
   */
  isEnabled() {
    return Boolean(this.#toggle?.checked)
  }

  /**
   * Starts listening to selection changes in the XML editor.
   * @returns {Promise<void>}
   */
  async start() {
    this.#xmlEditor.on('selectionChanged', (/** @type {RangeWithNode[]} */ ranges) => this.#onSelectionChanged(ranges))
  }

  /**
   * Resets the page offsets learned for the previous document.
   * @returns {void}
   */
  onXmlChange() {
    this.#pageOffsets = { n: null, ordinal: null }
  }

  /**
   * Extension point handler for `ep.pdfViewer.statusbarItems`.
   * Called by PdfViewerPlugin.start() to collect the widgets of the PDF viewer's statusbar.
   * Delegates to {@link EditorSyncPlugin#getStatusbarItems}.
   * @returns {PdfViewerStatusbarContribution[]}
   */
  [ep.pdfViewer.statusbarItems]() {
    return this.getStatusbarItems()
  }

  /**
   * Creates the "Locate in PDF" toggle button, restoring its last state.
   * @returns {PdfViewerStatusbarContribution[]}
   */
  getStatusbarItems() {
    const widget = /** @type {StatusToggleButton} */ (PanelUtils.createToggleButton({
      icon: 'crosshair',
      tooltip: TOGGLE_TOOLTIP,
      appearance: 'flat',
      checked: this.#loadEnabled(),
      name: 'syncToggle'
    }))
    widget.addEventListener('widget-change', (evt) => this.#onToggleChange(/** @type {CustomEvent} */ (evt)))
    this.#toggle = widget
    return [{ element: widget, section: 'left', order: 10, priority: 10 }]
  }

  /**
   * Extension point handler for `ep.pdfSearch.searchNode`.
   * Called by ServicesPlugin.searchNodeContentsInPdf() to locate a node in the PDF.
   * Delegates to {@link EditorSyncPlugin#searchNode}.
   * @param {Element} node
   * @returns {Promise<void>}
   */
  async [ep.pdfSearch.searchNode](node) {
    return this.searchNode(node)
  }

  /**
   * Given a node in the XML, locates and highlights the region of the PDF
   * it was extracted from, using fuzzy sequence matching on the node's
   * ordered text content. Nodes outside `/TEI/text` (e.g. in the teiHeader)
   * are ignored, since they have no counterpart in the PDF. Nodes without text
   * (e.g. `<pb/>`) and nodes whose text is not found are passed to the
   * `pdfSearch.fallback` handlers. While a lookup takes longer than
   * {@link SEARCHING_MESSAGE_DELAY} ms, as the first one in a document does while the text
   * of the PDF pages is extracted, the PDF viewer's statusbar says so.
   * @param {Element} node
   * @returns {Promise<void>}
   */
  async searchNode(node) {
    if (!isInTeiText(node)) {
      return
    }
    const pdfViewer = this.#pdfViewer
    const searchId = ++this.#searchCount
    // The first lookup in a document extracts the text of all PDF pages, which can take a
    // few seconds: tell the user while a lookup takes longer than a moment
    const searchingTimer = setTimeout(() => {
      if (searchId === this.#searchCount) {
        pdfViewer.showStatusMessage(SEARCHING_MESSAGE, { variant: 'default', timeout: 0 })
      }
    }, SEARCHING_MESSAGE_DELAY)
    try {
      const result = await this.#lookup(node)
      if (searchId !== this.#searchCount) {
        // A later lookup has started and owns the statusbar message
        return
      }
      if (result === 'not-found') {
        pdfViewer.showStatusMessage('No sufficiently similar text found in the PDF')
      } else {
        pdfViewer.clearStatusMessage()
      }
    } catch (error) {
      if (searchId === this.#searchCount) {
        pdfViewer.clearStatusMessage()
      }
      throw error
    } finally {
      clearTimeout(searchingTimer)
    }
  }

  /**
   * Looks up the node in the PDF, see {@link searchNode}.
   * @param {Element} node - A node in `/TEI/text`
   * @returns {Promise<'found'|'not-found'|'no-text'>} Whether the node was found by its text or
   *   by a `pdfSearch.fallback` handler, not found, or has no text and no fallback position
   */
  async #lookup(node) {
    if (node.localName === 'pb') {
      return await this.#goToPageOfPageBreak(node) ? 'found' : 'no-text'
    }
    const queryText = getNodeText(node).join(' ')
    if (!queryText.trim()) {
      // Empty elements such as <pb/> have no text to search for, but a
      // pdfSearch.fallback handler may still know their page
      if (await this.#searchFallback(node)) {
        this.#logger.debug('PDF position of an element without text found by a pdfSearch.fallback handler')
        return 'found'
      }
      return 'no-text'
    }
    // If the node originates from a footnote, prepend the printed footnote
    // number: the footnote text in the PDF physically starts with it
    const footnoteId = getSourceFootnoteId(node)
    const query = footnoteId ? `${footnoteId} ${queryText}` : queryText
    const match = await this.#search(node, query)
    if (match) {
      this.#logger.debug(`PDF match: page ${match.page}, score ${match.score.toFixed(3)}`)
      return 'found'
    }
    if (await this.#searchFallback(node)) {
      this.#logger.debug('PDF position found by a pdfSearch.fallback handler')
      return 'found'
    }
    this.#logger.debug(`No PDF match for query: ${query.slice(0, 80)}...`)
    return 'not-found'
  }

  /**
   * Shows the PDF page of a `<pb/>`, e.g. when the node navigation steps through `<pb/>`
   * elements. The page is the first candidate page of the `<pb/>` (its `n` or position, shifted
   * by the learned offset or not) on which the text that follows the `<pb/>` is found. If the
   * text cannot verify a page (e.g. the PDF has no text layer), the `pdfSearch.fallback` handlers
   * are asked, and then the most likely candidate page is used.
   * @param {Element} pb
   * @returns {Promise<boolean>} Whether a page was shown
   */
  async #goToPageOfPageBreak(pb) {
    const pdfViewer = this.#pdfViewer
    // a <pb/> has no region of its own to highlight
    pdfViewer.clearHighlight()
    const hint = getPageBreakHint(pb)
    const pages = hint ? this.#candidatePages(hint, pdfViewer.pdfDoc?.numPages ?? 0) : []
    const text = getPageBreakText(pb)
    if (text.length >= MIN_VERIFY_TEXT_LENGTH) {
      for (const page of pages) {
        if (await pdfViewer.findMatch(text, { pages: [page] })) {
          this.#learnPageOffsets(pb, page)
          await pdfViewer.goToPage(page)
          return true
        }
      }
    }
    if (await this.#searchFallback(pb)) {
      return true
    }
    if (pages.length === 0) {
      return false
    }
    await pdfViewer.goToPage(pages[0])
    return true
  }

  /**
   * Searches the PDF for the query, first on the pages that the page break hint of the node
   * points to, then on all pages.
   * @param {Element} node - The node the query was taken from
   * @param {string} query
   * @returns {Promise<MatchResult|null>}
   */
  async #search(node, query) {
    const pdfViewer = this.#pdfViewer
    const hint = getPageBreakHint(node)
    if (hint) {
      const pages = this.#candidatePages(hint, pdfViewer.pdfDoc?.numPages ?? 0)
      if (pages.length > 0) {
        const match = await pdfViewer.search(query, { pages })
        if (match) {
          this.#logger.debug(`PDF match on page ${match.page} found via <pb/> hint (pages ${pages.join(', ')})`)
          return match
        }
      }
    }
    const match = await pdfViewer.search(query)
    if (match) {
      this.#learnPageOffsets(node, match.page)
    }
    return match
  }

  /**
   * The PDF pages that a page break hint points to: its `n` and its ordinal, each shifted by
   * the learned offset if there is one, and unshifted.
   * @param {PageBreakHint} hint
   * @param {number} pageCount - Number of pages of the PDF
   * @returns {number[]} Distinct 1-based page numbers within the PDF, most likely first
   */
  #candidatePages(hint, pageCount) {
    const { n: offsetN, ordinal: offsetOrdinal } = this.#pageOffsets
    const pages = [
      hint.n !== null && offsetN !== null ? hint.n + offsetN : null,
      offsetOrdinal !== null ? hint.ordinal + offsetOrdinal : null,
      hint.n,
      hint.ordinal
    ]
    return [...new Set(pages)].filter(p => p !== null && p >= 1 && p <= pageCount)
  }

  /**
   * Records the offsets between the PDF page at which a node was found and the page break
   * hint of the node, for mapping `<pb/>` elements to PDF pages in both directions.
   * @param {Node} node
   * @param {number} page - 1-based PDF page
   * @returns {void}
   */
  #learnPageOffsets(node, page) {
    const hint = getPageBreakHint(node)
    if (hint) {
      this.#pageOffsets = {
        n: hint.n === null ? null : page - hint.n,
        ordinal: page - hint.ordinal
      }
    }
  }

  /**
   * Extension point handler for `ep.pdfViewer.pageChanged`.
   * Called by PdfViewerPlugin when the current page of the PDF viewer has changed.
   * Delegates to {@link EditorSyncPlugin#onPdfPageChanged}.
   * @param {number} page - 1-based page number
   * @param {{userInitiated: boolean}} info
   * @returns {Promise<void>}
   */
  async [ep.pdfViewer.pageChanged](page, info) {
    return this.onPdfPageChanged(page, info)
  }

  /**
   * Follows a PDF page that the user navigated to in the XML editor, if the toggle button is on.
   * If the node navigation steps through `<pb/>` elements, the `<pb/>` of the page becomes the
   * current node (see {@link EditorSyncPlugin#selectPageBreak}). Otherwise the XML editor is
   * scrolled to the `<pb/>` without changing the selection, so that no lookup in the PDF follows.
   * Only user navigation counts: the PDF navigation that a lookup causes must not come back
   * here, or the two directions would trigger each other.
   * @param {number} page - 1-based page number
   * @param {{userInitiated: boolean}} info
   * @returns {Promise<void>}
   */
  async onPdfPageChanged(page, { userInitiated }) {
    if (!userInitiated || !this.isEnabled()) {
      return
    }
    const doc = this.#xmlEditor.getXmlTree()
    if (!doc) {
      return
    }
    const pb = await this.#findPageBreakForPage(doc, page)
    if (!pb) {
      return
    }
    if (await this.selectPageBreak(pb)) {
      return
    }
    try {
      this.#xmlEditor.scrollToNode(pb)
    } catch (error) {
      // the editor content may not be in sync with the DOM (e.g. malformed XML)
      this.#logger.debug(`Cannot scroll the XML editor to the page break of page ${page}: ${String(error)}`)
    }
  }

  /**
   * Makes a `<pb/>` the current node of the node navigation, if the navigation expression of the
   * `xpath` state selects it (e.g. `//tei:text//tei:pb`). The XPath navigation plugin then selects
   * (and in focus mode focuses) the page, and the changed selection is looked up in the PDF like any
   * other. Nothing is dispatched if the `<pb/>` already is the current node.
   * @param {Element} pb
   * @returns {Promise<boolean>} Whether the navigation steps through the `<pb/>`, i.e. the
   *   `<pb/>` is now the current node
   */
  async selectPageBreak(pb) {
    const current = parseNavigationXpath(this.state?.xpath)
    if (!current) {
      return false
    }
    /** @type {Element[]} */
    let nodes
    try {
      nodes = this.#xmlEditor.getDomNodesByXpath(current.path)
    } catch (error) {
      this.#logger.debug(`Cannot evaluate the navigation xpath "${current.path}": ${String(error)}`)
      return false
    }
    const index = nodes.indexOf(pb) + 1
    if (index === 0) {
      return false
    }
    if (index !== current.index) {
      await this.dispatchStateChange({ xpath: navigationXpath(current.path, index) })
    }
    return true
  }

  /**
   * Finds the `<pb/>` of a PDF page. Candidates are the `<pb/>` elements whose `n` or
   * position among all `<pb/>` elements equals the page, shifted by the learned offset if
   * there is one, and unshifted. The first candidate whose page text is found on the PDF page
   * wins. If none can be verified that way (e.g. because the PDF has no text layer), the
   * candidate given by a learned offset is used, if any.
   * @param {Document} doc
   * @param {number} page - 1-based PDF page
   * @returns {Promise<Element|null>}
   */
  async #findPageBreakForPage(doc, page) {
    const { n: offsetN, ordinal: offsetOrdinal } = this.#pageOffsets
    /** @type {Array<{pb: Element|null, learned: boolean}>} */
    const candidates = [
      { pb: offsetN !== null ? findPageBreak(doc, { n: page - offsetN }) : null, learned: true },
      { pb: offsetOrdinal !== null ? findPageBreak(doc, { ordinal: page - offsetOrdinal }) : null, learned: true },
      { pb: findPageBreak(doc, { n: page }), learned: false },
      { pb: findPageBreak(doc, { ordinal: page }), learned: false }
    ]
    /** @type {Set<Element>} */
    const checked = new Set()
    for (const { pb } of candidates) {
      if (!pb || checked.has(pb)) continue
      checked.add(pb)
      const text = getPageBreakText(pb)
      if (text.length >= MIN_VERIFY_TEXT_LENGTH && await this.#pdfViewer.findMatch(text, { pages: [page] })) {
        return pb
      }
    }
    return candidates.find(c => c.learned && c.pb)?.pb ?? null
  }

  /**
   * Asks the `pdfSearch.fallback` handlers of other plugins for the PDF page of a node
   * whose text could not be found in the PDF, and scrolls to the first page returned.
   * @param {Element} node
   * @returns {Promise<boolean>} Whether a page was found
   */
  async #searchFallback(node) {
    const pdfViewer = this.#pdfViewer
    const pageCount = pdfViewer.pdfDoc?.numPages ?? 0
    const results = await this.context.invokePluginEndpoint(
      ep.pdfSearch.fallback, [node, { xml: this.state?.xml ?? null, pageCount }], { result: 'values', throws: false }
    )
    const pages = (Array.isArray(results) ? results : []).map(r => r?.page)
    const page = pages.find(p => Number.isInteger(p) && p >= 1 && p <= pageCount)
    if (!page) {
      return false
    }
    this.#learnPageOffsets(node, page)
    await pdfViewer.goToPage(page)
    return true
  }

  /**
   * Looks up the newly selected node in the PDF if the toggle button is on.
   * @param {RangeWithNode[]} ranges
   * @returns {Promise<void>}
   */
  async #onSelectionChanged(ranges) {
    // workaround for the node selection not being updated immediately
    await new Promise(resolve => setTimeout(resolve, 100))
    const node = this.#getSearchNode(/** @type {{node?: Element|null}|undefined} */ (ranges?.[0])?.node ?? null)
    if (this.isEnabled() && node && node !== this.#lastNode) {
      // Record the node before awaiting the search: "selectionChanged" can fire
      // several times in quick succession for the same effective selection (e.g.
      // during initial document load), each scheduling this async handler. Without
      // updating #lastNode synchronously here, all of them would still see the stale
      // value while the first search is in flight and re-trigger the PDF lookup.
      this.#lastNode = node
      await this.searchNode(node)
    }
  }

  /**
   * The node whose position is looked up in the PDF, see {@link getPdfLookupNode}. Null if the
   * cursor is in an element without a single position in the PDF (e.g. in the whitespace
   * directly inside `<text>`), in which case the PDF viewer does not navigate.
   * @param {Element|null} cursorNode - the element at the cursor
   * @returns {Element|null}
   */
  #getSearchNode(cursorNode) {
    // Without a navigation xpath, the selected node is just the element at the cursor
    const xmlEditor = this.#xmlEditor
    const selectedNode = xmlEditor.parentPath ? xmlEditor.selectedNode : null
    return getPdfLookupNode(selectedNode, cursorNode)
  }

  /**
   * @param {CustomEvent} evt - `widget-change` event of the toggle button
   * @returns {Promise<void>}
   */
  async #onToggleChange(evt) {
    const checked = Boolean(evt.detail.checked)
    this.uiStorage.set(STORAGE_KEY, checked)
    this.#logger.info(`Locate in PDF is: ${checked}`)
    if (!checked) {
      this.#pdfViewer.clearHighlight()
      return
    }
    const selectedNode = this.#xmlEditor.selectedNode
    if (selectedNode) {
      await this.searchNode(selectedNode)
    }
  }

  /**
   * The persisted toggle state. Migrates the state saved by the PDF viewer plugin.
   * @returns {boolean}
   */
  #loadEnabled() {
    const legacyStorage = new UIStorage('pdfviewer')
    const legacy = legacyStorage.get('autosearch')
    if (legacy !== undefined) {
      legacyStorage.remove('autosearch')
      if (this.uiStorage.get(STORAGE_KEY) === undefined) {
        this.uiStorage.set(STORAGE_KEY, Boolean(legacy))
      }
    }
    return Boolean(this.uiStorage.get(STORAGE_KEY, false))
  }
}

export default EditorSyncPlugin

/**
 * Returns a list of non-empty text content from all text nodes contained in the given node
 * @param {Node} node
 * @returns {string[]}
 */
function getNodeText(node) {
  /** @type {string[]} */
  const texts = []
  const walk = (/** @type {Node} */ current) => {
    if (current.nodeType === Node.TEXT_NODE) {
      const text = current.textContent?.trim()
      if (text) texts.push(text)
    } else {
      for (const child of current.childNodes) walk(child)
    }
  }
  walk(node)
  return texts
}

/**
 * Returns the printed footnote identifier for a node, if the project's
 * ad-hoc convention applies: a `source="fnNN"` attribute on the node or an
 * ancestor marks the footnote the node was extracted from. This convention
 * is non-standard and may change - keep ALL knowledge of it inside this
 * function; callers only see "text to prepend to the PDF search query".
 * @param {Element} node
 * @returns {string|null} The printed footnote number, or null
 */
export function getSourceFootnoteId(node) {
  /** @type {Element|null} */
  let current = node
  while (current && current.nodeType === 1 /* ELEMENT_NODE */) {
    const source = current.getAttribute('source')
    if (source && /^fn\d+$/.test(source)) {
      return source.slice(2)
    }
    current = current.parentElement
  }
  return null
}
