/**
 * @import {SyntaxNode, Tree} from '@lezer/common'
 * @import {Extension, SelectionRange, ChangeSpec, ChangeSet} from '@codemirror/state'
 * @import {ViewUpdate} from '@codemirror/view'
 * @import {Diagnostic} from '@codemirror/lint'
 */

/**
 * @typedef {SelectionRange} RangeWithNode
 * @property {Element?} node - The DOM node at this range
 * @property {string?} xpath - XPath to the DOM node
 */

/**
 * @typedef {Object} XMLEditorEventMap - Maps event names to their data types
 * @property {RangeWithNode[]} selectionChanged - Emitted when editor selection changes
 * @property {null} editorReady - Emitted when editor is ready for interaction
 * @property {ViewUpdate} editorUpdate - Emitted when editor content changes
 * @property {ViewUpdate} editorUpdateDelayed - Emitted 1 second after last change
 * @property {Diagnostic[]} editorXmlNotWellFormed - Emitted when XML is invalid
 * @property {null} editorXmlWellFormed - Emitted when XML becomes valid
 * @property {Error} editorXmlSyncError - Emitted when the XML is well-formed but the
 *   internal DOM/syntax-tree link step failed (a sync bug, not an XML validity problem)
 * @property {boolean} editorReadOnly - Emitted when read-only state changes
 * @property {string} editorBeforeLoad - Emitted before loading new document
 * @property {null} editorAfterLoad - Emitted after loading and syncing new document
 * @property {null} editorShowMergeView - Emitted when the merge view is shown
 * @property {MergeViewHideEventData} editorHideMergeView - Emitted when the merge view is removed
 */

/**
 * Data of the `editorHideMergeView` event
 * @typedef {object} MergeViewHideEventData
 * @property {boolean} replaced - True if the merge view is removed only to show a merge view with
 *   another version right afterwards (`showMergeView()` while a merge view is active)
 */

/**
 * The two documents compared in the merge view, as returned by `XMLEditor#getMergeViewDocuments()`
 * @typedef {object} MergeViewDocuments
 * @property {string} current - The current editor content
 * @property {string} incoming - The version compared with, after the whitespace normalization of
 *   the merge view diff if whitespace differences are ignored
 * @property {{current: string, incoming: string}} titles - The edition titles of both documents
 */

/**
 * @typedef {object} ProcessingInstructionData
 * @property {string} target
 * @property {string} data
 * @property {Number} position
 * @property {string} fullText
 */

/**
 * @typedef {object} Logger
 * @property {(message: any, level?: number) => void} debug
 * @property {(message: any) => void} log
 * @property {(message: any) => void} info
 * @property {(message: any) => void} warn
 * @property {(message: any) => void} error
 */

import { EditorState, EditorSelection, Compartment, Transaction, StateEffect, Annotation } from "@codemirror/state";
import { unifiedMergeView, goToNextChunk, goToPreviousChunk, getChunks, getOriginalDoc, diff } from "@codemirror/merge"
import { EditorView, keymap, lineNumbers, highlightActiveLineGutter, highlightSpecialChars, drawSelection, dropCursor, crosshairCursor, highlightActiveLine, rectangularSelection } from "@codemirror/view"
import { xml, xmlLanguage } from "@codemirror/lang-xml";
import { syntaxTree, syntaxParserRunning, indentUnit, foldInside, foldedRanges, foldEffect, unfoldEffect, foldGutter, foldKeymap, indentOnInput, syntaxHighlighting, bracketMatching } from "@codemirror/language"
import { history, historyKeymap, defaultKeymap, indentWithTab } from "@codemirror/commands"
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from "@codemirror/autocomplete"
import { editorPhrases } from "./codemirror/phrases.js"
import { searchKeymap } from "@codemirror/search"
import { linter, lintGutter, forceLinting, nextDiagnostic } from "@codemirror/lint"

// custom modules

import { selectionChangeListener, isExtension } from './codemirror/codemirror-utils.js';
import { EventEmitter } from './event-emitter.js';
import { xmlTagSync } from "./codemirror/xml-tag-sync.js";
import { selectionMatches } from "./codemirror/selection-matches.js";
import { createCompletionSource } from './codemirror/autocomplete.js';
import { XmlEditorDomSync } from './xml-editor-dom-sync.js';
import { getTheme } from './codemirror/editor-themes.js';
import { normalizeXmlWhitespaceForDiff } from './diff-utils.js';
import { isMilestone } from './navigation-xpath-utils.js';
import { getRevisionLabel } from './tei-utils.js';
import { focusModeExtension, focusRangeField, setFocusRangeEffect, focusActionsFacet } from './codemirror/focus-mode.js';
import { t } from './i18n.js';
/**
 * @import {EditorTheme} from './codemirror/editor-themes.js'
 * @import {FocusAction} from './codemirror/focus-mode.js'
 * @import {SyncResult} from './xml-editor-dom-sync.js'
 */

/**
 * An XML editor based on the CodeMirror editor, which keeps the CodeMirror syntax tree and a DOM XML 
 * tree in sync as far as possible, and provides linting and diffing.
 * 
 * @fires XMLEditor#selectionChanged - Fired when editor selection changes
 * @fires XMLEditor#editorReady - Fired when editor is ready for interaction
 * @fires XMLEditor#editorUpdate - Fired when editor content changes
 * @fires XMLEditor#editorUpdateDelayed - Fired 1 second after last content change
 * @fires XMLEditor#editorXmlNotWellFormed - Fired when XML becomes invalid
 * @fires XMLEditor#editorXmlWellFormed - Fired when XML becomes valid
 * @fires XMLEditor#editorXmlSyncError - Fired when XML is well-formed but the internal
 *   DOM/syntax-tree link step failed
 * @fires XMLEditor#editorReadOnly - Fired when read-only state changes
 * @fires XMLEditor#editorBeforeLoad - Fired before loading new document
 * @fires XMLEditor#editorShowMergeView - Fired when the merge view is shown
 * @fires XMLEditor#editorHideMergeView - Fired when the merge view is removed
 */
/** Marks transactions that apply another user's saved changes (see {@link XMLEditor#applyRemoteContent}) */
export const remoteChange = Annotation.define();

/**
 * Whether an editor update applies another user's saved changes, which are not the user's own edits.
 * @param {ViewUpdate} update
 * @returns {boolean}
 */
export function isRemoteUpdate(update) {
  return update.transactions.some(tr => tr.annotation(remoteChange) === true);
}

/** Above this share of changed characters, {@link XMLEditor#applyRemoteContent} gives up */
const REMOTE_CHANGE_MAX_SHARE = 0.5;

/** Class of the editor element while no document is loaded */
const NO_DOCUMENT_CLASS = 'cm-no-document';

/**
 * Hides the scroller (gutters and content) while no document is loaded. Hidden content cannot be
 * focused, so no cursor can be placed in the empty editor either.
 */
const noDocumentTheme = EditorView.baseTheme({
  [`&.${NO_DOCUMENT_CLASS} .cm-scroller`]: { visibility: 'hidden' }
});

export class XMLEditor extends EventEmitter {

  // Event name constants, no longer needed with the typed EventEmitter but kept for backwards compatibility
  static EVENT_SELECTION_CHANGED = "selectionChanged";
  static EVENT_EDITOR_READY = "editorReady";
  static EVENT_EDITOR_UPDATE = "editorUpdate"
  static EVENT_EDITOR_DELAYED_UPDATE = "editorUpdateDelayed"
  static EVENT_EDITOR_XML_NOT_WELL_FORMED = "editorXmlNotWellFormed"
  static EVENT_EDITOR_XML_WELL_FORMED = "editorXmlWellFormed"
  static EVENT_EDITOR_XML_SYNC_ERROR = "editorXmlSyncError"
  static EVENT_EDITOR_READONLY = "editorReadOnly"
  static EVENT_EDITOR_BEFORE_LOAD = "editorBeforeLoad"
  static EVENT_EDITOR_AFTER_LOAD = "editorAfterLoad"
  static EVENT_EDITOR_SHOW_MERGE_VIEW = "editorShowMergeView"
  static EVENT_EDITOR_HIDE_MERGE_VIEW = "editorHideMergeView"

  // private members

  /** @type {EditorView} */
  #view // the EditorView instance

  #documentVersion = 0 // internal counter to track changes in the document
  #changeCount = 0 // content changes, counted at once
  #syncedChangeCount = 0 // the change count of the content last synced into the DOM tree
  /**
   * The changes of the editor content since the content that the DOM tree and its position maps
   * were last built from, or null if there are none. The DOM tree is synced 1 s after a change:
   * until then, positions from the maps are mapped through these changes.
   * @type {ChangeSet|null}
   */
  #unsyncedChanges = null

  /**
   * Encapsulates DOM <-> syntax tree synchronisation and preserves the last-known
   * good state across transient malformed edits. All access to `#xmlTree`,
   * `#syntaxTree`, and the syntax/DOM maps goes through this instance.
   * @type {XmlEditorDomSync}
   */
  #domSync;

  /** @type {boolean} */
  #isReady = false

  /** 
   * Promise that resolves when the editor is ready and the XML document is loaded
   * @type {Promise<void> | null} 
   */
  #readyPromise = null

  /**
   * Incremented by every {@link loadXml}, so that a load whose content arrives after the one of a
   * newer load does not overwrite the editor
   * @type {number}
   */
  #loadGeneration = 0

  /**
   * true if the content of the editor is different from the original XML document
   * @type {boolean}
   */
  #editorIsDirty = false


  /**
   * true if the editor is read-only
   * @type {boolean}
   */
  #editorIsReadOnly = false 

  /**
   * The original XML document, when in merge view mode
   * @type {string}
   */
  #original = ''

  /**
   * The unmodified incoming XML content last passed to showMergeView, before
   * any whitespace normalization. Kept so the merge view can be redrawn when
   * setIgnoreWhitespaceInDiff() toggles the normalization on/off.
   * @type {string}
   */
  #incomingXml = ''

  /**
   * The incoming document as last passed to the merge view (after whitespace normalization, if
   * enabled). The merge view changes its copy when a single change is rejected, so a difference
   * tells {@link acceptAllDiffs} that changes were rejected individually.
   * @type {string}
   */
  #mergeViewIncoming = ''

  /**
   * Whether leading/trailing line whitespace and insignificant inter-tag
   * linebreak differences are ignored when computing the merge view diff.
   * @type {boolean}
   */
  #ignoreWhitespaceInDiff = true

  /**
   * MutationObserver for merge view buttons
   * @type {MutationObserver|null}
   */
  #mergeViewObserver = null

  /**
   * Edition titles for merge view buttons
   * @type {{current: string, incoming: string} | null}
   */
  #mergeViewTitles = null

  /**  @type {XMLSerializer} */
  #serializer; // an XMLSerializer object or one with a compatible API

  /** @type {Logger} */
  #logger;

  /** @type {Extension | null} */
  #mergeViewExt = null;

  // compartments
  #historyCompartment = new Compartment()
  #mergeViewCompartment = new Compartment()
  #autocompleteCompartment = new Compartment()
  #linterCompartment = new Compartment()
  #focusActionsCompartment = new Compartment()
  /** @type {Map<string, FocusAction>} */
  #focusActions = new Map()
  #updateListenerCompartment = new Compartment()
  #selectionChangeCompartment = new Compartment()
  #lineWrappingCompartment = new Compartment()
  #foldGutterCompartment = new Compartment()
  #horizontalScrollbarCompartment = new Compartment()
  #tabSizeCompartment = new Compartment()
  #indentationCompartment = new Compartment()
  #readOnlyCompartment = new Compartment()
  #cursorAllowed = false
  #editGuardCompartment = new Compartment()

  #xmlTagSyncCompartment = new Compartment()
  #themeCompartment = new Compartment()
  /** @type {import('./codemirror/editor-themes.js').EditorTheme} */
  #currentTheme = getTheme('default')
  #readOnlyBackgroundShown = false
  // the editor's class attribute is managed by CodeMirror, so the no-document class goes through a facet
  #noDocumentCompartment = new Compartment()
  #documentShown = true


  /**
   * Constructs an XMLEditor instance.
   * @param {string} editorDivId - The ID of the div element where the XML editor will be shown.
   * @param {Object?} tagData - Autocompletion data
   * @param {Logger?} logger - Logger instance; falls back to console if not provided
   */
  constructor(editorDivId, tagData, logger = null) {
    super();

    this.#logger = logger ?? console
    this.#domSync = new XmlEditorDomSync({ logger: this.#logger })
    this.#markAsNotReady()

    const editorDiv = document.getElementById(editorDivId);
    if (!editorDiv) {
      throw new Error(`Element with ID ${editorDivId} not found.`);
    }

    // list of extensions to be used in the editor
    // history() is placed in a compartment so it can be cleared when a new document is loaded (fixes #387)
    const extensions = [
      editorPhrases(),
      lineNumbers(),
      highlightActiveLineGutter(),
      highlightSpecialChars(),
      this.#historyCompartment.of(history()),
      this.#foldGutterCompartment.of(foldGutter()),
      drawSelection(),
      dropCursor(),
      EditorState.allowMultipleSelections.of(true),
      indentOnInput(),
      this.#themeCompartment.of(getTheme('default').extensions),
      bracketMatching(),
      closeBrackets(),
      autocompletion(),
      rectangularSelection(),
      crosshairCursor(),
      highlightActiveLine(),
      selectionMatches(),
      keymap.of([
        ...closeBracketsKeymap,
        ...defaultKeymap,
        ...searchKeymap,
        ...historyKeymap,
        ...foldKeymap,
        ...completionKeymap,
        // lintKeymap without Mod-Shift-m: diagnostics are listed in the diagnostics drawer, not the lint panel
        { key: 'F8', run: nextDiagnostic }
      ]),
      xml(),
      this.#xmlTagSyncCompartment.of(xmlTagSync),
      this.#linterCompartment.of([]),
      this.#selectionChangeCompartment.of([]),
      this.#updateListenerCompartment.of([]),
      this.#mergeViewCompartment.of([]),
      this.#autocompleteCompartment.of([]),
      this.#lineWrappingCompartment.of([]),
      this.#horizontalScrollbarCompartment.of([]),
      keymap.of([indentWithTab]),
      this.#tabSizeCompartment.of([]),
      this.#indentationCompartment.of([]),
      this.#readOnlyCompartment.of([]),
      this.#editGuardCompartment.of([]),
      focusModeExtension,
      this.#focusActionsCompartment.of([]),
      noDocumentTheme,
      this.#noDocumentCompartment.of([]),
    ];

    if (tagData) {
      this.startAutocomplete(tagData);
    }
    // editor view
    // Explicitly set root to document to ensure proper style injection
    // when editor is inside slotted content of web components (like sl-split-panel)
    this.#view = new EditorView({
      state: EditorState.create({ doc: "", extensions }),
      parent: editorDiv,
      root: document
    });
    // nothing is loaded yet: show neither line numbers nor an empty active line
    this.#setDocumentShown(false)

    // indentation and tab size
    this.configureIntenation("  ", 4)

    // xml serializer
    this.#serializer = new XMLSerializer();

    // state change listeners
    this.addSelectionChangeListener(this.#onSelectionChange.bind(this))
    this.addUpdateListener(this.#onUpdate.bind(this))
  }

  /**
   * Type-safe event emission with autocompletion support
   * @template {keyof XMLEditorEventMap} K
   * @param {K} event - Event name
   * @param {XMLEditorEventMap[K]} data - Event data
   * @param {object} [options] - Emit options
   * @returns {Promise<PromiseSettledResult<any>[] | undefined>}
   */
  async emit(event, data, options) {
    return super.emit(event, data, options);
  }

  /**
   * Type-safe event listener registration with autocompletion support
   * @template {keyof XMLEditorEventMap} K  
   * @param {K} event - Event name
   * @param {(data: XMLEditorEventMap[K], signal?: AbortSignal) => void | Promise<void>} listener - Event handler
   * @returns {number} Listener ID for removal
   */
  on(event, listener) {
    return super.on(event, listener);
  }

  /**
   * Type-safe one-time event listener registration with autocompletion support
   * @template {keyof XMLEditorEventMap} K  
   * @param {K} event - Event name
   * @param {(data: XMLEditorEventMap[K], signal?: AbortSignal) => void | Promise<void>} listener - Event handler
   * @returns {number} Listener ID for removal
   */
  once(event, listener) {
    return super.once(event, listener);
  }

  /**
   * Type-safe event listener removal
   * @param {number | keyof XMLEditorEventMap} eventOrId - Event name or listener ID
   * @param {Function} [listener] - Specific listener function (when first param is event name)
   */
  off(eventOrId, listener) {
    return super.off(eventOrId, listener);
  }

  /**
   * Resolves a namespace prefix used in the editor to its URI.
   * @todo: should be configurable  by the user
   * @param {string|null} prefix The namespace prefix to resolve.
   * @returns {string|null} The namespace URI associated with the prefix, or empty if not found.
   */
  namespaceResolver(prefix) {
    if (!prefix) return null;
    /** @type {Record<string,string>} */
    const namespaces = {
      'tei': 'http://www.tei-c.org/ns/1.0',
      'xml': 'http://www.w3.org/XML/1998/namespace'
    }
    return namespaces[prefix] || null;
  };

  /**
   * Claim a reconfigurable CodeMirror extension slot.
   * Appends a new Compartment to the live EditorState via StateEffect.appendConfig.
   * Call this during install() of a dependent plugin.
   * @param {Extension} [initial] Initial extension value (default: empty)
   * @returns {{ reconfigure: (ext: Extension) => void }}
   */
  createExtensionSlot(initial = []) {
    if (!this.#view) throw new Error('XMLEditor not initialized');
    const compartment = new Compartment();
    this.#view.dispatch({
      effects: StateEffect.appendConfig.of(compartment.of(initial))
    });
    return {
      reconfigure: (ext) => {
        if (!isExtension(ext)) throw new TypeError('Argument must have the Extension interface');
        this.#view.dispatch({ effects: compartment.reconfigure(ext) });
      }
    };
  }

  /**
   * Add one or more linter extensions to the editor
   * @param {Extension} extension
   */
  addLinter(extension) {
    if (!isExtension(extension)) {
      this.#logger.log(extension)
      throw new TypeError("Argument must have the Extension interface")
    }
    const extensions = this.#linterCompartment.get(this.#view.state) || []
    this.#view.dispatch({
      effects: this.#linterCompartment.reconfigure([extensions, extension])
    });
  }

  /**
   * Register a lint source function as a CodeMirror linter with a gutter.
   * Wraps the function in the CodeMirror `linter()` and `lintGutter()` extensions
   * so callers do not need to import from `@codemirror/lint` directly.
   * Note: linter config options (delay, etc.) are not forwarded because the
   * `linterConfig` facet is shared across all linters and cannot have conflicting
   * per-field values. The effective delay is determined by whichever linter sets it.
   * @param {(view: import('@codemirror/view').EditorView) => import('@codemirror/lint').Diagnostic[] | Promise<import('@codemirror/lint').Diagnostic[]>} fn
   */
  registerLintSource(fn) {
    this.addLinter([linter(fn), lintGutter()]);
  }

  /**
   * Force an immediate re-run of all registered linters.
   * Useful after an async data fetch that linters depend on.
   */
  refreshLinting() {
    forceLinting(this.#view);
  }

  /**
   * Adds an update listener
   * @param {(update:ViewUpdate) => void} listener 
   */
  addUpdateListener(listener) {
    if (typeof listener != "function") {
      throw new TypeError("Argument must be a function")
    }
    const listeners = this.#updateListenerCompartment.get(this.#view.state) || []
    this.#view.dispatch({
      effects: this.#updateListenerCompartment.reconfigure([listeners, EditorView.updateListener.of(listener)])
    })
  }

  /**
   * Adds an selection change listener
   * @param {(ranges:SelectionRange[]) => void} listener
   */
  addSelectionChangeListener(listener) {
    if (typeof listener != "function") {
      throw new TypeError("Argument must be a function")
    }
    const listeners = this.#selectionChangeCompartment.get(this.#view.state) || []
    this.#view.dispatch({
      effects: this.#selectionChangeCompartment.reconfigure([listeners, selectionChangeListener(listener)])
    })
  }

  /**
   * Configures the indentation unit and tab size for the editor.
   * @param {string} indentUnitString The indentation unit string, default is "  " for two spaces
   * @param {Number} tabSize The tab size, default is 4 spaces
   */
  configureIntenation(indentUnitString = "  ", tabSize=4) {
    this.#view.dispatch({
      effects: [
        this.#tabSizeCompartment.reconfigure(EditorState.tabSize.of(tabSize)),
        this.#indentationCompartment.reconfigure(indentUnit.of(indentUnitString))
      ]
    });
  }

  /**
   * Sets the editor to read-only mode, i.e. the user cannot edit the content of the editor.
   * `EditorView.editable` only disables the contentEditable DOM surface, so it does not stop
   * a merge view's built-in per-chunk accept/reject controls, which dispatch transactions
   * programmatically (tagged "accept"/"revert") rather than through DOM input. A
   * transactionFilter is added to block those transactions outright while read-only.
   *
   * With `allowCursor`, the content stays focusable (cursor, selection, keyboard shortcuts), and the
   * filter rejects every change made by the user instead, except undo and redo: plugins still write
   * programmatically, e.g. review marks and comments of users who cannot edit the document.
   * @param {Boolean} value
   * @param {{allowCursor?: boolean}} [options]
   */
  async setReadOnly(value, { allowCursor = false } = {}) {
    this.#editorIsReadOnly = Boolean(value)
    this.#cursorAllowed = this.#editorIsReadOnly && allowCursor
    const cursorAllowed = this.#cursorAllowed
    const extensions = [EditorView.editable.of(!this.#editorIsReadOnly || cursorAllowed)];
    if (this.#editorIsReadOnly) {
      extensions.push(EditorState.transactionFilter.of(tr => {
        if (tr.isUserEvent("accept") || tr.isUserEvent("revert")) return []
        if (cursorAllowed && tr.docChanged && tr.annotation(Transaction.userEvent) !== undefined
          && !tr.isUserEvent("undo") && !tr.isUserEvent("redo")) return []
        return tr
      }));
    }
    this.#view.dispatch({
      effects: [this.#readOnlyCompartment.reconfigure(extensions)]
    });
    await this.emit("editorReadOnly", this.#editorIsReadOnly)
  }

  /**
   * Returns true if the editor is read-only but keeps the cursor (see {@link setReadOnly}).
   * @returns {boolean}
   */
  isCursorAllowed() {
    return this.#cursorAllowed
  }

  /**
   * Returns true if the editor is read-only, i.e. the user cannot edit the content of the editor.
   * @returns {boolean}
   */
  isReadOnly() {
    return this.#editorIsReadOnly
  }

  /**
   * Installs a soft, UI-only guard that restricts user-driven edits (transactions carrying a
   * `userEvent` annotation, e.g. typing, paste, cut) based on the first element matched by the
   * given XPath. Programmatic transactions (no `userEvent` annotation — document load,
   * merge/sync operations, etc.) are never intercepted, so guarded content remains fully
   * writable outside the CodeMirror UI. Pass `null` to remove the guard.
   * @param {string | null} xpath - XPath of the reference element, or null to clear the guard.
   * @param {Object} [options]
   * @param {'blacklist' | 'whitelist'} [options.mode='blacklist'] - `'blacklist'` rejects edits
   *   that touch the matched element's content; `'whitelist'` rejects edits that fall anywhere
   *   outside it (e.g. the document's root tag or a leading processing instruction).
   * @param {boolean} [options.contentOnly=false] - When true, the reference range excludes the
   *   matched element's own opening/closing tags (via `foldInside`) - e.g. with `whitelist` this
   *   allows editing a `<text>` element's content while still rejecting edits to `<text>`'s own
   *   attributes or closing tag.
   * @param {boolean} [options.allowUndo=false] - When true, undo and redo pass the guard, e.g. so
   *   that programmatic changes inside the guarded element (which are never intercepted) can be
   *   undone by the user.
   */
  setEditGuardXpath(xpath, { mode = 'blacklist', contentOnly = false, allowUndo = false } = {}) {
    if (!xpath) {
      this.#view.dispatch({ effects: this.#editGuardCompartment.reconfigure([]) });
      return;
    }
    const filter = EditorState.transactionFilter.of(tr => {
      if (!tr.docChanged || tr.annotation(Transaction.userEvent) === undefined) {
        return tr;
      }
      if (allowUndo && (tr.isUserEvent('undo') || tr.isUserEvent('redo'))) {
        return tr;
      }
      let referenceNode;
      try {
        referenceNode = this.getSyntaxNodeByXpath(xpath);
      } catch {
        // Nothing to guard against (e.g. element absent from this document).
        return tr;
      }
      if (contentOnly) {
        const inner = foldInside(referenceNode);
        if (inner) referenceNode = inner;
      }
      let rejected = false;
      tr.changes.iterChangedRanges((fromA, toA) => {
        let violates;
        if (mode === 'whitelist') {
          // Reject unless the change is fully contained within the reference element -
          // a change straddling its boundary (e.g. starting inside <text> and extending
          // past </text>) must not be allowed to touch anything outside it. Boundaries are
          // inclusive for a pure insertion point, so typing at the very start/end of the
          // reference range (e.g. right after <text>'s opening tag) is still allowed.
          const fullyInside = fromA === toA
            ? fromA >= referenceNode.from && fromA <= referenceNode.to
            : fromA >= referenceNode.from && toA <= referenceNode.to;
          violates = !fullyInside;
        } else {
          // Reject on any overlap (partial or full) with the reference element.
          const overlaps = fromA === toA
            ? fromA > referenceNode.from && fromA < referenceNode.to
            : fromA < referenceNode.to && toA > referenceNode.from;
          violates = overlaps;
        }
        if (violates) rejected = true;
      });
      return rejected ? [] : tr;
    });
    this.#view.dispatch({ effects: this.#editGuardCompartment.reconfigure(filter) });
  }

  /**
   * Returns the current state of the editor. If false await the promise returned from 
   * isReadyPromise()
   * @returns {boolean} - Returns true if the editor is ready and the XML document is loaded
   */
  isReady() {
    return this.#isReady
  }

  /**
   * Returns a promise that resolves when the editor is ready, the XML document is loaded and
   * both syntax and xml trees are configured and synchronized
   * @returns {Promise<void> | null} - A promise that resolves when the editor is ready and the XML document is loaded
   */
  isReadyPromise() {
    return this.#readyPromise
  }

  /**
   * A method that returns a promise that resolves when the editor is ready
   * @returns {Promise<void>}
   */
  async whenReady() {
    return this.#isReady ? Promise.resolve() : this.#readyPromise ? this.#readyPromise : Promise.resolve()
  }

  /**
   * Loads XML, either from a string or from a given path. 
   * @async
   * @param {string} xmlPathOrString - The URL or path to the XML file, or an xml string
   * If another document is loaded while this one is fetched, the content of the outdated load is
   * discarded, whatever the order in which the fetches complete.
   * @param {string} xmlPathOrString - The URL or path to the XML file, or an xml string
   * @returns {Promise<boolean>} - A promise that resolves when the document is fully loaded and the editor is ready,
   *   with `false` if the load was superseded by a newer one and its content was discarded, otherwise `true`.
   * @throws {Error} - If there's an error loading or parsing the XML.
   */
  async loadXml(xmlPathOrString) {
    const generation = ++this.#loadGeneration
    // this created the isReadyPromise
    this.#markAsNotReady()

    // fetch xml if path
    const xml = await this.#fetchXml(xmlPathOrString);
    if (generation !== this.#loadGeneration) {
      // a newer load started while this one was fetched: it takes care of the content and readiness
      return false
    }

    
    // inform listeners about the xml
    await this.emit("editorBeforeLoad", xml)
    if (generation !== this.#loadGeneration) return false

    // Clear undo/redo history so the previous document's edits cannot be undone into new doc (fixes #387)
    this.clearHistory();

    // Hide the editor to prevent flash of unprocessed content while post-load
    // handlers (e.g. header folding) run. Revealed after all handlers complete.
    this.#view.dom.style.visibility = 'hidden';
    try {
      // display xml in editor, this triggers the update handlers
      // use addToHistory: false to prevent undo from going back before document load (fixes #221)
      this.#view.dispatch({
        changes: { from: 0, to: this.#view.state.doc.length, insert: xml },
        selection: EditorSelection.cursor(0),
        annotations: Transaction.addToHistory.of(false)
      });
      this.#documentVersion = 0;
      this.#setDocumentShown(true);
      await this.isReadyPromise();

      // Mark as clean AFTER the editor is ready and all update handlers have run
      // This prevents auto-save from being triggered during initial load
      this.#editorIsDirty = false;

      // Emit after load event
      await this.emit("editorAfterLoad", null);
    } finally {
      this.#view.dom.style.visibility = '';
    }
    return true
  }

  /**
   * Applies another user's version of the document as changes to the changed ranges only, so that
   * folds, popovers and the scroll position stay. The change is not the user's own edit: it does not
   * make the editor dirty and cannot be undone. Gives up when the editor is dirty, the new text is
   * not well-formed or most of the document changed; the caller then loads the document instead.
   * @param {string} xml - The new content
   * @returns {Promise<boolean>} Whether the changes were applied
   */
  async applyRemoteContent(xml) {
    if (this.#editorIsDirty || this.isMergeViewActive()) return false;
    const parsed = new DOMParser().parseFromString(xml, "application/xml");
    if (parsed.getElementsByTagName("parsererror").length) return false;
    const current = this.#view.state.doc.toString();
    if (current === xml) return true;
    const changes = diff(current, xml, { scanLimit: 10000, timeout: 200 });
    const changed = changes.reduce((sum, c) => sum + Math.max(c.toA - c.fromA, c.toB - c.fromB), 0);
    if (changed > REMOTE_CHANGE_MAX_SHARE * Math.max(current.length, xml.length)) return false;
    this.#view.dispatch({
      changes: changes.map(c => ({ from: c.fromA, to: c.toA, insert: xml.slice(c.fromB, c.toB) })),
      annotations: [remoteChange.of(true), Transaction.addToHistory.of(false)]
    });
    await this.syncIfChanged();
    return true;
  }

  /**
   * Marks the editor as clean, i.e. no changes are pending.
   */
  markAsClean() {
    this.#editorIsDirty = false;
  }

  /**
   * Clears the undo/redo history so previous document content cannot be restored.
   * Called before loading a new document to prevent cross-document undo (fixes #387).
   */
  clearHistory() {
    this.#view.dispatch({ effects: this.#historyCompartment.reconfigure([]) });
    this.#view.dispatch({ effects: this.#historyCompartment.reconfigure(history()) });
  }
  
  /**
   * Clears the editor content completely
   */
  clear() {
    this.#view.dispatch({
      changes: { from: 0, to: this.#view.state.doc.length, insert: "" },
      selection: EditorSelection.cursor(0)
    });
    this.#domSync.clear();
    this.#unsyncedChanges = null;
    this.#documentVersion = 0;
    this.#editorIsDirty = false;
    this.#setDocumentShown(false);
  }

  /**
   * Whether a document is shown, i.e. it has been loaded with {@link loadXml} and not cleared since.
   * @returns {boolean}
   */
  hasDocument() {
    return this.#documentShown;
  }

  /**
   * Shows or hides the editor's scroller (gutters and content). CodeMirror always keeps at least one
   * line, so an empty editor would otherwise show line number 1 and the highlighted active line.
   * @param {boolean} shown
   */
  #setDocumentShown(shown) {
    if (shown === this.#documentShown) return;
    this.#documentShown = shown;
    this.#view.dispatch({
      effects: this.#noDocumentCompartment.reconfigure(shown ? [] : EditorView.editorAttributes.of({ class: NO_DOCUMENT_CLASS }))
    });
  }

  /**
   * Checks if the editor has unsaved changes, i.e. the content of the
   * editor is different from the original XML document.
   * @returns {boolean}
   */
  isDirty() {
    return this.#editorIsDirty;
  }

  /**
   * Scroll to a specific line in the editor
   * @param {number} lineNumber - Line number (1-based)
   * @param {number} [column=0] - Optional column position (0-based)
   */
  scrollToLine(lineNumber, column = 0) {
    if (!this.#view) {
      throw new Error('Editor not initialized');
    }

    // Convert 1-based line to CodeMirror position
    const doc = this.#view.state.doc;
    const line = doc.line(Math.max(1, Math.min(lineNumber, doc.lines)));
    const pos = line.from + Math.min(column, line.length);

    // Dispatch effects to position cursor and scroll
    this.#view.dispatch({
      selection: { anchor: pos, head: pos },
      scrollIntoView: true,
      effects: EditorView.scrollIntoView(pos, { y: 'center' })
    });

    // Focus editor
    this.#view.focus();
  }

  /**
   * Returns the number of the first line visible at the top of the editor, without changing the
   * selection. A line of which less than one pixel shows counts as scrolled out, matching the
   * tolerance of {@link scrollLineToTop}, which leaves offsets below one pixel uncorrected.
   * @returns {number} 1-based line number
   */
  getTopVisibleLine() {
    const view = this.#view
    const block = view.lineBlockAtHeight(Math.max(0, this.#visibleTop() - view.documentTop + 1))
    return view.state.doc.lineAt(block.from).number
  }

  /**
   * Returns the top edge (in viewport coordinates) of the visible part of the editor. The editor may
   * be scrolled by an ancestor element instead of its own scroller: the visible area starts at the
   * lowest top edge of the clipping ancestors (or the window).
   * @returns {number}
   */
  #visibleTop() {
    let visibleTop = 0
    for (let el = /** @type {Element | null} */ (this.#view.scrollDOM); el; el = el.parentElement) {
      if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(el).overflowY)) {
        visibleTop = Math.max(visibleTop, el.getBoundingClientRect().top)
      }
    }
    return visibleTop
  }

  /**
   * Returns the element that actually scrolls the editor content: the editor's own scroller or the
   * nearest ancestor whose content overflows it.
   * @returns {HTMLElement | null}
   */
  #scrollingElement() {
    for (let el = /** @type {HTMLElement | null} */ (this.#view.scrollDOM); el; el = el.parentElement) {
      if (/(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight) {
        return el
      }
    }
    return null
  }

  /**
   * Whether the given element scrolls the editor content (the editor's own scroller or an ancestor
   * of it), e.g. to filter scroll events captured at the document
   * @param {EventTarget | null} target
   * @returns {boolean}
   */
  isScrollContainer(target) {
    if (target === this.#view.dom.ownerDocument) return true
    return target instanceof Node && target.contains(this.#view.scrollDOM)
  }

  /**
   * Scrolls the given line to the top of the editor, without changing the selection or the focus
   * (unlike `scrollToLine()`).
   * @param {number} lineNumber - 1-based line number, clamped to the document
   */
  scrollLineToTop(lineNumber) {
    const doc = this.#view.state.doc
    const line = doc.line(Math.max(1, Math.min(lineNumber, doc.lines)))
    this.#view.dispatch({ effects: EditorView.scrollIntoView(line.from, { y: 'start', yMargin: 0 }) })
    // CodeMirror may scroll by estimated heights of lines it has not drawn yet (e.g. while the
    // window is in the background and animation frames are throttled): correct the position once
    // the lines around the target are drawn
    setTimeout(() => {
      const view = this.#view
      if (line.from > view.state.doc.length) return
      const offset = view.lineBlockAt(line.from).top - (this.#visibleTop() - view.documentTop)
      const scroller = this.#scrollingElement()
      if (scroller && Math.abs(offset) >= 1) scroller.scrollTop += offset
    }, 50)
  }

  /**
   * Loads and displays a merge view for the given XML file or string.
   * @param {string} xmlPathOrString The URL or path to the XML file, or an xml string
   * @returns {Promise<void>} A promise that resolves when the merge view is shown
   * @throws {Error} If there's an error loading or parsing the XML.
   */
  async showMergeView(xmlPathOrString) {

    // remove existing merge view (before storing the original, which this resets)
    if (this.isMergeViewActive()) {
      await this.#removeMergeView(true)
    }

    this.#original = this.getXML() // store the original XML content;

    // fetch xml if it is a path
    const diff = await this.#fetchXml(xmlPathOrString);
    this.#incomingXml = diff;

    // Extract edition titles from both documents
    const currentTitle = this.#extractEditionTitle(this.#original, false);
    const incomingTitle = this.#extractEditionTitle(diff, true);
    this.#mergeViewTitles = { current: currentTitle, incoming: incomingTitle };

    // create and display merge view with the original
    this.#renderMergeView();

    // Set up MutationObserver to update button labels when DOM changes
    this.#setupMergeViewObserver();

    // notify listeners
    this.emit("editorShowMergeView", null)
  }

  /**
   * (Re)creates the merge view extension from `#incomingXml` and `#original`,
   * applying whitespace normalization when `#ignoreWhitespaceInDiff` is enabled,
   * and dispatches it to the editor view.
   */
  #renderMergeView() {
    // whitespace differences with no significance in XML (leading/trailing
    // whitespace on a line, inserted/removed linebreaks between tags) are
    // rewritten to match the current document, so they are not shown as changes
    const original = this.#ignoreWhitespaceInDiff
      ? normalizeXmlWhitespaceForDiff(this.#incomingXml, this.#original)
      : this.#incomingXml;

    this.#mergeViewIncoming = original;
    this.#mergeViewExt = unifiedMergeView({
      original,
      diffConfig: { scanLimit: 50000, timeout: 20000 }
    })

    this.#view.dispatch({
      effects: this.#mergeViewCompartment.reconfigure([this.#mergeViewExt])
    });
  }

  /**
   * Enables or disables ignoring whitespace-only differences (leading/trailing
   * line whitespace, inserted/removed linebreaks between tags) in the merge
   * view diff. If a merge view is currently active, it is redrawn immediately.
   * @param {boolean} enabled
   */
  setIgnoreWhitespaceInDiff(enabled) {
    this.#ignoreWhitespaceInDiff = enabled;
    if (this.isMergeViewActive()) {
      this.#renderMergeView();
    }
  }

  /**
   * Returns whether whitespace-only differences are currently ignored in the
   * merge view diff.
   * @returns {boolean}
   */
  getIgnoreWhitespaceInDiff() {
    return this.#ignoreWhitespaceInDiff;
  }

  /**
   * Returns the original content of the XML document before the merge view was shown.
   */
  getOriginalContent() {
    return this.#original
  }

  /**
   * Checks if the merge view is active.
   * @returns {boolean} Returns true if the merge view is active
   */
  isMergeViewActive() {
    return this.#mergeViewExt != null
  }

  /**
   * Removes the merge view from the editor and restores the original content.
   * @returns {Promise<void>} A promise that resolves when the merge view is hidden or right away if it not enabled
   */
  async hideMergeView() {
    await this.#removeMergeView(false)
  }

  /**
   * Returns the documents compared in the merge view, for showing them elsewhere (e.g. side by side).
   * Whitespace differences are normalized in the same way as in the merge view.
   * @returns {MergeViewDocuments | null} The documents, or null if the merge view is not active
   */
  getMergeViewDocuments() {
    if (!this.isMergeViewActive() || !this.#mergeViewTitles) {
      return null
    }
    const current = this.#view.state.doc.toString()
    const incoming = this.#ignoreWhitespaceInDiff
      ? normalizeXmlWhitespaceForDiff(this.#incomingXml, current)
      : this.#incomingXml
    return { current, incoming, titles: { ...this.#mergeViewTitles } }
  }

  /**
   * Removes the merge view and emits `editorHideMergeView`.
   * @param {boolean} replaced - Whether a merge view with another version is shown right afterwards
   * @returns {Promise<void>}
   */
  async #removeMergeView(replaced) {
    if (!this.#mergeViewExt) {
      return;
    }

    // Disconnect the mutation observer
    if (this.#mergeViewObserver) {
      this.#mergeViewObserver.disconnect();
      this.#mergeViewObserver = null;
    }

    // remove the merge view
    this.#view.dispatch({
      effects: this.#mergeViewCompartment.reconfigure([])
    });
    this.#mergeViewExt = null;
    this.#original = '';
    this.#incomingXml = '';
    this.#mergeViewIncoming = '';
    this.#mergeViewTitles = null;

    // notify listeners
    /** @type {MergeViewHideEventData} */
    const eventData = { replaced }
    this.emit("editorHideMergeView", eventData)
  }

  /**
   * Move the selection to the previous diff
   */
  goToPreviousDiff() {
    if (!this.isMergeViewActive()) {
      throw new Error("Not in merge view")
    }
    goToPreviousChunk(this.#view)
  }

  /**
   * Moves the selection to the next diff
   */
  goToNextDiff() {
    if (!this.isMergeViewActive()) {
      throw new Error("Not in merge view")
    }
    goToNextChunk(this.#view)
  }

  /**
   * Accept all remaining changes in the document, in one transaction (one undo step).
   *
   * If no change was rejected individually, the editor content is replaced by the unmodified
   * incoming document, including the whitespace differences hidden from the diff when
   * {@link setIgnoreWhitespaceInDiff} is enabled (otherwise accepting a whitespace-only change
   * such as pretty-printing would leave the document unchanged). Otherwise, each remaining chunk
   * is replaced as the merge view's own per-chunk accept does it (`rejectChunk()` of
   * @codemirror/merge, since the incoming document is the merge view's "original"), so that the
   * rejected changes are kept.
   */
  acceptAllDiffs() {
    if (!this.isMergeViewActive()) {
      throw new Error("Not in merge view")
    }
    const state = this.#view.state;
    const incoming = getOriginalDoc(state);
    if (incoming.toString() === this.#mergeViewIncoming) {
      const current = state.doc.toString();
      const target = this.#incomingXml;
      if (current !== target) {
        const changes = diff(current, target, { scanLimit: 50000, timeout: 20000 })
          .map(c => ({ from: c.fromA, to: c.toA, insert: target.slice(c.fromB, c.toB) }));
        this.#view.dispatch({ changes, userEvent: "revert" });
      }
    } else {
      const result = getChunks(state);
      if (result && result.chunks.length > 0) {
        const changes = result.chunks.map(chunk => {
          let insert = incoming.sliceString(chunk.fromA, Math.max(chunk.fromA, chunk.toA - 1));
          if (chunk.fromA != chunk.toA && chunk.toB <= state.doc.length) insert += state.lineBreak;
          return { from: chunk.fromB, to: Math.min(state.doc.length, chunk.toB), insert };
        });
        this.#view.dispatch({ changes, userEvent: "revert" });
      }
    }
    this.hideMergeView()
  }

  /**
   * Reject all open changes in the diff. Equivalent to removing the merge view.
   */
  rejectAllDiffs() {
    this.hideMergeView()
  }

  /**
   * Given a data object with information on the XML schema, start suggesting autocompletions
   * @param {Object} tagData The autocompletion data - todo document format
   */
  startAutocomplete(tagData) {
    const autocompleteExtension = xmlLanguage.data.of({ autocomplete: createCompletionSource(tagData) })
    //this.#autocompleteCompartment.reconfigure([autocompleteExtension])
    this.#view.dispatch({
      effects: this.#autocompleteCompartment.reconfigure([autocompleteExtension])
    });
  }

  /**
   * Stop suggestion autocompletions
   */
  stopAutocomplete() {
    this.#view.dispatch({
      effects: this.#autocompleteCompartment.reconfigure([])
    });
  }

  /**
   * Returns an integer that represents the current document version. This is incremented
   * whenever the document is changed in the editor.
   * @returns {number} The current document version
   */
  getDocumentVersion() {
    return this.#documentVersion;
  }

  /**
   * Returns the number of content changes since the document was loaded. Unlike
   * {@link getDocumentVersion}, which counts the delayed syncs, it changes with every change at
   * once, so that a save can tell whether the content changed while it was in flight.
   * @returns {number}
   */
  getChangeCount() {
    return this.#changeCount;
  }

  /**
   * Syncs the DOM tree with the editor content if the content changed since the last sync (which
   * happens 1 s after a change), e.g. before the DOM tree is serialized for saving.
   * @returns {Promise<void>}
   */
  async syncIfChanged() {
    if (this.#syncedChangeCount !== this.#changeCount) await this.sync();
  }

  /**
   * Returns the current editor view.
   * @returns {EditorView} The current editor view
   */
  getView() {
    return this.#view;
  }

  /**
   * Returns the current content of the editor (as of the most recent sync).
   * @returns {string} - The current XML content.
   */
  getEditorContent() {
    return this.#domSync.getEditorContent();
  }

  /**
   * Returns the most recent successfully-parsed XML document tree. This may be
   * stale with respect to the current editor text when the editor content is
   * malformed; use {@link isSynced} to test freshness.
   * @returns {Document|null} - The XML document tree.
   */
  getXmlTree() {
    return this.#domSync.getXmlTree();
  }

  /**
   * Returns any processing instructions found in the document
   * @returns {ProcessingInstructionData[]} Array of processing instruction objects
   */
  getProcessingInstructions() {
    return this.#domSync.getProcessingInstructions();
  }

  /**
   * True iff the DOM tree and syntax-tree maps reflect the current editor text.
   * Becomes false while the editor content is malformed or the syntax/DOM link
   * has failed. Callers that plan to mutate the in-memory DOM tree and push the
   * result back into the editor MUST check this first.
   * @returns {boolean}
   */
  isSynced() {
    return this.#domSync.isSynced();
  }

  /**
   * Returns the string representation of the XML tree, if one exists
   * @returns {string} 
   */
  getXML() {
    const tree = this.#domSync.getXmlTree();
    if (!tree) {
      return ''
    }
    return this.#serialize(tree, false);
  }

  /**
   * Redraws the texts that CodeMirror translates itself (see codemirror/phrases.js). The editor is
   * created before the translations are loaded, and the fold markers drawn then keep their texts.
   */
  refreshPhrases() {
    this.#view.dispatch({ effects: this.#foldGutterCompartment.reconfigure(foldGutter()) });
  }

  /**
   * Toggles line wrapping on and off
   * @param {boolean} value
   */
  setLineWrapping(value) {
    this.#view.dispatch({
      effects: [
        this.#lineWrappingCompartment.reconfigure(value ? EditorView.lineWrapping : []),
        this.#horizontalScrollbarCompartment.reconfigure(
          value ? [] : EditorView.theme({ ".cm-scroller": { overflowX: "scroll" } })
        )
      ]
    });
    requestAnimationFrame(() => {
      this.#view.scrollDOM.scrollLeft = 0;
    });
  }

  /**
   * Returns the active editor theme bundle.
   * @returns {EditorTheme}
   */
  getTheme() {
    return this.#currentTheme
  }

  /**
   * Replaces the active editor theme bundle.
   * @param {EditorTheme} theme
   */
  setTheme(theme) {
    this.#currentTheme = theme
    const effects = [this.#themeCompartment.reconfigure(theme.extensions)]
    this.#view.dispatch({ effects })
    if (this.#readOnlyBackgroundShown) {
      this.#view.dom.style.backgroundColor = theme.readOnlyBackground
    }
  }

  /**
   * Shows or hides the read-only background color on the editor. Call with `true` only for
   * access-control read-only state, not for annotation mode or other temporary restrictions.
   * @param {boolean} show
   */
  setReadOnlyBackground(show) {
    this.#readOnlyBackgroundShown = Boolean(show)
    if (show) {
      this.#view.dom.style.backgroundColor = this.#currentTheme.readOnlyBackground
    } else {
      this.#view.dom.style.removeProperty('background-color')
    }
  }

  /**
   * Updates the editor from a node in the XML Document. Returns a promise that resolves when
   * the editor is updated
   * @param {Node} node A XML DOM node
   */
  async updateEditorFromNode(node) {
    const syntaxNode = this.getSyntaxNodeFromDomNode(node)
    const xmlstring = this.#serialize(node)
    const changes = { from: syntaxNode.from, to: syntaxNode.to, insert: xmlstring }
    await this.#waitForEditorUpdate(changes);
  }

  /**
   * Update the editor content from the XML Document. Only the changed ranges are replaced, so
   * that folds (e.g. of the teiHeader), decorations and the selection outside them stay (#660).
   * When dealing with changes to a single node, {@link updateEditorFromNode} is cheaper.
   */
  async updateEditorFromXmlTree() {
    const current = this.#view.state.doc.toString()
    const xml = this.getXML()
    // nothing to dispatch: no update would follow, so "editorReady" would not be emitted
    if (current === xml) return
    const changes = diff(current, xml, { scanLimit: 10000, timeout: 200 })
      .map(c => ({ from: c.fromA, to: c.toA, insert: xml.slice(c.fromB, c.toB) }))
    await this.#waitForEditorUpdate(changes);
  }

  /**
   * Updates the given element with the XML text from the editor
   * @param {Element} element A XML element
   */
  async updateNodeFromEditor(element) {
    const { to, from } = this.getSyntaxNodeFromDomNode(element)
    element.outerHTML = this.#view.state.doc.sliceString(from, to)
    await this.#syncDom();
  }

  /**
   * Returns the internal syntax tree reprentation of the XML document
   * @returns {Tree | null}
   */
  getSyntaxTree() {
    return this.#domSync.getSyntaxTree();
  }

  /**
   * Given a XML DOM node, return its position in the editor
   * @param {Node} domNode The node in the XML DOM
   * @returns {number | null | undefined} The position in the editor content corresponding to the node,
   * null if uninitialized or undefined if the node is not connected to the editor content
   */
  getDomNodePosition(domNode) {
    return this.#domSync.getDomToSyntax()?.get(domNode)
  }

  /**
   * Given a node in the XML document, return the corresponding syntax tree object
   * @param {Node} domNode A node in the XML DOM
   * @returns {SyntaxNode} A SyntaxNode object
   */
  getSyntaxNodeFromDomNode(domNode) {
    const pos = this.getDomNodePosition(domNode)
    if (typeof pos == "number") {
      return this.getSyntaxNodeAt(pos)
    }
    throw new Error("Dom node has no attached syntax node")
  }

  /**
   * Given a node in the syntax tree, return the corresponding node in the XML DOM
   * @param {SyntaxNode} syntaxNode The syntax node
   * @returns {Node}
   */
  getDomNodeFromSyntaxNode(syntaxNode) {
    const pos = syntaxNode.from
    return this.getDomNodeAt(pos)
  }

  /**
   * Returns the syntax node at the given position, or its next Element or Document ancestor if the 
   * findParentElement parameter is true (default).
   * @param {number} pos The cursor position in the document
   * @param {boolean} findParentElement If true, find the next ancestor which is an Element or Document Node
   * @returns {SyntaxNode}
   */
  getSyntaxNodeAt(pos, findParentElement = true) {
    let syntaxNode = syntaxTree(this.#view.state).resolveInner(pos, 1);
    // find the element parent if necessary
    if (findParentElement) {
      while (syntaxNode && !['Element', 'Document'].includes(syntaxNode.name)) {
        const parent = syntaxNode.parent;
        if (!parent) break;
        syntaxNode = parent;
      }
    }
    if (!syntaxNode) {
      throw new Error(`No syntax node found at position ${pos}.`);
    }
    return syntaxNode;
  }

  /**
   * Returns the XML DOM node at the given position in the editor
   * @param {number} pos
   * @returns {Node}
   */
  getDomNodeAt(pos) {
    let syntaxToDom = this.#domSync.getSyntaxToDom();
    if (!syntaxToDom) {
      throw new Error("Syntax/DOM maps are not available; editor is not synced.");
    }
    let syntaxNode = this.getSyntaxNodeAt(pos);
    // find the element parent if necessary
    while (syntaxNode && !['Element', 'Document'].includes(syntaxNode.name)) {
      const parent = syntaxNode.parent;
      if (!parent) break;
      syntaxNode = parent;
    }
    const domNode = syntaxNode && syntaxToDom.get(syntaxNode.from);
    if (!domNode) {
      throw new Error(`No DOM node found at position ${pos}`);
    }
    return domNode;
  }

  /**
   * Returns the DOM nodes that matches the given XPath expression.
   * @param {string} xpath 
   * @returns {Element[]} An array of matching node snapshots.
   * @throws {Error} If the XML tree is not loaded
   */
  getDomNodesByXpath(xpath) {
    const xmlTree = this.#domSync.getXmlTree();
    if (!xmlTree) {
      throw new Error("XML tree is not loaded.");
    }
    if (!xpath) {
      throw new Error("XPath is not provided.");
    }

    const xpathResult = xmlTree.evaluate(xpath, xmlTree, this.namespaceResolver, XPathResult.ORDERED_NODE_ITERATOR_TYPE, null);
    const result = []
    let node;
    while ((node = xpathResult.iterateNext())) {
      result.push(node)
    }
    return result;
  }

  /**
   * Returns the DOM nodes that matches the given XPath expression.
   * @param {string} xpath 
   * @returns {Number} An array of matching node snapshots.
   * @throws {Error} If the XML tree is not loaded
   */
  countDomNodesByXpath(xpath) {
    const xmlTree = this.#domSync.getXmlTree();
    if (!xmlTree) {
      throw new Error("XML tree is not loaded.");
    }
    if (!xpath) {
      throw new Error("XPath is not provided.");
    }
    xpath = `count(${xpath})`
    return xmlTree.evaluate(xpath, xmlTree, this.namespaceResolver, XPathResult.NUMBER_TYPE, null).numberValue;
  }

  /**
   * Returns the first DOM node that matches the given XPath expression.
   * @param {string} xpath 
   * @returns {Node|null} The first matching DOM node.
   * @throws {Error} If the XML tree is not loaded or if no nodes match the XPath expression.
   */
  getDomNodeByXpath(xpath) {
    const xmlTree = this.#domSync.getXmlTree();
    if (!xmlTree) {
      throw new Error("XML tree is not loaded.");
    }
    if (!xpath) {
      throw new Error("XPath is not provided.");
    }

    const xpathResult = xmlTree.evaluate(xpath, xmlTree, this.namespaceResolver, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
    const result = xpathResult.singleNodeValue;
    //console.warn(xpath, result)
    return result
  }

  /**
   * Returns the first syntax node that matches the given XPath expression. Should be private?
   * @param {string} xpath 
   * @returns {SyntaxNode} The first matching syntax node.
   * @throws {Error} If the XML tree is not loaded, if no DOM node match the XPath expression, or no syntax node can be found for the DOM node.
   */
  getSyntaxNodeByXpath(xpath) {
    const domToSyntax = this.#domSync.getDomToSyntax();
    if (!domToSyntax) {
      throw new Error(`No syntax node found for XPath: ${xpath} (editor is not synced).`);
    }
    const node = this.getDomNodeByXpath(xpath)
    if (!node) {
      throw new Error(`No XML node found for XPath: ${xpath}`);
    }
    const pos = domToSyntax.get(node);
    if (!pos) {
      throw new Error(`No syntax node found for XPath: ${xpath}`);
    }
    const changes = this.#unsyncedChanges;
    if (!changes) return this.getSyntaxNodeAt(pos);
    // the maps are built 1 s after a change: map the position to the current content. A change at
    // the element's start may have inserted text before it or replaced it: use the side at which
    // an element of the same name starts
    const name = /** @type {Element} */ (node).nodeName;
    const candidates = [-1, 1].map(assoc => this.getSyntaxNodeAt(changes.mapPos(pos, assoc)));
    return candidates.find(c => this.#elementName(c) === name) ?? candidates[0];
  }

  /**
   * The tag name of an element in the syntax tree, as written in the document.
   * @param {SyntaxNode} element
   * @returns {string|null}
   */
  #elementName(element) {
    const tagName = element.firstChild?.getChild('TagName');
    return tagName ? this.#view.state.sliceDoc(tagName.from, tagName.to) : null;
  }

  /**
   * The range of a DOM node in the editor text. A milestone, an empty TEI milestone element such as
   * `<pb/>` (see {@link isMilestone}), stands for the text that follows it: its range runs from its start to the next element of the
   * same name in document order, or else to the end of the top-level element that holds it (e.g.
   * `<text>`), without the whitespace before that end.
   * @param {Node} domNode - A node in the XML DOM
   * @returns {{from: number, to: number}}
   * @throws {Error} If the DOM node has no attached syntax node
   */
  getNodeRange(domNode) {
    const syntaxNode = this.getSyntaxNodeFromDomNode(domNode);
    if (!isMilestone(domNode)) {
      return { from: syntaxNode.from, to: syntaxNode.to };
    }
    const element = /** @type {Element} */ (domNode);
    const xmlDoc = /** @type {Document} */ (element.ownerDocument);
    const walker = xmlDoc.createTreeWalker(xmlDoc, 1 /* NodeFilter.SHOW_ELEMENT */);
    walker.currentNode = element;
    let next = /** @type {Element|null} */ (walker.nextNode());
    while (next && (next.localName !== element.localName || next.namespaceURI !== element.namespaceURI)) {
      next = /** @type {Element|null} */ (walker.nextNode());
    }
    let end;
    if (next) {
      end = this.getSyntaxNodeFromDomNode(next).from;
    } else {
      let top = element;
      while (top.parentElement && top.parentElement !== xmlDoc.documentElement) top = top.parentElement;
      const topNode = this.getSyntaxNodeFromDomNode(top);
      end = topNode.getChild('CloseTag')?.from ?? topNode.to;
    }
    const text = this.#view.state.doc;
    while (end > syntaxNode.to && /\s/.test(text.sliceString(end - 1, end))) end--;
    return { from: syntaxNode.from, to: end };
  }

  /**
   * The range of the node that a navigation xpath (`(path)[n]`: the n-th node of all that `path`
   * selects) points to, see {@link XMLEditor#getNodeRange}.
   * @param {string} xpath
   * @returns {{from: number, to: number}}
   * @throws {Error} If no node matches the XPath expression or it has no attached syntax node
   */
  getRangeByXpath(xpath) {
    const node = this.getDomNodeByXpath(xpath);
    if (!node) {
      throw new Error(`No XML node found for XPath: ${xpath}`);
    }
    return this.getNodeRange(node);
  }

  /**
   * Selects the DOM node that matches the given XPath expression in the editor and scrolls it to the vertical center.
   * @param {string} xpath - The XPath expression to select.
   * @throws {Error} If the XML tree is not loaded, if no DOM node match the XPath expression, or no syntax node can be found for the DOM node.
   */
  selectByXpath(xpath) {
    const node = this.getDomNodeByXpath(xpath);
    if (!node) {
      throw new Error(`No XML node found for XPath: ${xpath}`);
    }
    this.selectDomNode(node);
  }

  /**
   * Selects the given DOM node in the editor and scrolls it to the vertical center. For a milestone
   * such as `<pb/>`, places the cursor after it and scrolls its range (see
   * {@link XMLEditor#getNodeRange}) to the center instead.
   * @param {Node} domNode - A node in the XML DOM
   * @throws {Error} If the DOM node has no attached syntax node
   */
  selectDomNode(domNode) {
    if (isMilestone(domNode)) {
      // a milestone's range can be long (e.g. a page): place the cursor after it instead of selecting the range
      const { from, to } = this.getNodeRange(domNode);
      const cursor = this.getSyntaxNodeFromDomNode(domNode).to;
      this.#view.dispatch({
        selection: EditorSelection.cursor(cursor),
        effects: EditorView.scrollIntoView(EditorSelection.range(to, from), { y: 'center' })
      });
      return;
    }
    const { from, to } = this.getSyntaxNodeFromDomNode(domNode);
    this.#selectRange(from, to);
  }

  /**
   * Scrolls the start of the given DOM node to the top of the editor, without changing the
   * selection (and hence without emitting "selectionChanged").
   * @param {Node} domNode - A node in the XML DOM
   * @throws {Error} If the DOM node has no attached syntax node
   */
  scrollToNode(domNode) {
    const { from } = this.getSyntaxNodeFromDomNode(domNode);
    this.#view.dispatch({
      effects: EditorView.scrollIntoView(from, { y: 'start', yMargin: 20 })
    });
  }

  /**
   * @param {number} from
   * @param {number} to
   */
  #selectRange(from, to) {
    this.#view.dispatch({
      selection: EditorSelection.range(from, to),
      effects: EditorView.scrollIntoView(EditorSelection.range(to, from), { y: 'center' })
    });
  }

  /**
   * Puts the given DOM node into visual focus: everything outside of its range (see
   * {@link XMLEditor#getNodeRange}) is dimmed, the cursor is placed after its opening tag (after a
   * milestone such as `<pb/>`), and the range is scrolled to the vertical center.
   * @param {Node} domNode - The DOM node to focus
   * @param {object} [options]
   * @param {boolean} [options.scroll=true] - Whether to move the cursor and scroll the node into the center
   * @throws {Error} If the DOM node has no attached syntax node
   */
  focusDomNode(domNode, { scroll = true } = {}) {
    const syntaxNode = this.getSyntaxNodeFromDomNode(domNode);
    const { from, to } = this.getNodeRange(domNode);
    const focusEffect = setFocusRangeEffect.of({ from, to });
    if (!scroll) {
      this.#view.dispatch({ effects: focusEffect });
      return;
    }
    const cursor = isMilestone(domNode) ? syntaxNode.to : syntaxNode.getChild('OpenTag')?.to ?? from;
    this.#view.dispatch({
      selection: EditorSelection.cursor(cursor),
      // anchor at the end so that the start of the node stays visible if it is taller than the viewport
      effects: [focusEffect, EditorView.scrollIntoView(EditorSelection.range(to, from), { y: 'center' })]
    });
  }

  /**
   * Puts the DOM node matching the given XPath expression into visual focus.
   * See {@link XMLEditor#focusDomNode}.
   * @param {string} xpath - The XPath expression of the node to focus
   * @param {object} [options]
   * @param {boolean} [options.scroll=true] - Whether to move the cursor and scroll the node into the center
   * @throws {Error} If no node matches the XPath expression
   */
  focusByXpath(xpath, options) {
    const node = this.getDomNodeByXpath(xpath);
    if (!node) {
      throw new Error(`No XML node found for XPath: ${xpath}`);
    }
    this.focusDomNode(node, options);
  }

  /**
   * Scrolls the focused node, or else the current selection, to the vertical center without
   * changing the selection. Used to correct the scroll position after layout changes.
   */
  scrollSelectionToCenter() {
    const { from, to } = this.#view.state.field(focusRangeField, false) ?? this.#view.state.selection.main;
    this.#view.dispatch({ effects: EditorView.scrollIntoView(EditorSelection.range(to, from), { y: 'center' }) });
  }

  /**
   * Adds, replaces or (with `null`) removes a button shown in the bottom right corner of the
   * focused node while focus mode is on.
   * @param {string} id - Identifies the action, e.g. the name of the plugin providing it
   * @param {FocusAction|null} action
   */
  setFocusAction(id, action) {
    if (action) {
      if (this.#focusActions.get(id) === action) return;
      this.#focusActions.set(id, action);
    } else if (!this.#focusActions.delete(id)) {
      return;
    }
    this.#view.dispatch({
      effects: this.#focusActionsCompartment.reconfigure(focusActionsFacet.of([...this.#focusActions.values()]))
    });
  }

  /**
   * Removes the visual focus, undimming the whole document.
   */
  clearFocus() {
    this.#view.dispatch({ effects: setFocusRangeEffect.of(null) });
  }

  /**
   * Folds all DOM nodes that match the given XPath expression in the editor.
   * @param {string} xpath - The XPath expression to match nodes for folding.
   * @throws {Error} If the XML tree is not loaded.
   */
  foldByXpath(xpath) {
    if (!this.#domSync.getXmlTree()) {
      throw new Error("XML tree is not loaded.");
    }
    if (!xpath) {
      throw new Error("XPath is not provided.");
    }

    const domNodes = this.getDomNodesByXpath(xpath);
    if (domNodes.length === 0) {
      this.#logger.debug(`No nodes found for XPath: ${xpath}`);
      return;
    }

    const effects = [];
    for (const domNode of domNodes) {
      try {
        const syntaxNode = this.getSyntaxNodeFromDomNode(domNode);
        if (syntaxNode) {
          // Use foldInside to fold only the content inside the element, keeping the tags visible
          const foldRange = foldInside(syntaxNode);
          if (foldRange) {
            effects.push(foldEffect.of(foldRange));
          }
        }
      } catch (error) {
        this.#logger.warn(`Error getting syntax node for DOM node: ${String(error)}`);
      }
    }

    if (effects.length > 0) {
      this.#view.dispatch({ effects });
      this.#logger.debug(`Folded content inside ${effects.length} node(s) matching XPath: ${xpath}`);
    }
  }

  /**
   * Unfolds all DOM nodes that match the given XPath expression in the editor.
   * @param {string} xpath - The XPath expression to match nodes for unfolding.
   * @throws {Error} If the XML tree is not loaded.
   */
  unfoldByXpath(xpath) {
    if (!this.#domSync.getXmlTree()) {
      throw new Error("XML tree is not loaded.");
    }
    if (!xpath) {
      throw new Error("XPath is not provided.");
    }

    const domNodes = this.getDomNodesByXpath(xpath);
    if (domNodes.length === 0) {
      this.#logger.debug(`No nodes found for XPath: ${xpath}`);
      return;
    }

    const effects = [];
    for (const domNode of domNodes) {
      try {
        const syntaxNode = this.getSyntaxNodeFromDomNode(domNode);
        if (syntaxNode) {
          // Use foldInside to get the fold range, then create unfold effect
          const foldRange = foldInside(syntaxNode);
          if (foldRange) {
            effects.push(unfoldEffect.of(foldRange));
          }
        }
      } catch (error) {
        this.#logger.warn(`Error getting syntax node for DOM node: ${String(error)}`);
      }
    }

    if (effects.length > 0) {
      this.#view.dispatch({ effects });
    }
  }

  /**
   * Whether the content inside the first DOM node matching the given XPath is
   * currently folded - regardless of how it got that way (foldByXpath/
   * unfoldByXpath, or the user directly clicking the gutter's fold marker,
   * which dispatches the same fold/unfold effects CodeMirror-internally and
   * therefore isn't otherwise distinguishable from a programmatic fold).
   * @param {string} xpath
   * @returns {boolean}
   */
  isFoldedByXpath(xpath) {
    const domNodes = this.getDomNodesByXpath(xpath);
    if (domNodes.length === 0) {
      return false;
    }
    const syntaxNode = this.getSyntaxNodeFromDomNode(domNodes[0]);
    if (!syntaxNode) {
      return false;
    }
    const foldRange = foldInside(syntaxNode);
    if (!foldRange) {
      return false;
    }
    let folded = false;
    foldedRanges(this.#view.state).between(foldRange.from, foldRange.to, () => {
      folded = true;
      return false;
    });
    return folded;
  }

  /**
   * Generates an XPath expression to locate a given XML node within an XML document.
   * @author Gemini 2.0
   *
   * @param {Element} node The XML node to generate the XPath for.  Must be a descendant
   *                  of a document created by DOMParser.parseFromString.  If null or
   *                  undefined, returns null.
   * @returns {string|null} An XPath expression that uniquely identifies the node,
   *                       or null if the node is invalid or the xpath cannot be constructed.
   */
  getXPathForNode(node) {
    if (!node) {
      return null;
    }

    if (node.nodeType === Node.DOCUMENT_NODE) {
      return '/'; // Root document
    }

    if (node.nodeType === Node.ATTRIBUTE_NODE) {
      // XPaths for attributes are a bit different.  We need to find the parent
      // element first, then add the attribute name to the path.
      
      /** @type {Attr} */ const attrNode = /** @type {Attr} */(/** @type {unknown} */(node))
      const ownerNode = attrNode.ownerElement;
      if (ownerNode) {
        const parentPath = this.getXPathForNode(ownerNode);
        return parentPath + '/@' + attrNode.name;
      } else {
        return null; // Could not determine parent's path.
      }
    }

    let path = '';
    let current = node;

    while (current && current.nodeType !== Node.DOCUMENT_NODE) {
      let index = 1; // XPath indexes are 1-based.
      let sibling = current.previousSibling;

      // Calculate the index of the current node among its siblings of the same type
      while (sibling) {
        if (sibling.nodeType === current.nodeType && sibling.nodeName === current.nodeName) {
          index++;
        }
        sibling = sibling.previousSibling;
      }

      let segment = current.nodeName;

      if (index > 1) {
        segment += `[${index}]`;
      }

      path = '/' + segment + path;
      current = /** @type {Element} */(current.parentNode);
    }

    if (current && current.nodeType === Node.DOCUMENT_NODE) {
      return path;
    }

    return null; // Unable to traverse all the way to the document root. This typically happens if the node doesn't belong to a DOMParser generated document.
  }

  /**
   * Syncs the DOM tree and its position maps with the editor content and keeps track of the
   * changes made since the content they were built from (see {@link #unsyncedChanges}). If the
   * maps could not be rebuilt (e.g. malformed XML), the previous ones are kept, and so are the
   * changes since their content.
   * @returns {Promise<SyncResult>}
   */
  async #syncDom() {
    // the DOM sync reads the content before its first await: later changes are not in the maps
    const pending = this.#unsyncedChanges;
    this.#unsyncedChanges = null;
    const result = await this.#domSync.sync(this.#view);
    if (result.status !== 'wellFormed' && result.status !== 'empty' && pending) {
      this.#unsyncedChanges = this.#unsyncedChanges ? pending.compose(this.#unsyncedChanges) : pending;
    }
    return result;
  }

  /**
   * Synchronise xml document with the editor content. Delegates to
   * {@link XmlEditorDomSync} and emits the appropriate well-formed / not-
   * well-formed events. Never throws; any error short of a programming bug
   * leaves the editor in a recoverable state and is logged.
   * @returns {Promise<void>}
   */
  async sync() {
    try {
      const changeCount = this.#changeCount;
      const result = await this.#syncDom();
      this.#syncedChangeCount = changeCount;

      if (result.status === 'wellFormed') {
        this.#logger.debug("Document was updated and is well-formed.")
        // xmlTagSync depends on a valid DOM; re-enable when well-formed.
        this.#view.dispatch({
          effects: this.#xmlTagSyncCompartment.reconfigure(xmlTagSync)
        });
        await this.emit("editorXmlWellFormed", null);
      } else if (result.status === 'malformed' && result.diagnostic) {
        this.#logger.debug(
          `Document was updated but is not well-formed: Line ${result.diagnostic.line}, column ${result.diagnostic.column}: ${result.diagnostic.message}`
        );
        // Disable xmlTagSync while the tree is not parseable.
        this.#view.dispatch({
          effects: this.#xmlTagSyncCompartment.reconfigure([])
        });
        await this.emit("editorXmlNotWellFormed", [result.diagnostic]);
      } else if (result.status === 'linkFailed') {
        // The DOM parser succeeded — the document IS well-formed XML — so this is
        // an internal bug in the DOM/syntax-tree linking algorithm, not an XML
        // validity problem. Treat it as well-formed for the UI (no "invalid XML"
        // markers, xmlTagSync stays enabled) and surface a distinct event instead
        // of the malformed-XML one, so the app can warn about the internal error
        // separately without blocking the user's valid document.
        this.#logger.error(
          `Linking DOM and syntax tree failed: ${result.linkError?.message ?? 'unknown error'}`
        );
        this.#view.dispatch({
          effects: this.#xmlTagSyncCompartment.reconfigure(xmlTagSync)
        });
        await this.emit("editorXmlWellFormed", null);
        await this.emit("editorXmlSyncError", result.linkError ?? new Error('unknown link error'));
      }
      // status === 'empty' falls through silently.
    } catch (error) {
      // Defensive - sync() is documented to not throw.
      this.#logger.warn(`Unexpected error during sync: ${String(error)}`);
    }

    // once we at least tried to synchronise, we can mark the editor as ready
    await this.emit("editorReady", null);
  }

  //
  // private methods which are not part of the API and hide implementation details
  // 

  /**
   * Marks the editor as not ready and creates the isReadyPromise if it does not
   * already exists 
   */
  #markAsNotReady() {
    this.#isReady = false
    this.#readyPromise = this.#readyPromise ||
      /** @type {Promise<void>} */(new Promise(resolve => {
      this.once("editorReady", () => {
        this.#isReady = true
        this.#readyPromise = null
        resolve();
      })
    }))
  }

  /**
   * serializes the node (or the complete xmlTree if no node is given) to an XML string
   * @param {Element|Document|Node} node The node to serialize
   * @param {boolean} [removeNamespaces=true] Whether to remove the namespace declaration in the output
   */
  #serialize(node, removeNamespaces = true) {
    if (!(node && node instanceof Node)) {
      throw new TypeError("No node provided")
    }
    let xmlstring = this.#serializer.serializeToString(node)
    if (removeNamespaces) {
      xmlstring = xmlstring.replace(/ xmlns=".+?"/, '')
    }
    return xmlstring
  }

  /**
   * Given a string, if the string is an xml string, return it, otherwise treat it as a path
   * and load the xml string from this location
   * @param {string} xmlUrlOrString A url with the path to an xml file, or an XML string
   * @returns {Promise<string>} The xml string
   */
  async #fetchXml(xmlUrlOrString) {
    let xml;
    if (xmlUrlOrString.trim().slice(0, 1) != "<") {
      // treat argument as path
      const url = xmlUrlOrString
      try {
        // Disable browser caching to ensure we always get the latest content (fixes #114)
        const response = await fetch(url, {
          cache: 'no-store',
          headers: {
            'Cache-Control': 'no-cache, no-store, must-revalidate',
            'Pragma': 'no-cache'
          }
        });
        if (response.status >= 400) {
          throw new Error(`Resource at ${url} does not exist.`);
        }
        xml = await response.text();
      } catch (error) {
        throw new Error('Error loading XML: ' + String(error));
      }
    } else {
      // treat argument as xml string
      xml = xmlUrlOrString;
    }
    return xml
  }

  /**
   * Called when the selection in the editor changes
   * @param {SelectionRange[]} ranges Array of range objects
   * @fires SelectionChangedEvent
   */
  async #onSelectionChange(ranges) {
    // wait for any editor operations to finish
    await this.whenReady()
    // The DOM tree and its position maps are synced 1 s after a change. A cursor that leaves the
    // focused node before (e.g. a review shortcut that writes its mark into the header and moves
    // to the next unit) would be resolved with positions the change has shifted, and the focus
    // would not follow it: sync first. Cursor moves within the focused node, e.g. while typing,
    // do not need the DOM tree and keep the delayed sync.
    const focus = this.#view.state.field(focusRangeField, false)
    const head = ranges[0]?.from
    if (focus && head !== undefined && (head < focus.from || head > focus.to)) {
      await this.syncIfChanged()
      // a later selection change is reported on its own
      if (this.#view.state.selection.main.from !== head) return
    }
    /** @type {RangeWithNode[]} */
    let rangesWithNode = []
    // add the selected node in the XML-DOM tree to each range
    if (ranges.length > 0) {
      rangesWithNode = ranges.map(range => {
        try {
          const node = this.getDomNodeAt(ranges[0].from);
          // Ensure we have an Element node for getXPathForNode
          const element = node.nodeType === Node.ELEMENT_NODE ? /** @type {Element} */(node) : node.parentElement;
          const xpath = element ? this.getXPathForNode(element) : null;
          return Object.assign({ node: element, xpath }, range)
        } catch (e) {
          // add error message to range object in case we cannot determine node/xpath
          // @ts-ignore - Adding diagnostic property to range for error handling
          range.diagnostic = typeof e === 'string' ? e : e instanceof Error ? e.message : t('common:unknown_error')
          return range
        }
      })
    }

    // inform the listeners
    await this.emit("selectionChanged", rangesWithNode)
  }

  /** @type {ReturnType<typeof setTimeout>|null} */
  #updateTimeout = null

  /**
   * Called when the content of the editor changes, emits events
   * @fires {}
   * @param {ViewUpdate} update Object containing data on the change
   * @returns {Promise<void>}
   */
  async #onUpdate(update) {
    if (!update.docChanged) {
      return
    }

    // another user's saved changes leave the editor as clean as it was
    if (!isRemoteUpdate(update)) this.#editorIsDirty = true;
    this.#changeCount += 1;
    this.#unsyncedChanges = this.#unsyncedChanges ? this.#unsyncedChanges.compose(update.changes) : update.changes;

    // inform the listeners
    await this.emit("editorUpdate", update)

    if (this.#updateTimeout) {
      clearTimeout(this.#updateTimeout)
    }
    
    this.#updateTimeout = setTimeout(() => this.#delayedUpdateActions(update), 1000) // todo make configurable

  }

  /**
   * Called 1 second after the last change of the editor, i.e. any action executed here are not
   * executed while the user is typing. Syncs the Syntax and DOM trees.
   * @param {ViewUpdate} update The update object dispatched by the view
   */
  async #delayedUpdateActions(update) {

    // update document version
    this.#documentVersion += 1;

    // sync DOM with text content and syntax tree
    await this.sync()

    // inform the listeners with a small timeout for the DOM to be ready
    //await this.emit("editorUpdateDelayed", update)

    setTimeout(async () => await this.emit("editorUpdateDelayed", update), 100)
  }


  /**
   * Given an changes object, waits for the editor to be updated and then resolves the promise
   * @param {ChangeSpec} changes The changes to apply to the editor
   */
  async #waitForEditorUpdate(changes) {
    const promise = new Promise(resolve => this.once("editorReady", resolve))
    this.#view.dispatch({ changes });
    await promise;
  }

  // Tree / DOM / map synchronisation is delegated to {@link XmlEditorDomSync}.
  // See this.sync() above.

  /**
   * Extracts the version label (last revisionDesc/change/note[@type="label"]) from a TEI XML string
   * @param {string} xmlString - XML string to parse
   * @param {boolean} isIncoming - True if this is the incoming document (for fallback label)
   * @returns {string} - Edition title or fallback
   */
  #extractEditionTitle(xmlString, isIncoming = false) {
    const fallback = isIncoming ? t('common:xml.merge_incoming') : t('common:xml.merge_current');

    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(xmlString, 'application/xml');

      // Check for parser errors
      const errorNode = doc.querySelector('parsererror');
      if (errorNode) {
        return fallback;
      }

      return getRevisionLabel(doc) || fallback;
    } catch (error) {
      this.#logger.warn(`Error extracting edition title: ${error}`);
      return fallback;
    }
  }

  /**
   * Sets up MutationObserver to update merge view button labels
   */
  #setupMergeViewObserver() {
    if (!this.#mergeViewTitles) {
      return;
    }

    const { current, incoming } = this.#mergeViewTitles;

    // Function to update button labels and tooltips
    const updateButtons = () => {
      const acceptButtons = document.querySelectorAll('button[name="accept"]');
      const rejectButtons = document.querySelectorAll('button[name="reject"]');

      acceptButtons.forEach(b => {
        if (b.innerHTML !== current) {
          b.innerHTML = current;
        }
        b.title = t('common:xml.merge_accept', { label: current });
      });

      rejectButtons.forEach(b => {
        if (b.innerHTML !== incoming) {
          b.innerHTML = incoming;
        }
        b.title = t('common:xml.merge_accept', { label: incoming });
      });
    };

    // Initial update with delay to ensure DOM is ready
    setTimeout(updateButtons, 100);

    // Also try immediate update
    updateButtons();

    // Set up MutationObserver to watch for DOM changes
    this.#mergeViewObserver = new MutationObserver(() => {
      updateButtons();
    });

    // Observe the editor element for changes in its subtree
    const editorElement = this.#view.dom;
    if (editorElement) {
      this.#mergeViewObserver.observe(editorElement, {
        childList: true,
        subtree: true
      });
    }
  }
}

