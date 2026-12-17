/**
 * Splitting of pattern lists, the syntax of the `regex-list` config value format (e.g. the
 * `variant-filter.*` and `llm.model-filter.*` keys). Mirrors `split_pattern_list()` in the
 * backend's `fastapi_app/lib/utils/config_utils.py`.
 */
import { t } from './i18n.js'

/**
 * @typedef {object} PatternListResult
 * @property {string[]} patterns - The patterns the value contains
 * @property {string|null} error - The first syntax problem, or null if the value is well-formed
 */

/**
 * Split a pattern list: patterns separated by commas, with surrounding whitespace removed. A pattern
 * that contains a comma is enclosed in double quotes, e.g. `^fast, "a{1,3}"`; any other pattern may be
 * quoted too. An empty value has no patterns.
 *
 * Parsing is lenient so that callers reading a stored value can use what it contains: an unterminated
 * quote ends at the end of the value, empty items are skipped and quotes that do not enclose a whole
 * pattern are kept. `error` describes the first such problem.
 * @param {unknown} raw - The value
 * @returns {PatternListResult}
 */
export function splitPatternList(raw) {
  const value = typeof raw === 'string' ? raw.trim() : ''
  if (!value) return { patterns: [], error: null }

  /** @type {string[]} */
  const items = []
  let current = ''
  let inQuotes = false
  for (const char of value) {
    if (char === '"') inQuotes = !inQuotes
    if (char === ',' && !inQuotes) {
      items.push(current)
      current = ''
    } else {
      current += char
    }
  }
  items.push(current)

  /** @type {string|null} */
  let error = inQuotes ? t('common:pattern_list.unbalanced_quote') : null
  /** @type {string[]} */
  const patterns = []
  for (const rawItem of items) {
    const item = rawItem.trim()
    if (item.length >= 2 && item.startsWith('"') && item.endsWith('"') && !item.slice(1, -1).includes('"')) {
      patterns.push(item.slice(1, -1))
    } else if (!item) {
      error = error ?? t('common:pattern_list.empty_pattern')
    } else {
      if (item.includes('"') && !inQuotes) error = error ?? t('common:pattern_list.partial_quotes', { pattern: item })
      patterns.push(inQuotes ? item.replaceAll('"', '') : item)
    }
  }
  return { patterns, error }
}
