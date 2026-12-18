/**
 * @registerModule
 */

/**
 * Translation of user-facing strings (#1227, design in docs/history/2026-12/2026-12-16-i18n-design.md).
 *
 * Catalogs are JSON files in the i18next JSON v4 format: nested objects whose leaves are messages,
 * `{{name}}` placeholders, plural forms as `<key>_one`, `<key>_other` etc. (the categories of
 * `Intl.PluralRules`). Each file is one namespace: `app/src/locales/<locale>.json` is `common`,
 * `app/src/plugins/<name>/locales/<locale>.json` is `<name>`. `npm run generate` flattens them into
 * one catalog per locale, `app/src/generated/locales/<locale>.json` (`{ "<namespace>:<a.b.c>": message }`),
 * and lists the locales in `app/src/generated/locales/index.json` (scripts/build/generate-locales.js).
 * The build copies both to `app/dist/locales/`.
 *
 * A key is `<namespace>:<path>`, e.g. `t('toolbar:save.tooltip')`. A message missing in the active
 * locale falls back to its base language (`de` for `de-AT`), then to English, then to the key itself.
 *
 * The locale is chosen once at startup (see `resolveLocale()`); a change of the locale reloads the page,
 * so strings are translated once, when a template is instantiated or when code calls `t()`.
 *
 * Templates mark translatable text with attributes that `translateElement()` resolves when
 * `createFromTemplate()` instantiates them:
 *   `data-i18n="ns:key"`                         sets the element's own text, keeping its child elements
 *   `data-i18n-attr="label=ns:key; title=ns:key2"`  sets attributes, of any name
 *   `data-i18n-params='{"name": "x", "count": 2}'`  placeholder values of these keys (JSON)
 * Text already in the template stays when the key has no message in any locale.
 *
 * The server and the backend plugins have their own catalogs (namespaces `server` and `plugin.<id>`,
 * fastapi_app/lib/i18n/), loaded by `initI18n()` through `loadServerCatalog`. Server messages arrive as
 * `{code, params, message}` (fastapi_app/lib/i18n/messages.py); `translateServerMessage()` shows the
 * message of the code and falls back to the English `message`. Backend plugin extensions reach this
 * module with `getDependency('i18n')`.
 */

/** The source locale and last fallback */
export const FALLBACK_LOCALE = 'en'

/** localStorage key of the locale last used in this browser, read before the login */
export const LOCALE_STORAGE_KEY = 'i18n.locale'

/** Key of the user preference with the locale chosen by the user */
export const LOCALE_PREFERENCE_KEY = 'i18n.locale'

/**
 * Flat catalog of one locale
 * @typedef {Record<string, string>} FlatCatalog
 */

/**
 * Nested catalog as written in the JSON files
 * @typedef {{ [key: string]: string | NestedCatalog }} NestedCatalog
 */

/**
 * Parameters of a message: values for `{{name}}` placeholders; a numeric `count` selects the plural form
 * @typedef {Record<string, string | number | boolean | null | undefined>} MessageParams
 */

/** @type {Map<string, FlatCatalog>} */
const catalogs = new Map()

/** @type {Map<string, Intl.PluralRules>} */
const pluralRules = new Map()

/** @type {string[]} */
let availableLocales = [FALLBACK_LOCALE]

let activeLocale = FALLBACK_LOCALE

/** Keys reported as missing, so that each is reported once */
const reportedMissing = new Set()

/**
 * Flatten a nested catalog into `<namespace>:<path>` keys.
 * @param {string} namespace
 * @param {NestedCatalog} catalog
 * @param {string} [source] - File name for error messages
 * @returns {FlatCatalog}
 * @throws {Error} if a leaf is not a string or a key contains `:`
 */
export function flattenCatalog(namespace, catalog, source = namespace) {
  /** @type {FlatCatalog} */
  const flat = {}
  /**
   * @param {NestedCatalog} node
   * @param {string} prefix
   */
  const walk = (node, prefix) => {
    for (const [key, value] of Object.entries(node)) {
      if (key.includes(':')) throw new Error(`${source}: key "${prefix}${key}" contains ":"`)
      const path = prefix + key
      if (typeof value === 'string') {
        flat[`${namespace}:${path}`] = value
      } else if (value && typeof value === 'object' && !Array.isArray(value)) {
        walk(value, path + '.')
      } else {
        throw new Error(`${source}: the value of "${path}" must be a string or an object`)
      }
    }
  }
  walk(catalog, '')
  return flat
}

/**
 * Add messages to the catalog of a locale; later messages replace earlier ones with the same key.
 * @param {string} locale
 * @param {FlatCatalog} catalog
 */
export function addCatalog(locale, catalog) {
  catalogs.set(locale, { ...catalogs.get(locale), ...catalog })
}

/**
 * Remove all catalogs and reset the locale (for tests).
 */
export function resetCatalogs() {
  catalogs.clear()
  reportedMissing.clear()
  availableLocales = [FALLBACK_LOCALE]
  activeLocale = FALLBACK_LOCALE
}

/**
 * The base language of a locale: `de` for `de-AT`, `zh` for `zh-Hans-CN`.
 * @param {string} locale
 * @returns {string}
 */
export function baseLanguage(locale) {
  return locale.split('-')[0]
}

/**
 * Choose the locale to use: the first candidate that is available, compared case-insensitively;
 * a candidate whose base language is available selects that (`de-AT` -> `de`).
 * Empty and missing candidates are skipped.
 * @param {ReadonlyArray<string | null | undefined>} candidates - In order of precedence
 * @param {ReadonlyArray<string>} available - Locales that have a catalog
 * @param {string} [fallback]
 * @returns {string}
 */
export function resolveLocale(candidates, available, fallback = FALLBACK_LOCALE) {
  const byLowerCase = new Map(available.map(locale => [locale.toLowerCase(), locale]))
  for (const candidate of candidates) {
    if (!candidate) continue
    const lower = candidate.toLowerCase()
    const match = byLowerCase.get(lower) ?? byLowerCase.get(baseLanguage(lower))
    if (match) return match
  }
  return fallback
}

/**
 * The locales to look a message up in, in order: the active locale, its base language, English.
 * @param {string} locale
 * @returns {string[]}
 */
function lookupChain(locale) {
  return [...new Set([locale, baseLanguage(locale), FALLBACK_LOCALE])]
}

/**
 * @param {string} locale
 * @returns {Intl.PluralRules}
 */
function getPluralRules(locale) {
  let rules = pluralRules.get(locale)
  if (!rules) {
    rules = new Intl.PluralRules(locale)
    pluralRules.set(locale, rules)
  }
  return rules
}

/**
 * Find the message of a key, or null.
 * @param {string} key
 * @param {MessageParams} params
 * @param {string} locale
 * @returns {string | null}
 */
function findMessage(key, params, locale) {
  const count = params.count
  for (const candidate of lookupChain(locale)) {
    const catalog = catalogs.get(candidate)
    if (!catalog) continue
    if (typeof count === 'number') {
      const plural = catalog[`${key}_${getPluralRules(candidate).select(count)}`] ?? catalog[`${key}_other`]
      if (plural !== undefined) return plural
    }
    const message = catalog[key]
    if (message !== undefined) return message
  }
  return null
}

/**
 * Replace `{{name}}` placeholders; placeholders without a value stay as they are.
 * @param {string} message
 * @param {MessageParams} params
 * @returns {string}
 */
export function interpolate(message, params) {
  return message.replace(/\{\{\s*(\w+)\s*\}\}/g, (match, name) => {
    const value = params[name]
    return value === undefined || value === null ? match : String(value)
  })
}

/**
 * Whether a key has a message in the active locale or one of its fallbacks.
 * @param {string} key
 * @returns {boolean}
 */
export function hasTranslation(key) {
  return findMessage(key, {}, activeLocale) !== null || findMessage(`${key}_other`, {}, activeLocale) !== null
}

/**
 * Translate a key into the active locale.
 * @param {string} key - `<namespace>:<path>`
 * @param {MessageParams} [params] - Placeholder values; a numeric `count` selects the plural form
 * @returns {string} The message, or the key if no locale has one
 */
export function t(key, params = {}) {
  const message = findMessage(key, params, activeLocale)
  if (message === null) {
    if (!reportedMissing.has(key)) {
      reportedMissing.add(key)
      console.warn(`i18n: no message for "${key}"`)
    }
    return key
  }
  return interpolate(message, params)
}

/**
 * The active locale.
 * @returns {string}
 */
export function getLocale() {
  return activeLocale
}

/**
 * The locales that have a catalog.
 * @returns {string[]}
 */
export function getAvailableLocales() {
  return [...availableLocales]
}

/**
 * Set the list of locales that have a catalog.
 * @param {ReadonlyArray<string>} locales
 */
export function setAvailableLocales(locales) {
  availableLocales = [...new Set([FALLBACK_LOCALE, ...locales])]
}

/**
 * Make a locale the active one and set `<html lang>` (which also selects the locale of the
 * Shoelace components' own strings).
 * @param {string} locale
 */
export function setLocale(locale) {
  activeLocale = locale
  if (typeof document !== 'undefined') document.documentElement.lang = locale
}

/**
 * The locale last used in this browser, or null.
 * @param {Pick<Storage, 'getItem'>} [storage]
 * @returns {string | null}
 */
export function getCachedLocale(storage = globalThis.localStorage) {
  try {
    return storage?.getItem(LOCALE_STORAGE_KEY) ?? null
  } catch {
    return null
  }
}

/**
 * Remember the locale in this browser, for the next start before the login.
 * @param {string} locale
 * @param {Pick<Storage, 'setItem'>} [storage]
 */
export function cacheLocale(locale, storage = globalThis.localStorage) {
  try {
    storage?.setItem(LOCALE_STORAGE_KEY, locale)
  } catch {
    // storage unavailable (private mode): the locale is chosen anew at the next start
  }
}

/**
 * The URL of a file in the generated locales directory: `/src/generated/locales/` in development
 * mode (`?dev`), `/locales/` next to the bundle otherwise (absolute, for pages below `/manual/`).
 * @param {string} file
 * @returns {string}
 */
export function localesUrl(file) {
  const isDev = new URLSearchParams(globalThis.location?.search ?? '').has('dev')
  return (isDev ? '/src/generated/locales/' : '/locales/') + file
}

/**
 * Fetch a JSON file; null if it does not exist.
 * @param {string} url
 * @returns {Promise<any>}
 */
async function fetchJson(url) {
  const response = await fetch(url)
  if (!response.ok) return null
  return response.json()
}

/**
 * Options of `initI18n()`
 * @typedef {object} InitOptions
 * @property {ReadonlyArray<string | null | undefined>} candidates - Requested locales, in order of
 *   precedence (cached locale, instance default, browser languages)
 * @property {(url: string) => Promise<any>} [fetchJson] - Loads a JSON file, null if missing (for tests)
 * @property {(locale: string) => Promise<FlatCatalog | null>} [loadServerCatalog] - Loads the catalog of the
 *   server, the backend plugins and the instance catalogs for a locale (`apiClient.i18nCatalog()`)
 * @property {() => Promise<{locales: string[]} | null>} [loadServerLocales] - Loads the locales known to the
 *   server (`apiClient.i18nLocales()`), which adds those of the backend plugins and of the instance
 *   catalogs to the generated list
 */

/**
 * Load the list of locales and the catalogs of the chosen locale and its fallbacks, then make it
 * the active locale. Without catalogs (e.g. before the first `npm run generate`) every key stays
 * untranslated, and English is active.
 * @param {InitOptions} options
 * @returns {Promise<string>} The active locale
 */
export async function initI18n({ candidates, fetchJson: load = fetchJson, loadServerCatalog, loadServerLocales }) {
  try {
    const index = await load(localesUrl('index.json'))
    setAvailableLocales(Array.isArray(index?.locales) ? index.locales : [])
  } catch (error) {
    console.error('i18n: could not load the list of locales', error)
  }
  if (loadServerLocales) {
    try {
      const server = await loadServerLocales()
      if (Array.isArray(server?.locales)) setAvailableLocales([...availableLocales, ...server.locales])
    } catch (error) {
      console.error('i18n: could not load the list of locales of the server', error)
    }
  }
  const locale = resolveLocale(candidates, availableLocales)
  for (const candidate of lookupChain(locale).filter(l => availableLocales.includes(l))) {
    try {
      const catalog = await load(localesUrl(`${candidate}.json`))
      if (catalog) addCatalog(candidate, catalog)
    } catch (error) {
      console.error(`i18n: could not load the catalog of "${candidate}"`, error)
    }
    if (loadServerCatalog) {
      try {
        const catalog = await loadServerCatalog(candidate)
        if (catalog) addCatalog(candidate, catalog)
      } catch (error) {
        console.error(`i18n: could not load the server catalog of "${candidate}"`, error)
      }
    }
  }
  setLocale(locale)
  return locale
}

/**
 * A message for the user from the server (fastapi_app/lib/i18n/messages.py)
 * @typedef {object} ServerMessage
 * @property {string} code - Catalog key; without `:` a key of the `server` namespace
 * @property {MessageParams} [params] - Placeholder values
 * @property {string} [message] - The English text
 */

/**
 * The catalog key of a server message code: `server:<code>` unless the code names a namespace.
 * @param {string} code
 * @returns {string}
 */
export function serverMessageKey(code) {
  return code.includes(':') ? code : `server:${code}`
}

/**
 * The text of a server message in the active locale: the message of its code, else the English
 * `message`, else the code.
 * @param {ServerMessage} serverMessage
 * @returns {string}
 */
export function translateServerMessage({ code, params = {}, message }) {
  const key = serverMessageKey(code)
  if (hasTranslation(key)) return t(key, params ?? {})
  return message || code
}

/**
 * Parse a `data-i18n-attr` value: `name=key` pairs separated by `;`.
 * @param {string} value
 * @returns {Array<[string, string]>} Attribute name and key
 */
export function parseAttributeKeys(value) {
  /** @type {Array<[string, string]>} */
  const pairs = []
  for (const part of value.split(';')) {
    const index = part.indexOf('=')
    if (index < 1) continue
    const name = part.slice(0, index).trim()
    const key = part.slice(index + 1).trim()
    if (name && key) pairs.push([name, key])
  }
  return pairs
}

/**
 * Replace the text directly inside an element and keep its child elements (e.g. the icon in the
 * `prefix` slot of a button): the first non-blank text node gets the text, other non-blank text
 * nodes are removed; without one, the text is appended.
 * @param {Element} element
 * @param {string} text
 */
function setOwnText(element, text) {
  const textNodes = [...element.childNodes].filter(node => node.nodeType === 3 && node.nodeValue?.trim())
  const [first, ...rest] = textNodes
  if (first) {
    first.nodeValue = text
    rest.forEach(node => node.remove())
  } else {
    element.append(text)
  }
}

/**
 * Translate the text and attributes marked with `data-i18n` and `data-i18n-attr` in an element and
 * its descendants. Marked text without a message in any locale is left as it is.
 * @param {Element | DocumentFragment} root
 */
export function translateElement(root) {
  /** @type {Element[]} */
  const elements = []
  if (root instanceof Element && (root.hasAttribute('data-i18n') || root.hasAttribute('data-i18n-attr'))) {
    elements.push(root)
  }
  elements.push(...root.querySelectorAll('[data-i18n], [data-i18n-attr]'))
  for (const element of elements) {
    const params = parseParams(element.getAttribute('data-i18n-params'))
    const textKey = element.getAttribute('data-i18n')
    if (textKey && hasTranslation(textKey)) setOwnText(element, t(textKey, params))
    const attributeKeys = element.getAttribute('data-i18n-attr')
    if (attributeKeys) {
      for (const [name, key] of parseAttributeKeys(attributeKeys)) {
        if (hasTranslation(key)) element.setAttribute(name, t(key, params))
      }
    }
  }
}

/**
 * The placeholder values of a `data-i18n-params` attribute: a JSON object; empty if missing or
 * invalid.
 * @param {string|null} value
 * @returns {MessageParams}
 */
export function parseParams(value) {
  if (!value) return {}
  try {
    const params = JSON.parse(value)
    return params && typeof params === 'object' && !Array.isArray(params) ? params : {}
  } catch {
    return {}
  }
}

/**
 * Translate marked nodes, e.g. those created from a template; text nodes are skipped.
 * @param {ReadonlyArray<Node>} nodes
 */
export function translateNodes(nodes) {
  for (const node of nodes) {
    if (node instanceof Element) translateElement(node)
  }
}
