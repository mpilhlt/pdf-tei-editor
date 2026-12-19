/**
 * Helpers for the "Write text corrections to PDF" action.
 *
 * @import { TextCorrectionsPreview } from '../../modules/api-client-v1.js'
 */

import { t } from '../../modules/i18n.js'

/**
 * Summary of a preview for the dialog
 * @typedef {object} PreviewSummary
 * @property {boolean} canApply - The corrections can be written
 * @property {boolean} needsSkip - Some differences cannot be written; the user has to confirm to skip them
 * @property {string} text - Sentence describing the preview
 */

/**
 * Summarize what writing the text corrections would do.
 * @param {TextCorrectionsPreview} preview
 * @returns {PreviewSummary}
 */
export function summarizePreview(preview) {
  const unwritable = preview.unwritable?.length ?? 0
  if (preview.reason) {
    const text = unwritable
      ? `${preview.reason} ${t('text-corrections:summary.unwritable', { count: unwritable })}`
      : preview.reason
    return { canApply: false, needsSkip: false, text }
  }
  const corrections = preview.corrections?.length ?? 0
  let text = t('text-corrections:summary.corrections', { count: corrections })
  if (!corrections && preview.update_pending) {
    text = t('text-corrections:summary.update_only')
  } else if (preview.update_pending) {
    text += ' ' + t('text-corrections:summary.update_too')
  }
  if (unwritable) text += ' ' + t('text-corrections:summary.skipped', { count: unwritable })
  return { canApply: true, needsSkip: unwritable > 0, text }
}
