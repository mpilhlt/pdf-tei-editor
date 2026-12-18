/**
 * Formatting helpers of the trash dialog (trash plugin).
 */

import { t } from '../../modules/i18n.js'
import { formatDateTime } from '../../modules/locale-format.js'

/**
 * @import { TrashGroupItem, TrashFileItem } from '../../modules/api-client-v1.js'
 */

/**
 * A short label of a deleted file.
 * @param {TrashFileItem} file
 * @returns {string}
 */
export function fileLabel(file) {
  if (file.file_type === 'pdf') return t('trash:pdf')
  const label = file.label || file.variant || file.stable_id
  return file.is_gold_standard ? t('trash:gold', { label }) : label
}

/**
 * Whether a group matches the filter text (title or document id, case-insensitive).
 * @param {TrashGroupItem} group
 * @param {string} filter
 * @returns {boolean}
 */
export function matchesFilter(group, filter) {
  const text = filter.trim().toLowerCase()
  if (!text) return true
  return group.doc_label.toLowerCase().includes(text) || group.doc_id.toLowerCase().includes(text)
}

/**
 * A timestamp in the user's locale, or an empty string.
 * @param {string|null|undefined} value - ISO timestamp
 * @returns {string}
 */
export function formatTime(value) {
  if (!value) return ''
  return formatDateTime(value) || value
}
