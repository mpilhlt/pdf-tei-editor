/**
 * Rendering of review diagnostics in the diagnostics drawer: each review's comment as the main
 * text, the reviewer's id right-aligned and dimmed on the same line (issue #1057). The state of the unit
 * (not OK, disputed) is shown by the entry's stripe colour, not in the text.
 *
 * The diagnostic keeps a plain-text `message` (for dismissing, the export and the diagnostic keys);
 * {@link reviewMessageRenderer} returns the `renderMessage` function the drawer uses instead.
 */

import { messageNodes } from '../../modules/message-format.js'
import { t } from '../../modules/i18n.js'

/**
 * One review shown in a review diagnostic
 * @typedef {object} ReviewMessageEntry
 * @property {string} reviewer - Id of the reviewer (user name), shown to save space
 * @property {string} [reviewerName] - Display name of the reviewer, shown on hover
 * @property {string} [comment] - The reviewer's comment, if any
 */

/**
 * Text shown for a review without a comment
 * @returns {string}
 */
export const noCommentText = () => t('unit-review:no_comment')

/**
 * Creates the element showing the reviews of a review diagnostic
 * @param {ReviewMessageEntry[]} reviews
 * @param {string} [hint] - Dimmed line above the reviews (e.g. for a unit changed after the review)
 * @returns {HTMLElement} A `span`, laid out as a block (unit-review.css), since the drawer puts it into the message `span`
 */
export function reviewMessageElement(reviews, hint) {
  const root = document.createElement('span')
  root.className = 'review-message'
  if (hint) {
    const line = document.createElement('span')
    line.className = 'review-message-hint'
    line.textContent = hint
    root.append(line)
  }
  for (const { reviewer, reviewerName, comment } of reviews) {
    const row = document.createElement('span')
    row.className = 'review-message-entry'
    const text = document.createElement('span')
    text.className = 'review-message-comment'
    if (comment) {
      text.append(...messageNodes(comment))
    } else {
      text.classList.add('review-message-no-comment')
      text.textContent = noCommentText()
    }
    const by = document.createElement('span')
    by.className = 'review-message-reviewer'
    by.textContent = reviewer
    if (reviewerName && reviewerName !== reviewer) by.title = reviewerName
    row.append(text, by)
    root.append(row)
  }
  return root
}

/**
 * Returns a `renderMessage` function for a diagnostic that shows its reviews with
 * {@link reviewMessageElement}
 * @param {ReviewMessageEntry[]} reviews
 * @param {string} [hint]
 * @returns {() => HTMLElement}
 */
export function reviewMessageRenderer(reviews, hint) {
  return () => reviewMessageElement(reviews, hint)
}
