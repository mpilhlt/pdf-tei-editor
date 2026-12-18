/**
 * TEI Header Editor Plugin
 *
 * Adds a toolbar button to the XML editor that opens a dialog for editing the metadata fields
 * registered for the document's variant: the core base set (Dublin Core + PRISM fields mapped to
 * the TEI header) and the fields of plugins. The server reads the values from the header and writes
 * the changed ones (`apiClient.metadataRead()` / `metadataApply()`); the dialog puts the returned
 * header into the editor as one change. Only changed fields are written; a field whose element
 * holds markup the field cannot write is read-only with "Show source". Values that differ in the
 * PDF's XMP are shown with "Use PDF value". In read-only documents the dialog opens for reading:
 * the fields are read-only, Save is hidden and "Show source" still works. Hidden for pure annotators (acl-utils.js's
 * userIsAnnotatorOnly()), matching the teiHeader-visibility safeguard in tei-tools.js.
 *
 * See docs/code-assistant/document-metadata.md.
 */

/**
 * @import { ApplicationState } from '../../state.js'
 * @import { PluginContext } from '../../modules/plugin-context.js'
 * @import { StatusButton } from '../../modules/panels/widgets/status-button.js'
 * @import { SlDialog } from '../../ui.js'
 * @import { teiHeaderEditorDialogPart } from './tei-header-editor-dialog.types.js'
 * @import { MetadataFieldInfo, MetadataFieldState, MetadataFieldValue } from '../../modules/api-client-v1.js'
 */

import { Plugin } from '../../modules/plugin-base.js'
import { registerTemplate, createSingleFromTemplate } from '../../modules/ui-system.js'
import { PanelUtils } from '../../modules/panels/index.js'
import { insertByOrder } from '../../modules/contributions.js'
import { userIsAnnotatorOnly } from '../../modules/acl-utils.js'
import { prettyPrintXmlDom } from '../../modules/xml-utils.js'
import { notify } from '../../modules/sl-utils.js'
import ui from '../../ui.js'
import { changedValues, normalizeValue, replaceHeaderContent, resolveSourcePath } from './tei-header-form.js'
import { t } from '../../modules/i18n.js'
import { localizeMetadataField } from '../../modules/registered-texts.js'

await registerTemplate('tei-header-editor-dialog', new URL('./tei-header-editor-dialog.html', import.meta.url))

/**
 * A rendered field: how to read its current value from the form.
 * @typedef {Object} RenderedField
 * @property {MetadataFieldState} state
 * @property {() => MetadataFieldValue|null} getValue
 * @property {(value: MetadataFieldValue|null) => void} setValue
 */

class TeiHeaderEditorPlugin extends Plugin {
  /** @param {PluginContext} context */
  constructor(context) {
    super(context, { name: 'tei-header-editor', deps: ['xmleditor', 'client', 'logger'] })
  }

  get #xmlEditorApi() { return this.getDependency('xmleditor') }

  /** @type {StatusButton} */
  #headerEditorBtn

  /** @type {SlDialog & teiHeaderEditorDialogPart} */
  #dialogUi

  /** @type {Array<RenderedField>} */
  #fields = []

  /** @type {Object<string, MetadataFieldValue|null>} */
  #openedValues = {}

  /** Whether the dialog was opened for a read-only document */
  #documentReadOnly = false

  /** @param {ApplicationState} state */
  async install(state) {
    await super.install(state)
    this.getDependency('logger').debug('Installing plugin "tei-header-editor"')

    this.#headerEditorBtn = PanelUtils.createButton({
      icon: 'card-heading',
      tooltip: t('tei-header-editor:edit'),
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
    this.#headerEditorBtn.disabled = !hasDocument
    const tooltip = this.state.editorReadOnly ? t('tei-header-editor:view') : t('tei-header-editor:edit')
    if (this.#headerEditorBtn.tooltip !== tooltip) this.#headerEditorBtn.tooltip = tooltip
    this.#headerEditorBtn.style.display = isAnnotatorOnly ? 'none' : ''
  }

  /** @returns {Element|null} */
  #getHeader() {
    const xmlTree = this.#xmlEditorApi.getXmlTree()
    return xmlTree?.getElementsByTagNameNS('*', 'teiHeader')[0] ?? null
  }

  async #onOpen() {
    const header = this.#getHeader()
    if (!header) return
    let response
    try {
      response = await this.getDependency('client').apiClient.metadataRead({
        header: new XMLSerializer().serializeToString(header),
        pdf_id: this.state.pdf
      })
    } catch (error) {
      notify(t('tei-header-editor:read_failed', { error: String(error) }), 'danger', 'exclamation-octagon')
      return
    }
    this.#openedValues = Object.fromEntries(response.fields.map((f) => [f.field.id, normalizeValue(f.value)]))
    const readOnly = this.state.editorReadOnly
    this.#documentReadOnly = readOnly
    this.#renderFields(response.fields.map(state => ({ ...state, field: localizeMetadataField(state.field) })), header, readOnly)
    this.#dialogUi.label = readOnly ? t('tei-header-editor:dialog_read_only') : t('tei-header-editor:edit')
    this.#dialogUi.saveBtn.disabled = readOnly
    this.#dialogUi.saveBtn.style.display = readOnly ? 'none' : ''
    this.#dialogUi.cancelBtn.textContent = readOnly ? t('common:close') : t('common:cancel')
    await this.#dialogUi.show()
  }

  /**
   * Renders the fields grouped by section, ordered by section (first appearance) and `order`.
   * @param {Array<MetadataFieldState>} states
   * @param {Element} header
   * @param {boolean} readOnly - Every field is rendered non-editable, without add/remove controls,
   *   mirroring the XML editor's read-only state
   */
  #renderFields(states, header, readOnly) {
    const container = this.#dialogUi.sectionsContainer
    container.innerHTML = ''
    this.#fields = []
    /** @type {Map<string, Array<MetadataFieldState>>} */
    const sections = new Map()
    for (const state of states) {
      // derived fields follow from others: their values are written through those
      if (state.field.derived) continue
      const key = state.field.section || t('tei-header-editor:section_other')
      if (!sections.has(key)) sections.set(key, [])
      sections.get(key)?.push(state)
    }
    for (const [section, sectionStates] of sections) {
      const heading = document.createElement('h3')
      heading.textContent = section
      heading.style.cssText = 'font: var(--sl-font-weight-semibold) var(--sl-font-size-medium) var(--sl-font-sans); margin: 0.75rem 0 0.5rem;'
      container.appendChild(heading)
      for (const state of [...sectionStates].sort((a, b) => a.field.order - b.field.order)) {
        const sources = state.sources.map((path) => resolveSourcePath(header, path))
        container.appendChild(this.#renderField(state, sources, readOnly || state.structured || state.field.read_only))
      }
    }
  }

  /**
   * @param {MetadataFieldState} state
   * @param {Array<Element|null>} sources - The elements the value was read from
   * @param {boolean} readOnly
   * @returns {HTMLElement}
   */
  #renderField(state, sources, readOnly) {
    const { field } = state
    const wrapper = document.createElement('div')
    wrapper.dataset.field = field.id
    wrapper.style.marginBottom = '0.75rem'

    const label = document.createElement('div')
    label.textContent = field.label + (field.required ? ' *' : '')
    label.title = [field.tei, field.xmp].filter(Boolean).join(' · ')
    label.style.cssText = 'font: var(--sl-font-weight-semibold) var(--sl-font-size-small) var(--sl-font-sans); margin-bottom: 0.25rem;'
    wrapper.appendChild(label)

    const rows = document.createElement('div')
    wrapper.appendChild(rows)
    const help = state.structured
      ? [field.help, t('tei-header-editor:structured_hint')].filter(Boolean).join(' ')
      : field.help

    const isNames = field.kind === 'names'
    const isList = isNames || field.repeatable
    /** @type {Array<any>} */
    const entries = state.structured
      ? [state.display]
      : isList ? [...(/** @type {Array<any>} */ (state.value ?? []))] : [state.value ?? '']
    if (entries.length === 0) entries.push(isNames ? {} : '')

    const addRow = (/** @type {any} */ entry, /** @type {number} */ index) => {
      rows.appendChild(this.#renderRow(field, entry, readOnly, isList && !readOnly, index >= 0 ? sources[index] ?? null : null, isNames && !state.structured))
    }
    entries.forEach(addRow)

    if (help) {
      const helpText = document.createElement('div')
      helpText.textContent = help
      helpText.style.cssText = 'font-size: var(--sl-font-size-x-small); color: var(--sl-color-neutral-600); margin-bottom: 0.25rem;'
      wrapper.appendChild(helpText)
    }

    if (isList && !readOnly) {
      const addBtn = document.createElement('sl-button')
      addBtn.textContent = t('tei-header-editor:add')
      addBtn.size = 'small'
      addBtn.addEventListener('click', () => addRow(isNames ? {} : '', -1))
      wrapper.appendChild(addBtn)
    }

    /** @type {RenderedField} */
    const rendered = {
      state,
      getValue: () => {
        const rowEls = [...rows.children].map((row) => /** @type {HTMLElement} */ (row))
        if (isNames) {
          return normalizeValue(rowEls.map((row) => ({
            family: /** @type {any} */ (row.querySelector('[data-part="family"]'))?.value ?? '',
            given: /** @type {any} */ (row.querySelector('[data-part="given"]'))?.value ?? ''
          })))
        }
        const values = rowEls.map((row) => /** @type {any} */ (row.querySelector('[data-part="value"]'))?.value ?? '')
        return normalizeValue(isList ? values : values[0] ?? '')
      },
      setValue: (value) => {
        rows.innerHTML = ''
        const list = isList ? [...(/** @type {Array<any>} */ (value ?? []))] : [value ?? '']
        if (list.length === 0) list.push(isNames ? {} : '')
        list.forEach((entry) => addRow(entry, -1))
      }
    }
    this.#fields.push(rendered)

    if (state.pdf_value !== null && state.pdf_value !== undefined && !readOnly) {
      wrapper.appendChild(this.#renderPdfValue(rendered, state.pdf_value))
    }
    return wrapper
  }

  /**
   * One input row (or a family/given pair for names) with remove and "Show source" buttons.
   * @param {MetadataFieldInfo} field
   * @param {any} entry
   * @param {boolean} readOnly
   * @param {boolean} removable
   * @param {Element|null} source
   * @param {boolean} isName
   * @returns {HTMLElement}
   */
  #renderRow(field, entry, readOnly, removable, source, isName) {
    const { id: fieldId, kind } = field
    const row = document.createElement('div')
    row.style.cssText = 'display: flex; gap: 0.5rem; margin-bottom: 0.25rem; align-items: flex-start;'

    /**
     * @param {string} part
     * @param {string} value
     * @param {string} [placeholder]
     */
    const makeInput = (part, value, placeholder) => {
      const tag = kind === 'textarea' ? 'sl-textarea' : 'sl-input'
      const input = /** @type {any} */ (document.createElement(tag))
      input.dataset.field = fieldId
      input.dataset.part = part
      input.size = 'small'
      input.value = value ?? ''
      // In a read-only document the values stay legible and selectable; in an editable one a
      // field that cannot be written here is dimmed
      if (this.#documentReadOnly) input.readonly = true
      else input.disabled = readOnly
      input.style.flex = '1'
      if (placeholder) input.placeholder = placeholder
      return input
    }

    if (isName) {
      row.appendChild(makeInput('family', entry?.family ?? '', t('tei-header-editor:family_name')))
      row.appendChild(makeInput('given', entry?.given ?? '', t('tei-header-editor:given_name')))
    } else if (kind === 'choice') {
      const select = /** @type {any} */ (document.createElement('sl-select'))
      select.dataset.field = fieldId
      select.dataset.part = 'value'
      select.size = 'small'
      select.disabled = readOnly
      select.clearable = true
      select.style.flex = '1'
      for (const choice of field.choices) {
        const option = /** @type {any} */ (document.createElement('sl-option'))
        option.value = choice
        option.textContent = field.valueLabels?.[choice] ?? choice
        select.appendChild(option)
      }
      select.value = entry ?? ''
      row.appendChild(select)
    } else {
      row.appendChild(makeInput('value', typeof entry === 'string' ? entry : '', kind === 'date' ? 'YYYY-MM-DD' : undefined))
    }

    if (removable) {
      const removeBtn = document.createElement('sl-button')
      removeBtn.textContent = '✕'
      removeBtn.size = 'small'
      removeBtn.addEventListener('click', () => row.remove())
      row.appendChild(removeBtn)
    }

    const sourceBtn = /** @type {any} */ (document.createElement('sl-icon-button'))
    sourceBtn.setAttribute('name', 'arrow-right')
    sourceBtn.setAttribute('label', t('tei-header-editor:show_source'))
    sourceBtn.title = t('tei-header-editor:show_source')
    sourceBtn.dataset.action = 'show-source'
    // Rows added in the dialog (and fields absent from the document) have no source node yet
    sourceBtn.disabled = !source
    sourceBtn.style.fontSize = 'var(--sl-font-size-large)'
    if (source) sourceBtn.addEventListener('click', () => this.#showSource(source))
    row.appendChild(sourceBtn)
    return row
  }

  /**
   * The value in the PDF's XMP with a button that copies it into the field.
   * @param {RenderedField} rendered
   * @param {MetadataFieldValue} pdfValue
   * @returns {HTMLElement}
   */
  #renderPdfValue(rendered, pdfValue) {
    const line = document.createElement('div')
    line.dataset.action = 'pdf-value'
    line.style.cssText = 'display: flex; gap: 0.5rem; align-items: center; font-size: var(--sl-font-size-x-small); color: var(--sl-color-neutral-600); margin-top: 0.25rem;'
    const text = document.createElement('span')
    const shown = Array.isArray(pdfValue)
      ? pdfValue.map((v) => typeof v === 'string' ? v : [v.family, v.given].filter(Boolean).join(', ')).join('; ')
      : pdfValue
    text.textContent = t('tei-header-editor:pdf_value', { value: shown })
    const useBtn = document.createElement('sl-button')
    useBtn.textContent = t('tei-header-editor:use_pdf_value')
    useBtn.size = 'small'
    useBtn.addEventListener('click', () => rendered.setValue(pdfValue))
    line.append(text, useBtn)
    return line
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

  async #onSave() {
    if (this.state.editorReadOnly) return // defense in depth; the dialog's inputs and Save button are already disabled in this state
    const header = this.#getHeader()
    if (!header) return
    /** @type {Object<string, MetadataFieldValue|null>} */
    const current = {}
    for (const field of this.#fields) {
      if (!field.state.structured && !field.state.field.read_only) current[field.state.field.id] = field.getValue()
    }
    const values = changedValues(this.#openedValues, current)
    if (Object.keys(values).length === 0) {
      this.#dialogUi.hide()
      return
    }
    try {
      const result = await this.getDependency('client').apiClient.metadataApply({
        header: new XMLSerializer().serializeToString(header),
        values
      })
      if (result.changed.length > 0) {
        replaceHeaderContent(header, result.header)
        prettyPrintXmlDom(/** @type {Document} */ (header.ownerDocument), 'teiHeader')
        await this.#xmlEditorApi.updateEditorFromNode(header)
        await this.#xmlEditorApi.saveIfDirty()
      }
      if (result.skipped.length > 0) {
        notify(t('tei-header-editor:skipped', { fields: result.skipped.join(', ') }), 'warning', 'exclamation-triangle')
      }
      this.#dialogUi.hide()
    } catch (error) {
      notify(t('tei-header-editor:save_failed', { error: String(error) }), 'danger', 'exclamation-octagon')
    }
  }
}

export default TeiHeaderEditorPlugin
