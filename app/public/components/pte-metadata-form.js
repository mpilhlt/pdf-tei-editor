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
 * - `required` fields are marked; `validate()` reports the empty ones
 * - With the attribute `toc`, a table of contents of the sections precedes the form
 *
 * ```html
 * <script type="module" src="/components/pte-metadata-form.js"></script>
 * <pte-metadata-form variant="archival-edition" toc></pte-metadata-form>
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
 */

/** @typedef {{given?: string, family?: string}} PersonName */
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

const STYLE = `
  [hidden] { display: none !important; }
  :host { display: block; font: inherit; color: inherit; --pte-accent: #0b6bcb; --pte-border: #c9ced6; --pte-muted: #6b7280; --pte-error: #b42318; }
  nav { margin-bottom: 1em; font-size: 0.9em; }
  nav a { margin-right: 1em; color: var(--pte-accent); }
  fieldset { border: 1px solid var(--pte-border); border-radius: 6px; margin: 0 0 1em; padding: 0.5em 1em 1em; }
  legend { font-weight: 600; padding: 0 0.3em; }
  .field { display: grid; grid-template-columns: minmax(8em, 14em) 1fr; gap: 0.3em 1em; margin-top: 0.6em; align-items: start; }
  .field > label { padding-top: 0.25em; }
  .required > label::after { content: " *"; color: var(--pte-error); }
  .help { grid-column: 2; color: var(--pte-muted); font-size: 0.8em; }
  .invalid input, .invalid select, .invalid textarea { border-color: var(--pte-error); outline: 1px solid var(--pte-error); }
  input, select, textarea { font: inherit; width: 100%; box-sizing: border-box; padding: 0.2em 0.4em; }
  .suggest { display: block; }
  textarea { min-height: 4em; resize: vertical; }
  .rows { display: flex; flex-direction: column; gap: 0.3em; }
  .row { display: flex; gap: 0.3em; }
  .row button, .add { font: inherit; font-size: 0.85em; cursor: pointer; }
  .add { align-self: flex-start; }
`

// a plain class where there is no DOM (e.g. when the helper functions are imported in Node)
const Base = /** @type {typeof HTMLElement} */ (globalThis.HTMLElement ?? class {})

export class PteMetadataForm extends Base {
  static observedAttributes = ['variant']

  /** @type {MetadataFieldInfo[]} */
  #fields = []
  /** @type {Record<string, FieldValue>} */
  #values = {}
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
      const message = `Cannot load the metadata fields: ${error instanceof Error ? error.message : String(error)}`
      this.dispatchEvent(new CustomEvent('error', { detail: { message } }))
      throw new Error(message)
    }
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
    for (const fieldset of this.#root.querySelectorAll('fieldset')) {
      fieldset.hidden = ![...fieldset.querySelectorAll('.field')].some(element => !(/** @type {HTMLElement} */ (element).hidden))
    }
    for (const link of this.#root.querySelectorAll('nav a')) {
      const target = this.#root.getElementById((/** @type {HTMLAnchorElement} */ (link)).hash.slice(1))
      ;(/** @type {HTMLElement} */ (link)).hidden = Boolean(target?.hidden)
    }
  }

  #render () {
    const style = document.createElement('style')
    style.textContent = STYLE
    const groups = groupFields(this.#fields.filter(field => !field.derived))
    /** @type {HTMLElement[]} */
    const children = [style]
    if (this.hasAttribute('toc') && groups.length > 1) {
      const nav = document.createElement('nav')
      for (const { section } of groups) {
        const link = document.createElement('a')
        link.href = `#${slug(section)}`
        link.textContent = section || 'General'
        link.addEventListener('click', event => {
          event.preventDefault()
          this.#root.getElementById(slug(section))?.scrollIntoView({ behavior: 'smooth' })
        })
        nav.append(link)
      }
      children.push(nav)
    }
    for (const { section, fields } of groups) {
      const fieldset = document.createElement('fieldset')
      fieldset.id = slug(section)
      if (section) {
        const legend = document.createElement('legend')
        legend.textContent = section
        fieldset.append(legend)
      }
      for (const field of fields) fieldset.append(this.#renderField(field))
      children.push(fieldset)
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
    wrapper.className = `field${field.required ? ' required' : ''}`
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
      input.placeholder = field.kind === 'languages' ? 'e.g. de, la' : 'separated by commas'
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
        option.textContent = choice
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
        input.placeholder = part === 'given' ? 'Given name' : 'Family name'
        input.setAttribute('aria-label', `${field.label}: ${input.placeholder} ${index + 1}`)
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
    button.textContent = '+ Add'
    button.addEventListener('click', onClick)
    return button
  }

  /** @param {() => void} onClick @returns {HTMLButtonElement} */
  #removeButton (onClick) {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = '✕'
    button.title = 'Remove'
    button.setAttribute('aria-label', 'Remove')
    button.addEventListener('click', onClick)
    return button
  }
}

if (globalThis.customElements && !customElements.get('pte-metadata-form')) customElements.define('pte-metadata-form', PteMetadataForm)
