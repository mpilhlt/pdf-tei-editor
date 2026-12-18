/**
 * `<pte-metadata-form>`: a form for the metadata fields of a variant, built from the field
 * registry (`GET /api/v1/metadata/fields?variant=<id>`, see docs/code-assistant/document-metadata.md).
 * A standalone custom element without dependencies, for plugin upload pages, loaded from
 * `/components/pte-metadata-form.js`. Together with `<pte-photographs>` it makes the page of an
 * upload method that builds a PDF from images.
 *
 * - Fields are grouped by `section` (in the order of their first field) and sorted by `order`
 * - Widgets by `kind`: `text`, `identifier`, `date` (free text, e.g. "[1906?]"), `url`,
 *   `textarea`, `choice` (select of `choices`), `names` (rows of given and family name),
 *   `languages` and `keywords` (comma-separated); `repeatable` text fields get one input per value;
 *   other text inputs offer their `choices` as suggestions
 * - Each section is a card with a two-column grid of fields (text areas span both columns)
 * - `required` fields are marked; `validate()` reports the empty ones
 * - `sections` lists the sections with their missing required fields, for a table of contents
 *   next to the form; `showSection(id)` scrolls to one
 * - Styled with the CSS custom properties of the Shoelace theme where the page has one
 *
 * ```html
 * <script type="module" src="/components/pte-metadata-form.js"></script>
 * <pte-metadata-form variant="archival-edition"></pte-metadata-form>
 * <script type="module">
 *   const form = document.querySelector('pte-metadata-form')
 *   await form.ready                     // fields loaded
 *   if (form.validate().length === 0) {
 *     const data = new FormData()
 *     form.appendTo(data)                // variant, metadata (JSON)
 *   }
 * </script>
 * ```
 *
 * Instead of loading them, the fields can be set: `form.fields = [...]` (MetadataFieldInfo objects).
 * Plugin pages must do so: their session cookie is sent only to `/api/plugins/`, so they cannot
 * load the fields themselves; embed them in the page on the server.
 * Events: `change` (detail: `{ id }`) after an edit, `load` after the fields were loaded,
 * `error` (detail: `{ message }`) if they cannot be loaded.
 */

/** Route of the field list (the only route this component calls) */
const FIELDS_ROUTE = '/api/v1/metadata/fields'

/**
 * The fixed texts of the form, in English. A host translates them with {@link PteMetadataForm#translate};
 * `{{name}}` marks a parameter.
 */
export const TEXTS = {
  general: 'General',
  given_name: 'Given name',
  family_name: 'Family name',
  name_part: '{{field}}: {{part}} {{number}}',
  languages_placeholder: 'e.g. de, la',
  keywords_placeholder: 'separated by commas',
  add_another: 'Add another',
  remove: 'Remove',
  load_failed: 'Cannot load the metadata fields: {{error}}'
}

/**
 * Translates a fixed text of a component: returns the text for the key (of {@link TEXTS}) with the
 * parameters filled in, or `undefined` to keep the English text
 * @typedef {(key: string, params?: Record<string, string|number>) => string|undefined} TextTranslator
 */

/**
 * Fill `{{name}}` parameters into a text
 * @param {string} text
 * @param {Record<string, string|number>} [params]
 * @returns {string}
 */
function fill (text, params = {}) {
  return text.replace(/\{\{(\w+)\}\}/g, (match, name) => name in params ? String(params[name]) : match)
}

/**
 * A metadata field as `GET /api/v1/metadata/fields` lists it
 * @typedef {object} MetadataFieldInfo
 * @property {string} id
 * @property {string} label
 * @property {string} kind
 * @property {string} [help]
 * @property {string} [section]
 * @property {number} [order]
 * @property {boolean} [required]
 * @property {boolean} [repeatable]
 * @property {string[]} [choices]
 * @property {string|null} [xmp]
 * @property {string|null} [tei]
 * @property {{field: string, values: string[]}|null} [visible_when]
 * @property {boolean} [derived]
 * @property {boolean} [read_only]
 * @property {boolean} [shared]
 * @property {Record<string, string>} [valueLabels] - Text shown for a value of `choices` (e.g. translated); the value itself is stored
 */

/** @typedef {{given?: string, family?: string}} PersonName */

/**
 * A section of the form, see {@link PteMetadataForm#sections}
 * @typedef {object} FormSection
 * @property {string} id - Id of the section element, for `showSection()`
 * @property {string} title
 * @property {boolean} hidden - Whether no field of the section is shown
 * @property {number} required - Number of shown required fields
 * @property {string[]} missing - Labels of the shown required fields without a value
 */
/** @typedef {string | string[] | PersonName[]} FieldValue */

/**
 * Group fields by section, in the order of the first field of each section
 * @param {MetadataFieldInfo[]} fields
 * @returns {Array<{section: string, fields: MetadataFieldInfo[]}>}
 */
export function groupFields (fields) {
  const sorted = [...fields].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  /** @type {Map<string, MetadataFieldInfo[]>} */
  const groups = new Map()
  for (const field of sorted) {
    const section = field.section || ''
    if (!groups.has(section)) groups.set(section, [])
    groups.get(section)?.push(field)
  }
  return [...groups].map(([section, items]) => ({ section, fields: items }))
}

/**
 * Whether a value is empty
 * @param {FieldValue|undefined} value
 * @returns {boolean}
 */
function isEmpty (value) {
  if (value === undefined) return true
  if (typeof value === 'string') return value.trim() === ''
  return value.length === 0
}

/**
 * Whether a field is shown with these values: not `derived`, and its `visible_when` condition holds
 * (the other field has one of the values, compared case-insensitively)
 * @param {MetadataFieldInfo} field
 * @param {Record<string, FieldValue>} values
 * @returns {boolean}
 */
export function isVisible (field, values) {
  if (field.derived) return false
  const condition = field.visible_when
  if (!condition) return true
  const value = values[condition.field]
  const texts = typeof value === 'string' ? [value] : Array.isArray(value) ? value.filter(v => typeof v === 'string') : []
  const allowed = condition.values.map(v => v.toLowerCase())
  return texts.some(text => allowed.includes(/** @type {string} */ (text).trim().toLowerCase()))
}

/**
 * @param {string} text
 * @returns {string}
 */
function slug (text) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'section'
}

/** Chevron of the select boxes (Bootstrap Icons "chevron-down", MIT) */
const CHEVRON = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='%2371717a'%3E%3Cpath fill-rule='evenodd' d='M1.646 4.646a.5.5 0 0 1 .708 0L8 10.293l5.646-5.647a.5.5 0 0 1 .708.708l-6 6a.5.5 0 0 1-.708 0l-6-6a.5.5 0 0 1 0-.708'/%3E%3C/svg%3E\")"

/**
 * The styles follow the Shoelace theme of the editor through its CSS custom properties, which
 * reach into the shadow root; the fallbacks are the values of the light theme. The native
 * controls are kept (Shoelace inputs have no `list` for suggestions) and look like `size="medium"`
 * Shoelace inputs.
 */
const STYLE = `
  [hidden] { display: none !important; }
  :host {
    display: block; font: inherit; color: inherit; container-type: inline-size;
    --pte-accent: var(--sl-color-primary-600, #0284c7);
    --pte-border: var(--sl-input-border-color, #d4d4d8);
    --pte-muted: var(--sl-input-help-text-color, #71717a);
    --pte-error: var(--sl-color-danger-600, #dc2626);
    --pte-radius: var(--sl-input-border-radius-medium, 0.25rem);
  }
  .card {
    background: var(--sl-panel-background-color, #fff); border: 1px solid var(--sl-panel-border-color, #e4e4e7);
    border-radius: var(--sl-border-radius-large, 0.5rem); padding: var(--sl-spacing-medium, 1rem) var(--sl-spacing-large, 1.25rem) var(--sl-spacing-large, 1.25rem);
    margin: 0 0 var(--sl-spacing-medium, 1rem); scroll-margin-top: var(--sl-spacing-medium, 1rem);
  }
  h3 { margin: 0 0 var(--sl-spacing-small, 0.75rem); font-size: var(--sl-font-size-large, 1.25rem); font-weight: var(--sl-font-weight-semibold, 600); }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: var(--sl-spacing-medium, 1rem) var(--sl-spacing-large, 1.25rem); align-items: start; }
  @container (max-width: 36rem) { .grid { grid-template-columns: 1fr; } }
  .field { display: flex; flex-direction: column; gap: var(--sl-spacing-3x-small, 0.125rem); min-width: 0; }
  .field.wide { grid-column: 1 / -1; }
  .field > label { font-size: var(--sl-input-label-font-size-medium, 1rem); color: var(--sl-input-label-color, inherit); margin-bottom: var(--sl-spacing-3x-small, 0.125rem); }
  .required > label::after { content: " *"; color: var(--pte-error); }
  .help { color: var(--pte-muted); font-size: var(--sl-input-help-text-font-size-medium, 0.875rem); }
  input, select, textarea {
    font: inherit; font-size: var(--sl-input-font-size-medium, 1rem); width: 100%; box-sizing: border-box;
    min-height: var(--sl-input-height-medium, 2.5rem); padding: 0 var(--sl-input-spacing-medium, 1rem);
    color: var(--sl-input-color, #3f3f46); background-color: var(--sl-input-background-color, #fff);
    border: var(--sl-input-border-width, 1px) solid var(--pte-border); border-radius: var(--pte-radius);
    transition: border-color 0.15s, box-shadow 0.15s;
  }
  textarea { padding: 0.5em var(--sl-input-spacing-medium, 1rem); min-height: 5em; resize: vertical; line-height: var(--sl-line-height-normal, 1.6); }
  select { appearance: none; padding-right: 2.5em; background-image: ${CHEVRON}; background-repeat: no-repeat; background-position: right 0.9em center; background-size: 0.9em; cursor: pointer; }
  input::placeholder, textarea::placeholder { color: var(--sl-input-placeholder-color, #a1a1aa); }
  input:hover, select:hover, textarea:hover { border-color: var(--sl-input-border-color-hover, #a1a1aa); }
  input:focus, select:focus, textarea:focus {
    outline: none; border-color: var(--sl-input-border-color-focus, #0ea5e9);
    box-shadow: 0 0 0 var(--sl-focus-ring-width, 3px) var(--sl-input-focus-ring-color, rgb(14 165 233 / 40%));
  }
  input:disabled, select:disabled, textarea:disabled { background-color: var(--sl-input-background-color-disabled, #f4f4f5); cursor: not-allowed; opacity: 0.6; }
  .invalid input, .invalid select, .invalid textarea { border-color: var(--pte-error); }
  .invalid > label { color: var(--pte-error); }
  .suggest { display: block; }
  .rows { display: flex; flex-direction: column; gap: var(--sl-spacing-x-small, 0.5rem); }
  .row { display: flex; gap: var(--sl-spacing-x-small, 0.5rem); align-items: center; }
  .row > * { flex: 1; min-width: 0; }
  .row > .icon { flex: none; }
  .add {
    align-self: flex-start; font: inherit; font-size: var(--sl-button-font-size-small, 0.75rem); font-weight: var(--sl-font-weight-semibold, 600);
    height: var(--sl-input-height-small, 1.875rem); padding: 0 var(--sl-spacing-small, 0.75rem); cursor: pointer;
    color: var(--sl-color-neutral-700, #3f3f46); background: var(--sl-color-neutral-0, #fff);
    border: 1px solid var(--sl-color-neutral-300, #d4d4d8); border-radius: var(--pte-radius);
  }
  .add:hover { color: var(--sl-color-primary-700, #0369a1); background: var(--sl-color-primary-50, #f0f9ff); border-color: var(--sl-color-primary-300, #7dd3fc); }
  .icon {
    display: inline-flex; align-items: center; justify-content: center; width: 2rem; height: 2rem; padding: 0; cursor: pointer;
    font: inherit; color: var(--sl-color-neutral-600, #52525b); background: none; border: none; border-radius: var(--pte-radius);
  }
  .icon:hover { color: var(--pte-accent); background: var(--sl-color-neutral-100, #f4f4f5); }
  .add:focus-visible, .icon:focus-visible { outline: var(--sl-focus-ring, solid 3px rgb(2 132 199)); outline-offset: 1px; }
`

// a plain class where there is no DOM (e.g. when the helper functions are imported in Node)
const Base = /** @type {typeof HTMLElement} */ (globalThis.HTMLElement ?? class {})

export class PteMetadataForm extends Base {
  static observedAttributes = ['variant']

  /** @type {MetadataFieldInfo[]} */
  #fields = []
  /** @type {Record<string, FieldValue>} */
  #values = {}
  /** @type {TextTranslator|null} */
  #translate = null
  /** @type {ShadowRoot} */
  #root
  /** @type {Promise<void>} Resolves when the fields of the `variant` attribute are loaded */
  ready = Promise.resolve()

  constructor () {
    super()
    this.#root = this.attachShadow({ mode: 'open' })
  }

  connectedCallback () {
    if (!this.#fields.length && this.hasAttribute('variant')) this.#startLoad()
    else this.#render()
  }

  attributeChangedCallback () {
    if (this.isConnected) this.#startLoad()
  }

  /** Load the fields; `ready` rejects on failure, which the `error` event reports as well */
  #startLoad () {
    const loading = this.load()
    loading.catch(() => {})
    this.ready = loading
  }

  /** @returns {string|null} */
  get variant () {
    return this.getAttribute('variant')
  }

  /** @param {string|null} value */
  set variant (value) {
    if (value) this.setAttribute('variant', value)
    else this.removeAttribute('variant')
  }

  /**
   * Load the fields of the variant from the server (with the session cookie of the page)
   * @returns {Promise<void>}
   */
  async load () {
    const url = new URL(FIELDS_ROUTE, window.location.origin)
    if (this.variant) url.searchParams.set('variant', this.variant)
    try {
      const response = await fetch(url, { credentials: 'same-origin' })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      this.fields = await response.json()
      this.dispatchEvent(new CustomEvent('load'))
    } catch (error) {
      const message = this.#text('load_failed', { error: error instanceof Error ? error.message : String(error) })
      this.dispatchEvent(new CustomEvent('error', { detail: { message } }))
      throw new Error(message)
    }
  }

  /**
   * The translator of the fixed texts (see {@link TEXTS}); setting it renders the form again
   * @returns {TextTranslator|null}
   */
  get translate () {
    return this.#translate
  }

  /** @param {TextTranslator|null} translate */
  set translate (translate) {
    this.#translate = translate
    this.#render()
  }

  /**
   * A fixed text, translated if the translator has it
   * @param {keyof typeof TEXTS} key
   * @param {Record<string, string|number>} [params]
   * @returns {string}
   */
  #text (key, params) {
    return this.#translate?.(key, params) ?? fill(TEXTS[key], params)
  }

  /** @returns {MetadataFieldInfo[]} */
  get fields () {
    return [...this.#fields]
  }

  /** @param {MetadataFieldInfo[]} fields */
  set fields (fields) {
    this.#fields = [...fields]
    this.#render()
  }

  /**
   * The values by field id, without empty ones
   * @returns {Record<string, FieldValue>}
   */
  get values () {
    /** @type {Record<string, FieldValue>} */
    const values = {}
    for (const field of this.#visibleFields()) {
      const value = this.#values[field.id]
      if (isEmpty(value)) continue
      if (Array.isArray(value)) {
        const items = field.kind === 'names'
          ? /** @type {PersonName[]} */ (value).filter(name => (name.given ?? '').trim() || (name.family ?? '').trim())
            .map(name => Object.fromEntries(Object.entries(name).map(([k, v]) => [k, (v ?? '').trim()]).filter(([, v]) => v)))
          : /** @type {string[]} */ (value).map(item => item.trim()).filter(Boolean)
        if (items.length) values[field.id] = /** @type {FieldValue} */ (items)
      } else {
        values[field.id] = value.trim()
      }
    }
    return values
  }

  /** @param {Record<string, FieldValue>} values */
  set values (values) {
    this.#values = structuredClone(values ?? {})
    this.#render()
  }

  /**
   * The fields shown with the current values (see {@link isVisible}); values of the other fields
   * are kept while they are hidden, but are not part of `values`
   * @returns {MetadataFieldInfo[]}
   */
  #visibleFields () {
    return this.#fields.filter(field => isVisible(field, this.#values))
  }

  /**
   * The labels of the required fields without a value; marks them in the form
   * @returns {string[]}
   */
  validate () {
    const values = this.values
    const missing = this.#visibleFields().filter(field => field.required && !field.read_only && isEmpty(values[field.id]))
    for (const element of this.#root.querySelectorAll('.field')) {
      element.classList.toggle('invalid', missing.some(field => field.id === /** @type {HTMLElement} */ (element).dataset.id))
    }
    return missing.map(field => field.label)
  }

  /**
   * Append `variant` and `metadata` (JSON) for `POST /api/v1/files/from-images`
   * @param {FormData} form
   */
  appendTo (form) {
    if (this.variant) form.set('variant', this.variant)
    form.set('metadata', JSON.stringify(this.values))
  }

  /**
   * @param {string} id
   * @param {FieldValue} value
   */
  #set (id, value) {
    this.#values[id] = value
    // a field that other fields depend on: show the fields whose condition changed
    if (this.#fields.some(field => field.visible_when?.field === id)) this.#applyVisibility()
    this.dispatchEvent(new CustomEvent('change', { detail: { id } }))
  }

  /** Hide the fields whose `visible_when` condition does not hold, and sections without shown fields */
  #applyVisibility () {
    const shown = new Set(this.#visibleFields().map(field => field.id))
    for (const element of this.#root.querySelectorAll('.field')) {
      /** @type {HTMLElement} */ (element).hidden = !shown.has(/** @type {HTMLElement} */ (element).dataset.id ?? '')
    }
    for (const section of this.#root.querySelectorAll('section')) {
      section.hidden = ![...section.querySelectorAll('.field')].some(element => !(/** @type {HTMLElement} */ (element).hidden))
    }
  }

  /**
   * The sections of the form with what is missing in them, for a table of contents
   * @returns {FormSection[]}
   */
  get sections () {
    const values = this.values
    const visible = new Set(this.#visibleFields().map(field => field.id))
    return groupFields(this.#fields.filter(field => !field.derived)).map(({ section, fields }) => {
      const shown = fields.filter(field => visible.has(field.id))
      const required = shown.filter(field => field.required && !field.read_only)
      return {
        id: slug(section),
        title: section || this.#text('general'),
        hidden: shown.length === 0,
        required: required.length,
        missing: required.filter(field => isEmpty(values[field.id])).map(field => field.label)
      }
    })
  }

  /**
   * Scroll a section into view
   * @param {string} id - Id of the section, see {@link PteMetadataForm#sections}
   */
  showSection (id) {
    this.#root.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  #render () {
    const style = document.createElement('style')
    style.textContent = STYLE
    /** @type {HTMLElement[]} */
    const children = [style]
    for (const { section, fields } of groupFields(this.#fields.filter(field => !field.derived))) {
      const card = document.createElement('section')
      card.className = 'card'
      card.id = slug(section)
      card.setAttribute('part', 'section')
      if (section) {
        const heading = document.createElement('h3')
        heading.textContent = section
        card.append(heading)
      }
      const grid = document.createElement('div')
      grid.className = 'grid'
      grid.append(...fields.map(field => this.#renderField(field)))
      card.append(grid)
      children.push(card)
    }
    this.#root.replaceChildren(...children)
    this.#applyVisibility()
  }

  /**
   * @param {MetadataFieldInfo} field
   * @returns {HTMLElement}
   */
  #renderField (field) {
    const wrapper = document.createElement('div')
    wrapper.className = `field${field.required ? ' required' : ''}${field.kind === 'textarea' ? ' wide' : ''}`
    wrapper.dataset.id = field.id
    const label = document.createElement('label')
    label.textContent = field.label
    const inputId = `f-${field.id.replace(/[^A-Za-z0-9_-]/g, '_')}`
    label.htmlFor = inputId
    const widget = this.#renderWidget(field, inputId)
    if (field.read_only) {
      for (const control of [widget, ...widget.querySelectorAll('input, select, textarea, button')]) {
        if ('disabled' in control) /** @type {HTMLInputElement} */ (control).disabled = true
      }
    }
    wrapper.append(label, widget)
    if (field.help) {
      const help = document.createElement('div')
      help.className = 'help'
      help.textContent = field.help
      wrapper.append(help)
    }
    return wrapper
  }

  /**
   * @param {MetadataFieldInfo} field
   * @param {string} inputId
   * @returns {HTMLElement}
   */
  #renderWidget (field, inputId) {
    const value = this.#values[field.id]
    if (field.kind === 'names') return this.#renderNames(field, /** @type {PersonName[]} */ (Array.isArray(value) ? value : []), inputId)
    if (field.kind === 'languages' || field.kind === 'keywords') {
      const input = document.createElement('input')
      input.id = inputId
      input.placeholder = this.#text(field.kind === 'languages' ? 'languages_placeholder' : 'keywords_placeholder')
      input.value = Array.isArray(value) ? value.join(', ') : (value ?? '')
      input.addEventListener('input', () => this.#set(field.id, input.value.split(',').map(item => item.trim()).filter(Boolean)))
      return input
    }
    if (field.repeatable) return this.#renderList(field, /** @type {string[]} */ (Array.isArray(value) ? value : value ? [value] : []), inputId)
    return this.#renderSingle(field, typeof value === 'string' ? value : '', inputId, text => this.#set(field.id, text))
  }

  /**
   * @param {MetadataFieldInfo} field
   * @param {string} value
   * @param {string} inputId
   * @param {(text: string) => void} onInput
   * @returns {HTMLElement}
   */
  #renderSingle (field, value, inputId, onInput) {
    /** @type {HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement} */
    let input
    if (field.kind === 'textarea') {
      input = document.createElement('textarea')
    } else if (field.kind === 'choice') {
      const select = document.createElement('select')
      for (const choice of ['', ...(field.choices ?? [])]) {
        const option = document.createElement('option')
        option.value = choice
        option.textContent = field.valueLabels?.[choice] ?? choice
        select.append(option)
      }
      input = select
    } else {
      const text = document.createElement('input')
      text.type = field.kind === 'url' ? 'url' : 'text'
      input = text
    }
    input.id = inputId
    input.value = value
    input.addEventListener(field.kind === 'choice' ? 'change' : 'input', () => onInput(input.value))
    if (input.tagName === 'INPUT' && field.choices?.length) {
      // free text with suggestions
      const list = document.createElement('datalist')
      list.id = `${inputId}-choices`
      list.append(...field.choices.map(choice => Object.assign(document.createElement('option'), { value: choice })))
      input.setAttribute('list', list.id)
      const wrapper = document.createElement('span')
      wrapper.className = 'suggest'
      wrapper.append(input, list)
      return wrapper
    }
    return input
  }

  /**
   * @param {MetadataFieldInfo} field
   * @param {string[]} items
   * @param {string} inputId
   * @returns {HTMLElement}
   */
  #renderList (field, items, inputId) {
    const rows = document.createElement('div')
    rows.className = 'rows'
    const list = items.length ? [...items] : ['']
    const redraw = () => rows.replaceWith(this.#renderList(field, list, inputId))
    list.forEach((item, index) => {
      const row = document.createElement('div')
      row.className = 'row'
      row.append(this.#renderSingle(field, item, index === 0 ? inputId : `${inputId}-${index}`, text => { list[index] = text; this.#set(field.id, [...list]) }))
      if (list.length > 1) row.append(this.#removeButton(() => { list.splice(index, 1); this.#set(field.id, [...list]); redraw() }))
      rows.append(row)
    })
    rows.append(this.#addButton(() => { list.push(''); redraw() }))
    return rows
  }

  /**
   * @param {MetadataFieldInfo} field
   * @param {PersonName[]} names
   * @param {string} inputId
   * @returns {HTMLElement}
   */
  #renderNames (field, names, inputId) {
    const rows = document.createElement('div')
    rows.className = 'rows'
    const list = names.length ? names.map(name => ({ ...name })) : [{}]
    const redraw = () => rows.replaceWith(this.#renderNames(field, list, inputId))
    list.forEach((name, index) => {
      const row = document.createElement('div')
      row.className = 'row'
      for (const part of /** @type {Array<'given'|'family'>} */ (['given', 'family'])) {
        const input = document.createElement('input')
        if (index === 0 && part === 'given') input.id = inputId
        input.placeholder = this.#text(part === 'given' ? 'given_name' : 'family_name')
        input.setAttribute('aria-label', this.#text('name_part', { field: field.label, part: input.placeholder, number: index + 1 }))
        input.value = name[part] ?? ''
        input.addEventListener('input', () => { list[index][part] = input.value; this.#set(field.id, list.map(n => ({ ...n }))) })
        row.append(input)
      }
      if (list.length > 1) row.append(this.#removeButton(() => { list.splice(index, 1); this.#set(field.id, list.map(n => ({ ...n }))); redraw() }))
      rows.append(row)
    })
    rows.append(this.#addButton(() => { list.push({}); redraw() }))
    return rows
  }

  /** @param {() => void} onClick @returns {HTMLButtonElement} */
  #addButton (onClick) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'add'
    button.textContent = this.#text('add_another')
    button.addEventListener('click', onClick)
    return button
  }

  /** @param {() => void} onClick @returns {HTMLButtonElement} */
  #removeButton (onClick) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'icon'
    button.innerHTML = '<svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M2.146 2.854a.5.5 0 1 1 .708-.708L8 7.293l5.146-5.147a.5.5 0 0 1 .708.708L8.707 8l5.147 5.146a.5.5 0 0 1-.708.708L8 8.707l-5.146 5.147a.5.5 0 0 1-.708-.708L7.293 8z"/></svg>'
    button.title = this.#text('remove')
    button.setAttribute('aria-label', button.title)
    button.addEventListener('click', onClick)
    return button
  }
}

if (globalThis.customElements && !customElements.get('pte-metadata-form')) customElements.define('pte-metadata-form', PteMetadataForm)
