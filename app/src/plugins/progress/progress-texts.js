/**
 * Texts of progress events in the user's locale (#1227).
 */

import { translateServerMessage } from '../../modules/i18n.js'

/**
 * The data of a progress event with its label and title in the user's locale: a `label_detail` or
 * `title_detail` (a message with a code, see `ProgressBar` in `fastapi_app/lib/sse/sse_utils.py`)
 * replaces the English `label` or `title`.
 * @template {{label?: string, title?: string, label_detail?: {code: string, params?: Record<string, any>, message?: string}, title_detail?: {code: string, params?: Record<string, any>, message?: string}}} T
 * @param {T} data
 * @returns {T}
 */
export function localizedTexts(data) {
  const result = { ...data }
  if (data.label_detail) result.label = translateServerMessage(data.label_detail)
  if (data.title_detail) result.title = translateServerMessage(data.title_detail)
  return result
}
