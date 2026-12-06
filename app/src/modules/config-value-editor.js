/**
 * Reusable config value editor factory for Shoelace-based forms.
 *
 * Creates an appropriate input element based on the config value type
 * and any allowed-values constraint. Used by config-editor and rbac-manager plugins.
 */

/**
 * @typedef {{ container: HTMLElement, setReadOnly?: (readonly: boolean) => void, getValue: () => any }} ValueEditorResult
 */

/**
 * @typedef {object} ValueEditorOptions
 * @property {boolean} [commitOnChange] - Call `onChange` for text and number inputs only when the
 *   user commits the value (blur or Enter) instead of on every keystroke. Use it when `onChange`
 *   saves the value or re-renders the editor.
 * @property {(message: string) => void} [onInvalid] - With `commitOnChange`, called instead of `onChange`
 *   when the committed text of an object/array input is not valid JSON.
 */

/**
 * Create a value editor appropriate for the given value and allowed values.
 * @param {string} key - Config key (used for event callbacks)
 * @param {any} value - Current value
 * @param {any[]} [allowedValues] - Optional list of allowed values (renders as sl-select)
 * @param {boolean} [isReadOnly] - Start in read-only mode
 * @param {(key: string, newValue: any) => void} [onChange] - Called when the value changes
 * @param {ValueEditorOptions} [options]
 * @returns {ValueEditorResult}
 */
export function createValueEditor(key, value, allowedValues, isReadOnly = true, onChange = null, options = {}) {
  const container = document.createElement('div')
  container.style.width = '100%'
  // Text inputs report every keystroke (`sl-input`) unless the caller commits
  // the value only when it is complete (`sl-change`: blur or Enter).
  const textEvent = options.commitOnChange ? 'sl-change' : 'sl-input'

  if (allowedValues && Array.isArray(allowedValues)) {
    const select = document.createElement('sl-select')
    select.setAttribute('size', 'small')
    select.value = value
    select.disabled = isReadOnly
    allowedValues.forEach(val => {
      const option = document.createElement('sl-option')
      option.value = val
      option.textContent = val
      select.appendChild(option)
    })
    if (!isReadOnly && onChange) {
      select.addEventListener('sl-change', () => onChange(key, select.value))
    }
    container.appendChild(select)
    return {
      container,
      setReadOnly: (readonly) => { select.disabled = readonly },
      getValue: () => select.value
    }
  }

  const actualType = typeof value

  if (actualType === 'boolean') {
    const checkbox = document.createElement('sl-checkbox')
    checkbox.checked = Boolean(value)
    checkbox.disabled = isReadOnly
    if (!isReadOnly && onChange) {
      checkbox.addEventListener('sl-change', () => onChange(key, checkbox.checked))
    }
    container.appendChild(checkbox)
    return {
      container,
      setReadOnly: (readonly) => { checkbox.disabled = readonly },
      getValue: () => checkbox.checked
    }
  }

  if (actualType === 'number') {
    const input = document.createElement('sl-input')
    input.setAttribute('type', 'number')
    input.setAttribute('size', 'small')
    input.value = value != null ? String(value) : ''
    if (!isReadOnly && onChange) {
      input.addEventListener(textEvent, () => {
        const numValue = parseFloat(input.value)
        onChange(key, isNaN(numValue) ? null : numValue)
      })
    }
    container.appendChild(input)
    return {
      container,
      setReadOnly: (readonly) => { input.readonly = readonly; applyReadOnlyStyle(input, readonly) },
      getValue: () => { const n = parseFloat(input.value); return isNaN(n) ? null : n }
    }
  }

  if (isStringArray(value)) {
    const input = document.createElement('sl-input')
    input.setAttribute('size', 'small')
    input.value = arrayToCommaSeparated(value)
    input.style.fontFamily = 'monospace'
    if (!isReadOnly && onChange) {
      input.addEventListener(textEvent, () => {
        try { onChange(key, commaSeparatedToArray(input.value)) } catch (e) { /* ignore parse errors */ }
      })
    }
    container.appendChild(input)
    return {
      container,
      setReadOnly: (readonly) => { input.readonly = readonly; applyReadOnlyStyle(input, readonly) },
      getValue: () => { try { return commaSeparatedToArray(input.value) } catch { return [] } }
    }
  }

  if (actualType === 'object') {
    const input = document.createElement('sl-input')
    input.setAttribute('size', 'small')
    input.value = JSON.stringify(value)
    input.style.fontFamily = 'monospace'
    if (!isReadOnly && onChange) {
      input.addEventListener(textEvent, () => {
        if (!options.commitOnChange) {
          onChange(key, input.value)
          return
        }
        let parsed
        try {
          parsed = JSON.parse(input.value)
        } catch {
          options.onInvalid?.(`Invalid JSON for "${key}"`)
          return
        }
        onChange(key, parsed)
      })
    }
    container.appendChild(input)
    return {
      container,
      setReadOnly: (readonly) => { input.readonly = readonly; applyReadOnlyStyle(input, readonly) },
      getValue: () => { try { return JSON.parse(input.value) } catch { return input.value } }
    }
  }

  // Default: string input
  const input = document.createElement('sl-input')
  input.setAttribute('size', 'small')
  input.value = value != null ? String(value) : ''
  if (!isReadOnly && onChange) {
    input.addEventListener(textEvent, () => onChange(key, input.value))
  }
  container.appendChild(input)
  return {
    container,
    setReadOnly: (readonly) => { input.readonly = readonly; applyReadOnlyStyle(input, readonly) },
    getValue: () => input.value
  }
}

/**
 * Matches config keys that hold metadata of another key (`key.type`, `key.values`, `key.description`,
 * `key.masked`, `key.format`) instead of a value. Mirrors `METADATA_SUFFIXES` in the backend's
 * `config_utils.py`.
 */
export const CONFIG_METADATA_KEY_RE = /\.(type|values|description|masked|format)$/

/**
 * Check a config value against the value format its key declares in `key.format`, mirroring
 * `validate_config_format()` in the backend. Formats:
 * - `regex-list`: a comma-separated list of double-quoted regular expressions, e.g. `"flash", "^gpt-4"`.
 *   A value without double quotes is one single pattern; an empty value is an empty list.
 * @param {string} format - The format name
 * @param {any} value - The value to check
 * @returns {string|null} An error message, or null if the value matches the format
 */
export function validateConfigFormat(format, value) {
  if (format !== 'regex-list') return `Unknown value format "${format}"`
  if (typeof value !== 'string') return `A ${format} value must be a string`
  const raw = value.trim()
  if (!raw) return null
  let patterns
  if (!raw.includes('"')) {
    patterns = [raw]
  } else if (/^"[^"]*"(\s*,\s*"[^"]*")*$/.test(raw)) {
    patterns = [...raw.matchAll(/"([^"]*)"/g)].map(match => match[1])
  } else {
    return 'Expected a comma-separated list of double-quoted regular expressions, e.g. "flash", "^gpt-4"'
  }
  for (const pattern of patterns) {
    try {
      new RegExp(pattern)
    } catch (error) {
      return `Invalid regular expression "${pattern}": ${error instanceof Error ? error.message : String(error)}`
    }
  }
  return null
}

/**
 * Return the JSON type name of a value, as the backend's config validation names it.
 * @param {any} value
 * @returns {'null'|'array'|'boolean'|'number'|'string'|'object'|'unknown'}
 */
export function getJsonType(value) {
  if (value === null || value === undefined) return 'null'
  if (Array.isArray(value)) return 'array'
  switch (typeof value) {
    case 'boolean': return 'boolean'
    case 'number': return Number.isFinite(value) ? 'number' : 'unknown'
    case 'string': return 'string'
    case 'object': return 'object'
    default: return 'unknown'
  }
}

/**
 * Validate a config override value against the global configuration, mirroring
 * `validate_project_config_override()` in the backend: the key must be a non-masked value key of the
 * global config, the value must be one of `key.values` if declared, have the type `key.type` (or the
 * type of the global value if no type is declared) and match `key.format` if declared.
 * @param {Record<string, any>} globalConfig - Global config including metadata keys (`.type`, `.values`, ...)
 * @param {string} key - Config key
 * @param {any} value - Value to validate
 * @returns {string|null} An error message, or null if the value is valid
 */
export function validateConfigOverride(globalConfig, key, value) {
  if (!key || CONFIG_METADATA_KEY_RE.test(key)) return `"${key}" is not a configuration key`
  if (!(key in globalConfig)) return `Unknown configuration key "${key}"`
  if (globalConfig[`${key}.masked`] === true) return `"${key}" is a secret value and cannot be overridden per project`
  const allowedValues = globalConfig[`${key}.values`]
  if (Array.isArray(allowedValues) && !allowedValues.includes(value)) {
    return `Value ${JSON.stringify(value)} for "${key}" is not one of ${JSON.stringify(allowedValues)}`
  }
  const globalValue = globalConfig[key]
  const requiredType = globalConfig[`${key}.type`] || (globalValue !== null && globalValue !== undefined ? getJsonType(globalValue) : null)
  const actualType = getJsonType(value)
  if (requiredType && actualType !== requiredType) {
    return `Value for "${key}" must be of type ${requiredType}, got ${actualType}`
  }
  const format = globalConfig[`${key}.format`]
  if (format) {
    const formatError = validateConfigFormat(format, value)
    if (formatError) return `Invalid value for "${key}": ${formatError}`
  }
  return null
}

/**
 * Create a password-style editor for masked config values.
 * Shows "****" or "(set but hidden)" as placeholder; never sends the sentinel back on save.
 * @param {string} key - Config key
 * @param {any} currentValue - Current masked value (typically "****" or empty)
 * @param {boolean} [isReadOnly] - Start in read-only mode
 * @param {(key: string, newValue: string) => void} [onChange] - Called on every value change
 * @returns {ValueEditorResult}
 */
export function createMaskedValueEditor(key, currentValue, isReadOnly = true, onChange = null) {
  const container = document.createElement('div')
  container.style.width = '100%'

  const input = document.createElement('sl-input')
  input.setAttribute('type', 'password')
  input.setAttribute('size', 'small')
  // No password-toggle: input.value is always '' (see below), so a reveal
  // icon would only ever toggle visibility of an empty field.
  const isSentinel = currentValue === '****'
  input.setAttribute('placeholder', isSentinel ? '(set but hidden)' : '(not set)')
  input.value = ''

  if (!isReadOnly && onChange) {
    input.addEventListener('sl-input', () => onChange(key, input.value))
  }

  container.appendChild(input)
  return {
    container,
    setReadOnly: (readonly) => { input.readonly = readonly; applyReadOnlyStyle(input, readonly) },
    getValue: () => input.value
  }
}

/** @param {any} value @returns {boolean} */
function isStringArray(value) {
  return Array.isArray(value) && value.length > 0 && value.every(item => typeof item === 'string')
}

/** @param {any[]} arr @returns {string} */
function arrayToCommaSeparated(arr) {
  return arr.map(item => {
    const str = String(item)
    if (str.includes(' ') || str.includes(',')) return `"${str.replace(/"/g, '\\"')}"`
    return str
  }).join(', ')
}

/** @param {string} str @returns {any[]} */
function commaSeparatedToArray(str) {
  const items = []
  let current = ''
  let inQuotes = false
  let escaped = false
  for (let i = 0; i < str.length; i++) {
    const char = str[i]
    if (escaped) { current += char; escaped = false; continue }
    if (char === '\\') { escaped = true; continue }
    if (char === '"') { inQuotes = !inQuotes; continue }
    if (char === ',' && !inQuotes) {
      if (current.trim()) items.push(current.trim())
      current = ''
      continue
    }
    current += char
  }
  if (current.trim()) items.push(current.trim())
  return items
}

/**
 * Apply or remove read-only visual styling from a Shoelace input element.
 * @param {HTMLElement} element
 * @param {boolean} readonly
 */
export function applyReadOnlyStyle(element, readonly) {
  if (readonly) {
    element.style.setProperty('--sl-input-border-width', '0')
    element.style.setProperty('--sl-input-border-color', 'transparent')
    element.style.setProperty('--sl-input-border-color-hover', 'transparent')
    element.style.setProperty('--sl-input-border-color-focus', 'transparent')
    element.style.setProperty('--sl-input-background-color', 'transparent')
    element.style.setProperty('--sl-input-background-color-hover', 'transparent')
    element.style.setProperty('--sl-input-background-color-focus', 'transparent')
    element.style.setProperty('--sl-focus-ring-width', '0')
    element.style.setProperty('--sl-focus-ring-color', 'transparent')
    element.style.setProperty('--sl-input-focus-ring-width', '0')
    element.style.setProperty('--sl-input-focus-ring-color', 'transparent')
    element.style.cursor = 'default'
    element.style.pointerEvents = 'none'
  } else {
    const props = [
      '--sl-input-border-width', '--sl-input-border-color', '--sl-input-border-color-hover',
      '--sl-input-border-color-focus', '--sl-input-background-color', '--sl-input-background-color-hover',
      '--sl-input-background-color-focus', '--sl-focus-ring-width', '--sl-focus-ring-color',
      '--sl-input-focus-ring-width', '--sl-input-focus-ring-color'
    ]
    props.forEach(p => element.style.removeProperty(p))
    element.style.cursor = ''
    element.style.pointerEvents = ''
  }
}
