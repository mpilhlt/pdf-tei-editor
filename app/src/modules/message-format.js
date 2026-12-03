/**
 * Inline code markup in plain-text messages (diagnostics), shown as boxed monospace text.
 *
 * A message marks text as inline code with backtick spans, as in Markdown (CommonMark code spans):
 * a run of n backticks opens a span that the next run of exactly n backticks closes, so text that
 * contains backticks is fenced with a longer run (`` `` a`b `` ``). If the content starts and ends
 * with a space and is not only spaces, one space is removed from each end, which allows text that
 * starts or ends with a backtick. A run without a closing run is literal text. Use
 * {@link inlineCode} to create the markup.
 *
 * {@link messageNodes} renders a message as DOM nodes without parsing it as HTML, so it is safe for
 * untrusted content: code spans become `<code class="message-code">` elements, http(s) URLs in the
 * other text become links (see linkify.js).
 */

import { linkifyNodes } from './linkify.js'

/**
 * A part of a message split at code spans
 * @typedef {object} MessagePart
 * @property {string} text - The text, for code spans without the backticks
 * @property {boolean} code - True for the content of a code span
 */

/**
 * Splits a message into plain text and the contents of code spans. Adjacent plain parts are never
 * produced.
 * @param {string} message
 * @returns {MessagePart[]}
 */
export function splitInlineCode(message) {
  /** @type {MessagePart[]} */
  const parts = []
  const runs = [...message.matchAll(/`+/g)]
  let plain = ''
  let last = 0
  for (let i = 0; i < runs.length; i++) {
    const open = /** @type {RegExpMatchArray} */ (runs[i])
    const openStart = /** @type {number} */ (open.index)
    if (openStart < last) continue
    const closeIndex = runs.findIndex((run, j) => j > i && run[0].length === open[0].length)
    if (closeIndex < 0) continue
    const close = /** @type {RegExpMatchArray} */ (runs[closeIndex])
    const closeStart = /** @type {number} */ (close.index)
    let content = message.slice(openStart + open[0].length, closeStart)
    if (content.length > 1 && content.startsWith(' ') && content.endsWith(' ') && content.trim()) {
      content = content.slice(1, -1)
    }
    plain += message.slice(last, openStart)
    if (plain) parts.push({ text: plain, code: false })
    plain = ''
    parts.push({ text: content, code: true })
    last = closeStart + close[0].length
    i = closeIndex
  }
  plain += message.slice(last)
  if (plain) parts.push({ text: plain, code: false })
  return parts
}

/**
 * Returns the markup that marks a text as inline code in a message (see {@link splitInlineCode}),
 * for every non-empty text, including one that contains backticks or starts or ends with spaces.
 * @param {string} text
 * @returns {string}
 */
export function inlineCode(text) {
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map(run => run[0].length))
  const fence = '`'.repeat(longest + 1)
  const pad = text.startsWith('`') || text.endsWith('`') ||
    (text.length > 1 && text.startsWith(' ') && text.endsWith(' ') && text.trim() !== '')
  return pad ? `${fence} ${text} ${fence}` : `${fence}${text}${fence}`
}

/**
 * True if the message contains a code span.
 * @param {string} message
 * @returns {boolean}
 */
export function hasInlineCode(message) {
  return message.includes('`') && splitInlineCode(message).some(part => part.code)
}

/**
 * Converts a message into DOM nodes: code spans become `<code class="message-code">` elements,
 * http(s) URLs in the other text become links that open in a new tab.
 * @param {string} message
 * @returns {Node[]}
 */
export function messageNodes(message) {
  return splitInlineCode(message).flatMap(part => {
    if (!part.code) return linkifyNodes(part.text)
    const code = document.createElement('code')
    code.className = 'message-code'
    code.textContent = part.text
    return [code]
  })
}
