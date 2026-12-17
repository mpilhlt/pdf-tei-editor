/**
 * Document People Plugin
 *
 * Adds a "People" button next to "Edit header metadata" in the XML editor toolbar. It opens a
 * dialog listing the persons of `/TEI/teiHeader/fileDesc/titleStmt/respStmt` with their
 * responsibilities and the number of revisions and comments they own in the document (see
 * document-people.js). Reviewers and admins can add users from the user database with a
 * responsibility (annotator, reviewer, commenter) that matches the user's roles. Each person who is
 * a user can be sent a short message, which appears in the recipient's messages and is not stored
 * in the document (`POST /api/v1/messages/direct`). In documents they can view but not edit,
 * reviewers add people through the server (`POST /api/v1/files/{stable_id}/people`); sessions that
 * have the document open for editing take the person over (SSE event `documentPersonAdded`). See
 * docs/user-manual/document-people.md.
 */

/**
 * @import { ApplicationState } from '../../state.js'
 * @import { PluginContext } from '../../modules/plugin-context.js'
 * @import { StatusButton } from '../../modules/panels/widgets/status-button.js'
 * @import { SlDialog, SlSelect, SlInput } from '../../ui.js'
 * @import { User } from '../../modules/api-client-v1.js'
 * @import { DocumentPerson, PersonRole } from './document-people.js'
 * @import { documentPeopleDialogPart } from './document-people-dialog.types.js'
 */

import { Plugin } from '../../modules/plugin-base.js'
import { registerTemplate, createSingleFromTemplate } from '../../modules/ui-system.js'
import { PanelUtils } from '../../modules/panels/index.js'
import { insertByOrder } from '../../modules/contributions.js'
import { prettyPrintXmlDom } from '../../modules/xml-utils.js'
import { notify } from '../../modules/sl-utils.js'
import { testLog } from '../../modules/test-log.js'
import { readPeople, rolesForUser, canAddPeople, addPersonRole, PERSON_ROLES } from './document-people.js'
import { standOffContributions } from '../../modules/acl-utils.js'
import ui from '../../ui.js'
import { t } from '../../modules/i18n.js'

await registerTemplate('document-people-dialog', new URL('./document-people-dialog.html', import.meta.url))

/** Maximum length of a message */
const MAX_MESSAGE_LENGTH = 500

const CSS = `
.document-people-dialog .document-people-list { display: flex; flex-direction: column; max-height: 50vh; overflow: auto; }
.document-people-dialog .document-people-empty { color: var(--sl-color-neutral-500); padding: 8px 0; }
.document-people-row { display: grid; grid-template-columns: 1fr auto auto; gap: 4px 12px; align-items: center;
  padding: 6px 4px; border-bottom: 1px solid var(--sl-color-neutral-200); }
.document-people-row .document-people-who { min-width: 0; display: flex; flex-wrap: wrap; gap: 4px 8px; align-items: baseline; }
.document-people-row .document-people-name { font-weight: var(--sl-font-weight-semibold); }
.document-people-row .document-people-id { color: var(--sl-color-neutral-500); font-size: var(--sl-font-size-x-small); }
.document-people-row .document-people-resps { display: flex; flex-wrap: wrap; gap: 4px; }
.document-people-row .document-people-counts { color: var(--sl-color-neutral-600); font-size: var(--sl-font-size-small); white-space: nowrap; }
.document-people-row .document-people-message { grid-column: 1 / 4; display: flex; gap: 6px; }
.document-people-row .document-people-message sl-input { flex: 1; }
.document-people-dialog .document-people-add { margin-top: 14px; }
.document-people-dialog .document-people-add-title { font: var(--sl-font-weight-semibold) var(--sl-font-size-small) var(--sl-font-sans); margin-bottom: 4px; }
.document-people-dialog .document-people-add-row { display: flex; gap: 8px; }
.document-people-dialog .document-people-add-row sl-select { flex: 1; }
.document-people-dialog .document-people-note { color: var(--sl-color-neutral-500); font-size: var(--sl-font-size-x-small); margin-top: 4px; }
`

class DocumentPeoplePlugin extends Plugin {
  /** @param {PluginContext} context */
  constructor(context) {
    // tei-header-editor first, so that the button is placed after its button
    super(context, { name: 'document-people', deps: ['xmleditor', 'client', 'logger', 'sse', 'tei-header-editor'] })
  }

  get #xmlEditor() { return this.getDependency('xmleditor') }

  /** @type {StatusButton} */
  #button

  /** @type {SlDialog & documentPeopleDialogPart} */
  #dialogUi

  /** @type {User[]} The users of the user database, loaded when the dialog opens */
  #users = []

  /** @type {DocumentPerson[]} */
  #people = []

  /** @type {boolean|null} Whether the teiHeader was folded when the dialog opened */
  #headerFolded = null

  /** @param {ApplicationState} state */
  async install(state) {
    await super.install(state)
    this.getDependency('logger').debug(`Installing plugin "${this.name}"`)
    if (!document.getElementById('document-people-style')) {
      const style = document.createElement('style')
      style.id = 'document-people-style'
      style.textContent = CSS
      document.head.appendChild(style)
    }
    this.#button = PanelUtils.createButton({
      icon: 'people',
      tooltip: t('document-people:button_tooltip'),
      name: 'documentPeopleBtn'
    })
    this.#button.dataset.testid = 'document-people-btn'
    // after the "Edit header metadata" button of tei-header-editor (10)
    insertByOrder(ui.xmlEditor.toolbar.headerGroup, this.#button, 20)
    this.#dialogUi = this.createUi(createSingleFromTemplate('document-people-dialog', document.body))
  }

  async start() {
    this.#button.addEventListener('widget-click', () => this.show())
    this.#dialogUi.closeBtn.addEventListener('click', () => this.#dialogUi.hide())
    this.#dialogUi.addEventListener('sl-after-hide', event => {
      // nested Shoelace elements (selects) emit their own, bubbling sl-after-hide
      if (event.target === this.#dialogUi) this.#restoreHeaderFold()
    })
    this.#dialogUi.addSection.userSelect.addEventListener('sl-change', () => this.#updateRoleSelect())
    this.#dialogUi.addSection.roleSelect.addEventListener('sl-change', () => this.#updateAddButton())
    this.#dialogUi.addSection.addBtn.addEventListener('click', () => this.#onAdd())
    this.getDependency('sse').addEventListener('documentPersonAdded', (/** @type {MessageEvent} */ event) => {
      this.#onPersonAdded(JSON.parse(event.data)).catch(error => {
        this.getDependency('logger').warn('Cannot take over an added person: ' + String(error))
      })
    })
  }

  /**
   * @param {string[]} changedKeys
   */
  async onStateUpdate(changedKeys) {
    this.#button.disabled = !this.state?.xml
    if (changedKeys.includes('xml') && this.#dialogUi.open) this.#dialogUi.hide()
    if ((changedKeys.includes('editorReadOnly') || changedKeys.includes('connectionLost')) && this.#dialogUi.open) this.#renderAddSection()
  }

  //
  // Public API
  //

  /**
   * Opens the dialog for the current document.
   * @returns {Promise<void>}
   */
  async show() {
    if (!this.state?.xml) return
    try {
      this.#users = await this.getDependency('client').apiClient.listUsers()
    } catch (error) {
      this.getDependency('logger').warn(`Cannot load the users: ${String(error)}`)
      this.#users = []
    }
    await this.#refresh()
    this.#headerFolded = this.#isHeaderFolded()
    await this.#dialogUi.show()
  }

  /**
   * Returns the people of the current document.
   * @returns {DocumentPerson[]}
   */
  getPeople() {
    const xmlDoc = this.#xmlEditor.getXmlTree()
    return xmlDoc ? readPeople(xmlDoc) : []
  }

  //
  // Rendering
  //

  async #refresh() {
    // the DOM tree is synced with a delay
    await this.#xmlEditor.sync()
    this.#people = this.getPeople()
    this.#renderList()
    this.#renderAddSection()
  }

  #renderList() {
    this.#dialogUi.peopleList.replaceChildren(...this.#people.map(person => this.#renderRow(person)))
    this.#dialogUi.emptyNote.style.display = this.#people.length ? 'none' : ''
  }

  /**
   * @param {DocumentPerson} person
   * @returns {HTMLElement}
   */
  #renderRow(person) {
    const row = document.createElement('div')
    row.className = 'document-people-row'
    row.dataset.testid = 'document-people-row'
    if (person.id) row.dataset.id = person.id

    const who = document.createElement('div')
    who.className = 'document-people-who'
    const name = document.createElement('span')
    name.className = 'document-people-name'
    name.textContent = person.name
    who.append(name)
    if (person.id && person.id !== person.name) {
      const id = document.createElement('span')
      id.className = 'document-people-id'
      id.textContent = person.id
      who.append(id)
    }
    const resps = document.createElement('span')
    resps.className = 'document-people-resps'
    for (const resp of person.responsibilities) {
      const tag = document.createElement('sl-tag')
      tag.setAttribute('size', 'small')
      tag.textContent = resp
      resps.append(tag)
    }
    who.append(resps)

    const counts = document.createElement('span')
    counts.className = 'document-people-counts'
    counts.textContent = `${t('document-people:edits', { count: person.edits })} · ${t('document-people:comments', { count: person.comments })}`
    counts.title = t('document-people:counts_tooltip')

    const messageBtn = document.createElement('sl-icon-button')
    messageBtn.setAttribute('name', 'chat-dots')
    messageBtn.dataset.testid = 'document-people-message-btn'
    const recipient = this.#messageRecipient(person)
    messageBtn.setAttribute('label', recipient ? t('document-people:message.send_to', { name: person.name }) : t('document-people:message.not_a_user'))
    messageBtn.title = messageBtn.getAttribute('label') ?? ''
    if (!recipient) messageBtn.setAttribute('disabled', '')
    messageBtn.addEventListener('click', () => this.#toggleMessageField(row, person))

    row.append(who, counts, messageBtn)
    return row
  }

  /**
   * Returns the user name a message to the person goes to, or null if the person is not a user
   * or is the current user.
   * @param {DocumentPerson} person
   * @returns {string|null}
   */
  #messageRecipient(person) {
    if (!person.id || person.id === this.state?.user?.username) return null
    return this.#users.some(u => u.username === person.id) ? person.id : null
  }

  /**
   * Shows or hides the one-line message field under a person.
   * @param {HTMLElement} row
   * @param {DocumentPerson} person
   */
  #toggleMessageField(row, person) {
    const existing = row.querySelector('.document-people-message')
    if (existing) {
      existing.remove()
      return
    }
    const recipient = this.#messageRecipient(person)
    if (!recipient) return
    const field = document.createElement('div')
    field.className = 'document-people-message'
    const input = /** @type {SlInput} */ (document.createElement('sl-input'))
    input.setAttribute('size', 'small')
    input.setAttribute('maxlength', String(MAX_MESSAGE_LENGTH))
    input.setAttribute('placeholder', t('document-people:message.placeholder', { name: person.name }))
    input.dataset.testid = 'document-people-message-input'
    const send = document.createElement('sl-button')
    send.setAttribute('size', 'small')
    send.setAttribute('variant', 'primary')
    send.dataset.testid = 'document-people-message-send'
    const icon = document.createElement('sl-icon')
    icon.setAttribute('slot', 'prefix')
    icon.setAttribute('name', 'send')
    send.append(icon, t('document-people:message.send'))
    const submit = async () => {
      const text = String(input.value ?? '').trim()
      if (!text || !this.state?.xml) return
      try {
        await this.getDependency('client').apiClient.messagesSendDirect({ stable_id: this.state.xml, recipient, text })
      } catch (error) {
        notify(t('document-people:message.failed', { error: String(error) }), 'danger', 'exclamation-octagon')
        return
      }
      field.remove()
      notify(t('document-people:message.sent', { name: person.name }), 'success', 'check-circle')
      testLog('DOCUMENT_PEOPLE_MESSAGE_SENT', { recipient })
    }
    send.addEventListener('click', submit)
    input.addEventListener('keydown', event => {
      if (/** @type {KeyboardEvent} */ (event).key === 'Enter') submit()
    })
    field.append(input, send)
    row.append(field)
    setTimeout(() => input.focus(), 0)
  }

  /**
   * Whether the current user cannot add people to the document: it is read-only for them and takes
   * no contributions (frozen version, connection lost). Reviewers add people to other documents
   * that they can view but not edit through the server.
   * @returns {boolean}
   */
  #cannotAdd() {
    if (!this.state?.editorReadOnly) return false
    return Boolean(this.state.connectionLost) || !standOffContributions(this.state.user ?? null, this.state.xml).reviews
  }

  /**
   * Shows the "Add a person" section to reviewers and admins, enabled while the document can be
   * edited or reviewed.
   */
  #renderAddSection() {
    const { addSection } = this.#dialogUi
    const { userSelect, addNote } = addSection
    const allowed = canAddPeople(this.state?.user ?? null)
    addSection.style.display = allowed ? '' : 'none'
    if (!allowed) return
    const readOnly = this.#cannotAdd()
    const previous = String(userSelect.value || '')
    const users = [...this.#users].sort((a, b) => displayName(a).localeCompare(displayName(b)))
    userSelect.replaceChildren(...users.map(user => {
      const option = document.createElement('sl-option')
      option.setAttribute('value', user.username)
      option.textContent = user.fullname && user.fullname !== user.username ? `${user.fullname} (${user.username})` : user.username
      return option
    }))
    userSelect.value = users.some(u => u.username === previous) ? previous : ''
    userSelect.disabled = readOnly || users.length === 0
    addNote.textContent = readOnly
      ? t('document-people:read_only')
      : t('document-people:add_note')
    this.#updateRoleSelect()
  }

  /**
   * Offers the responsibilities that the selected user's roles allow and the person does not have yet.
   */
  #updateRoleSelect() {
    const { roleSelect, userSelect } = this.#dialogUi.addSection
    const user = this.#selectedUser()
    const person = user ? this.#people.find(p => p.id === user.username) : undefined
    const has = new Set((person?.responsibilities ?? []).map(r => r.toLowerCase()))
    const roles = rolesForUser(user ? { username: user.username, fullname: user.fullname ?? '', roles: user.roles ?? ['user'] } : null)
      .filter(role => !has.has(role.resp.toLowerCase()))
    const previous = String(roleSelect.value || '')
    roleSelect.replaceChildren(...roles.map(role => {
      const option = document.createElement('sl-option')
      option.setAttribute('value', role.id)
      option.textContent = roleLabel(role)
      return option
    }))
    roleSelect.value = roles.some(r => r.id === previous) ? previous : (roles[0]?.id ?? '')
    roleSelect.disabled = userSelect.disabled || roles.length === 0
    this.#updateAddButton()
  }

  #updateAddButton() {
    const { addBtn, roleSelect } = this.#dialogUi.addSection
    addBtn.disabled = roleSelect.disabled || !roleSelect.value || !this.#selectedUser()
  }

  /** @returns {User|undefined} */
  #selectedUser() {
    const username = String(/** @type {SlSelect} */ (this.#dialogUi.addSection.userSelect).value || '')
    return username ? this.#users.find(u => u.username === username) : undefined
  }

  /**
   * @returns {boolean|null} Whether the teiHeader is folded, null without a header
   */
  #isHeaderFolded() {
    try {
      if (!this.#xmlEditor.getDomNodeByXpath(HEADER_XPATH)) return null
      return this.#xmlEditor.isFoldedByXpath(HEADER_XPATH)
    } catch {
      return null
    }
  }

  /**
   * Folds or unfolds the teiHeader as it was when the dialog opened.
   */
  #restoreHeaderFold() {
    const wanted = this.#headerFolded
    const current = this.#isHeaderFolded()
    if (wanted === null || current === null || wanted === current) return
    try {
      if (wanted) this.#xmlEditor.foldByXpath(HEADER_XPATH)
      else this.#xmlEditor.unfoldByXpath(HEADER_XPATH)
    } catch (error) {
      this.getDependency('logger').debug(`Cannot restore the header fold: ${String(error)}`)
    }
  }

  /**
   * Adds the selected user with the selected responsibility to the document and saves it.
   */
  async #onAdd() {
    if (this.#cannotAdd() || !canAddPeople(this.state?.user ?? null)) return
    const user = this.#selectedUser()
    const role = PERSON_ROLES.find(r => r.id === String(this.#dialogUi.addSection.roleSelect.value || ''))
    if (!user || !role) return
    const allowed = rolesForUser({ username: user.username, fullname: user.fullname ?? '', roles: user.roles ?? ['user'] })
    if (!allowed.includes(role)) {
      notify(t('document-people:role_missing', { name: displayName(user), role: roleLabel(role) }), 'warning', 'exclamation-triangle')
      return
    }
    let added
    if (this.state?.editorReadOnly) {
      added = await this.#addOnServer(user, role)
      if (added === null) return
    } else {
      added = await this.#addInEditor(user, role)
      if (added === null) return
    }
    testLog('DOCUMENT_PEOPLE_ADDED', { username: user.username, role: role.id, added })
    this.#dialogUi.addSection.userSelect.value = ''
    await this.#refresh()
  }

  /**
   * Adds a person to the document in the editor and saves it.
   * @param {{username: string, fullname?: string|null}} user
   * @param {PersonRole} role
   * @returns {Promise<boolean|null>} Whether the person was added, null on an error
   */
  async #addInEditor(user, role) {
    await this.#xmlEditor.sync()
    const xmlDoc = this.#xmlEditor.getXmlTree()
    if (!xmlDoc) return null
    let added
    try {
      added = addPersonRole(xmlDoc, { username: user.username, fullname: user.fullname || undefined }, role)
    } catch (error) {
      notify(t('document-people:add_failed', { error: String(error) }), 'danger', 'exclamation-octagon')
      return null
    }
    if (added) {
      prettyPrintXmlDom(xmlDoc, 'teiHeader')
      // replaces only the changed ranges, so that the folds (e.g. of the teiHeader) stay
      await this.#xmlEditor.updateEditorFromXmlTree()
      this.#restoreHeaderFold()
      await this.#xmlEditor.saveIfDirty()
    }
    return added
  }

  /**
   * Adds a person to a document the user cannot edit: the server writes it into the stored file,
   * whose text then replaces the changed ranges of the editor.
   * @param {{username: string, fullname?: string|null}} user
   * @param {PersonRole} role
   * @returns {Promise<boolean|null>} Whether the person was added, null on an error
   */
  async #addOnServer(user, role) {
    const stableId = this.state?.xml
    if (!stableId) return null
    // the user's own review marks and comments first, so that the editor is clean
    await this.#xmlEditor.saveIfDirty()
    let response
    try {
      response = await this.getDependency('client').apiClient.filesAddPerson(stableId, {
        username: user.username,
        role: /** @type {'annotator'|'reviewer'|'commenter'} */ (role.id)
      })
    } catch (error) {
      notify(t('document-people:add_failed', { error: String(error) }), 'danger', 'exclamation-octagon')
      return null
    }
    if (stableId !== this.state?.xml) return null
    if (!(await this.#xmlEditor.applyRemoteContent(response.xml_string))) {
      // the editor has unsaved changes: add the person there as well; the server ignores it on save
      const xmlDoc = this.#xmlEditor.getXmlTree()
      if (xmlDoc && addPersonRole(xmlDoc, { username: user.username, fullname: user.fullname || undefined }, role)) {
        prettyPrintXmlDom(xmlDoc, 'teiHeader')
        await this.#xmlEditor.updateEditorFromXmlTree()
      }
    }
    this.#restoreHeaderFold()
    return response.status === 'added'
  }

  /**
   * Takes over a person that a reviewer added to the open document through the server (from a
   * document they cannot edit, SSE event `documentPersonAdded`), so that saving the document keeps
   * the person. Read-only documents take over the saved text instead (XML editor plugin).
   * @param {{stable_id: string, username: string, fullname: string, role: string}} data
   * @returns {Promise<void>}
   */
  async #onPersonAdded(data) {
    if (data.stable_id !== this.state?.xml || this.state?.editorReadOnly) return
    const role = PERSON_ROLES.find(r => r.id === data.role)
    if (!role) return
    await this.#xmlEditor.sync()
    const xmlDoc = this.#xmlEditor.getXmlTree()
    if (!xmlDoc || !addPersonRole(xmlDoc, { username: data.username, fullname: data.fullname || undefined }, role)) return
    const folded = this.#isHeaderFolded()
    prettyPrintXmlDom(xmlDoc, 'teiHeader')
    await this.#xmlEditor.updateEditorFromXmlTree()
    if (folded) this.#xmlEditor.foldByXpath(HEADER_XPATH)
    await this.#xmlEditor.saveIfDirty()
    if (this.#dialogUi.open) await this.#refresh()
    testLog('DOCUMENT_PERSON_MERGED', { username: data.username, role: role.id })
  }
}

/** XPath of the TEI header, whose fold state the dialog keeps */
const HEADER_XPATH = '//tei:teiHeader'

/**
 * Returns the translated name of a responsibility, for the interface (the document gets `role.resp`)
 * @param {PersonRole} role
 * @returns {string}
 */
function roleLabel(role) {
  switch (role.id) {
    case 'annotator': return t('document-people:role.annotator')
    case 'reviewer': return t('document-people:role.reviewer')
    case 'commenter': return t('document-people:role.commenter')
    default: return role.resp
  }
}

/**
 * @param {User} user
 * @returns {string}
 */
function displayName(user) {
  return user.fullname || user.username
}

export default DocumentPeoplePlugin
