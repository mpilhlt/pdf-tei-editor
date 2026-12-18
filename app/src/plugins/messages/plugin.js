/**
 * Messages plugin: lists the review marks and comments addressed to the current user (not-OK
 * marks on documents they own, comments that mention them or answer their threads, review
 * requests) and the direct messages other users sent them about a document, shows the
 * number of unread messages on the toolbar menu button, and opens a message's document with the
 * review or comment focused. Selected messages can be marked read or unread, or deleted. See
 * docs/user-manual/messages.md.
 *
 * The messages come from the server's message index (`/api/v1/messages`); the unread count is
 * updated live by the SSE event `messagesChanged`, or polled when SSE is disabled.
 *
 * @import { ApplicationState } from '../../state.js'
 * @import { PluginContext } from '../../modules/plugin-context.js'
 * @import { MessageItem } from '../../modules/api-client-v1.js'
 * @import { SlDialog, SlMenuItem, SlBadge, SlRadioGroup, SlCheckbox } from '../../ui.js'
 * @import { messagesDialogPart } from './messages-dialog.types.js'
 */

import { Plugin } from '../../modules/plugin-base.js'
import ep from '../../extension-points.js'
import { registerTemplate, createSingleFromTemplate } from '../../modules/ui-system.js'
import { notify } from '../../modules/sl-utils.js'
import { renderWithMentions } from '../../modules/mention-autocomplete.js'
import { testLog } from '../../modules/test-log.js'
import { relativeTime } from '../../modules/relative-time.js'
import { t } from '../../modules/i18n.js'
import { formatDateTime } from '../../modules/locale-format.js'

await registerTemplate('messages-dialog', new URL('./messages-dialog.html', import.meta.url))
await registerTemplate('messages-menu-item', new URL('./messages-menu-item.html', import.meta.url))

/** Messages per page */
const PAGE_SIZE = 50

/** Age of the messages that the "Older than 1 month" filter shows, in days */
const MONTH_DAYS = 30

/** Polling interval for the count when SSE is disabled */
const POLL_INTERVAL_MS = 60000

/**
 * The note on a settled message
 * @param {string|null|undefined} note - `settled_note` of the message
 * @returns {string}
 */
function settledNote(note) {
  switch (note) {
    case 'resolved': return t('messages:settled.resolved')
    case 'unit-edited': return t('messages:settled.unit_edited')
    case 'changed-to-ok': return t('messages:settled.changed_to_ok')
    case 'superseded': return t('messages:settled.superseded')
    case 'status-changed': return t('messages:settled.status_changed')
    default: return t('messages:settled.other')
  }
}

const CSS = `
.messages-dialog .messages-toolbar { display: flex; gap: 8px; align-items: center; margin-bottom: 10px; }
.messages-dialog .messages-toolbar sl-button { margin-left: auto; }
.messages-dialog .messages-selection { display: flex; gap: 8px; align-items: center; padding: 4px 6px;
  border-bottom: 1px solid var(--sl-color-neutral-200); }
.messages-dialog .messages-selection sl-checkbox { margin-right: auto; }
.messages-dialog .messages-selection-count { font-size: 12px; color: var(--sl-color-neutral-500); }
.messages-dialog .messages-list { display: flex; flex-direction: column; max-height: 60vh; overflow: auto; }
.messages-dialog .messages-empty { color: var(--sl-color-neutral-500); padding: 12px 0; }
.messages-dialog .messages-more { margin-top: 8px; }
.message-row { display: grid; grid-template-columns: 18px 12px 18px 1fr auto; gap: 8px; align-items: start; padding: 8px 6px;
  border-bottom: 1px solid var(--sl-color-neutral-200); cursor: pointer; }
.message-row:hover { background: var(--sl-color-neutral-50); }
.message-row .message-select { margin-top: 2px; }
.message-row .message-dot { width: 8px; height: 8px; border-radius: 50%; margin-top: 6px; }
.message-row.unread .message-dot { background: var(--sl-color-primary-600); }
.message-row .message-kind { font-size: 15px; line-height: 1.2; }
.message-row .message-kind.review { color: var(--sl-color-danger-600); }
.message-row .message-kind.comment { color: var(--sl-color-primary-600); }
.message-row .message-kind.request { color: var(--sl-color-warning-600); }
.message-row .message-kind.direct { color: var(--sl-color-success-600); }
.message-row .message-main { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.message-row .message-head { display: flex; gap: 6px; align-items: baseline; font-size: 13px; }
.message-row .message-head b { font-weight: 600; }
.message-row .message-head .message-doc { color: var(--sl-color-neutral-600); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.message-row .message-excerpt { color: var(--sl-color-neutral-500); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.message-row .message-text { font-size: 13px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
.message-row .message-side { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; font-size: 12px; color: var(--sl-color-neutral-500); white-space: nowrap; }
.message-row .message-actions { display: flex; gap: 2px; }
.message-row.settled .message-main, .message-row.settled .message-kind { opacity: .55; }
.message-row .message-note { font-size: 11px; font-style: italic; }
.message-row .message-reply { grid-column: 4 / 6; display: flex; gap: 6px; }
.message-row .message-reply sl-input { flex: 1; }
`

class MessagesPlugin extends Plugin {
  /** @param {PluginContext} context */
  constructor(context) {
    super(context, {
      name: 'messages',
      deps: ['client', 'toolbar', 'sse', 'config', 'services', 'unit-review', 'unit-comments', 'logger', 'dialog']
    })
  }

  static extensionPoints = [ep.toolbar.menuItems];

  /**
   * Extension point handler for `ep.toolbar.menuItems`. The item is placed below the user's name.
   * @returns {Array<{element: HTMLElement, section: string, order: number}>}
   */
  [ep.toolbar.menuItems]() {
    return [{ element: this.#menuItem, section: 'user', order: 10 }]
  }

  get #client() { return this.getDependency('client') }

  /** @type {SlDialog & messagesDialogPart} */
  #dialogUi = null

  /** @type {SlMenuItem} */
  #menuItem = null

  /** @type {SlBadge} */
  #menuBadge = null

  #unread = 0

  /** @type {MessageItem[]} */
  #items = []

  #total = 0

  /** Number of the latest list request; responses of earlier ones are ignored */
  #listRequest = 0

  /** Keys of the selected messages
   * @type {Set<string>} */
  #selected = new Set()

  /** @type {ReturnType<typeof setInterval>|undefined} */
  #pollTimer = undefined

  /** @param {ApplicationState} initialState */
  async install(initialState) {
    await super.install(initialState)
    if (!document.getElementById('messages-style')) {
      const style = document.createElement('style')
      style.id = 'messages-style'
      style.textContent = CSS
      document.head.appendChild(style)
    }
    this.#dialogUi = this.createUi(createSingleFromTemplate('messages-dialog', document.body))
    this.#menuItem = /** @type {SlMenuItem} */ (createSingleFromTemplate('messages-menu-item'))
    this.#menuBadge = /** @type {SlBadge} */ (this.#menuItem.querySelector('sl-badge'))
    this.#menuItem.addEventListener('click', () => this.show())
    this.#dialogUi.closeBtn.addEventListener('click', () => this.#dialogUi.hide())
    this.#dialogUi.statusFilter.addEventListener('sl-change', () => this.#reload())
    this.#dialogUi.kindFilter.addEventListener('sl-change', () => this.#reload())
    this.#dialogUi.ageFilter.addEventListener('sl-change', () => this.#reload())
    this.#dialogUi.selectAllMessages.addEventListener('sl-change', () => {
      if (/** @type {SlCheckbox} */ (this.#dialogUi.selectAllMessages).checked) {
        this.#items.forEach(item => this.#selected.add(item.key))
      } else {
        this.#selected.clear()
      }
      this.#render()
    })
    this.#dialogUi.markReadBtn.addEventListener('click', () => this.#setSelectedRead(true))
    this.#dialogUi.markUnreadBtn.addEventListener('click', () => this.#setSelectedRead(false))
    this.#dialogUi.deleteBtn.addEventListener('click', () => this.#deleteSelected())
    this.#dialogUi.markAllBtn.addEventListener('click', () => this.#markAllRead())
    this.#dialogUi.loadMoreBtn.addEventListener('click', () => this.#loadMore())

    const sse = this.getDependency('sse')
    sse.addEventListener('messagesChanged', (/** @type {MessageEvent} */ event) => {
      try {
        this.#setUnread(JSON.parse(event.data).unread)
      } catch {
        this.refreshCount()
      }
      if (this.#dialogUi.open) this.#reload()
    })
    // events may have been missed while disconnected
    sse.onConnectionChange((/** @type {boolean} */ connected) => { if (connected) this.refreshCount() })
  }

  async ready() {
    if (await this.getDependency('config').get('sse.enabled') === false) {
      this.#pollTimer = setInterval(() => this.refreshCount(), POLL_INTERVAL_MS)
    }
  }

  async shutdown() {
    clearInterval(this.#pollTimer)
  }

  /** @param {ApplicationState['user']} user */
  async onUserChange(user) {
    if (!user) {
      this.#setUnread(0)
      this.#dialogUi?.hide()
      return
    }
    await this.refreshCount()
  }

  // ── Public API ──────────────────────────────────────────────────────

  /**
   * Fetches the number of unread messages and updates the badges.
   * @returns {Promise<number>}
   */
  async refreshCount() {
    if (!this.state?.user) return 0
    try {
      const { unread } = await this.#client.apiClient.messagesCount()
      this.#setUnread(unread)
    } catch (error) {
      this.getDependency('logger').debug('Cannot fetch the message count: ' + String(error))
    }
    return this.#unread
  }

  /**
   * Returns the number of unread messages last received.
   * @returns {number}
   */
  getUnreadCount() {
    return this.#unread
  }

  /**
   * Opens the Messages dialog.
   */
  async show() {
    /** @type {SlRadioGroup} */ (this.#dialogUi.statusFilter).value = this.#unread > 0 ? 'unread' : 'all'
    this.#selected.clear()
    await this.#reload()
    this.#dialogUi.show()
  }

  /**
   * Opens a message: marks it read, opens its document and focuses the review or comment.
   * @param {MessageItem} item
   */
  async open(item) {
    this.#dialogUi.hide()
    if (!item.read) await this.#setRead([item.key], true)
    await this.getDependency('services').load({ xml: item.stable_id })
    if (this.state?.xml !== item.stable_id) return
    let found = true
    if (item.key.startsWith('c:') && item.thread_id) {
      found = this.getDependency('unit-comments').openThread(item.thread_id)
      if (!found) notify(t('messages:comment_detached'), 'warning', 'exclamation-triangle')
    } else if (item.key.startsWith('q:')) {
      // a review request opens the document in review mode
      const review = this.getDependency('unit-review')
      if (!review.isEnabled()) await review.setEnabled(true)
    } else if (item.fingerprint) {
      const review = this.getDependency('unit-review')
      if (!review.isEnabled()) await review.setEnabled(true)
      found = await review.openReviewAtUnit(item.fingerprint)
      if (!found) notify(t('messages:unit_edited'), 'warning', 'exclamation-triangle')
    }
    testLog('MESSAGE_OPENED', { key: item.key, found })
  }

  // ── Badge ───────────────────────────────────────────────────────────

  /** @param {number} count */
  #setUnread(count) {
    this.#unread = Math.max(0, Number(count) || 0)
    this.getDependency('toolbar').setMenuButtonBadge(this.#unread)
    if (this.#menuBadge) {
      this.#menuBadge.textContent = this.#unread > 99 ? '99+' : String(this.#unread)
      // not `hidden`: the sl-badge host sets `display`
      this.#menuBadge.style.display = this.#unread === 0 ? 'none' : ''
    }
  }

  // ── List ────────────────────────────────────────────────────────────

  /** @returns {{status: 'unread'|'all', kind?: 'review'|'comment'|'direct', older_than_days?: number}} */
  #filter() {
    const status = /** @type {SlRadioGroup} */ (this.#dialogUi.statusFilter).value === 'all' ? 'all' : 'unread'
    const kind = String(this.#dialogUi.kindFilter.value)
    /** @type {{status: 'unread'|'all', kind?: 'review'|'comment'|'direct', older_than_days?: number}} */
    const filter = { status }
    if (kind === 'review' || kind === 'comment' || kind === 'direct') filter.kind = kind
    if (String(this.#dialogUi.ageFilter.value) === 'month') filter.older_than_days = MONTH_DAYS
    return filter
  }

  async #reload() {
    const request = ++this.#listRequest
    try {
      const response = await this.#client.apiClient.messagesList({ ...this.#filter(), limit: PAGE_SIZE, offset: 0 })
      // a later reload (e.g. after another filter change) has been started meanwhile
      if (request !== this.#listRequest) return
      this.#items = response.items
      this.#total = response.total
      this.#setUnread(response.unread)
      // keep the selection of messages that are still listed
      const keys = new Set(this.#items.map(item => item.key))
      this.#selected.forEach(key => { if (!keys.has(key)) this.#selected.delete(key) })
    } catch (error) {
      if (request !== this.#listRequest) return
      notify(t('messages:error.load', { error: String(error) }), 'danger', 'exclamation-octagon')
      this.#items = []
      this.#total = 0
    }
    this.#render()
  }

  async #loadMore() {
    const request = ++this.#listRequest
    const response = await this.#client.apiClient.messagesList({ ...this.#filter(), limit: PAGE_SIZE, offset: this.#items.length })
    if (request !== this.#listRequest) return
    this.#items = [...this.#items, ...response.items]
    this.#total = response.total
    this.#render()
  }

  #render() {
    const list = this.#dialogUi.messageList
    list.replaceChildren(...this.#items.map(item => this.#row(item)))
    this.#dialogUi.emptyNote.style.display = this.#items.length ? 'none' : ''
    this.#dialogUi.emptyNote.textContent = this.#filter().status === 'unread' ? t('messages:empty_unread') : t('messages:empty')
    this.#dialogUi.loadMoreBtn.style.display = this.#items.length < this.#total ? '' : 'none'
    this.#dialogUi.markAllBtn.disabled = this.#unread === 0
    this.#renderSelection()
  }

  /**
   * Updates the "Select all" checkbox, the count and the buttons for the selected messages.
   */
  #renderSelection() {
    const count = this.#selected.size
    const selectAll = /** @type {SlCheckbox} */ (this.#dialogUi.selectAllMessages)
    selectAll.checked = count > 0 && count === this.#items.length
    selectAll.indeterminate = count > 0 && count < this.#items.length
    selectAll.disabled = this.#items.length === 0
    this.#dialogUi.selectionCount.textContent = count ? t('messages:selected', { count }) : ''
    const selectedItems = this.#items.filter(item => this.#selected.has(item.key))
    this.#dialogUi.markReadBtn.disabled = !selectedItems.some(item => !item.read)
    this.#dialogUi.markUnreadBtn.disabled = !selectedItems.some(item => item.read)
    this.#dialogUi.deleteBtn.disabled = count === 0
  }

  /**
   * @param {MessageItem} item
   * @returns {HTMLElement}
   */
  #row(item) {
    const isReview = item.key.startsWith('r:')
    const isRequest = item.key.startsWith('q:')
    const isDirect = item.key.startsWith('d:')
    const unread = !item.read && !item.settled
    const row = document.createElement('div')
    row.className = `message-row${unread ? ' unread' : ''}${item.settled ? ' settled' : ''}`
    row.dataset.testid = 'message-row'
    row.dataset.key = item.key

    const select = /** @type {SlCheckbox} */ (document.createElement('sl-checkbox'))
    select.className = 'message-select'
    select.size = 'small'
    select.checked = this.#selected.has(item.key)
    select.dataset.testid = 'message-select'
    select.addEventListener('click', event => event.stopPropagation())
    select.addEventListener('sl-change', () => {
      if (select.checked) this.#selected.add(item.key)
      else this.#selected.delete(item.key)
      this.#renderSelection()
    })

    const dot = document.createElement('span')
    dot.className = 'message-dot'
    const kind = document.createElement('sl-icon')
    kind.className = `message-kind ${isDirect ? 'direct' : isRequest ? 'request' : isReview ? 'review' : 'comment'}`
    kind.setAttribute('name', isDirect ? 'chat-dots' : isRequest ? 'clipboard-check' : isReview ? 'x-circle-fill' : 'chat-left-text')
    kind.setAttribute('label', isDirect ? t('messages:kind.direct') : isRequest ? t('messages:kind.request') : isReview ? t('messages:kind.review') : t('common:comment'))

    const main = document.createElement('div')
    main.className = 'message-main'
    const head = document.createElement('div')
    head.className = 'message-head'
    const author = document.createElement('b')
    author.textContent = item.author_name || item.author
    const doc = document.createElement('span')
    doc.className = 'message-doc'
    doc.textContent = `${this.#reasonText(item)} · ${item.doc_label}`
    head.append(author, doc)
    main.appendChild(head)
    if (item.excerpt) {
      const excerpt = document.createElement('div')
      excerpt.className = 'message-excerpt'
      excerpt.textContent = item.excerpt
      main.appendChild(excerpt)
    }
    if (item.text) {
      const text = document.createElement('div')
      text.className = 'message-text'
      const names = new Map(this.state?.user ? [[this.state.user.username, this.state.user.fullname || this.state.user.username]] : [])
      renderWithMentions(text, item.text, names)
      main.appendChild(text)
    }

    const side = document.createElement('div')
    side.className = 'message-side'
    const when = document.createElement('span')
    when.textContent = relativeTime(item.created_at)
    when.title = formatDateTime(item.created_at)
    side.appendChild(when)
    if (item.settled) {
      const note = document.createElement('span')
      note.className = 'message-note'
      note.textContent = settledNote(item.settled_note)
      side.appendChild(note)
    }
    const actions = document.createElement('div')
    actions.className = 'message-actions'
    if (!item.settled) {
      const toggle = document.createElement('sl-icon-button')
      toggle.setAttribute('name', item.read ? 'envelope' : 'envelope-open')
      const toggleLabel = item.read ? t('messages:mark_unread') : t('messages:mark_read')
      toggle.setAttribute('label', toggleLabel)
      toggle.title = toggleLabel
      toggle.dataset.testid = 'message-read-toggle'
      toggle.addEventListener('click', async event => {
        event.stopPropagation()
        await this.#setRead([item.key], !item.read)
        await this.#reload()
      })
      actions.appendChild(toggle)
    }
    const canReply = !item.settled && !isRequest && (isDirect || (isReview ? item.reason === 'owner' && !item.author.startsWith('llm-') : Boolean(item.thread_id)))
    if (canReply) {
      const reply = document.createElement('sl-icon-button')
      reply.setAttribute('name', 'reply')
      reply.setAttribute('label', t('messages:reply.label'))
      reply.title = isReview ? t('messages:reply.on_unit') : t('messages:reply.label')
      reply.dataset.testid = 'message-reply'
      reply.addEventListener('click', event => {
        event.stopPropagation()
        if (isReview) this.#replyToReview(item)
        else this.#toggleReplyField(row, item)
      })
      actions.appendChild(reply)
    }
    side.appendChild(actions)

    row.append(select, dot, kind, main, side)
    row.addEventListener('click', () => this.open(item))
    return row
  }

  /**
   * @param {MessageItem} item
   * @returns {string}
   */
  #reasonText(item) {
    switch (item.reason) {
      case 'owner': return t('messages:reason.owner')
      case 'reviewer': return t('messages:reason.reviewer')
      case 'thread-author': return t('messages:reason.thread_author')
      case 'thread-mention': return t('messages:reason.thread_mention')
      case 'direct': return t('messages:reason.direct')
      default: return item.kind === 'mention' ? t('messages:reason.mention_review') : t('messages:reason.mention')
    }
  }

  /**
   * Shows or hides an inline reply field under a comment or direct message. A reply to a direct
   * message is a direct message to its author.
   * @param {HTMLElement} row
   * @param {MessageItem} item
   */
  #toggleReplyField(row, item) {
    const existing = row.querySelector('.message-reply')
    if (existing) {
      existing.remove()
      return
    }
    const isDirect = item.key.startsWith('d:')
    // a reply to a comment in the document that is open for editing goes into the editor, so that it is saved with it
    if (!isDirect && item.stable_id === this.state?.xml && !this.state?.editorReadOnly) {
      this.open(item)
      return
    }
    const field = document.createElement('div')
    field.className = 'message-reply'
    field.addEventListener('click', event => event.stopPropagation())
    const input = document.createElement('sl-input')
    input.setAttribute('size', 'small')
    input.setAttribute('placeholder', t('messages:reply.label'))
    if (isDirect) input.setAttribute('maxlength', '500')
    input.dataset.testid = 'message-reply-input'
    const send = document.createElement('sl-button')
    send.setAttribute('size', 'small')
    send.setAttribute('variant', 'primary')
    send.textContent = t('messages:reply.send')
    const submit = async () => {
      const text = String(/** @type {any} */ (input).value ?? '').trim()
      if (!text || (!isDirect && !item.thread_id)) return
      try {
        if (isDirect) {
          await this.#client.apiClient.messagesSendDirect({ stable_id: item.stable_id, recipient: item.author, text })
        } else {
          await this.#client.apiClient.filesCommentReply(item.stable_id, /** @type {string} */ (item.thread_id), { text })
        }
      } catch (error) {
        notify(t('messages:error.reply', { error: String(error) }), 'danger', 'exclamation-octagon')
        return
      }
      if (!item.read) await this.#setRead([item.key], true)
      notify(t('messages:reply.sent'), 'success', 'check-circle')
      testLog('MESSAGE_REPLY_SENT', { key: item.key })
      await this.#reload()
    }
    send.addEventListener('click', submit)
    input.addEventListener('keydown', event => {
      if (/** @type {KeyboardEvent} */ (event).key === 'Enter') submit()
    })
    field.append(input, send)
    row.appendChild(field)
    setTimeout(() => /** @type {any} */ (input).focus(), 0)
  }

  /**
   * Replies to a review: opens the document and starts a comment thread on the unit that
   * mentions the reviewer.
   * @param {MessageItem} item
   */
  async #replyToReview(item) {
    await this.open(item)
    if (this.state?.xml !== item.stable_id || !item.fingerprint) return
    const unit = this.getDependency('unit-review').getUnits().find(u => u.fingerprint === item.fingerprint)
    if (unit) this.getDependency('unit-comments').addComment(unit.from, `@${item.author} `)
  }

  // ── Read state ──────────────────────────────────────────────────────

  /**
   * @param {string[]} keys
   * @param {boolean} read
   */
  async #setRead(keys, read) {
    try {
      const { unread } = await this.#client.apiClient.messagesMarkRead({ keys, read })
      this.#setUnread(unread)
    } catch (error) {
      notify(t('messages:error.change', { error: String(error) }), 'danger', 'exclamation-octagon')
    }
  }

  /**
   * Marks the selected messages as read or unread.
   * @param {boolean} read
   */
  async #setSelectedRead(read) {
    const keys = this.#items.filter(item => this.#selected.has(item.key) && item.read !== read).map(item => item.key)
    if (!keys.length) return
    await this.#setRead(keys, read)
    testLog('MESSAGES_MARKED', { count: keys.length, read })
    await this.#reload()
  }

  /**
   * Deletes the selected messages after confirmation.
   */
  async #deleteSelected() {
    const keys = [...this.#selected]
    if (!keys.length) return
    const confirmed = await this.getDependency('dialog').confirm(
      t('messages:delete.confirm', { count: keys.length }),
      t('messages:delete.title'), 'warning'
    )
    if (!confirmed) return
    try {
      const { unread } = await this.#client.apiClient.messagesDelete({ keys })
      this.#setUnread(unread)
    } catch (error) {
      notify(t('messages:error.delete', { error: String(error) }), 'danger', 'exclamation-octagon')
      return
    }
    this.#selected.clear()
    testLog('MESSAGES_DELETED', { count: keys.length })
    await this.#reload()
  }

  async #markAllRead() {
    const { unread } = await this.#client.apiClient.messagesMarkAllRead()
    this.#setUnread(unread)
    await this.#reload()
  }
}

export default MessagesPlugin
