/**
 * Formatting of timestamps relative to now, for lists such as the messages and the bookmarks.
 * Kept for its callers; new code imports formatRelativeTime() from locale-format.js.
 */

import { formatRelativeTime } from './locale-format.js'

/**
 * Formats a timestamp relative to now ("5 minutes ago") in the locale of the user interface.
 * @param {string} iso
 * @returns {string}
 */
export function relativeTime(iso) {
  return formatRelativeTime(iso)
}
