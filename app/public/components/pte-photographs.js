/**
 * `<pte-photographs>`: the photographs card of upload pages that build a PDF from images
 * (`POST /api/v1/files/from-images`). A standalone custom element without dependencies, so that
 * plugin pages (iframes, popup windows) can load it from `/components/pte-photographs.js`.
 *
 * - Drop zone and file chooser for images (JPEG, PNG, TIFF, WebP, HEIC, BMP, GIF) and ZIP archives;
 *   ZIP archives are unpacked in the browser, so that their pages can be ordered and labelled too
 * - Thumbnails (formats the browser cannot show, such as HEIC and TIFF, get a placeholder)
 * - Ordering by drag and drop or the arrow buttons, "Sort by name" (natural order)
 * - Rotation in steps of 90 degrees, sent along and applied as page rotation, so JPEG data stays unchanged
 * - Page labels from a scheme (1, 2, 3 / 1r, 1v, 2r) or typed in; typed labels are kept until
 *   "Apply scheme" relabels all pages
 *
 * Usage:
 *
 * ```html
 * <script type="module" src="/components/pte-photographs.js"></script>
 * <pte-photographs label-scheme="recto-verso"></pte-photographs>
 * <script type="module">
 *   const photographs = document.querySelector('pte-photographs')
 *   const form = new FormData()
 *   form.set('doc_id', 'EXAMPLE-1906-001')
 *   photographs.appendTo(form)   // files, order=given, labels, rotations
 *   await fetch('/api/v1/files/from-images', { method: 'POST', body: form, headers: { 'X-Session-ID': sessionId } })
 * </script>
 * ```
 *
 * Plugin pages post the form data to a route of their plugin instead, since their session cookie
 * is sent only to `/api/plugins/` (see docs/code-assistant/pdf-from-images.md).
 *
 * Events: `change` (detail: `{ count }`) after every change of the pages, `error` (detail:
 * `{ message }`) for files that cannot be added.
 */

/** File name extensions of the images the server accepts */
export const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'jpe', 'jfif', 'png', 'tif', 'tiff', 'webp', 'heic', 'heif', 'bmp', 'gif']

/** Extensions most browsers can show in an `<img>` */
const PREVIEWABLE = new Set(['jpg', 'jpeg', 'jpe', 'jfif', 'png', 'webp', 'bmp', 'gif'])

/** @typedef {'numbers'|'recto-verso'|'none'} LabelScheme */

/**
 * A page of the upload
 * @typedef {object} PhotographPage
 * @property {File} file
 * @property {string} name - File name, or path inside the ZIP archive it came from
 * @property {string} label - Page label ('' for none)
 * @property {boolean} labelEdited - Whether the label was typed in
 * @property {number} rotation - Clockwise rotation in degrees (0, 90, 180, 270)
 * @property {string|null} preview - Object URL of the thumbnail, null if the browser cannot show the format
 */

/**
 * Compare names in natural order: "p2" before "p10", case-insensitive
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export function naturalCompare (a, b) {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
}

/**
 * Labels of a scheme
 * @param {LabelScheme} scheme
 * @param {number} count
 * @param {number} [start]
 * @returns {string[]}
 */
export function schemeLabels (scheme, count, start = 1) {
  return Array.from({ length: count }, (_, i) => {
    if (scheme === 'numbers') return String(start + i)
    if (scheme === 'recto-verso') return `${start + Math.floor(i / 2)}${i % 2 === 0 ? 'r' : 'v'}`
    return ''
  })
}

/**
 * The extension of a file name, lower case, without dot
 * @param {string} name
 * @returns {string}
 */
function extension (name) {
  const match = /\.([^./]+)$/.exec(name)
  return match ? match[1].toLowerCase() : ''
}

/**
 * Whether a name is that of an accepted image
 * @param {string} name
 * @returns {boolean}
 */
export function isImageName (name) {
  return IMAGE_EXTENSIONS.includes(extension(name))
}

/**
 * Read the files of a ZIP archive (stored or deflated entries; no ZIP64, no encryption), with the
 * names of the entries that are not used and why.
 * @param {Blob} blob
 * @returns {Promise<{files: Array<{name: string, file: File}>, skipped: Array<{name: string, reason: string}>}>}
 */
export async function readZip (blob) {
  const buffer = new Uint8Array(await blob.arrayBuffer())
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength)
  // end of central directory record: signature 0x06054b50, searched from the end (comment up to 64 KB)
  let eocd = -1
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break }
  }
  if (eocd < 0) throw new Error('not a readable ZIP archive')
  const count = view.getUint16(eocd + 10, true)
  let offset = view.getUint32(eocd + 16, true)
  if (count === 0xffff || offset === 0xffffffff) throw new Error('ZIP64 archives are not supported, please unpack the archive')
  const decoder = new TextDecoder()
  /** @type {Array<{name: string, file: File}>} */
  const files = []
  /** @type {Array<{name: string, reason: string}>} */
  const skipped = []
  for (let n = 0; n < count; n++) {
    if (view.getUint32(offset, true) !== 0x02014b50) throw new Error('not a readable ZIP archive')
    const flags = view.getUint16(offset + 8, true)
    const method = view.getUint16(offset + 10, true)
    const compressedSize = view.getUint32(offset + 20, true)
    const nameLength = view.getUint16(offset + 28, true)
    const extraLength = view.getUint16(offset + 30, true)
    const commentLength = view.getUint16(offset + 32, true)
    const localOffset = view.getUint32(offset + 42, true)
    const name = decoder.decode(buffer.subarray(offset + 46, offset + 46 + nameLength))
    offset += 46 + nameLength + extraLength + commentLength
    if (name.endsWith('/')) continue
    const parts = name.split('/')
    if (parts.includes('..') || name.startsWith('/')) { skipped.push({ name, reason: 'invalid path' }); continue }
    if (parts.some(part => part === '__MACOSX' || part.startsWith('.'))) { skipped.push({ name, reason: 'hidden or system file' }); continue }
    if (extension(name) === 'zip') { skipped.push({ name, reason: 'nested archives are not unpacked' }); continue }
    if (!isImageName(name)) { skipped.push({ name, reason: 'not an image' }); continue }
    if (flags & 0x1) throw new Error(`${name}: encrypted entries are not supported`)
    const localNameLength = view.getUint16(localOffset + 26, true)
    const localExtraLength = view.getUint16(localOffset + 28, true)
    const start = localOffset + 30 + localNameLength + localExtraLength
    const data = buffer.slice(start, start + compressedSize)
    let content
    if (method === 0) {
      content = new Blob([data])
    } else if (method === 8) {
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
      content = await new Response(stream).blob()
    } else {
      skipped.push({ name, reason: 'unsupported compression' })
      continue
    }
    files.push({ name, file: new File([content], parts[parts.length - 1]) })
  }
  return { files, skipped }
}

const TEMPLATE = `
<style>
  :host { display: block; font: inherit; color: inherit; --pte-accent: #0b6bcb; --pte-border: #c9ced6; --pte-muted: #6b7280; }
  .drop { border: 2px dashed var(--pte-border); border-radius: 6px; padding: 1em; text-align: center; color: var(--pte-muted); cursor: pointer; }
  .drop.over { border-color: var(--pte-accent); background: rgba(11, 107, 203, 0.06); }
  .drop button { font: inherit; }
  .bar { display: flex; flex-wrap: wrap; gap: 0.5em 1em; align-items: center; margin: 0.75em 0; }
  .bar .count { margin-right: auto; font-weight: 600; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(9.5em, 1fr)); gap: 0.75em; }
  .page { border: 1px solid var(--pte-border); border-radius: 6px; padding: 0.4em; background: #fff; display: flex; flex-direction: column; gap: 0.3em; }
  .page.dragging { opacity: 0.4; }
  .page.target { outline: 2px solid var(--pte-accent); }
  .thumb { height: 8em; display: flex; align-items: center; justify-content: center; overflow: hidden; background: #f3f4f6; border-radius: 4px; }
  .thumb img { max-width: 100%; max-height: 100%; transition: transform 0.15s; }
  .thumb .placeholder { color: var(--pte-muted); font-size: 0.85em; text-transform: uppercase; transition: transform 0.15s; }
  .name { font-size: 0.75em; color: var(--pte-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .label { display: flex; align-items: center; gap: 0.3em; font-size: 0.85em; }
  .label input { width: 100%; min-width: 0; font: inherit; padding: 0.1em 0.3em; }
  .actions { display: flex; justify-content: space-between; }
  .actions button { font: inherit; font-size: 0.85em; padding: 0.1em 0.4em; cursor: pointer; background: none; border: 1px solid transparent; border-radius: 4px; }
  .actions button:hover:not(:disabled) { border-color: var(--pte-border); }
  .messages { color: #b42318; font-size: 0.85em; }
  .messages:empty { display: none; }
  [hidden] { display: none !important; }
</style>
<div class="drop" part="drop-zone" tabindex="0" role="button">
  Drop photographs or a ZIP archive here, or <button type="button" class="choose">choose files</button>
  <input type="file" multiple hidden>
</div>
<div class="messages" part="messages" role="alert"></div>
<div class="bar" part="toolbar" hidden>
  <span class="count"></span>
  <label>Page labels
    <select class="scheme">
      <option value="recto-verso">1r, 1v, 2r, 2v …</option>
      <option value="numbers">1, 2, 3 …</option>
      <option value="none">none (page numbers)</option>
    </select>
  </label>
  <button type="button" class="apply-scheme" title="Relabel all pages with the scheme, also labels typed in">Apply scheme</button>
  <button type="button" class="sort" title="Order the pages by file name (natural order)">Sort by name</button>
  <button type="button" class="clear">Remove all</button>
</div>
<div class="grid" part="pages"></div>
`

// a plain class where there is no DOM (e.g. when the helper functions are imported in Node)
const Base = /** @type {typeof HTMLElement} */ (globalThis.HTMLElement ?? class {})

export class PtePhotographs extends Base {
  static observedAttributes = ['label-scheme']

  /** @type {PhotographPage[]} */
  #pages = []
  /** @type {ShadowRoot} */
  #root
  /** @type {number|null} index of the page being dragged */
  #dragIndex = null

  constructor () {
    super()
    this.#root = this.attachShadow({ mode: 'open' })
    this.#root.innerHTML = TEMPLATE
    const drop = /** @type {HTMLElement} */ (this.#root.querySelector('.drop'))
    const input = /** @type {HTMLInputElement} */ (this.#root.querySelector('input[type=file]'))
    input.accept = [...IMAGE_EXTENSIONS.map(ext => `.${ext}`), '.zip', 'image/*'].join(',')
    drop.addEventListener('click', () => input.click())
    drop.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); input.click() } })
    input.addEventListener('change', () => { this.addFiles([...(input.files ?? [])]); input.value = '' })
    drop.addEventListener('dragover', event => { if (this.#dragIndex === null) { event.preventDefault(); drop.classList.add('over') } })
    drop.addEventListener('dragleave', () => drop.classList.remove('over'))
    drop.addEventListener('drop', event => {
      event.preventDefault()
      drop.classList.remove('over')
      if (event.dataTransfer?.files?.length) this.addFiles([...event.dataTransfer.files])
    })
    this.#select('.scheme').addEventListener('change', () => { this.labelScheme = /** @type {LabelScheme} */ (this.#select('.scheme').value) })
    this.#root.querySelector('.apply-scheme')?.addEventListener('click', () => this.applyScheme(true))
    this.#root.querySelector('.sort')?.addEventListener('click', () => this.sortByName())
    this.#root.querySelector('.clear')?.addEventListener('click', () => this.clear())
  }

  /** @param {string} selector @returns {HTMLSelectElement} */
  #select (selector) {
    return /** @type {HTMLSelectElement} */ (this.#root.querySelector(selector))
  }

  attributeChangedCallback () {
    this.#select('.scheme').value = this.labelScheme
    this.applyScheme(false)
  }

  disconnectedCallback () {
    // object URLs are released when the element is removed for good
    for (const page of this.#pages) if (page.preview) URL.revokeObjectURL(page.preview)
  }

  /** @returns {LabelScheme} */
  get labelScheme () {
    const value = this.getAttribute('label-scheme')
    return value === 'numbers' || value === 'none' ? value : 'recto-verso'
  }

  /** @param {LabelScheme} value */
  set labelScheme (value) {
    this.setAttribute('label-scheme', value)
  }

  /**
   * The pages in their order
   * @returns {PhotographPage[]}
   */
  get pages () {
    return this.#pages.map(page => ({ ...page }))
  }

  /**
   * Add files: images in natural order of their names, ZIP archives unpacked
   * @param {File[]} files
   * @returns {Promise<void>}
   */
  async addFiles (files) {
    /** @type {Array<{name: string, file: File}>} */
    const added = []
    /** @type {string[]} */
    const messages = []
    for (const file of files) {
      if (extension(file.name) === 'zip') {
        try {
          const { files: entries, skipped } = await readZip(file)
          entries.sort((a, b) => naturalCompare(a.name, b.name))
          added.push(...entries.map(entry => ({ name: `${file.name}/${entry.name}`, file: entry.file })))
          if (skipped.length) messages.push(`${file.name}: skipped ${skipped.map(s => `${s.name} (${s.reason})`).join(', ')}`)
        } catch (error) {
          messages.push(`${file.name}: ${error instanceof Error ? error.message : String(error)}`)
        }
      } else if (isImageName(file.name)) {
        added.push({ name: file.name, file })
      } else {
        messages.push(`${file.name}: not an image or ZIP archive`)
      }
    }
    added.sort((a, b) => naturalCompare(a.name, b.name))
    for (const { name, file } of added) {
      this.#pages.push({
        file,
        name,
        label: '',
        labelEdited: false,
        rotation: 0,
        preview: PREVIEWABLE.has(extension(name)) && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : null
      })
    }
    this.#showMessages(messages)
    for (const message of messages) this.dispatchEvent(new CustomEvent('error', { detail: { message } }))
    this.applyScheme(false)
  }

  /**
   * Label the pages with the scheme
   * @param {boolean} all - Also the labels that were typed in
   */
  applyScheme (all) {
    const labels = schemeLabels(this.labelScheme, this.#pages.length)
    this.#pages.forEach((page, i) => {
      if (all || !page.labelEdited) {
        page.label = labels[i]
        page.labelEdited = false
      }
    })
    this.#changed()
  }

  /** Order the pages by name, in natural order */
  sortByName () {
    this.#pages.sort((a, b) => naturalCompare(a.name, b.name))
    this.applyScheme(false)
  }

  /** Remove all pages */
  clear () {
    for (const page of this.#pages) if (page.preview) URL.revokeObjectURL(page.preview)
    this.#pages = []
    this.#showMessages([])
    this.#changed()
  }

  /**
   * Move a page
   * @param {number} from
   * @param {number} to
   */
  move (from, to) {
    if (from === to || from < 0 || to < 0 || from >= this.#pages.length || to >= this.#pages.length) return
    const [page] = this.#pages.splice(from, 1)
    this.#pages.splice(to, 0, page)
    this.applyScheme(false)
  }

  /**
   * Rotate a page
   * @param {number} index
   * @param {number} degrees - Clockwise, a multiple of 90
   */
  rotate (index, degrees) {
    const page = this.#pages[index]
    if (!page) return
    page.rotation = (((page.rotation + degrees) % 360) + 360) % 360
    this.#changed()
  }

  /**
   * Remove a page
   * @param {number} index
   */
  remove (index) {
    const [page] = this.#pages.splice(index, 1)
    if (page?.preview) URL.revokeObjectURL(page.preview)
    this.applyScheme(false)
  }

  /**
   * Set the label of a page, as typed in
   * @param {number} index
   * @param {string} label
   */
  setLabel (index, label) {
    const page = this.#pages[index]
    if (!page) return
    page.label = label
    page.labelEdited = true
    this.dispatchEvent(new CustomEvent('change', { detail: { count: this.#pages.length } }))
  }

  /**
   * Append the pages to the form data of `POST /api/v1/files/from-images`: the files (`files`),
   * `order=given`, `labels` (unless the scheme is "none" and no label was typed in) and `rotations`
   * @param {FormData} form
   */
  appendTo (form) {
    for (const page of this.#pages) form.append('files', page.file, page.name.split('/').pop())
    form.set('order', 'given')
    if (this.#pages.some(page => page.label)) form.set('labels', JSON.stringify(this.#pages.map(page => page.label)))
    form.set('rotations', JSON.stringify(this.#pages.map(page => page.rotation)))
  }

  /** @param {string[]} messages */
  #showMessages (messages) {
    const element = /** @type {HTMLElement} */ (this.#root.querySelector('.messages'))
    element.textContent = messages.join('\n')
  }

  #changed () {
    this.#render()
    this.dispatchEvent(new CustomEvent('change', { detail: { count: this.#pages.length } }))
  }

  #render () {
    const grid = /** @type {HTMLElement} */ (this.#root.querySelector('.grid'))
    const bar = /** @type {HTMLElement} */ (this.#root.querySelector('.bar'))
    bar.hidden = this.#pages.length === 0
    const count = /** @type {HTMLElement} */ (this.#root.querySelector('.count'))
    count.textContent = `${this.#pages.length} ${this.#pages.length === 1 ? 'page' : 'pages'}`
    grid.replaceChildren(...this.#pages.map((page, index) => this.#renderPage(page, index)))
  }

  /**
   * @param {PhotographPage} page
   * @param {number} index
   * @returns {HTMLElement}
   */
  #renderPage (page, index) {
    const card = document.createElement('div')
    card.className = 'page'
    card.draggable = true
    card.dataset.index = String(index)
    const thumb = document.createElement('div')
    thumb.className = 'thumb'
    /** @type {HTMLElement} */
    let image
    if (page.preview) {
      const img = document.createElement('img')
      img.src = page.preview
      img.alt = page.name
      image = img
    } else {
      image = document.createElement('span')
      image.className = 'placeholder'
      image.textContent = extension(page.name) || 'image'
    }
    image.style.transform = `rotate(${page.rotation}deg)`
    thumb.append(image)

    const name = document.createElement('div')
    name.className = 'name'
    name.textContent = page.name
    name.title = page.name

    const label = document.createElement('label')
    label.className = 'label'
    label.textContent = `${index + 1}.`
    const input = document.createElement('input')
    input.value = page.label
    input.placeholder = String(index + 1)
    input.setAttribute('aria-label', `Label of page ${index + 1}`)
    input.addEventListener('input', () => this.setLabel(index, input.value))
    label.append(input)

    const actions = document.createElement('div')
    actions.className = 'actions'
    /**
     * @param {string} text
     * @param {string} title
     * @param {() => void} onClick
     * @param {boolean} [disabled]
     */
    const button = (text, title, onClick, disabled = false) => {
      const b = document.createElement('button')
      b.type = 'button'
      b.textContent = text
      b.title = title
      b.setAttribute('aria-label', title)
      b.disabled = disabled
      b.addEventListener('click', onClick)
      return b
    }
    actions.append(
      button('←', 'Move earlier', () => this.move(index, index - 1), index === 0),
      button('↺', 'Rotate left', () => this.rotate(index, -90)),
      button('↻', 'Rotate right', () => this.rotate(index, 90)),
      button('✕', 'Remove', () => this.remove(index)),
      button('→', 'Move later', () => this.move(index, index + 1), index === this.#pages.length - 1)
    )

    card.addEventListener('dragstart', event => {
      this.#dragIndex = index
      card.classList.add('dragging')
      event.dataTransfer?.setData('text/plain', String(index))
    })
    card.addEventListener('dragend', () => { this.#dragIndex = null; card.classList.remove('dragging') })
    card.addEventListener('dragover', event => { if (this.#dragIndex !== null) { event.preventDefault(); card.classList.add('target') } })
    card.addEventListener('dragleave', () => card.classList.remove('target'))
    card.addEventListener('drop', event => {
      if (this.#dragIndex === null) return
      event.preventDefault()
      event.stopPropagation()
      const from = this.#dragIndex
      this.#dragIndex = null
      this.move(from, index)
    })

    card.append(thumb, name, label, actions)
    return card
  }
}

if (globalThis.customElements && !customElements.get('pte-photographs')) customElements.define('pte-photographs', PtePhotographs)
