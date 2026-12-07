/**
 * TEI Header Editor Plugin
 *
 * Adds a toolbar button to the XML editor that opens a dialog for editing
 * a fixed, hand-picked list of teiHeader metadata fields (see FIELD_DEFS
 * in tei-header-form.js). Hidden for pure annotators (acl-utils.js's
 * userIsAnnotatorOnly()), matching the existing teiHeader-visibility
 * safeguard in tei-tools.js.
 *
 * See docs/superpowers/specs/2026-10-07-teiheader-editor-plugin-design.md,
 * "Revision 2" section.
 */

/**
 * @import { ApplicationState } from '../../state.js'
 * @import { PluginContext } from '../../modules/plugin-context.js'
 * @import { StatusButton } from '../../modules/panels/widgets/status-button.js'
 * @import { SlDialog } from '../../ui.js'
 * @import { teiHeaderEditorDialogPart } from './tei-header-editor-dialog.types.js'
 * @import { FieldDef, FieldValue } from '../../modules/tei-header-form.js'
 */

import { Plugin } from '../../modules/plugin-base.js'
import { registerTemplate, createSingleFromTemplate } from '../../modules/ui-system.js'
import { PanelUtils } from '../../modules/panels/index.js'
import { insertByOrder } from '../../modules/contributions.js'
import { userIsAnnotatorOnly } from '../../modules/acl-utils.js'
import { prettyPrintXmlDom } from '../../modules/xml-utils.js'
import ui from '../../ui.js'
import { FIELD_DEFS, readFieldValues, applyFieldValues } from '../../modules/tei-header-form.js'

await registerTemplate('tei-header-editor-dialog', new URL('./tei-header-editor-dialog.html', import.meta.url))

class TeiHeaderEditorPlugin extends Plugin {
  /** @param {PluginContext} context */
  constructor(context) {
    super(context, { name: 'tei-header-editor', deps: ['xmleditor', 'logger'] })
  }

  get #xmlEditorApi() { return this.getDependency('xmleditor') }

  /** @type {StatusButton} */
  #headerEditorBtn

  /** @type {SlDialog & teiHeaderEditorDialogPart} */
  #dialogUi

  /** @type {Object<string, Array<FieldValue>>} */
  #openedValues = {}

  /** @param {ApplicationState} state */
  async install(state) {
    await super.install(state)
    this.getDependency('logger').debug('Installing plugin "tei-header-editor"')

    this.#headerEditorBtn = PanelUtils.createButton({
      icon: 'card-heading',
      tooltip: 'Edit header metadata',
      name: 'headerEditorBtn'
    })
    // after the header fold toggle (order 0), before the button of document-people (20)
    insertByOrder(ui.xmlEditor.toolbar.headerGroup, this.#headerEditorBtn, 10)

    this.#dialogUi = this.createUi(createSingleFromTemplate('tei-header-editor-dialog', document.body))
  }

  async start() {
    this.getDependency('logger').debug('Starting plugin "tei-header-editor"')
    this.#headerEditorBtn.addEventListener('widget-click', () => this.#onOpen())
    this.#dialogUi.cancelBtn.addEventListener('click', () => this.#dialogUi.hide())
    this.#dialogUi.saveBtn.addEventListener('click', () => this.#onSave())
  }

  async onStateUpdate(_changedKeys) {
    const hasDocument = !!this.state.xml
    const isAnnotatorOnly = userIsAnnotatorOnly(this.state.user)
    this.#headerEditorBtn.disabled = !hasDocument || this.state.editorReadOnly
    this.#headerEditorBtn.style.display = isAnnotatorOnly ? 'none' : ''
  }

  async #onOpen() {
    const xmlTree = this.#xmlEditorApi.getXmlTree()
    if (!xmlTree) return
    const fileDesc = xmlTree.getElementsByTagName('fileDesc')[0] ?? null
    this.#openedValues = readFieldValues(fileDesc)
    const readOnly = this.state.editorReadOnly
    this.#renderFields(this.#openedValues, readOnly)
    this.#dialogUi.saveBtn.disabled = readOnly
    await this.#dialogUi.show()
  }

  /**
   * @param {Object<string, Array<FieldValue>>} values
   * @param {boolean} readOnly - When true, every field is rendered non-editable
   *   and "Add"/"remove" controls are omitted entirely, mirroring the main
   *   XML editor's read-only state (see `onStateUpdate`) so the dialog can
   *   never be used to alter a document the editor itself won't let you edit.
   */
  #renderFields(values, readOnly) {
    const container = this.#dialogUi.sectionsContainer
    container.innerHTML = ''
    for (const def of FIELD_DEFS) {
      container.appendChild(this.#renderField(def, values[def.key] ?? [], readOnly))
    }
  }

  /**
   * @param {FieldDef} def
   * @param {Array<FieldValue>} entries
   * @param {boolean} readOnly
   * @returns {HTMLElement}
   */
  #renderField(def, entries, readOnly) {
    const wrapper = document.createElement('div')
    wrapper.dataset.field = def.key
    wrapper.style.marginBottom = '0.75rem'

    const label = document.createElement('div')
    label.textContent = def.label
    label.style.font = 'var(--sl-font-weight-semibold) var(--sl-font-size-small) var(--sl-font-sans)'
    label.style.marginBottom = '0.25rem'
    wrapper.appendChild(label)

    const rowsContainer = document.createElement('div')
    const rows = entries.length > 0 ? entries : [{ text: '' }]
    for (const entry of rows) rowsContainer.appendChild(this.#renderFieldRow(def, entry, readOnly))
    wrapper.appendChild(rowsContainer)
    if (def.repeatable && !readOnly) {
      const addBtn = document.createElement('sl-button')
      addBtn.textContent = `Add ${def.label}`
      addBtn.size = 'small'
      addBtn.addEventListener('click', () => rowsContainer.appendChild(this.#renderFieldRow(def, { text: '' }, readOnly)))
      wrapper.appendChild(addBtn)
    }
    return wrapper
  }

  /**
   * @param {FieldDef} def
   * @param {FieldValue} entry
   * @param {boolean} readOnly
   * @returns {HTMLElement}
   */
  #renderFieldRow(def, entry, readOnly) {
    const row = document.createElement('div')
    row.style.display = 'flex'
    row.style.gap = '0.5rem'
    row.style.marginBottom = '0.25rem'
    row.style.alignItems = 'flex-start'

    const isProse = def.key === 'bibl'
    const input = document.createElement(isProse ? 'sl-textarea' : 'sl-input')
    input.dataset.field = def.key
    input.size = 'small'
    input.value = entry.text
    input.style.flex = '1'
    if (entry.readonly) {
      input.disabled = true
      input.dataset.readonly = 'true'
      input.sourceElement = entry.element
      input.setAttribute('help-text', `${def.description} Contains structured markup - edit the XML directly to change this.`)
    } else {
      input.disabled = readOnly
      input.setAttribute('help-text', def.description)
    }
    row.appendChild(input)

    if (def.repeatable && !readOnly) {
      const removeBtn = document.createElement('sl-button')
      removeBtn.textContent = '✕'
      removeBtn.size = 'small'
      removeBtn.addEventListener('click', () => row.remove())
      row.appendChild(removeBtn)
    }

    const sourceBtn = document.createElement('sl-icon-button')
    // Must be an icon already compiled into app/dist/assets/icons (see scripts/build/compile-sl-icons.py,
    // which does not detect sl-icon-button names set from JS); "arrow-right" is used in info-drawer.html
    sourceBtn.setAttribute('name', 'arrow-right')
    sourceBtn.setAttribute('label', 'Show source')
    sourceBtn.title = 'Show source'
    sourceBtn.dataset.action = 'show-source'
    // Rows added in the dialog (and fields absent from the document) have no source node yet
    sourceBtn.disabled = !entry.element
    sourceBtn.style.fontSize = 'var(--sl-font-size-large)'
    const sourceElement = entry.element
    if (sourceElement) sourceBtn.addEventListener('click', () => this.#showSource(sourceElement))
    row.appendChild(sourceBtn)
    return row
  }

  /**
   * Closes the dialog without saving, unfolds the teiHeader in the XML editor
   * and selects the element a field's value was read from.
   * @param {Element} element
   */
  async #showSource(element) {
    await this.#dialogUi.hide()
    const xmlEditor = this.#xmlEditorApi
    try {
      // tei-tools.js syncs its header fold toggle from the resulting unfold effect
      xmlEditor.unfoldByXpath('//tei:teiHeader')
      xmlEditor.selectDomNode(element)
      xmlEditor.getView().focus()
    } catch (error) {
      this.getDependency('logger').warn(`Cannot show source of header field: ${String(error)}`)
    }
  }

  /**
   * @returns {Object<string, Array<FieldValue>>}
   */
  #collectValuesFromForm() {
    const container = this.#dialogUi.sectionsContainer
    /** @type {Object<string, Array<FieldValue>>} */
    const values = {}
    for (const def of FIELD_DEFS) {
      const wrapper = [...container.children].find((el) => el.dataset.field === def.key)
      const inputs = [...wrapper.querySelectorAll('sl-input, sl-textarea')]
      values[def.key] = inputs.map((input) => {
        if (input.dataset.readonly === 'true') return { text: input.value ?? '', readonly: true, element: input.sourceElement }
        return { text: input.value ?? '' }
      })
    }
    return values
  }

  async #onSave() {
    if (this.state.editorReadOnly) return // defense in depth; the dialog's inputs and Save button are already disabled in this state
    const xmlTree = this.#xmlEditorApi.getXmlTree()
    if (!xmlTree) return
    const fileDesc = xmlTree.getElementsByTagName('fileDesc')[0]
    if (!fileDesc) return // fileDesc itself is always expected to exist already; not created by this dialog
    const currentValues = this.#collectValuesFromForm()
    applyFieldValues(fileDesc, this.#openedValues, currentValues, fileDesc.namespaceURI)
    prettyPrintXmlDom(xmlTree, 'teiHeader')
    // teiHeader, not fileDesc: fields such as the language live outside fileDesc
    await this.#xmlEditorApi.updateEditorFromNode(fileDesc.parentElement ?? fileDesc)
    await this.#xmlEditorApi.saveIfDirty()
    this.#dialogUi.hide()
  }
}

export default TeiHeaderEditorPlugin

export const plugin = TeiHeaderEditorPlugin
