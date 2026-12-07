/**
 * Configuration Editor Plugin
 *
 * Provides a visual interface for editing application configuration values.
 * Only accessible to admin users.
 */

/**
 * @import { ToolsMenuContribution } from '../../modules/contributions.js'
 * @import { PluginContext } from '../../modules/plugin-context.js'
 * @import { ApplicationState } from '../../state.js'
 * @import { SlDialog } from '../../ui.js'
 * @import { configEditorDialogPart } from './config-editor-dialog.types.js'
 */

import { Plugin } from '../../modules/plugin-base.js'
import ep from '../../extension-points.js'
import { registerTemplate, createSingleFromTemplate } from '../../modules/ui-system.js'
import { userIsAdmin } from '../../modules/acl-utils.js'
import { notify } from '../../modules/sl-utils.js'
import { createValueEditor, createMaskedValueEditor, applyReadOnlyStyle, validateConfigFormat, CONFIG_METADATA_KEY_RE } from '../../modules/config-value-editor.js'

// Register templates
await registerTemplate('config-editor-dialog', new URL('./config-editor-dialog.html', import.meta.url))
await registerTemplate('config-editor-menu-item', new URL('./config-editor-menu-item.html', import.meta.url))

// Icons used in config-editor templates (needed for build system to include them)
// <sl-icon name="gear"></sl-icon>
// <sl-icon name="search"></sl-icon>
// <sl-icon name="check-circle"></sl-icon>
// <sl-icon name="arrow-counterclockwise"></sl-icon>
// <sl-icon name="pencil"></sl-icon>
// <sl-icon name="eraser"></sl-icon>
// <sl-icon name="trash"></sl-icon>

// Only plugin settings can be deleted (enforced by the backend as well): plugins register their keys
// again with the default value on startup, core settings have no such fallback.
const DELETABLE_KEY_PREFIX = 'plugin.'

class ConfigEditorPlugin extends Plugin {
  /** @param {PluginContext} context */
  constructor(context) {
    super(context, { name: 'config-editor', deps: ['client', 'logger', 'dialog'] })
  }

  static extensionPoints = [ep.tools.menuItems];

  /**
   * Extension point handler for `ep.tools.menuItems`.
   * Called by ToolsPlugin.start(), after all plugins are installed, to collect the "Configuration Editor" entry of the Admin menu (System section).
   * Delegates to {@link ConfigEditorPlugin#getToolsMenuItems}.
   * @returns {ToolsMenuContribution[]}
   */
  [ep.tools.menuItems]() {
    return this.getToolsMenuItems()
  }

  /**
   * The entries of this plugin in the task menus of the toolbar: the "Configuration Editor" entry of the Admin menu (System section).
   * @returns {ToolsMenuContribution[]}
   */
  getToolsMenuItems() {
    return [{ element: this.#menuItem, section: 'admin-system', order: 10 }]
  }

  get #logger() { return this.getDependency('logger') }

  get #dialog() { return this.getDependency('dialog') }

  /** @type {SlDialog & configEditorDialogPart} */
  #dialogUi = null

  /** @type {Record<string, any>} */
  #originalConfig = {}

  /** @type {Record<string, any>} */
  #modifiedConfig = {}

  /** @type {Set<string>} */
  #modifiedKeys = new Set()

  /** @type {string | null} */
  #editingKey = null

  /** @type {HTMLElement | null} */
  #menuItem = null

  /**
   * @param {ApplicationState} _state
   */
  async install(_state) {
    await super.install(_state)
    this.#logger.debug(`Installing plugin "config-editor"`)

    const dialog = createSingleFromTemplate('config-editor-dialog', document.body)
    this.#dialogUi = this.createUi(dialog)
    this.#setupDialogListeners()

    this.#menuItem = createSingleFromTemplate('config-editor-menu-item')
    this.#menuItem.addEventListener('click', () => this.#openDialog())
  }

  async start() {
    this.#menuItem.style.display = userIsAdmin(this.state.user) ? '' : 'none'
  }

  /**
   * @param {any} newUser
   */
  async onUserChange(newUser) {
    if (this.#menuItem) {
      this.#menuItem.style.display = userIsAdmin(newUser) ? '' : 'none'
    }
  }

  /** Set up dialog event listeners */
  #setupDialogListeners() {
    this.#dialogUi.closeBtn.addEventListener('click', () => this.#dialogUi.hide())
    this.#dialogUi.searchInput.addEventListener('input', () => this.#handleSearch())
  }

  /** Open the config editor dialog */
  async #openDialog() {
    try {
      await this.#loadConfig()
      this.#renderConfigList(this.#dialogUi.searchInput.value)
      this.#dialogUi.show()
    } catch (error) {
      this.#logger.error('Failed to open config editor:', String(error))
      notify('Failed to load configuration', 'danger', 'exclamation-octagon')
    }
  }

  /** Load configuration from API */
  async #loadConfig() {
    try {
      const response = await this.getDependency('client').apiClient.configList()
      this.#originalConfig = response || {}
      this.#modifiedConfig = JSON.parse(JSON.stringify(this.#originalConfig))
      this.#modifiedKeys.clear()
      this.#editingKey = null
    } catch (error) {
      this.#logger.error('Failed to load config:', error)
      throw error
    }
  }

  /**
   * Render the config list
   * @param {string} [filterText]
   */
  #renderConfigList(filterText = '') {
    const tbody = this.#dialogUi.configTable.configTableBody

    tbody.innerHTML = ''

    const configKeys = Object.keys(this.#originalConfig)
      .filter(key => key !== 'plugins.disabled') // former plugin manager state, migrated to data/db/plugins-state.json
      .filter(key => !CONFIG_METADATA_KEY_RE.test(key))
      .filter(key => !filterText || (
        key.toLowerCase().includes(filterText.toLowerCase()) ||
        (this.#originalConfig[`${key}.description`] || '').toLowerCase().includes(filterText.toLowerCase())
      ))
      .sort()

    if (configKeys.length === 0) {
      tbody.innerHTML = '<tr><td colspan="4" style="padding: 2rem; text-align: center; color: var(--sl-color-neutral-500);">No configuration entries found</td></tr>'
      return
    }

    configKeys.forEach(key => {
      const row = this.#createConfigRow(key)
      tbody.appendChild(row)
    })
  }

  /**
   * Create a config table row
   * @param {string} key
   * @returns {HTMLTableRowElement}
   */
  #createConfigRow(key) {
    const value = this.#modifiedConfig[key]
    const isModified = this.#modifiedKeys.has(key)
    const isEditing = this.#editingKey === key

    const valuesKey = `${key}.values`
    const allowedValues = this.#originalConfig[valuesKey]

    const row = document.createElement('tr')
    row.dataset.key = key
    row.style.cssText = `
      border-bottom: 1px solid var(--sl-color-neutral-200);
      background: ${isModified ? 'var(--sl-color-warning-50)' : 'white'};
    `
    row.addEventListener('mouseenter', () => {
      if (!isModified) row.style.background = 'var(--sl-color-neutral-50)'
    })
    row.addEventListener('mouseleave', () => {
      if (!isModified) row.style.background = 'white'
    })

    const nameCell = document.createElement('td')
    nameCell.style.cssText = 'padding: 0.5rem; font-family: monospace; font-size: 0.85em; word-break: break-word;'
    nameCell.textContent = key
    row.appendChild(nameCell)

    const descriptionCell = document.createElement('td')
    descriptionCell.style.cssText = 'padding: 0.5rem; font-size: 0.8em; color: var(--sl-color-neutral-600); white-space: normal; word-wrap: break-word; vertical-align: top; max-width: 200px;'
    descriptionCell.textContent = this.#originalConfig[`${key}.description`] || ''
    row.appendChild(descriptionCell)

    const valueCell = document.createElement('td')
    valueCell.style.cssText = 'padding: 0.5rem;'
    const isReadOnly = !isEditing && !isModified
    const { container, setReadOnly } = this.#createValueEditor(key, value, allowedValues, isReadOnly)
    valueCell.appendChild(container)
    if (setReadOnly) {
      requestAnimationFrame(() => setReadOnly(isReadOnly))
    }
    valueCell.addEventListener('dblclick', () => {
      if (!isEditing && !isModified) {
        this.#enableEditing(key)
      }
    })
    row.appendChild(valueCell)

    const actionsCell = document.createElement('td')
    actionsCell.style.cssText = 'padding: 0.5rem; text-align: center;'

    const editBtn = document.createElement('sl-icon-button')
    if (isEditing || isModified) {
      editBtn.setAttribute('name', 'check-circle')
      editBtn.setAttribute('label', 'Save')
      editBtn.style.cssText = 'color: var(--sl-color-success-600);'
      editBtn.addEventListener('click', () => this.#saveValue(key))
    } else {
      editBtn.setAttribute('name', 'pencil')
      editBtn.setAttribute('label', 'Edit')
      editBtn.addEventListener('click', () => this.#enableEditing(key))
    }
    actionsCell.appendChild(editBtn)

    if (isModified || isEditing) {
      const resetBtn = document.createElement('sl-icon-button')
      resetBtn.setAttribute('name', 'arrow-counterclockwise')
      resetBtn.setAttribute('label', 'Reset')
      resetBtn.addEventListener('click', () => this.#resetValue(key))
      actionsCell.appendChild(resetBtn)
    } else {
      const isMasked = this.#originalConfig[`${key}.masked`] === true
      if (isMasked && value === '****') {
        const clearBtn = document.createElement('sl-icon-button')
        clearBtn.setAttribute('name', 'eraser')
        clearBtn.setAttribute('label', 'Clear value')
        clearBtn.title = 'Clear value'
        clearBtn.dataset.action = 'clear'
        clearBtn.addEventListener('click', () => this.#clearValue(key))
        actionsCell.appendChild(clearBtn)
      }
      if (key.startsWith(DELETABLE_KEY_PREFIX)) {
        const deleteBtn = document.createElement('sl-icon-button')
        deleteBtn.setAttribute('name', 'trash')
        deleteBtn.setAttribute('label', 'Delete')
        deleteBtn.title = 'Delete'
        deleteBtn.dataset.action = 'delete'
        deleteBtn.style.cssText = 'color: var(--sl-color-danger-600);'
        deleteBtn.addEventListener('click', () => this.#deleteValue(key))
        actionsCell.appendChild(deleteBtn)
      }
    }

    row.appendChild(actionsCell)

    return row
  }

  /**
   * Create value editor based on type and constraints.
   * Uses a password-style input for masked keys.
   * @param {string} key
   * @param {any} value
   * @param {any[] | undefined} allowedValues
   * @param {boolean} isReadOnly
   * @returns {{container: HTMLElement, setReadOnly?: (readonly: boolean) => void}}
   */
  #createValueEditor(key, value, allowedValues, isReadOnly = true) {
    const isMasked = this.#originalConfig[`${key}.masked`] === true
    if (isMasked) {
      return createMaskedValueEditor(key, value, isReadOnly, (k, v) => this.#handleValueChange(k, v))
    }
    return createValueEditor(
      key, value, allowedValues, isReadOnly,
      (k, v) => this.#handleValueChange(k, v)
    )
  }

  /**
   * @param {string} key
   * @param {any} newValue
   */
  #handleValueChange(key, newValue) {
    this.#modifiedConfig[key] = newValue

    if (JSON.stringify(newValue) !== JSON.stringify(this.#originalConfig[key])) {
      this.#modifiedKeys.add(key)
    } else {
      this.#modifiedKeys.delete(key)
    }

    this.#updateRowState(key)
  }

  /**
   * @param {string} key
   */
  #updateRowState(key) {
    const tbody = this.#dialogUi.configTable.configTableBody
    const row = tbody.querySelector(`tr[data-key="${CSS.escape(key)}"]`)
    if (!row) return

    const isModified = this.#modifiedKeys.has(key)
    row.style.background = isModified ? 'var(--sl-color-warning-50)' : 'white'
  }

  /**
   * @param {string} key
   */
  async #saveValue(key) {
    try {
      let valueToSave = this.#modifiedConfig[key]

      if (valueToSave === '****') {
        notify(`Cannot save placeholder value for ${key}`, 'warning', 'exclamation-triangle')
        return
      }

      const originalType = typeof this.#originalConfig[key]
      if (originalType === 'object' && typeof valueToSave === 'string') {
        try {
          valueToSave = JSON.parse(valueToSave)
        } catch (e) {
          notify(`Invalid JSON for ${key}: ${e.message}`, 'danger', 'exclamation-octagon')
          return
        }
      }

      const format = this.#originalConfig[`${key}.format`]
      const formatError = format ? validateConfigFormat(format, valueToSave) : null
      if (formatError) {
        notify(`Invalid value for ${key}: ${formatError}`, 'warning', 'exclamation-triangle')
        return
      }

      await this.getDependency('client').apiClient.configSet({ key, value: valueToSave })

      // Masked keys must never cache the real value client-side after a save -
      // the placeholder logic in createMaskedValueEditor() only recognizes the
      // literal '****' sentinel as "set", matching what configList()/configGet()
      // return for a masked key. Caching the just-typed plaintext here made the
      // editor show "(not set)" right after a successful save.
      const isMasked = this.#originalConfig[`${key}.masked`] === true
      const cachedValue = isMasked ? '****' : valueToSave

      this.#originalConfig[key] = cachedValue
      this.#modifiedConfig[key] = cachedValue
      this.#modifiedKeys.delete(key)
      this.#editingKey = null

      notify(`Saved ${key}`, 'success', 'check-circle')
      this.#renderConfigList(this.#dialogUi.searchInput.value)
    } catch (error) {
      this.#logger.error('Failed to save config value:', error)
      const errorMessage = error instanceof Error ? error.message : String(error)
      notify(`Failed to save ${key}: ${errorMessage}`, 'danger', 'exclamation-octagon')
    }
  }

  /**
   * Clear a masked value (e.g. a shared API key) by saving an empty string. An empty input cannot be
   * saved in the editor, because it is indistinguishable from "not changed".
   * @param {string} key
   */
  async #clearValue(key) {
    const confirmed = await this.#dialog.confirm(
      `Clear the value of "${key}"? Features that depend on it stop working until a new value is set. If the value comes from an environment variable, it is applied again on the next server start.`,
      'Clear configuration value'
    )
    if (!confirmed) return
    try {
      await this.getDependency('client').apiClient.configSet({ key, value: '' })
      this.#originalConfig[key] = ''
      this.#modifiedConfig[key] = ''
      this.#modifiedKeys.delete(key)
      this.#editingKey = null
      notify(`Cleared ${key}`, 'success', 'check-circle')
      this.#renderConfigList(this.#dialogUi.searchInput.value)
    } catch (error) {
      this.#logger.error('Failed to clear config value:', error)
      notify(`Failed to clear ${key}`, 'danger', 'exclamation-octagon')
    }
  }

  /**
   * Delete a plugin configuration value together with its type, allowed values and description,
   * after a warning.
   * @param {string} key
   */
  async #deleteValue(key) {
    const confirmed = await this.#dialog.confirm(
      `WARNING: Deleting "${key}" can break the plugin that uses it, or the whole application. The key is removed from the configuration together with its type, allowed values and description. The plugin registers it again with its default value (or the environment variable) on the next server start; until then, the setting has no value. Only continue if you know what you are doing. Delete the key?`,
      'Delete configuration value'
    )
    if (!confirmed) return
    try {
      await this.getDependency('client').apiClient.configDelete(key)
      for (const k of [key, `${key}.type`, `${key}.values`, `${key}.description`]) {
        delete this.#originalConfig[k]
        delete this.#modifiedConfig[k]
      }
      this.#modifiedKeys.delete(key)
      this.#editingKey = null
      notify(`Deleted ${key}`, 'success', 'check-circle')
      this.#renderConfigList(this.#dialogUi.searchInput.value)
    } catch (error) {
      this.#logger.error('Failed to delete config value:', error)
      notify(`Failed to delete ${key}`, 'danger', 'exclamation-octagon')
    }
  }

  /**
   * @param {string} key
   */
  #resetValue(key) {
    this.#modifiedConfig[key] = this.#originalConfig[key]
    this.#modifiedKeys.delete(key)
    this.#editingKey = null
    this.#renderConfigList(this.#dialogUi.searchInput.value)
  }

  /**
   * @param {string} key
   */
  #enableEditing(key) {
    this.#editingKey = key
    this.#renderConfigList(this.#dialogUi.searchInput.value)
  }

  #handleSearch() {
    const filterText = this.#dialogUi.searchInput.value
    this.#renderConfigList(filterText)
  }

  /**
   * @param {HTMLElement} element
   * @param {boolean} readonly
   */
  #applyReadOnlyStyle(element, readonly) {
    applyReadOnlyStyle(element, readonly)
  }
}

export default ConfigEditorPlugin
