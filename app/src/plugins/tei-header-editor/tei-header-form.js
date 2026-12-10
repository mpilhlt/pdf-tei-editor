/**
 * Helpers of the header editor dialog that do not touch the UI: locating the elements a field was
 * read from, comparing values and putting the header the server returns into the document.
 *
 * The fields, their values and the writing of changed values come from the server
 * (`apiClient.metadataRead()` / `metadataApply()`), which knows the metadata fields registered for
 * the document's variant (see docs/code-assistant/document-metadata.md).
 */

/**
 * @import { MetadataFieldValue } from '../../modules/api-client-v1.js'
 */

/**
 * The element at an element-child index path below `header` (as in `MetadataFieldState.sources`).
 * @param {Element} header
 * @param {Array<number>} path
 * @returns {Element|null}
 */
export function resolveSourcePath(header, path) {
  /** @type {Element|null} */
  let current = header
  for (const index of path) {
    current = current?.children[index] ?? null
    if (!current) return null
  }
  return current
}

/**
 * A field value without empty entries and surrounding whitespace, `null` when nothing is left.
 * @param {MetadataFieldValue|null|undefined} value
 * @returns {MetadataFieldValue|null}
 */
export function normalizeValue(value) {
  if (value === null || value === undefined) return null
  if (typeof value === 'string') return value.trim() || null
  /** @type {Array<any>} */
  const items = []
  for (const item of value) {
    if (typeof item === 'string') {
      if (item.trim()) items.push(item.trim())
    } else if (item && typeof item === 'object') {
      /** @type {{given?: string, family?: string}} */
      const name = {}
      if (item.given?.trim()) name.given = item.given.trim()
      if (item.family?.trim()) name.family = item.family.trim()
      if (name.given || name.family) items.push(name)
    }
  }
  return items.length ? /** @type {MetadataFieldValue} */ (items) : null
}

/**
 * Whether two field values are the same after {@link normalizeValue}.
 * @param {MetadataFieldValue|null|undefined} a
 * @param {MetadataFieldValue|null|undefined} b
 * @returns {boolean}
 */
export function sameValue(a, b) {
  const na = normalizeValue(a)
  const nb = normalizeValue(b)
  if (na === null || nb === null) return na === nb
  if (typeof na === 'string' || typeof nb === 'string') return na === nb
  if (na.length !== nb.length) return false
  return na.every((item, i) => {
    const other = /** @type {any} */ (nb[i])
    if (typeof item === 'string') return item === other
    return typeof other === 'object' && (item.given ?? '') === (other.given ?? '') && (item.family ?? '') === (other.family ?? '')
  })
}

/**
 * The values that differ from those the dialog opened with.
 * @param {Object<string, MetadataFieldValue|null>} opened
 * @param {Object<string, MetadataFieldValue|null>} current
 * @returns {Object<string, MetadataFieldValue|null>}
 */
export function changedValues(opened, current) {
  /** @type {Object<string, MetadataFieldValue|null>} */
  const changed = {}
  for (const [id, value] of Object.entries(current)) {
    if (!sameValue(opened[id], value)) changed[id] = normalizeValue(value)
  }
  return changed
}

/**
 * Replace the content of `header` with that of the teiHeader in `headerXml`, keeping the element
 * itself (the XML editor maps it to its syntax node).
 * @param {Element} header
 * @param {string} headerXml
 */
export function replaceHeaderContent(header, headerXml) {
  const parsed = new DOMParser().parseFromString(headerXml, 'application/xml')
  const error = parsed.getElementsByTagName('parsererror')[0]
  if (error) throw new Error(`Invalid header returned by the server: ${error.textContent}`)
  const doc = /** @type {Document} */ (header.ownerDocument)
  header.replaceChildren(...[...parsed.documentElement.childNodes].map((node) => doc.importNode(node, true)))
}
