/**
 * "Document from images": the dialog of upload methods that build a PDF from photographs or scans
 * and describe it with the metadata fields of a variant. Plugins name the variant and, optionally,
 * the extractor that creates the TEI document from the new PDF; everything else is generic:
 * collection, document ID, photographs with page labels (`<pte-photographs>`), the metadata form
 * of the variant (`<pte-metadata-form>`), drafts, warnings of the fields' checks, the
 * `files.from-images` job and the extraction dialog for the new PDF.
 *
 * Layout: a sidebar lists the parts of the form (photographs, the sections of the form, "Check &
 * create") with their status and scrolls to them; "Check and create" shows the pages of the PDF,
 * a summary with the warnings of the checks and the collection, then creates the document.
 *
 * Backend plugins declare such an upload method with an endpoint of category `upload` that has
 * `image_upload` settings (see docs/code-assistant/pdf-from-images.md); frontend plugins call
 * {@link ImageUploadPlugin#open} from an upload method of their own.
 */

/**
 * @import { PluginContext } from '../../modules/plugin-context.js'
 * @import { ApplicationState } from '../../state.js'
 * @import { SlDialog } from '../../ui.js'
 * @import { MetadataFieldInfo, MetadataWarning, MetadataFieldValue } from '../../modules/api-client-v1.js'
 * @import { imageUploadDialogPart } from './image-upload-dialog.types.js'
 * @import { TextTranslator } from './component-texts.js'
 */

/**
 * Settings of an upload method that builds a document from images
 * @typedef {object} ImageUploadConfig
 * @property {string} id - Id of the upload method; drafts are kept per id
 * @property {string} variant - Variant whose metadata fields describe the document
 * @property {string} [title] - Title of the dialog
 * @property {string} [description] - Introduction shown at the top of the dialog
 * @property {string} [extractor] - Extractor that creates the TEI document from the new PDF; its
 *   extraction dialog opens when the PDF is created. Without one, the PDF is opened.
 * @property {Record<string, string>} [extractorOptions] - Further options of the extraction, e.g. `version_label`
 * @property {boolean} [ocr] - Offer text recognition in the extraction dialog (default false: the
 *   images have no text layer, and extractors for photographs usually read them with a vision model)
 * @property {string} [labelScheme] - Page label scheme of the photographs: `recto-verso` (default), `numbers` or `none`
 * @property {string} [docIdField] - Id of the metadata field that holds the document ID; without
 *   one, the dialog asks for the document ID itself
 */

/**
 * A saved description: the format of "Save draft" and of the `description.json` files of
 * `bin/upload-images.py`
 * @typedef {object} ImageUploadDraft
 * @property {string} [variant]
 * @property {string} [doc_id]
 * @property {string} [collection]
 * @property {Record<string, MetadataFieldValue>} [fields] - Values by metadata field id
 * @property {Array<{file: string, label?: string, rotation?: number}>} [pages]
 */

/**
 * The parts of `<pte-photographs>` this plugin uses
 * @typedef {HTMLElement & {
 *   pages: Array<{file: File, name: string, label: string, rotation: number, preview: string|null}>,
 *   setLabel: (index: number, label: string) => void,
 *   clear: () => void,
 *   appendTo: (form: FormData) => void,
 *   translate: TextTranslator
 * }} PhotographsElement
 */

/**
 * The parts of `<pte-metadata-form>` this plugin uses
 * @typedef {HTMLElement & {
 *   fields: MetadataFieldInfo[],
 *   values: Record<string, MetadataFieldValue>,
 *   validate: () => string[],
 *   sections: Array<{id: string, title: string, hidden: boolean, required: number, missing: string[]}>,
 *   showSection: (id: string) => void,
 *   translate: TextTranslator
 * }} MetadataFormElement
 */

import { Plugin } from '../../modules/plugin-base.js'
import { notify } from '../../modules/sl-utils.js'
import { registerTemplate, createSingleFromTemplate } from '../../ui.js'
import { testLog } from '../../modules/test-log.js'
import { baseName, configFromEndpoint, sharedValues } from './image-upload-config.js'
import { t } from '../../modules/i18n.js'
import { componentTranslator } from './component-texts.js'
import { localizeMetadataField, metadataWarningText } from '../../modules/registered-texts.js'
import { formatNumber } from '../../modules/locale-format.js'

await registerTemplate('image-upload-dialog', new URL('./image-upload-dialog.html', import.meta.url))

/** The standalone components, served from `app/public/components/` */
const COMPONENT_URLS = ['/components/pte-photographs.js', '/components/pte-metadata-form.js']

const DRAFT_PREFIX = 'draft.'

class ImageUploadPlugin extends Plugin {
  /** @param {PluginContext} context */
  constructor(context) {
    super(context, {
      name: 'image-upload',
      deps: ['logger', 'client', 'dialog'],
      lazyDeps: ['jobs', 'services', 'file-selection', 'extraction']
    })
  }

  get #client() { return this.getDependency('client') }

  /** @type {SlDialog & imageUploadDialogPart} */
  #ui = null

  /** @type {ImageUploadConfig|null} */
  #config = null

  /** @type {PhotographsElement|null} */
  #photographs = null

  /** @type {MetadataFormElement|null} */
  #form = null

  /** @type {Array<{text: string, blocking: boolean}>} Warnings of the fields' checks, from the last check step */
  #fieldWarnings = []

  /** @type {string} The part of the form shown: "photographs", the id of a form section or "check" */
  #activeStep = 'photographs'

  /** @type {Promise<void>|null} */
  #componentsLoaded = null

  /** @param {ApplicationState} state */
  async install(state) {
    await super.install(state)
    this.#ui = this.createUi(createSingleFromTemplate('image-upload-dialog', document.body))
    const ui = this.#ui
    ui.cancel.addEventListener('click', () => ui.hide())
    ui.next.addEventListener('click', () => this.#showCheck())
    ui.back.addEventListener('click', () => this.#showEdit('photographs'))
    ui.create.addEventListener('click', () => this.#create())
    ui.main.addEventListener('scroll', () => this.#followScroll(), { passive: true })
    ui.saveDraft.addEventListener('click', () => this.#saveDraftFile())
    ui.loadDraft.addEventListener('click', () => ui.draftFile.click())
    ui.draftFile.addEventListener('change', () => this.#loadDraftFile())
    ui.newFromThis.addEventListener('click', () => this.#newFromThis())
    const check = ui.main.checkView
    check.collection.addEventListener('sl-change', () => { this.#saveLocalDraft(); this.#updateCheck() })
    check.docId.addEventListener('sl-input', () => { this.#saveLocalDraft(); this.#updateCheck() })
  }

  /** Load the standalone components once */
  #loadComponents() {
    // a URL in a variable: the bundler leaves the import to the browser
    this.#componentsLoaded ??= Promise.all(COMPONENT_URLS.map(url => import(/* @vite-ignore */ new URL(url, window.location.origin).href))).then(() => {})
    return this.#componentsLoaded
  }

  /**
   * Open the dialog of an upload method
   * @param {ImageUploadConfig} config
   * @returns {Promise<void>}
   */
  async open(config) {
    if (!config?.id || !config.variant) throw new Error('An image upload needs an id and a variant')
    await this.#loadComponents()
    const ui = this.#ui
    const fields = (await this.#client.apiClient.metadataFields({ variant: config.variant })).map(localizeMetadataField)
    this.#config = config
    const edit = ui.main.editView
    const check = ui.main.checkView
    ui.label = config.title || t('image-upload:title')
    edit.intro.textContent = config.description || ''
    edit.intro.hidden = !config.description
    check.docId.hidden = Boolean(config.docIdField)
    ui.create.textContent = config.extractor ? t('image-upload:create_extract') : t('image-upload:create_pdf')
    check.createInfo.createInfoText.textContent = config.extractor
      ? t('image-upload:create_info_extract')
      : t('image-upload:create_info')

    const photographs = /** @type {PhotographsElement} */ (document.createElement('pte-photographs'))
    photographs.translate = componentTranslator('photographs')
    photographs.setAttribute('label-scheme', config.labelScheme || 'recto-verso')
    photographs.addEventListener('change', () => this.#updateProgress())
    photographs.addEventListener('error', (/** @type {Event} */ event) => this.#status(/** @type {CustomEvent} */ (event).detail.message))
    edit.photographsSlot.replaceChildren(photographs)
    this.#photographs = photographs

    const form = /** @type {MetadataFormElement} */ (document.createElement('pte-metadata-form'))
    form.translate = componentTranslator('metadata_form')
    form.fields = fields
    form.addEventListener('change', () => { this.#saveLocalDraft(); this.#updateProgress() })
    edit.formSlot.replaceChildren(form)
    this.#form = form

    check.collection.replaceChildren(...(this.state.collections || []).map(collection =>
      Object.assign(document.createElement('sl-option'), { value: collection.id, textContent: collection.name })))
    check.collection.value = this.state.collection || this.state.collections?.[0]?.id || ''
    check.docId.value = ''
    this.#fieldWarnings = []
    this.#status('')

    const saved = this.#readLocalDraft()
    if (saved) {
      this.#applyDraft(saved)
      this.#status(t('image-upload:restored'))
    }
    this.#showEdit('photographs')
    await ui.show()
    testLog('IMAGE_UPLOAD_OPENED', { id: config.id, variant: config.variant, fields: fields.length })
  }

  /**
   * Open the dialog of an upload method of a backend plugin: an endpoint of category `upload`
   * with `image_upload` settings
   * @param {string} id - Id of the upload method
   * @param {string} label - Label of the endpoint, the default title
   * @param {Record<string, any>} settings - The endpoint's `image_upload`
   * @returns {Promise<void>}
   */
  openForEndpoint(id, label, settings) {
    return this.open(configFromEndpoint(id, label, settings))
  }

  /** The document ID: of the configured field, else of the dialog's input */
  #docId() {
    const field = this.#config?.docIdField
    const value = field ? this.#form?.values[field] : this.#ui.main.checkView.docId.value
    return typeof value === 'string' ? value.trim() : ''
  }

  /** @returns {ImageUploadDraft} */
  #draft() {
    return {
      variant: this.#config?.variant,
      doc_id: this.#docId() || undefined,
      collection: String(this.#ui.main.checkView.collection.value || ''),
      fields: this.#form?.values ?? {},
      pages: (this.#photographs?.pages ?? []).map(page => ({ file: baseName(page.name), label: page.label, rotation: page.rotation }))
    }
  }

  /** @param {ImageUploadDraft} draft */
  #applyDraft(draft) {
    if (!draft || typeof draft !== 'object') throw new Error('Not a draft')
    if (draft.collection) this.#ui.main.checkView.collection.value = draft.collection
    if (draft.doc_id && !this.#config?.docIdField) this.#ui.main.checkView.docId.value = draft.doc_id
    if (this.#form) this.#form.values = draft.fields ?? {}
    const photographs = this.#photographs
    if (photographs && Array.isArray(draft.pages) && photographs.pages.length) {
      const byName = new Map(draft.pages.map(page => [page.file, page]))
      photographs.pages.forEach((page, index) => {
        const saved = byName.get(baseName(page.name))
        if (saved?.label) photographs.setLabel(index, saved.label)
      })
    }
  }

  #draftKey() {
    return `${DRAFT_PREFIX}${this.#config?.id}`
  }

  #saveLocalDraft() {
    if (!this.#config) return
    try {
      const { pages: _pages, ...draft } = this.#draft()
      this.uiStorage.set(this.#draftKey(), draft)
    } catch { /* storage full or disabled: drafts saved as files still work */ }
  }

  /** @returns {ImageUploadDraft|null} */
  #readLocalDraft() {
    return this.uiStorage.get(this.#draftKey(), null)
  }

  #saveDraftFile() {
    const draft = this.#draft()
    const blob = new Blob([JSON.stringify(draft, null, 2)], { type: 'application/json' })
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${draft.doc_id || 'description'}.json` })
    link.click()
    URL.revokeObjectURL(link.href)
    this.#saveLocalDraft()
  }

  async #loadDraftFile() {
    const input = this.#ui.draftFile
    const file = input.files?.[0]
    if (!file) return
    try {
      this.#applyDraft(JSON.parse(await file.text()))
      this.#saveLocalDraft()
      this.#updateProgress()
      this.#status(t('image-upload:loaded', { file: file.name }))
    } catch (error) {
      this.#status(t('image-upload:load_failed', { file: file.name, error: error instanceof Error ? error.message : String(error) }))
    }
    input.value = ''
  }

  #newFromThis() {
    if (!this.#form) return
    this.#form.values = sharedValues(this.#form.fields, this.#form.values)
    if (!this.#config?.docIdField) this.#ui.main.checkView.docId.value = ''
    this.#photographs?.clear()
    this.#fieldWarnings = []
    this.#saveLocalDraft()
    this.#showEdit('photographs')
    this.#status(t('image-upload:new_document'))
  }

  /**
   * Update the sidebar, the photographs summary and the count of missing fields after a change
   */
  #updateProgress() {
    const ui = this.#ui
    const pages = this.#photographs?.pages ?? []
    const bytes = pages.reduce((sum, page) => sum + page.file.size, 0)
    ui.main.editView.photographsSummary.textContent = pages.length
      ? t('image-upload:images', { count: pages.length, size: formatNumber(bytes / (1024 * 1024), { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })
      : ''
    const missing = (this.#form?.sections ?? []).reduce((sum, section) => sum + section.missing.length, 0)
    ui.missing.textContent = missing ? t('image-upload:missing_fields', { count: missing }) : ''
    this.#renderSteps()
  }

  /** The sidebar: photographs, the sections of the form and the check step, with their status */
  #renderSteps() {
    const pages = this.#photographs?.pages.length ?? 0
    /** @type {Array<{id: string, title: string, status: string, state: string, notApplicable?: boolean, separated?: boolean}>} */
    const steps = [{ id: 'photographs', title: t('image-upload:photographs'), status: pages ? `${pages} ✓` : t('image-upload:step.none_yet'), state: pages ? 'done' : 'missing' }]
    for (const section of this.#form?.sections ?? []) {
      if (section.hidden) {
        steps.push({ id: section.id, title: section.title, status: '—', state: '', notApplicable: true })
      } else if (section.missing.length) {
        steps.push({ id: section.id, title: section.title, status: t('image-upload:step.missing', { count: section.missing.length }), state: 'missing' })
      } else {
        steps.push({ id: section.id, title: section.title, status: section.required ? '✓' : t('image-upload:step.optional'), state: section.required ? 'done' : '' })
      }
    }
    steps.push({ id: 'check', title: t('image-upload:step.check'), status: '', state: '', separated: true })
    this.#ui.steps.replaceChildren(...steps.map(step => {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'image-upload-step'
      button.classList.toggle('active', step.id === this.#activeStep)
      button.classList.toggle('not-applicable', Boolean(step.notApplicable))
      button.classList.toggle('separated', Boolean(step.separated))
      button.dataset.step = step.id
      if (step.notApplicable) button.title = t('image-upload:step.not_applicable')
      const title = Object.assign(document.createElement('span'), { className: 'image-upload-step-title', textContent: step.title })
      const status = Object.assign(document.createElement('span'), { className: `image-upload-step-status ${step.state}`, textContent: step.status })
      button.append(title, status)
      button.addEventListener('click', () => step.id === 'check' ? this.#showCheck() : this.#showEdit(step.id))
      return button
    }))
  }

  /** @param {string} step */
  #setActiveStep(step) {
    this.#activeStep = step
    for (const button of this.#ui.steps.children) {
      button.classList.toggle('active', /** @type {HTMLElement} */ (button).dataset.step === step)
    }
  }

  /**
   * Show the form and scroll to a part of it
   * @param {string} step - "photographs" or the id of a form section
   */
  #showEdit(step) {
    const ui = this.#ui
    ui.main.editView.hidden = false
    ui.main.checkView.hidden = true
    ui.next.hidden = false
    ui.back.hidden = ui.create.hidden = true
    ui.newFromThis.hidden = false
    this.#updateProgress()
    this.#setActiveStep(step)
    if (step === 'photographs') ui.main.scrollTo({ top: 0, behavior: 'smooth' })
    else this.#form?.showSection(step)
  }

  /** Mark the part of the form at the top of the scrolled column in the sidebar */
  #followScroll() {
    const ui = this.#ui
    if (ui.main.editView.hidden || !this.#form?.shadowRoot) return
    const top = ui.main.getBoundingClientRect().top + 48
    let current = 'photographs'
    for (const section of this.#form.sections) {
      const element = this.#form.shadowRoot.getElementById(section.id)
      if (!section.hidden && element && element.getBoundingClientRect().top <= top) current = section.id
    }
    if (current !== this.#activeStep) this.#setActiveStep(current)
  }

  /** @param {string} message */
  #status(message) {
    this.#ui.status.textContent = message
  }

  /**
   * The problems that stop the creation: no document ID, collection or images
   * @returns {Array<{text: string, blocking: boolean}>}
   */
  #blockingProblems() {
    /** @type {Array<{text: string, blocking: boolean}>} */
    const problems = []
    if (!this.#docId()) problems.push({ text: t('image-upload:problem.doc_id'), blocking: true })
    if (!this.#ui.main.checkView.collection.value) problems.push({ text: t('image-upload:problem.collection'), blocking: true })
    if (!this.#photographs?.pages.length) problems.push({ text: t('image-upload:problem.photographs'), blocking: true })
    return problems
  }

  /**
   * The check step: the pages of the PDF, a summary with the warnings of the fields' checks, the
   * collection and the button that creates the document
   */
  async #showCheck() {
    const config = this.#config
    const ui = this.#ui
    if (!config || !this.#form || !this.#photographs) return
    const check = ui.main.checkView
    ui.next.loading = true
    try {
      this.#form.validate()
      /** @type {MetadataWarning[]} */
      const warnings = await this.#client.apiClient.metadataCheck({ variant: config.variant, values: this.#form.values })
      const fields = this.#form.fields
      this.#fieldWarnings = warnings.map(warning => ({ text: metadataWarningText(warning, fields), blocking: false }))
    } catch (error) {
      this.#fieldWarnings = [{ text: t('image-upload:problem.check_failed', { error: error instanceof Error ? error.message : String(error) }), blocking: false }]
    } finally {
      ui.next.loading = false
    }
    const pages = this.#photographs.pages
    check.pdfSummary.textContent = this.#docId()
      ? t('image-upload:pages_file', { count: pages.length, file: `${this.#docId()}.pdf` })
      : t('image-upload:pages', { count: pages.length })
    check.pdfPages.replaceChildren(...pages.map((page, index) => {
      const figure = document.createElement('figure')
      figure.className = 'image-upload-pdf-page'
      const frame = document.createElement('div')
      /** @type {HTMLElement} */
      let image
      if (page.preview) {
        image = Object.assign(document.createElement('img'), { src: page.preview, alt: page.name })
      } else {
        image = Object.assign(document.createElement('span'), { className: 'placeholder', textContent: page.name.split('.').pop() || 'image' })
      }
      image.style.transform = `rotate(${page.rotation}deg)`
      frame.append(image)
      const caption = Object.assign(document.createElement('figcaption'), { textContent: page.label ? `${index + 1} · ${page.label}` : String(index + 1) })
      figure.append(frame, caption)
      return figure
    }))
    ui.main.editView.hidden = true
    check.hidden = false
    ui.next.hidden = true
    ui.newFromThis.hidden = true
    ui.back.hidden = ui.create.hidden = false
    ui.missing.textContent = ''
    this.#setActiveStep('check')
    ui.main.scrollTo({ top: 0 })
    this.#updateCheck()
    testLog('IMAGE_UPLOAD_CHECKED', { messages: [...this.#blockingProblems(), ...this.#fieldWarnings].map(m => m.text) })
  }

  /** Update the summary and the state of the Create button of the check step */
  #updateCheck() {
    const ui = this.#ui
    const check = ui.main.checkView
    if (check.hidden || !this.#form || !this.#photographs) return
    const problems = this.#blockingProblems()
    const missing = this.#form.sections.flatMap(section => section.missing)
    const filled = Object.keys(this.#form.values).length
    const shown = this.#form.fields.filter(field => !field.derived).length
    /** @type {Array<[string, string, string]>} */
    const rows = [
      [t('image-upload:row.doc_id'), this.#docId() || t('image-upload:row.missing'), this.#docId() ? '' : 'missing'],
      [t('image-upload:row.pages'), String(this.#photographs.pages.length), this.#photographs.pages.length ? '' : 'missing'],
      [t('image-upload:row.required'), missing.length ? t('image-upload:row.required_missing', { count: missing.length }) : t('image-upload:row.all_filled'), missing.length ? 'missing' : 'done'],
      [t('image-upload:row.filled'), t('image-upload:row.filled_count', { filled, shown }), '']
    ]
    check.summary.replaceChildren(...rows.flatMap(([term, value, state]) => [
      Object.assign(document.createElement('dt'), { textContent: term }),
      Object.assign(document.createElement('dd'), { textContent: value, className: state })
    ]))
    const messages = [...problems, ...this.#fieldWarnings]
    check.warnings.replaceChildren(...messages.map(({ text, blocking }) =>
      Object.assign(document.createElement('li'), { textContent: text, className: blocking ? 'blocking' : '' })))
    ui.create.disabled = problems.length > 0
    this.#status(problems.length ? t('image-upload:fix_problems') : '')
  }

  async #create() {
    const config = this.#config
    const ui = this.#ui
    if (!config || !this.#photographs || !this.#form) return
    if (this.#blockingProblems().length) {
      this.#updateCheck()
      return
    }
    ui.create.loading = true
    try {
      const collection = String(ui.main.checkView.collection.value)
      const data = new FormData()
      this.#photographs.appendTo(data)
      data.set('doc_id', this.#docId())
      data.set('collection', collection)
      data.set('variant', config.variant)
      data.set('metadata', JSON.stringify(this.#form.values))
      this.#status(t('image-upload:uploading'))
      const job = await this.#client.apiClient.filesFromImages(data)
      testLog('IMAGE_UPLOAD_SUBMITTED', { jobId: job.id })
      this.uiStorage.remove(this.#draftKey())
      ui.hide()
      await this.#finish(job.id, collection)
    } catch (error) {
      this.#status('')
      this.getDependency('dialog').error(error instanceof Error ? error.message : String(error))
    } finally {
      ui.create.loading = false
    }
  }

  /**
   * Wait for the job (the jobs plugin shows its progress), then open the extraction dialog for the
   * new PDF, or the PDF itself
   * @param {string} jobId
   * @param {string} collection
   */
  async #finish(jobId, collection) {
    const config = /** @type {ImageUploadConfig} */ (this.#config)
    const result = /** @type {{stable_id: string, doc_id: string, pages: number}} */ (await this.getDependency('jobs').wait(jobId))
    testLog('IMAGE_UPLOAD_FINISHED', { stableId: result.stable_id, docId: result.doc_id, pages: result.pages })
    notify(t('image-upload:created', { doc: result.doc_id, count: result.pages }), 'success', 'check-circle')
    await this.getDependency('file-selection').reload({ refresh: true })
    if (config.extractor) {
      await this.getDependency('extraction').extractFromPDF({
        ...(config.extractorOptions ?? {}),
        filename: result.stable_id,
        collection,
        variant_id: config.variant,
        extractor: config.extractor,
        skipOcr: !config.ocr
      })
    } else {
      await this.getDependency('services').load({ pdf: result.stable_id, xml: null })
    }
  }
}

export default ImageUploadPlugin
