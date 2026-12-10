/**
 * `<pte-photographs>`: the photographs card of upload pages that build a PDF from images
 * (`POST /api/v1/files/from-images`). A standalone custom element without dependencies, so that
 * plugin pages (iframes, popup windows) can load it from `/components/pte-photographs.js`.
 *
 * - Drop zone and file chooser for images (JPEG, PNG, TIFF, WebP, HEIC, BMP, GIF) and ZIP archives;
 *   ZIP archives are unpacked in the browser, so that their pages can be ordered and labelled too
 * - A table of the pages: thumbnail (formats the browser cannot show, such as HEIC and TIFF, get a
 *   placeholder), file name, pixel and file size, page label
 * - Ordering by dragging the rows or the arrow buttons, "Sort by name" (natural order)
 * - Rotation in steps of 90 degrees, sent along and applied as page rotation, so JPEG data stays unchanged
 * - Page labels from a scheme (1, 2, 3 / 1r, 1v, 2r) or typed in; typed labels are kept until a
 *   scheme button relabels all pages
 * - Styled with the CSS custom properties of the Shoelace theme where the page has one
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
 * @property {number} [width] - Width in pixels, once the thumbnail is loaded
 * @property {number} [height] - Height in pixels, once the thumbnail is loaded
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

/** Icons (Bootstrap Icons, MIT), inline so that the component has no dependencies */
const ICONS = {
  grip: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M7 2a1 1 0 1 1-2 0 1 1 0 0 1 2 0m3 0a1 1 0 1 1-2 0 1 1 0 0 1 2 0M7 5a1 1 0 1 1-2 0 1 1 0 0 1 2 0m3 0a1 1 0 1 1-2 0 1 1 0 0 1 2 0M7 8a1 1 0 1 1-2 0 1 1 0 0 1 2 0m3 0a1 1 0 1 1-2 0 1 1 0 0 1 2 0m-3 3a1 1 0 1 1-2 0 1 1 0 0 1 2 0m3 0a1 1 0 1 1-2 0 1 1 0 0 1 2 0m-3 3a1 1 0 1 1-2 0 1 1 0 0 1 2 0m3 0a1 1 0 1 1-2 0 1 1 0 0 1 2 0"/></svg>',
  up: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M8 15a.5.5 0 0 0 .5-.5V2.707l3.146 3.147a.5.5 0 0 0 .708-.708l-4-4a.5.5 0 0 0-.708 0l-4 4a.5.5 0 1 0 .708.708L7.5 2.707V14.5a.5.5 0 0 0 .5.5"/></svg>',
  down: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M8 1a.5.5 0 0 1 .5.5v11.793l3.146-3.147a.5.5 0 0 1 .708.708l-4 4a.5.5 0 0 1-.708 0l-4-4a.5.5 0 0 1 .708-.708L7.5 13.293V1.5A.5.5 0 0 1 8 1"/></svg>',
  left: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M8 3a5 5 0 1 1-4.546 2.914.5.5 0 0 0-.908-.417A6 6 0 1 0 8 2z"/><path d="M8 4.466V.534a.25.25 0 0 0-.41-.192L5.23 2.308a.25.25 0 0 0 0 .384l2.36 1.966A.25.25 0 0 0 8 4.466"/></svg>',
  right: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M8 3a5 5 0 1 0 4.546 2.914.5.5 0 0 1 .908-.417A6 6 0 1 1 8 2z"/><path d="M8 4.466V.534a.25.25 0 0 1 .41-.192l2.36 1.966c.12.1.12.284 0 .384L8.41 4.658A.25.25 0 0 1 8 4.466"/></svg>',
  remove: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M2.146 2.854a.5.5 0 1 1 .708-.708L8 7.293l5.146-5.147a.5.5 0 0 1 .708.708L8.707 8l5.147 5.146a.5.5 0 0 1-.708.708L8 8.707l-5.146 5.147a.5.5 0 0 1-.708-.708L7.293 8z"/></svg>'
}

/** Label schemes offered as buttons */
const SCHEMES = /** @type {Array<[LabelScheme, string, string]>} */ ([
  ['recto-verso', '1r, 1v, 2r …', 'Label all pages as recto and verso of leaves'],
  ['numbers', '1, 2, 3 …', 'Number all pages'],
  ['none', 'none', 'No page labels: the PDF shows page numbers']
])

/**
 * The styles follow the Shoelace theme of the editor through its CSS custom properties, which
 * reach into the shadow root; the fallbacks are the values of the light theme.
 */
const TEMPLATE = `
<style>
  :host {
    display: block; font: inherit; color: inherit;
    --pte-accent: var(--sl-color-primary-600, #0284c7);
    --pte-accent-bg: var(--sl-color-primary-50, #f0f9ff);
    --pte-border: var(--sl-input-border-color, #d4d4d8);
    --pte-border-light: var(--sl-color-neutral-200, #e4e4e7);
    --pte-muted: var(--sl-color-neutral-500, #71717a);
    --pte-radius: var(--sl-border-radius-medium, 0.25rem);
    --pte-input-bg: var(--sl-input-background-color, #fff);
    --pte-input-color: var(--sl-input-color, #3f3f46);
  }
  [hidden] { display: none !important; }
  svg { width: 1em; height: 1em; display: block; }
  .drop {
    border: 2px dashed var(--pte-border); border-radius: var(--sl-border-radius-large, 0.5rem);
    padding: var(--sl-spacing-large, 1.25rem) var(--sl-spacing-medium, 1rem); text-align: center;
    color: var(--sl-color-neutral-600, #52525b); background: var(--sl-color-neutral-50, #fafafa); cursor: pointer;
    transition: border-color 0.15s, background-color 0.15s;
  }
  .drop:hover, .drop:focus-visible { border-color: var(--sl-color-primary-400, #38bdf8); outline: none; }
  .drop.over { border-color: var(--pte-accent); background: var(--pte-accent-bg); }
  .drop .link { font: inherit; font-weight: var(--sl-font-weight-semibold, 600); color: var(--pte-accent); background: none; border: none; padding: 0; cursor: pointer; }
  .drop .link:hover { text-decoration: underline; }
  .drop .formats { display: block; margin-top: 0.25em; font-size: var(--sl-font-size-small, 0.875rem); color: var(--pte-muted); }
  .messages {
    margin-top: var(--sl-spacing-small, 0.75rem); padding: var(--sl-spacing-x-small, 0.5rem) var(--sl-spacing-small, 0.75rem);
    border: 1px solid var(--sl-color-warning-300, #fcd34d); border-radius: var(--pte-radius);
    background: var(--sl-color-warning-50, #fffbeb); color: var(--sl-color-warning-800, #92400e);
    font-size: var(--sl-font-size-small, 0.875rem); white-space: pre-line;
  }
  .messages:empty { display: none; }
  table { width: 100%; border-collapse: collapse; margin-top: var(--sl-spacing-small, 0.75rem); font-size: var(--sl-font-size-small, 0.875rem); }
  th { text-align: left; font-weight: var(--sl-font-weight-semibold, 600); color: var(--pte-muted); padding: 0.35em 0.5em; border-bottom: 1px solid var(--pte-border-light); }
  td { padding: 0.4em 0.5em; border-bottom: 1px solid var(--pte-border-light); vertical-align: middle; }
  tr.dragging { opacity: 0.4; }
  tr.target td { border-top: 2px solid var(--pte-accent); }
  .grip { color: var(--pte-muted); cursor: grab; width: 1em; }
  .num { color: var(--pte-muted); width: 2em; }
  .thumb { width: 4.5rem; }
  .thumb div { width: 4rem; height: 4rem; display: flex; align-items: center; justify-content: center; }
  .thumb img { max-width: 100%; max-height: 100%; border: 1px solid var(--pte-border-light); transition: transform 0.15s; }
  .thumb .placeholder { font-size: 0.75em; text-transform: uppercase; color: var(--pte-muted); border: 1px solid var(--pte-border-light); border-radius: var(--pte-radius); padding: 1.2em 0.6em; transition: transform 0.15s; }
  .name { word-break: break-all; }
  .size { color: var(--pte-muted); white-space: nowrap; }
  .label { width: 8rem; }
  .label input {
    font: inherit; width: 100%; box-sizing: border-box; height: var(--sl-input-height-small, 1.875rem);
    padding: 0 var(--sl-spacing-x-small, 0.5rem); color: var(--pte-input-color); background: var(--pte-input-bg);
    border: 1px solid var(--pte-border); border-radius: var(--sl-input-border-radius-small, 0.25rem);
  }
  .label input:hover { border-color: var(--sl-input-border-color-hover, #a1a1aa); }
  .label input:focus { outline: none; border-color: var(--sl-input-border-color-focus, #0ea5e9); box-shadow: 0 0 0 var(--sl-focus-ring-width, 3px) var(--sl-input-focus-ring-color, rgb(14 165 233 / 40%)); }
  .actions { white-space: nowrap; text-align: right; width: 1%; }
  .icon {
    display: inline-flex; align-items: center; justify-content: center; width: 1.75rem; height: 1.75rem; padding: 0;
    font-size: 0.95rem; color: var(--sl-color-neutral-600, #52525b); background: none; border: none; border-radius: var(--pte-radius); cursor: pointer;
  }
  .icon:hover:not(:disabled) { color: var(--pte-accent); background: var(--sl-color-neutral-100, #f4f4f5); }
  .icon:focus-visible { outline: var(--sl-focus-ring, solid 3px rgb(2 132 199)); outline-offset: 1px; }
  .icon:disabled { opacity: 0.35; cursor: default; }
  .bar { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sl-spacing-x-small, 0.5rem) var(--sl-spacing-small, 0.75rem); margin-top: var(--sl-spacing-small, 0.75rem); font-size: var(--sl-font-size-small, 0.875rem); color: var(--sl-color-neutral-600, #52525b); }
  .bar .grow { flex: 1; }
  .segmented { display: inline-flex; }
  .btn {
    font: inherit; font-size: var(--sl-button-font-size-small, 0.75rem); font-weight: var(--sl-font-weight-semibold, 600);
    height: var(--sl-input-height-small, 1.875rem); padding: 0 var(--sl-spacing-small, 0.75rem);
    color: var(--sl-color-neutral-700, #3f3f46); background: var(--sl-color-neutral-0, #fff);
    border: 1px solid var(--sl-color-neutral-300, #d4d4d8); border-radius: var(--sl-input-border-radius-small, 0.25rem); cursor: pointer;
  }
  .btn:hover { color: var(--sl-color-primary-700, #0369a1); background: var(--sl-color-primary-50, #f0f9ff); border-color: var(--sl-color-primary-300, #7dd3fc); }
  .btn:focus-visible { outline: var(--sl-focus-ring, solid 3px rgb(2 132 199)); outline-offset: 1px; }
  .segmented .btn { border-radius: 0; margin-left: -1px; }
  .segmented .btn:first-child { border-radius: var(--sl-input-border-radius-small, 0.25rem) 0 0 var(--sl-input-border-radius-small, 0.25rem); margin-left: 0; }
  .segmented .btn:last-child { border-radius: 0 var(--sl-input-border-radius-small, 0.25rem) var(--sl-input-border-radius-small, 0.25rem) 0; }
  .segmented .btn[aria-pressed="true"] { position: relative; color: var(--sl-color-neutral-0, #fff); background: var(--pte-accent); border-color: var(--pte-accent); }
</style>
<div class="drop" part="drop-zone" tabindex="0" role="button">
  Drop photographs or a ZIP archive here, or <button type="button" class="link choose">browse</button>
  <span class="formats">JPEG, PNG, TIFF, HEIC and other image formats, in reading order; drag the rows to change the order</span>
  <input type="file" multiple hidden>
</div>
<div class="messages" part="messages" role="alert"></div>
<table part="pages" hidden>
  <thead><tr><th></th><th>#</th><th>Image</th><th>File</th><th>Size</th><th>Page label</th><th></th></tr></thead>
  <tbody></tbody>
</table>
<div class="bar" part="toolbar" hidden>
  <span>Labels:</span>
  <span class="segmented" role="group" aria-label="Page label scheme"></span>
  <span class="grow">then edit single labels.</span>
  <button type="button" class="btn sort" title="Order the pages by file name (natural order)">Sort by name</button>
  <button type="button" class="btn clear">Remove all</button>
</div>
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
    const segmented = /** @type {HTMLElement} */ (this.#root.querySelector('.segmented'))
    for (const [scheme, text, title] of SCHEMES) {
      const button = Object.assign(document.createElement('button'), { type: 'button', className: 'btn', textContent: text, title })
      button.dataset.scheme = scheme
      button.addEventListener('click', () => { this.labelScheme = scheme; this.applyScheme(true) })
      segmented.append(button)
    }
    this.#root.querySelector('.sort')?.addEventListener('click', () => this.sortByName())
    this.#root.querySelector('.clear')?.addEventListener('click', () => this.clear())
  }

  attributeChangedCallback () {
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
    // a label set from outside (e.g. a loaded draft) must show in the row's input
    const input = /** @type {HTMLInputElement|null} */ (this.#root.querySelector(`tr[data-index="${index}"] td.label input`))
    if (input && input.value !== label) input.value = label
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
    const table = /** @type {HTMLTableElement} */ (this.#root.querySelector('table'))
    const bar = /** @type {HTMLElement} */ (this.#root.querySelector('.bar'))
    table.hidden = bar.hidden = this.#pages.length === 0
    for (const button of this.#root.querySelectorAll('.segmented .btn')) {
      button.setAttribute('aria-pressed', String(/** @type {HTMLElement} */ (button).dataset.scheme === this.labelScheme))
    }
    /** @type {HTMLElement} */ (table.tBodies[0]).replaceChildren(...this.#pages.map((page, index) => this.#renderPage(page, index)))
  }

  /**
   * @param {PhotographPage} page
   * @param {number} index
   * @returns {HTMLTableRowElement}
   */
  #renderPage (page, index) {
    /** @param {string} className @param {...(Node|string)} content @returns {HTMLTableCellElement} */
    const cell = (className, ...content) => {
      const td = document.createElement('td')
      td.className = className
      td.append(...content)
      return td
    }
    const row = document.createElement('tr')
    row.draggable = true
    row.dataset.index = String(index)

    const grip = cell('grip')
    grip.innerHTML = ICONS.grip
    grip.title = 'Drag to change the order'

    const frame = document.createElement('div')
    /** @type {HTMLElement} */
    let image
    if (page.preview) {
      const img = document.createElement('img')
      img.src = page.preview
      img.alt = page.name
      if (!page.width) {
        img.addEventListener('load', () => {
          page.width = img.naturalWidth
          page.height = img.naturalHeight
          size.textContent = describeSize(page)
        }, { once: true })
      }
      image = img
    } else {
      image = document.createElement('span')
      image.className = 'placeholder'
      image.textContent = extension(page.name) || 'image'
    }
    image.style.transform = `rotate(${page.rotation}deg)`
    frame.append(image)

    const name = cell('name', page.name)
    const size = cell('size', describeSize(page))

    const input = document.createElement('input')
    input.value = page.label
    input.placeholder = String(index + 1)
    input.setAttribute('aria-label', `Label of page ${index + 1}`)
    input.addEventListener('input', () => this.setLabel(index, input.value))

    /**
     * @param {string} icon
     * @param {string} title
     * @param {() => void} onClick
     * @param {boolean} [disabled]
     */
    const button = (icon, title, onClick, disabled = false) => {
      const b = document.createElement('button')
      b.type = 'button'
      b.className = 'icon'
      b.innerHTML = ICONS[/** @type {keyof typeof ICONS} */ (icon)]
      b.title = title
      b.setAttribute('aria-label', title)
      b.disabled = disabled
      b.addEventListener('click', onClick)
      return b
    }
    const actions = cell('actions',
      button('up', 'Move up', () => this.move(index, index - 1), index === 0),
      button('down', 'Move down', () => this.move(index, index + 1), index === this.#pages.length - 1),
      button('left', 'Rotate left', () => this.rotate(index, -90)),
      button('right', 'Rotate right', () => this.rotate(index, 90)),
      button('remove', 'Remove', () => this.remove(index))
    )

    row.addEventListener('dragstart', event => {
      this.#dragIndex = index
      row.classList.add('dragging')
      event.dataTransfer?.setData('text/plain', String(index))
    })
    row.addEventListener('dragend', () => { this.#dragIndex = null; row.classList.remove('dragging') })
    row.addEventListener('dragover', event => { if (this.#dragIndex !== null) { event.preventDefault(); row.classList.add('target') } })
    row.addEventListener('dragleave', () => row.classList.remove('target'))
    row.addEventListener('drop', event => {
      if (this.#dragIndex === null) return
      event.preventDefault()
      event.stopPropagation()
      const from = this.#dragIndex
      this.#dragIndex = null
      this.move(from, index)
    })

    row.append(grip, cell('num', String(index + 1)), cell('thumb', frame), name, size, cell('label', input), actions)
    return row
  }
}

/**
 * The size of a page for the table: pixel dimensions (once the thumbnail is loaded) and file size
 * @param {PhotographPage} page
 * @returns {string}
 */
export function describeSize (page) {
  const megabytes = page.file.size / (1024 * 1024)
  const bytes = megabytes >= 0.1 ? `${megabytes.toFixed(1)} MB` : `${Math.max(1, Math.round(page.file.size / 1024))} KB`
  return page.width && page.height ? `${page.width} × ${page.height} · ${bytes}` : bytes
}

if (globalThis.customElements && !customElements.get('pte-photographs')) customElements.define('pte-photographs', PtePhotographs)
