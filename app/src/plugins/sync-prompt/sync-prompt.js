/**
 * Helpers of the sync prompt (plugins/sync-prompt/plugin.js): which diagnostics of the sync sources (see
 * `registerSyncSource()` in lint-utils.js) are new, and the text of the prompt.
 *
 * @import { EditorState } from '@codemirror/state'
 * @import { SyncDiagnostic } from '../../modules/lint-utils.js'
 */

import { collectDiagnostics, diagnosticKey, syncSourceOptions } from '../../modules/lint-utils.js'
import { t } from '../../modules/i18n.js'

/**
 * A diagnostic of a sync source that can be synchronized, with its key
 * @typedef {object} SyncEntry
 * @property {SyncDiagnostic & {page: number}} diagnostic
 * @property {string} key - See `diagnosticKey()` in lint-utils.js: does not depend on the position
 * @property {string} target - What it reports drift with (see `SyncSourceOptions.target`)
 */

/** What "Write text corrections to PDF" always updates */
export const TEXT_LAYER_TARGET = 'PDF text layer'

/**
 * The error and warning diagnostics of the sync sources that name a page (only those can be
 * synchronized by writing the text corrections of their pages).
 * @param {EditorState} state
 * @returns {SyncEntry[]}
 */
export function syncEntries(state) {
  /** @type {SyncEntry[]} */
  const result = []
  for (const d of /** @type {SyncDiagnostic[]} */ (collectDiagnostics(state))) {
    const options = syncSourceOptions(d.source)
    if (!options || (d.severity !== 'error' && d.severity !== 'warning') || !Number.isInteger(d.page)) continue
    result.push({ diagnostic: /** @type {SyncDiagnostic & {page: number}} */ (d), key: diagnosticKey(state, d), target: options.target })
  }
  return result
}

/**
 * The entries whose key is not in `known`.
 * @param {SyncEntry[]} entries
 * @param {Set<string>} known
 * @returns {SyncEntry[]}
 */
export function newEntries(entries, known) {
  return entries.filter(e => !known.has(e.key))
}

/**
 * The pages of the entries, sorted and without duplicates.
 * @param {SyncEntry[]} entries
 * @returns {number[]}
 */
export function pagesOf(entries) {
  return [...new Set(entries.map(e => e.diagnostic.page))].sort((a, b) => a - b)
}

/**
 * Why the prompt is shown: `edit` for differences added by an edit, `load` for differences that
 * were there when the document was loaded
 * @typedef {'edit'|'load'} PromptReason
 */

/**
 * Items joined with commas and "and".
 * @param {string[]} items
 * @returns {string}
 */
function joinList(items) {
  return items.length > 1 ? t('sync-prompt:list', { items: items.slice(0, -1).join(', '), last: items[items.length - 1] }) : (items[0] ?? '')
}

/**
 * The name of a target for the user: the PDF text layer translated, other targets as their sources name them.
 * @param {string} target
 * @returns {string}
 */
function targetName(target) {
  return target === TEXT_LAYER_TARGET ? t('sync-prompt:text_layer') : target
}

/**
 * The text of the prompt, naming the PDF text layer and the targets of the entries.
 * @param {SyncEntry[]} entries
 * @param {PromptReason} [reason]
 * @returns {string}
 */
export function promptText(entries, reason = 'edit') {
  const targets = [...new Set([TEXT_LAYER_TARGET, ...entries.map(e => e.target)])]
    .map(target => t('sync-prompt:target', { target: targetName(target) }))
  const update = t('sync-prompt:update', { count: targets.length, targets: joinList(targets) })
  if (reason === 'load') {
    const pages = pagesOf(entries).map(p => String(p + 1))
    const where = t('sync-prompt:where', { count: entries.length, pages: t('sync-prompt:pages', { count: pages.length, pages: joinList(pages) }) })
    return t('sync-prompt:load', { where, update })
  }
  return t('sync-prompt:edit', { update })
}
