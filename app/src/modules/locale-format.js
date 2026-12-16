/**
 * @registerModule
 */

/**
 * Formatting of dates, times, relative times and numbers in the locale of the user interface (#1227).
 *
 * `Date.prototype.toLocaleString(undefined, ...)` and `new Intl.NumberFormat()` use the browser's
 * locale, which can differ from the locale chosen in the application (`getLocale()` of i18n.js).
 * Use these functions instead. Formatters are cached per locale and options.
 */

import { getLocale } from './i18n.js'

/** @type {Map<string, Intl.DateTimeFormat | Intl.NumberFormat | Intl.RelativeTimeFormat>} */
const formatters = new Map()

/**
 * A cached formatter for the active locale.
 * @template {Intl.DateTimeFormat | Intl.NumberFormat | Intl.RelativeTimeFormat} F
 * @param {string} kind
 * @param {object} options
 * @param {(locale: string) => F} create
 * @returns {F}
 */
function formatter(kind, options, create) {
  const locale = getLocale()
  const key = `${kind}|${locale}|${JSON.stringify(options)}`
  let cached = formatters.get(key)
  if (!cached) {
    cached = create(locale)
    formatters.set(key, cached)
  }
  return /** @type {F} */ (cached)
}

/**
 * A date from a Date, an epoch value in milliseconds or an ISO string; null if invalid or empty.
 * @param {Date | string | number | null | undefined} value
 * @returns {Date | null}
 */
export function toDate(value) {
  if (value === null || value === undefined || value === '') return null
  const date = value instanceof Date ? value : new Date(value)
  return isNaN(date.getTime()) ? null : date
}

/**
 * Format a date and time, by default as e.g. "16 Dec 2026, 10:15" (`dateStyle: 'medium', timeStyle: 'short'`).
 * @param {Date | string | number | null | undefined} value
 * @param {Intl.DateTimeFormatOptions} [options]
 * @returns {string} Empty for an invalid or missing value
 */
export function formatDateTime(value, options = { dateStyle: 'medium', timeStyle: 'short' }) {
  const date = toDate(value)
  return date ? formatter('datetime', options, locale => new Intl.DateTimeFormat(locale, options)).format(date) : ''
}

/**
 * Format a date, by default as e.g. "16 Dec 2026" (`dateStyle: 'medium'`).
 * @param {Date | string | number | null | undefined} value
 * @param {Intl.DateTimeFormatOptions} [options]
 * @returns {string} Empty for an invalid or missing value
 */
export function formatDate(value, options = { dateStyle: 'medium' }) {
  return formatDateTime(value, options)
}

/**
 * Format a time, by default as e.g. "10:15" (`timeStyle: 'short'`).
 * @param {Date | string | number | null | undefined} value
 * @param {Intl.DateTimeFormatOptions} [options]
 * @returns {string} Empty for an invalid or missing value
 */
export function formatTime(value, options = { timeStyle: 'short' }) {
  return formatDateTime(value, options)
}

/**
 * Format a number, e.g. "1,234.5" in English, "1.234,5" in German.
 * @param {number} value
 * @param {Intl.NumberFormatOptions} [options]
 * @returns {string}
 */
export function formatNumber(value, options = {}) {
  return formatter('number', options, locale => new Intl.NumberFormat(locale, options)).format(value)
}

/** Units of relative times with their length in seconds, largest first */
/** @type {Array<[Intl.RelativeTimeFormatUnit, number]>} */
const RELATIVE_UNITS = [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]]

/**
 * Format a time relative to now, e.g. "5 minutes ago", "yesterday", "in 2 days".
 * @param {Date | string | number | null | undefined} value
 * @param {number} [now] - Current time in epoch milliseconds (for tests)
 * @returns {string} Empty for an invalid or missing value
 */
export function formatRelativeTime(value, now = Date.now()) {
  const date = toDate(value)
  if (!date) return ''
  const seconds = Math.round((date.getTime() - now) / 1000)
  const options = { numeric: /** @type {const} */ ('auto') }
  const format = formatter('relative', options, locale => new Intl.RelativeTimeFormat(locale, options))
  for (const [unit, size] of RELATIVE_UNITS) {
    if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit)
  }
  return format.format(seconds, 'second')
}
