/**
 * "Document from images": the dialog of upload methods that build a PDF from photographs or scans
 * and describe it with the metadata fields of a variant. Plugins name the variant and, optionally,
 * the extractor that creates the TEI document from the new PDF; everything else is generic:
 * collection, document ID, photographs with page labels (`<pte-photographs>`), the metadata form
 * of the variant (`<pte-metadata-form>`), drafts, warnings of the fields' checks, the
 * `files.from-images` job and the extraction dialog for the new PDF.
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
 *   pages: Array<{file: File, name: string, label: string, rotation: number}>,
 *   setLabel: (index: number, label: string) => void,
 *   clear: () => void,
 *   appendTo: (form: FormData) => void
 * }} PhotographsElement
 */

/**
 * The parts of `<pte-metadata-form>` this plugin uses
 * @typedef {HTMLElement & {
 *   fields: MetadataFieldInfo[],
 *   values: Record<string, MetadataFieldValue>,
 *   validate: () => string[]
 * }} MetadataFormElement
 */

import { Plugin } from '../../modules/plugin-base.js'
import { notify } from '../../modules/sl-utils.js'
import { registerTemplate, createSingleFromTemplate } from '../../ui.js'
import { testLog } from '../../modules/test-log.js'
import { baseName, configFromEndpoint, sharedValues } from './image-upload-config.js'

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

  /** Whether the warnings shown were confirmed by a second click on Create */
  #warningsShown = false

  /** @type {Promise<void>|null} */
  #componentsLoaded = null

  /** @param {ApplicationState} state */
  async install(state) {
    await super.install(state)
    this.#ui = this.createUi(createSingleFromTemplate('image-upload-dialog', document.body))
    const ui = this.#ui
    ui.cancel.addEventListener('click', () => ui.hide())
    ui.create.addEventListener('click', () => this.#create())
    ui.saveDraft.addEventListener('click', () => this.#saveDraftFile())
    ui.loadDraft.addEventListener('click', () => ui.draftFile.click())
    ui.draftFile.addEventListener('change', () => this.#loadDraftFile())
    ui.newFromThis.addEventListener('click', () => this.#newFromThis())
    ui.collection.addEventListener('sl-change', () => this.#saveLocalDraft())
    ui.docId.addEventListener('sl-input', () => this.#saveLocalDraft())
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
    const fields = await this.#client.apiClient.metadataFields({ variant: config.variant })
    this.#config = config
    ui.label = config.title || 'Document from images'
    ui.intro.textContent = config.description || ''
    ui.intro.hidden = !config.description
    ui.docId.hidden = Boolean(config.docIdField)
    ui.create.textContent = config.extractor ? 'Create PDF and extract…' : 'Create PDF'

    const photographs = /** @type {PhotographsElement} */ (document.createElement('pte-photographs'))
    photographs.setAttribute('label-scheme', config.labelScheme || 'recto-verso')
    photographs.addEventListener('change', (/** @type {Event} */ event) => this.#status(`${/** @type {CustomEvent} */ (event).detail.count} image(s)`))
    photographs.addEventListener('error', (/** @type {Event} */ event) => this.#status(/** @type {CustomEvent} */ (event).detail.message))
    ui.photographsSlot.replaceChildren(photographs)
    this.#photographs = photographs

    const form = /** @type {MetadataFormElement} */ (document.createElement('pte-metadata-form'))
    form.setAttribute('toc', '')
    form.fields = fields
    form.addEventListener('change', () => this.#saveLocalDraft())
    ui.formSlot.replaceChildren(form)
    this.#form = form

    ui.collection.replaceChildren(...(this.state.collections || []).map(collection =>
      Object.assign(document.createElement('sl-option'), { value: collection.id, textContent: collection.name })))
    ui.collection.value = this.state.collection || this.state.collections?.[0]?.id || ''
    ui.docId.value = ''
    this.#setWarnings([])
    this.#status('')

    const saved = this.#readLocalDraft()
    if (saved) {
      this.#applyDraft(saved)
      this.#status('The last unsaved description was restored.')
    }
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

  /** @param {string} message */
  #status(message) {
    this.#ui.status.textContent = message
  }

  /** The document ID: of the configured field, else of the dialog's input */
  #docId() {
    const field = this.#config?.docIdField
    const value = field ? this.#form?.values[field] : this.#ui.docId.value
    return typeof value === 'string' ? value.trim() : ''
  }

  /** @returns {ImageUploadDraft} */
  #draft() {
    return {
      variant: this.#config?.variant,
      doc_id: this.#docId() || undefined,
      collection: String(this.#ui.collection.value || ''),
      fields: this.#form?.values ?? {},
      pages: (this.#photographs?.pages ?? []).map(page => ({ file: baseName(page.name), label: page.label, rotation: page.rotation }))
    }
  }

  /** @param {ImageUploadDraft} draft */
  #applyDraft(draft) {
    if (!draft || typeof draft !== 'object') throw new Error('Not a draft')
    if (draft.collection) this.#ui.collection.value = draft.collection
    if (draft.doc_id && !this.#config?.docIdField) this.#ui.docId.value = draft.doc_id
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
    this.#warningsShown = false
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
      this.#status(`Loaded ${file.name}.`)
    } catch (error) {
      this.#status(`Cannot load ${file.name}: ${error instanceof Error ? error.message : String(error)}`)
    }
    input.value = ''
  }

  #newFromThis() {
    if (!this.#form) return
    this.#form.values = sharedValues(this.#form.fields, this.#form.values)
    if (!this.#config?.docIdField) this.#ui.docId.value = ''
    this.#photographs?.clear()
    this.#setWarnings([])
    this.#saveLocalDraft()
    this.#status('New document: the values shared by the batch were kept.')
  }

  /** @param {Array<{text: string, blocking: boolean}>} messages */
  #setWarnings(messages) {
    this.#ui.warnings.replaceChildren(...messages.map(({ text, blocking }) =>
      Object.assign(document.createElement('li'), { textContent: text, className: blocking ? 'blocking' : '' })))
  }

  /**
   * Check the input. Blocking problems (no document ID, collection or images) stop the creation;
   * warnings of the fields are shown first and stop it only until Create is clicked again.
   * @returns {Promise<boolean>} Whether to create the document
   */
  async #check() {
    const config = /** @type {ImageUploadConfig} */ (this.#config)
    /** @type {Array<{text: string, blocking: boolean}>} */
    const messages = []
    if (!this.#docId()) messages.push({ text: 'The document ID is missing.', blocking: true })
    if (!this.#ui.collection.value) messages.push({ text: 'Choose a collection.', blocking: true })
    if (!this.#photographs?.pages.length) messages.push({ text: 'Add the images.', blocking: true })
    this.#form?.validate()
    /** @type {MetadataWarning[]} */
    const warnings = await this.#client.apiClient.metadataCheck({ variant: config.variant, values: this.#form?.values ?? {} })
    messages.push(...warnings.map(warning => ({ text: warning.message, blocking: false })))
    this.#setWarnings(messages)
    testLog('IMAGE_UPLOAD_CHECKED', { messages: messages.map(m => m.text) })
    if (messages.length) this.#ui.warnings.scrollIntoView({ block: 'nearest' })
    if (messages.some(m => m.blocking)) {
      this.#status('Fix the problems listed below the form.')
      return false
    }
    if (messages.length && !this.#warningsShown) {
      this.#warningsShown = true
      this.#status('Check the warnings below the form, then click again to create the document anyway.')
      return false
    }
    return true
  }

  async #create() {
    const config = this.#config
    const ui = this.#ui
    if (!config || !this.#photographs || !this.#form) return
    ui.create.loading = true
    try {
      if (!(await this.#check())) return
      const collection = String(ui.collection.value)
      const data = new FormData()
      this.#photographs.appendTo(data)
      data.set('doc_id', this.#docId())
      data.set('collection', collection)
      data.set('variant', config.variant)
      data.set('metadata', JSON.stringify(this.#form.values))
      this.#status('Uploading the images…')
      const job = await this.#client.apiClient.filesFromImages(data)
      testLog('IMAGE_UPLOAD_SUBMITTED', { jobId: job.id })
      this.uiStorage.remove(this.#draftKey())
      this.#warningsShown = false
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
    notify(`Document ${result.doc_id} was created with ${result.pages} page(s).`, 'success', 'check-circle')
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
export const plugin = ImageUploadPlugin
