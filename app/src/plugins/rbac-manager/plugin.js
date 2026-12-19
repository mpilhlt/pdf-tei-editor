/**
 * RBAC Manager Plugin
 *
 * Provides visual management interface for Users, Groups, Roles, and Collections.
 * Uses entity-driven architecture for extensibility.
 */

/**
 * @import { ToolsMenuContribution } from '../../modules/contributions.js'
 * @import { PluginContext } from '../../modules/plugin-context.js'
 * @import { ApplicationState } from '../../state.js'
 * @import { SlDialog } from '../../ui.js'
 * @import { rbacManagerDialogPart } from './rbac-manager-dialog.types.js'
 */

import { Plugin } from '../../modules/plugin-base.js'
import { registerTemplate, createSingleFromTemplate } from '../../modules/ui-system.js'
import { getEntitySchema, getEntityTypes } from '../../modules/rbac/entity-schemas.js'
import { renderEntityForm, extractFormData, displayFormErrors, clearFormErrors, noneAvailable } from './form-renderer.js'
import { createEntityManagers, ValidationError } from './entity-manager.js'
import { userIsAdmin } from '../../modules/acl-utils.js'
import { notify } from '../../modules/sl-utils.js'
import { createValueEditor, validateConfigOverride, CONFIG_METADATA_KEY_RE } from '../../modules/config-value-editor.js'
import { createMemberPicker } from './member-picker.js'
import '../../modules/filtered-combobox.js'
import ep from '../../extension-points.js'
import { t } from '../../modules/i18n.js'

/**
 * Extension points invoked after an entity id was renamed or its display label changed,
 * and the field that holds the label.
 * @type {Record<string, {renamed: string, relabeled: string, labelField: string}>}
 */
const ENTITY_CHANGE_ENDPOINTS = {
  user: { renamed: ep.rbac.userRenamed, relabeled: ep.rbac.userRelabeled, labelField: 'fullname' },
  project: { renamed: ep.rbac.projectRenamed, relabeled: ep.rbac.projectRelabeled, labelField: 'name' },
  collection: { renamed: ep.rbac.collectionRenamed, relabeled: ep.rbac.collectionRelabeled, labelField: 'name' }
}

/**
 * Escape a string for use in HTML text
 * @param {string} s
 * @returns {string}
 */
function esc(s) {
  return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
}

// Register templates
await registerTemplate('rbac-manager-dialog', new URL('./rbac-manager-dialog.html', import.meta.url))
await registerTemplate('rbac-manager-menu-item', new URL('./rbac-manager-menu-item.html', import.meta.url))

class RbacManagerPlugin extends Plugin {
  /** @param {PluginContext} context */
  constructor(context) {
    super(context, { name: 'rbac-manager', deps: ['client', 'toolbar', 'logger', 'dialog'], lazyDeps: ['filedata'] })
  }

  static extensionPoints = [ep.tools.menuItems];

  /**
   * Extension point handler for `ep.tools.menuItems`.
   * Called by ToolsPlugin.start(), after all plugins are installed, to collect the "Manage Access & Projects" entry of the Admin menu (Users & access section).
   * Delegates to {@link RbacManagerPlugin#getToolsMenuItems}.
   * @returns {ToolsMenuContribution[]}
   */
  [ep.tools.menuItems]() {
    return this.getToolsMenuItems()
  }

  /**
   * The entries of this plugin in the task menus of the toolbar: the "Manage Access & Projects" entry of the Admin menu (Users & access section).
   * @returns {ToolsMenuContribution[]}
   */
  getToolsMenuItems() {
    return [{ element: this.#menuItem, section: 'admin-access', order: 10 }]
  }

  /** @type {SlDialog & rbacManagerDialogPart} */
  #ui = null

  /** @type {HTMLElement | null} */
  #menuItem = null

  /** @type {Record<string, import('./entity-manager.js').EntityManager>} */
  #entityManagers = {}

  /** @type {string} */
  #currentEntityType = 'user'

  /** @type {string | null} */
  #selectedEntityId = null

  /** @type {boolean} */
  #isNewEntity = false

  /** @type {Record<string, any[]>} */
  #optionsData = {}

  /** @type {Record<string, any>} */
  #collectionConfig = {}

  /** @type {Record<string, any>} */
  #globalConfigData = {}

  /**
   * @param {ApplicationState} _state
   */
  async install(_state) {
    await super.install(_state)
    const logger = this.getDependency('logger')
    logger.debug(`Installing plugin "rbac-manager"`)

    this.#ui = this.createUi(createSingleFromTemplate('rbac-manager-dialog', document.body))
    this.#entityManagers = createEntityManagers(this.getDependency('client').apiClient)
    this.#setupDialogListeners()

    this.#menuItem = createSingleFromTemplate('rbac-manager-menu-item')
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
    const dialog = this.#ui

    dialog.querySelector('[name="closeBtn"]').addEventListener('click', () => dialog.hide())

    dialog.querySelector('[name="addConfigKeyBtn"]').addEventListener('click', () => {
      if (this.#currentEntityType === 'project' && this.#selectedEntityId) {
        this.#addCollectionConfigRow()
      }
    })

    dialog.querySelector('[name="tabUser"]').addEventListener('click', () => this.#switchTab('user'))
    dialog.querySelector('[name="tabProject"]').addEventListener('click', () => this.#switchTab('project'))
    dialog.querySelector('[name="tabGroup"]').addEventListener('click', () => this.#switchTab('group'))
    dialog.querySelector('[name="tabRole"]').addEventListener('click', () => this.#switchTab('role'))
    dialog.querySelector('[name="tabCollection"]').addEventListener('click', () => this.#switchTab('collection'))

    dialog.querySelector('[name="addEntityBtn"]').addEventListener('click', () => this.#createNewEntity())
    dialog.querySelector('[name="saveBtn"]').addEventListener('click', () => this.#saveEntity())
    dialog.querySelector('[name="deleteBtn"]').addEventListener('click', () => this.#deleteEntity())
    dialog.querySelector('[name="searchInput"]').addEventListener('input', e => this.#handleSearch(e))

    const formActions = dialog.contentArea.formPanel.formHeader.formActions
    formActions.renameBtn.addEventListener('click', () => this.#openRenameDialog())
    const renameDialog = dialog.renameDialog
    renameDialog.renameCancelBtn.addEventListener('click', () => renameDialog.hide())
    renameDialog.renameConfirmBtn.addEventListener('click', () => this.#renameEntity())
    renameDialog.renameInput.addEventListener('keydown', event => {
      if (event.key === 'Enter') this.#renameEntity()
    })
    // Keep the closing of the nested rename dialog from closing the main dialog
    renameDialog.addEventListener('sl-hide', event => event.stopPropagation())
    renameDialog.addEventListener('sl-after-hide', event => event.stopPropagation())
  }

  /** Open the RBAC manager dialog */
  async #openDialog() {
    const dialog = this.#ui

    try {
      await this.#loadAllEntities()
      dialog.show()
      await this.#switchTab('user')
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error)
      this.getDependency('logger').error(`Failed to open RBAC manager: ${errorMessage}`)
      notify(t('rbac-manager:load_failed'), 'danger')
    }
  }

  /** Load all entities from server */
  async #loadAllEntities() {
    const promises = []

    for (const entityType of getEntityTypes()) {
      promises.push(
        this.#entityManagers[entityType].loadAll().catch(err => {
          const errorMessage = err instanceof Error ? err.message : String(err)
          this.getDependency('logger').warn(`Failed to load ${entityType}s: ${errorMessage}`)
          return []
        })
      )
    }

    await Promise.all(promises)

    // Load global config for project config key suggestions
    try {
      const configResponse = await this.getDependency('client').apiClient.configList()
      this.#globalConfigData = configResponse || {}
    } catch (err) {
      this.getDependency('logger').warn(`Failed to load global config: ${err}`)
    }

    this.#optionsData = {
      project: this.#entityManagers.project.getAll(),
      user: this.#entityManagers.user.getAll(),
      group: this.#entityManagers.group.getAll(),
      role: this.#entityManagers.role.getAll(),
      collection: this.#entityManagers.collection.getAll()
    }
  }

  /**
   * Switch to a different entity type tab
   * @param {string} entityType
   */
  async #switchTab(entityType) {
    const dialog = this.#ui

    this.#currentEntityType = entityType
    this.#selectedEntityId = null
    this.#isNewEntity = false

    const tabs = dialog.querySelectorAll('[name^="tab"]')
    tabs.forEach(tab => {
      if (tab.dataset.entityType === entityType) {
        tab.variant = 'primary'
      } else {
        tab.variant = 'default'
      }
    })

    const configSection = this.#ui.querySelector('[name="entityConfigSection"]')
    if (configSection) configSection.style.display = 'none'

    const membersSection = this.#ui.querySelector('[name="groupMembersSection"]')
    if (membersSection) membersSection.style.display = 'none'

    const projectMembersSection = this.#ui.querySelector('[name="projectMembersSection"]')
    if (projectMembersSection) projectMembersSection.style.display = 'none'

    const projectCollectionsSection = this.#ui.querySelector('[name="projectCollectionsSection"]')
    if (projectCollectionsSection) projectCollectionsSection.style.display = 'none'

    const userGroupsSection = this.#ui.querySelector('[name="userGroupsSection"]')
    if (userGroupsSection) userGroupsSection.style.display = 'none'

    const userProjectsSection = this.#ui.querySelector('[name="userProjectsSection"]')
    if (userProjectsSection) userProjectsSection.style.display = 'none'

    this.#renderEntityList()
    this.#showEmptyState()
  }

  /**
   * Render the entity list for current entity type
   * @param {string} [searchTerm]
   */
  #renderEntityList(searchTerm = '') {
    const dialog = this.#ui

    const schema = getEntitySchema(this.#currentEntityType)
    if (!schema) return

    dialog.querySelector('[name="entityListTitle"]').textContent = schema.label

    let entities = this.#entityManagers[this.#currentEntityType].getAll()

    if (searchTerm) {
      const term = searchTerm.toLowerCase()
      entities = entities.filter(entity => {
        const idValue = entity[schema.idField]
        const nameValue = entity.name || entity.roleName || entity.fullname || ''
        return (
          idValue?.toLowerCase().includes(term) ||
          nameValue?.toLowerCase().includes(term)
        )
      })
    }

    const entityListEl = dialog.querySelector('[name="entityList"]')
    entityListEl.innerHTML = ''

    if (entities.length === 0) {
      const emptyMessage = document.createElement('div')
      emptyMessage.style.color = 'var(--sl-color-neutral-500)'
      emptyMessage.style.fontStyle = 'italic'
      emptyMessage.style.padding = '1rem'
      emptyMessage.textContent = searchTerm ? t('rbac-manager:no_matches') : noneAvailable(this.#currentEntityType)
      entityListEl.appendChild(emptyMessage)
      return
    }

    entities.forEach(entity => {
      const item = document.createElement('div')
      item.className = 'entity-list-item'
      item.style.padding = '0.5rem'
      item.style.cursor = 'pointer'
      item.style.borderRadius = 'var(--sl-border-radius-small)'
      item.style.marginBottom = '0.25rem'
      item.dataset.entityId = entity[schema.idField]

      if (this.#selectedEntityId === entity[schema.idField]) {
        item.style.backgroundColor = 'var(--sl-color-primary-100)'
      }

      const idSpan = document.createElement('div')
      idSpan.style.fontWeight = '600'
      idSpan.style.fontSize = '0.875rem'
      idSpan.textContent = entity[schema.idField]

      const nameSpan = document.createElement('div')
      nameSpan.style.fontSize = '0.75rem'
      nameSpan.style.color = 'var(--sl-color-neutral-600)'
      nameSpan.textContent = entity.name || entity.roleName || entity.fullname || ''

      item.appendChild(idSpan)
      if (nameSpan.textContent) {
        item.appendChild(nameSpan)
      }

      item.addEventListener('mouseenter', () => {
        if (this.#selectedEntityId !== entity[schema.idField]) {
          item.style.backgroundColor = 'var(--sl-color-neutral-100)'
        }
      })
      item.addEventListener('mouseleave', () => {
        if (this.#selectedEntityId !== entity[schema.idField]) {
          item.style.backgroundColor = ''
        }
      })

      item.addEventListener('click', () => this.#selectEntity(entity[schema.idField]))

      entityListEl.appendChild(item)
    })
  }

  /**
   * Select an entity from the list
   * @param {string} entityId
   */
  #selectEntity(entityId) {
    this.#selectedEntityId = entityId
    this.#isNewEntity = false
    this.#renderEntityList()
    this.#showEntityForm()
  }

  /** Create a new entity */
  #createNewEntity() {
    this.#selectedEntityId = null
    this.#isNewEntity = true
    this.#showEntityForm()
  }

  /** Show the entity form for selected or new entity */
  #showEntityForm() {
    const dialog = this.#ui

    const schema = getEntitySchema(this.#currentEntityType)
    if (!schema) return

    const formContainer = dialog.querySelector('[name="formContainer"]')

    const emptyState = formContainer.querySelector('[name="emptyState"]')
    if (emptyState) {
      emptyState.style.display = 'none'
    }

    const existingForms = formContainer.querySelectorAll('form')
    existingForms.forEach(form => form.remove())

    const formTitle = dialog.querySelector('[name="formTitle"]')
    if (this.#isNewEntity) {
      formTitle.textContent = t('rbac-manager:form.new', { type: schema.singularLabel })
    } else {
      formTitle.textContent = t('rbac-manager:form.edit', { type: schema.singularLabel, id: this.#selectedEntityId })
    }

    dialog.querySelector('[name="saveBtn"]').disabled = false
    dialog.querySelector('[name="deleteBtn"]').disabled = this.#isNewEntity
    dialog.contentArea.formPanel.formHeader.formActions.renameBtn.style.display =
      schema.renamable && !this.#isNewEntity ? '' : 'none'

    let entityData = {}
    if (!this.#isNewEntity && this.#selectedEntityId) {
      const entity = this.#entityManagers[this.#currentEntityType].findById(this.#selectedEntityId)
      if (entity) {
        entityData = { ...entity }
      }
    }

    const form = renderEntityForm(this.#currentEntityType, entityData, this.#optionsData, this.#isNewEntity)
    const firstSection = formContainer.querySelector('[name="entityConfigSection"], [name="groupMembersSection"], [name="projectMembersSection"], [name="userGroupsSection"]')
    formContainer.insertBefore(form, firstSection)

    if (this.#currentEntityType === 'project' && !this.#isNewEntity && this.#selectedEntityId) {
      this.#loadAndRenderCollectionConfig(this.#selectedEntityId)
    } else {
      const section = this.#ui.querySelector('[name="entityConfigSection"]')
      if (section) section.style.display = 'none'
    }

    if (this.#currentEntityType === 'group' && !this.#isNewEntity && this.#selectedEntityId) {
      this.#renderGroupMembersWidget(this.#selectedEntityId)
    } else {
      const section = this.#ui.querySelector('[name="groupMembersSection"]')
      if (section) section.style.display = 'none'
    }

    if (this.#currentEntityType === 'project' && !this.#isNewEntity && this.#selectedEntityId) {
      this.#renderProjectMembersSection(this.#selectedEntityId)
    } else {
      const section = this.#ui.querySelector('[name="projectMembersSection"]')
      if (section) section.style.display = 'none'
    }

    if (this.#currentEntityType === 'project' && !this.#isNewEntity && this.#selectedEntityId) {
      this.#renderProjectCollectionsSection(this.#selectedEntityId)
    } else {
      const section = this.#ui.querySelector('[name="projectCollectionsSection"]')
      if (section) section.style.display = 'none'
    }

    if (this.#currentEntityType === 'user' && !this.#isNewEntity && this.#selectedEntityId) {
      this.#renderUserGroupsSection(this.#selectedEntityId)
    } else {
      const section = this.#ui.querySelector('[name="userGroupsSection"]')
      if (section) section.style.display = 'none'
    }

    if (this.#currentEntityType === 'user' && !this.#isNewEntity && this.#selectedEntityId) {
      this.#renderUserProjectsSection(this.#selectedEntityId)
    } else {
      const section = this.#ui.querySelector('[name="userProjectsSection"]')
      if (section) section.style.display = 'none'
    }
  }

  /** Show empty state (no entity selected) */
  #showEmptyState() {
    const dialog = this.#ui

    const formContainer = dialog.querySelector('[name="formContainer"]')

    let emptyState = formContainer.querySelector('[name="emptyState"]')
    if (!emptyState) {
      emptyState = document.createElement('div')
      emptyState.setAttribute('name', 'emptyState')
      emptyState.style.display = 'flex'
      emptyState.style.flexDirection = 'column'
      emptyState.style.alignItems = 'center'
      emptyState.style.justifyContent = 'center'
      emptyState.style.height = '100%'
      emptyState.style.color = 'var(--sl-color-neutral-500)'
      emptyState.innerHTML = `
        <sl-icon name="inbox" style="font-size: 3rem; margin-bottom: 1rem;"></sl-icon>
        <p style="margin: 0;"></p>
      `
      emptyState.querySelector('p').textContent = t('rbac-manager:empty_state')
      formContainer.appendChild(emptyState)
    } else {
      emptyState.style.display = 'flex'
    }

    const forms = formContainer.querySelectorAll('form')
    forms.forEach(form => form.remove())

    dialog.querySelector('[name="formTitle"]').textContent = t('rbac-manager:select_item')
    dialog.querySelector('[name="saveBtn"]').disabled = true
    dialog.querySelector('[name="deleteBtn"]').disabled = true
    dialog.contentArea.formPanel.formHeader.formActions.renameBtn.style.display = 'none'

    const configSection = dialog.querySelector('[name="entityConfigSection"]')
    if (configSection) configSection.style.display = 'none'

    const membersSection = dialog.querySelector('[name="groupMembersSection"]')
    if (membersSection) membersSection.style.display = 'none'

    const projectMembersSection = dialog.querySelector('[name="projectMembersSection"]')
    if (projectMembersSection) projectMembersSection.style.display = 'none'

    const projectCollectionsSection = dialog.querySelector('[name="projectCollectionsSection"]')
    if (projectCollectionsSection) projectCollectionsSection.style.display = 'none'

    const userGroupsSection = dialog.querySelector('[name="userGroupsSection"]')
    if (userGroupsSection) userGroupsSection.style.display = 'none'

    const userProjectsSection = dialog.querySelector('[name="userProjectsSection"]')
    if (userProjectsSection) userProjectsSection.style.display = 'none'
  }

  /** Save entity (create or update) */
  async #saveEntity() {
    const dialog = this.#ui

    const form = dialog.querySelector('[name="formContainer"]').querySelector('form')
    if (!form) return

    try {
      const data = extractFormData(form)
      clearFormErrors(form)

      if (this.#isNewEntity) {
        await this.#entityManagers[this.#currentEntityType].create(data)
        notify(t('rbac-manager:created', { type: getEntitySchema(this.#currentEntityType)?.singularLabel }), 'success')

        await this.#loadAllEntities()

        const schema = getEntitySchema(this.#currentEntityType)
        if (schema) {
          this.#selectedEntityId = data[schema.idField]
          this.#isNewEntity = false
        }
      } else {
        if (this.#selectedEntityId) {
          const entityType = this.#currentEntityType
          const entityId = this.#selectedEntityId
          const changeEndpoints = ENTITY_CHANGE_ENDPOINTS[entityType]
          const previousLabel = changeEndpoints
            ? this.#entityManagers[entityType].findById(entityId)?.[changeEndpoints.labelField]
            : undefined

          await this.#entityManagers[entityType].update(entityId, data)
          notify(t('rbac-manager:updated', { type: getEntitySchema(entityType)?.singularLabel }), 'success')

          await this.#loadAllEntities()
          this.#renderEntityList()
          this.#showEntityForm()

          const newLabel = changeEndpoints ? data[changeEndpoints.labelField] : undefined
          if (changeEndpoints && newLabel !== undefined && (newLabel || '') !== (previousLabel || '')) {
            await this.context.invokePluginEndpoint(changeEndpoints.relabeled, [entityId, newLabel], { throws: false })
          } else if (entityType === 'project') {
            // Other project changes (e.g. the archived flag) affect the file selection UIs
            await this.getDependency('filedata').reload({ refresh: true })
          }
          return
        }
      }

      this.#renderEntityList()
      this.#showEntityForm()
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error)
      this.getDependency('logger').error(`Failed to save entity: ${errorMessage}`)

      displayFormErrors(form, error instanceof ValidationError ? error.errors : [errorMessage])
      notify(t('rbac-manager:save_failed', { type: getEntitySchema(this.#currentEntityType)?.singularLabel, error: errorMessage }), 'danger')
    }
  }

  /** Delete selected entity */
  async #deleteEntity() {
    if (!this.#selectedEntityId || this.#isNewEntity) return

    const dialog = this.#ui

    const schema = getEntitySchema(this.#currentEntityType)
    if (!schema) return

    const confirmed = await this.getDependency('dialog').confirm(t('rbac-manager:delete.confirm', { type: schema.singularLabel, id: this.#selectedEntityId }), t('rbac-manager:delete.title', { type: schema.singularLabel }), 'warning')
    if (!confirmed) return

    try {
      await this.#entityManagers[this.#currentEntityType].delete(this.#selectedEntityId)
      notify(t('rbac-manager:delete.done', { type: schema.singularLabel }), 'success')

      await this.#loadAllEntities()

      this.#selectedEntityId = null
      this.#isNewEntity = false

      this.#renderEntityList()
      this.#showEmptyState()
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error)
      this.getDependency('logger').error(`Failed to delete entity: ${errorMessage}`)
      notify(t('rbac-manager:delete.failed', { type: schema.singularLabel, error: errorMessage }), 'danger')
    }
  }

  /** Open the rename dialog for the selected entity */
  #openRenameDialog() {
    const schema = getEntitySchema(this.#currentEntityType)
    if (!schema?.renamable || !this.#selectedEntityId || this.#isNewEntity) return

    const renameDialog = this.#ui.renameDialog
    renameDialog.label = t('rbac-manager:rename.title', { type: schema.singularLabel, id: this.#selectedEntityId })
    renameDialog.renameDescription.textContent = schema.renameHint ?? ''
    renameDialog.renameInput.value = this.#selectedEntityId
    renameDialog.renameInput.helpText = schema.idPattern === undefined ? ''
      : this.#currentEntityType === 'user'
        ? t('rbac-manager:rename.pattern_user')
        : t('rbac-manager:rename.pattern')
    renameDialog.renameConfirmBtn.loading = false
    renameDialog.show()
    renameDialog.renameInput.focus()
    renameDialog.renameInput.select()
  }

  /** Rename the selected entity to the id entered in the rename dialog */
  async #renameEntity() {
    const schema = getEntitySchema(this.#currentEntityType)
    const oldId = this.#selectedEntityId
    if (!schema || !oldId) return

    const renameDialog = this.#ui.renameDialog
    const newId = String(renameDialog.renameInput.value).trim()
    if (!newId || newId === oldId) {
      renameDialog.hide()
      return
    }
    if (schema.idPattern && !schema.idPattern.test(newId)) {
      notify(t('rbac-manager:rename.invalid', { id: newId, hint: renameDialog.renameInput.helpText }), 'warning', 'exclamation-triangle')
      return
    }
    if (this.#entityManagers[this.#currentEntityType].findById(newId)) {
      notify(t('rbac-manager:rename.exists', { type: schema.singularLabel, id: newId }), 'warning', 'exclamation-triangle')
      return
    }

    const entityType = this.#currentEntityType
    renameDialog.renameConfirmBtn.loading = true
    try {
      await this.#entityManagers[entityType].rename(oldId, newId)
      renameDialog.hide()
      notify(t('rbac-manager:rename.done', { type: schema.singularLabel, old: oldId, new: newId }), 'success', 'check-circle')

      await this.#loadAllEntities()
      this.#selectedEntityId = newId
      this.#isNewEntity = false
      this.#renderEntityList()
      this.#showEntityForm()

      await this.context.invokePluginEndpoint(ENTITY_CHANGE_ENDPOINTS[entityType].renamed, [oldId, newId], { throws: false })
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error)
      this.getDependency('logger').error(`Failed to rename ${entityType} "${oldId}": ${errorMessage}`)
      notify(t('rbac-manager:rename.failed', { type: schema.singularLabel, error: errorMessage }), 'danger', 'exclamation-octagon')
    } finally {
      renameDialog.renameConfirmBtn.loading = false
    }
  }

  /**
   * Handle search input
   * @param {Event} event
   */
  #handleSearch(event) {
    const searchTerm = /** @type {HTMLInputElement} */(event.target).value
    this.#renderEntityList(searchTerm)
  }

  /**
   * Load entity config overrides and render the section.
   * @param {string} entityId
   */
  async #loadAndRenderCollectionConfig(entityId) {
    const section = this.#ui.querySelector('[name="entityConfigSection"]')
    section.style.display = 'block'
    try {
      const apiClient = this.getDependency('client').apiClient
      const response = await apiClient.projectsGetConfig(entityId)
      this.#collectionConfig = response?.config || {}
    } catch (err) {
      this.#collectionConfig = {}
      this.getDependency('logger').warn(`Failed to load ${this.#currentEntityType} config: ${err}`)
    }
    this.#renderCollectionConfigList(entityId)
  }

  /**
   * Render the list of collection config override rows.
   * @param {string} collectionId
   */
  #renderCollectionConfigList(collectionId) {
    const listEl = this.#ui.querySelector('[name="entityConfigList"]')
    listEl.innerHTML = ''

    const configKeys = Object.keys(this.#collectionConfig)
    if (configKeys.length === 0) {
      const empty = document.createElement('div')
      empty.style.cssText = 'color: var(--sl-color-neutral-500); font-size: 0.85em; padding: 0.5rem;'
      empty.textContent = t('rbac-manager:config.empty')
      listEl.appendChild(empty)
      return
    }

    for (const key of configKeys.sort()) {
      const value = this.#collectionConfig[key]
      const allowedValues = this.#globalConfigData[`${key}.values`]
      listEl.appendChild(this.#createCollectionConfigRow(collectionId, key, value, allowedValues))
    }
  }

  /**
   * Create a single config override row element.
   * @param {string} collectionId
   * @param {string} key
   * @param {any} value
   * @param {any[]} [allowedValues]
   * @returns {HTMLElement}
   */
  #createCollectionConfigRow(collectionId, key, value, allowedValues) {
    const row = document.createElement('div')
    row.style.cssText = 'display: flex; align-items: center; gap: 0.5rem;'
    row.dataset.key = key

    const keyCell = document.createElement('span')
    keyCell.style.cssText = 'flex: 0 0 40%; display: flex; align-items: center; gap: 0.25rem; min-width: 0;'
    const keyLabel = document.createElement('span')
    keyLabel.style.cssText = 'font-family: monospace; font-size: 0.85em; word-break: break-all;'
    keyLabel.textContent = key
    keyCell.appendChild(keyLabel)
    const description = this.#globalConfigData[`${key}.description`]
    if (description) keyCell.appendChild(this.#createConfigInfoIcon(String(description)))
    row.appendChild(keyCell)

    const { container: editorContainer } = createValueEditor(key, value, allowedValues, false, async (k, newVal) => {
      await this.#saveCollectionConfigKey(collectionId, k, newVal)
    }, {
      commitOnChange: true,
      onInvalid: (message) => {
        notify(message, 'warning', 'exclamation-triangle')
        this.#renderCollectionConfigList(collectionId)
      }
    })
    editorContainer.style.flex = '1'
    row.appendChild(editorContainer)

    const deleteBtn = document.createElement('sl-icon-button')
    deleteBtn.setAttribute('name', 'trash')
    deleteBtn.setAttribute('label', t('rbac-manager:config.remove'))
    deleteBtn.addEventListener('click', async () => {
      await this.#deleteCollectionConfigKey(collectionId, key)
    })
    row.appendChild(deleteBtn)

    return row
  }

  /**
   * Create an info icon whose tooltip shows a config key's description.
   * @param {string} description
   * @returns {HTMLElement}
   */
  #createConfigInfoIcon(description) {
    const tooltip = document.createElement('sl-tooltip')
    tooltip.setAttribute('content', description)
    tooltip.setAttribute('hoist', '')
    tooltip.style.setProperty('--max-width', '24rem')
    const icon = document.createElement('sl-icon')
    icon.setAttribute('name', 'info-circle')
    icon.setAttribute('label', t('common:rbac.description'))
    icon.style.cssText = 'flex: none; color: var(--sl-color-neutral-500); cursor: help;'
    tooltip.appendChild(icon)
    return tooltip
  }

  /** Show a row to add a new config key override. */
  #addCollectionConfigRow() {
    const listEl = this.#ui.querySelector('[name="entityConfigList"]')

    // Don't add a second "add" row if one already exists
    if (listEl.querySelector('.add-config-row')) return

    const addRow = document.createElement('div')
    addRow.className = 'add-config-row'
    addRow.style.cssText = 'display: flex; align-items: center; gap: 0.5rem;'

    const globalKeys = Object.keys(this.#globalConfigData)
      .filter(k => !CONFIG_METADATA_KEY_RE.test(k))
      .filter(k => this.#globalConfigData[`${k}.masked`] !== true)
      .filter(k => !(k in this.#collectionConfig))
      .sort()

    const combobox = document.createElement('filtered-combobox')
    combobox.setAttribute('size', 'small')
    combobox.setAttribute('placeholder', t('rbac-manager:config.search'))
    combobox.style.flex = '0 0 40%'
    combobox.setOptions(globalKeys.map(k => ({ value: k, label: k })))
    addRow.appendChild(combobox)

    const hintSpan = document.createElement('span')
    hintSpan.style.cssText = 'flex: 1; font-size: 0.8em; color: var(--sl-color-neutral-500);'
    hintSpan.textContent = t('rbac-manager:config.hint')
    addRow.appendChild(hintSpan)

    const confirmBtn = document.createElement('sl-button')
    confirmBtn.setAttribute('size', 'small')
    confirmBtn.setAttribute('variant', 'primary')
    confirmBtn.textContent = t('rbac-manager:add')
    confirmBtn.disabled = true
    addRow.appendChild(confirmBtn)

    const cancelBtn = document.createElement('sl-icon-button')
    cancelBtn.setAttribute('name', 'x')
    cancelBtn.setAttribute('label', t('common:cancel'))
    cancelBtn.addEventListener('click', () => addRow.remove())
    addRow.appendChild(cancelBtn)

    combobox.addEventListener('sl-change', (e) => {
      const selectedKey = e.detail?.value || ''
      confirmBtn.disabled = !selectedKey
      hintSpan.textContent = selectedKey
        ? t('rbac-manager:config.global_default', { value: JSON.stringify(this.#globalConfigData[selectedKey]) })
        : t('rbac-manager:config.hint')
      hintSpan.title = selectedKey ? String(this.#globalConfigData[`${selectedKey}.description`] || '') : ''
    })

    confirmBtn.addEventListener('click', async () => {
      const selectedKey = combobox.value
      if (!selectedKey) return
      const defaultValue = this.#globalConfigData[selectedKey]
      combobox.clear()
      addRow.remove()
      await this.#saveCollectionConfigKey(this.#selectedEntityId, selectedKey, defaultValue)
    })

    listEl.insertBefore(addRow, listEl.firstChild)
  }

  /**
   * Save a config key override to the server.
   * @param {string} entityId
   * @param {string} key
   * @param {any} value
   */
  async #saveCollectionConfigKey(entityId, key, value) {
    const error = validateConfigOverride(this.#globalConfigData, key, value)
    if (error) {
      notify(t('rbac-manager:config.invalid', { error: String(error) }), 'warning', 'exclamation-triangle')
      // Restore the saved value in the editor
      this.#renderCollectionConfigList(entityId)
      return
    }
    try {
      const apiClient = this.getDependency('client').apiClient
      await apiClient.projectsCreateConfig(entityId, { key, value })
      const isNewKey = !(key in this.#collectionConfig)
      this.#collectionConfig[key] = value
      // Re-render only to show a new row: re-rendering after a value edit
      // replaces the input the user is typing in.
      if (isNewKey) this.#renderCollectionConfigList(entityId)
    } catch (err) {
      notify(t('rbac-manager:config.save_failed', { error: String(err) }), 'danger', 'exclamation-octagon')
      this.#renderCollectionConfigList(entityId)
    }
  }

  /**
   * Render the group members section as an interactive member picker widget.
   * @param {string} groupId
   */
  #renderGroupMembersWidget(groupId) {
    const section = this.#ui.querySelector('[name="groupMembersSection"]')
    if (!section) return
    section.style.display = 'block'

    const listEl = this.#ui.querySelector('[name="groupMembersList"]')
    listEl.innerHTML = ''

    const allUsers = this.#entityManagers.user.getAll()
    const members = allUsers.filter(u => (u.groups || []).includes(groupId))
    const nonMembers = allUsers.filter(u => !(u.groups || []).includes(groupId))

    const picker = createMemberPicker({
      label: t('common:rbac.project.members'),
      emptyText: t('rbac-manager:picker.no_members'),
      columns: [
        { key: 'username', label: t('common:rbac.user.username'), monospace: true },
        { key: 'fullname', label: t('common:rbac.user.fullname') }
      ],
      items: members,
      availableOptions: nonMembers.map(u => ({
        value: u.username,
        primaryLabel: u.username,
        secondaryLabel: u.fullname || ''
      })),
      onAdd: async (username) => {
        await this.#addUserToGroup(username, groupId)
      },
      onRemove: async (item) => {
        await this.#removeUserFromGroup(item.username, groupId)
      }
    })

    listEl.appendChild(picker.element)
  }

  /**
   * Render the project members section as an interactive member picker widget.
   * Selecting a group option expands it — all users in that group are added individually.
   * @param {string} projectId
   */
  #renderProjectMembersSection(projectId) {
    const section = this.#ui.querySelector('[name="projectMembersSection"]')
    if (!section) return
    section.style.display = 'block'

    const listEl = this.#ui.querySelector('[name="projectMembersList"]')
    listEl.innerHTML = ''

    const project = this.#entityManagers.project.findById(projectId)
    const currentMemberIds = project?.members || []

    const memberObjects = currentMemberIds
      .map(username => this.#entityManagers.user.findById(username))
      .filter(Boolean)

    const nonMembers = this.#entityManagers.user.getAll()
      .filter(u => !currentMemberIds.includes(u.username))

    const groups = this.#entityManagers.group.getAll()

    const availableOptions = [
      ...nonMembers.map(u => ({
        value: u.username,
        primaryLabel: u.username,
        secondaryLabel: u.fullname || '',
        optionGroup: t('common:rbac.user.label')
      })),
      ...groups.map(g => ({
        value: g.id,
        primaryLabel: g.id,
        secondaryLabel: g.name || '',
        optionGroup: t('common:rbac.group.label')
      }))
    ]

    const picker = createMemberPicker({
      label: t('common:rbac.project.members'),
      emptyText: t('rbac-manager:picker.no_members'),
      columns: [
        { key: 'username', label: t('common:rbac.user.username'), monospace: true },
        { key: 'fullname', label: t('common:rbac.user.fullname') }
      ],
      items: memberObjects,
      availableOptions,
      onAdd: async (value) => {
        await this.#addProjectMember(projectId, value)
      },
      onRemove: async (item) => {
        await this.#removeProjectMember(projectId, item.username)
      }
    })

    listEl.appendChild(picker.element)
  }

  /**
   * Add a user (or all users in a group) to a project's members array.
   * If value is a group id, all users in that group are added individually.
   * @param {string} projectId
   * @param {string} value - A username or group ID
   */
  async #addProjectMember(projectId, value) {
    const project = this.#entityManagers.project.findById(projectId)
    if (!project) return

    const currentMembers = [...(project.members || [])]
    let updatedMembers

    if (this.#entityManagers.group.findById(value)) {
      const usersInGroup = this.#entityManagers.user.getAll()
        .filter(u => (u.groups || []).includes(value))
      const newUsernames = usersInGroup
        .map(u => u.username)
        .filter(username => !currentMembers.includes(username))
      updatedMembers = [...currentMembers, ...newUsernames]
    } else {
      updatedMembers = [...currentMembers, value]
    }

    try {
      await this.#entityManagers.project.update(projectId, { ...project, members: updatedMembers })
      this.#renderProjectMembersSection(projectId)
    } catch (err) {
      notify(t('rbac-manager:error.add_project_member', { error: String(err) }), 'danger', 'exclamation-octagon')
    }
  }

  /**
   * Remove a user from a project's members array.
   * @param {string} projectId
   * @param {string} username
   */
  async #removeProjectMember(projectId, username) {
    const project = this.#entityManagers.project.findById(projectId)
    if (!project) return

    const updatedMembers = (project.members || []).filter(m => m !== username)
    try {
      await this.#entityManagers.project.update(projectId, { ...project, members: updatedMembers })
      this.#renderProjectMembersSection(projectId)
    } catch (err) {
      notify(t('rbac-manager:error.remove_project_member', { error: String(err) }), 'danger', 'exclamation-octagon')
    }
  }

  /**
   * Render the project collections section as an interactive member picker widget.
   * @param {string} projectId
   */
  #renderProjectCollectionsSection(projectId) {
    const section = this.#ui.querySelector('[name="projectCollectionsSection"]')
    if (!section) return
    section.style.display = 'block'

    const listEl = this.#ui.querySelector('[name="projectCollectionsList"]')
    listEl.innerHTML = ''

    const project = this.#entityManagers.project.findById(projectId)
    const currentCollectionIds = project?.collections || []

    const collectionObjects = currentCollectionIds
      .map(id => this.#entityManagers.collection.findById(id))
      .filter(Boolean)

    const nonMemberCollections = this.#entityManagers.collection.getAll()
      .filter(c => !currentCollectionIds.includes(c.id))

    const picker = createMemberPicker({
      label: t('common:rbac.project.collections'),
      emptyText: t('rbac-manager:picker.no_collections'),
      columns: [
        { key: 'id', label: t('rbac-manager:column.collection_id'), monospace: true },
        { key: 'name', label: t('common:rbac.name') }
      ],
      items: collectionObjects,
      availableOptions: nonMemberCollections.map(c => ({
        value: c.id,
        primaryLabel: c.id,
        secondaryLabel: c.name || ''
      })),
      onAdd: async (collectionId) => {
        await this.#addProjectCollection(projectId, collectionId)
      },
      onRemove: async (item) => {
        await this.#removeProjectCollection(projectId, item.id)
      }
    })

    listEl.appendChild(picker.element)
  }

  /**
   * Add a collection to a project's collections array.
   * @param {string} projectId
   * @param {string} collectionId
   */
  async #addProjectCollection(projectId, collectionId) {
    const project = this.#entityManagers.project.findById(projectId)
    if (!project) return
    const updatedCollections = [...(project.collections || []), collectionId]
    try {
      await this.#entityManagers.project.update(projectId, { ...project, collections: updatedCollections })
      this.#renderProjectCollectionsSection(projectId)
    } catch (err) {
      notify(t('rbac-manager:error.add_collection', { error: String(err) }), 'danger', 'exclamation-octagon')
    }
  }

  /**
   * Remove a collection from a project's collections array.
   * @param {string} projectId
   * @param {string} collectionId
   */
  async #removeProjectCollection(projectId, collectionId) {
    const project = this.#entityManagers.project.findById(projectId)
    if (!project) return
    const updatedCollections = (project.collections || []).filter(c => c !== collectionId)
    try {
      await this.#entityManagers.project.update(projectId, { ...project, collections: updatedCollections })
      this.#renderProjectCollectionsSection(projectId)
    } catch (err) {
      notify(t('rbac-manager:error.remove_collection', { error: String(err) }), 'danger', 'exclamation-octagon')
    }
  }

  /**
   * Render a read-only table of groups the selected user belongs to.
   * @param {string} username
   */
  #renderUserGroupsSection(username) {
    const section = this.#ui.querySelector('[name="userGroupsSection"]')
    if (!section) return
    section.style.display = 'block'

    const listEl = this.#ui.querySelector('[name="userGroupsList"]')
    listEl.innerHTML = ''

    const user = this.#entityManagers.user.findById(username)
    const userGroups = (user?.groups || [])
      .map(groupId => this.#entityManagers.group.findById(groupId))
      .filter(Boolean)

    if (userGroups.length === 0) {
      const empty = document.createElement('div')
      empty.style.cssText = 'color: var(--sl-color-neutral-500); font-size: 0.8em; padding: 0.2rem 0;'
      empty.textContent = t('rbac-manager:user.no_groups')
      listEl.appendChild(empty)
      return
    }

    const table = document.createElement('table')
    table.style.cssText = 'width: 100%; border-collapse: collapse; font-size: 0.82em;'
    table.innerHTML = `<thead><tr style="border-bottom: 1px solid var(--sl-color-neutral-200);">
      <th style="text-align:left; padding: 0.2rem 0.4rem; color: var(--sl-color-neutral-600); font-weight: 600;">${esc(t('rbac-manager:column.group_id'))}</th>
      <th style="text-align:left; padding: 0.2rem 0.4rem; color: var(--sl-color-neutral-600); font-weight: 600;">${esc(t('common:rbac.name'))}</th>
    </tr></thead>`
    const tbody = document.createElement('tbody')

    for (const group of userGroups) {
      const tr = document.createElement('tr')
      tr.style.cssText = 'border-bottom: 1px solid var(--sl-color-neutral-100);'

      const tdId = document.createElement('td')
      tdId.style.cssText = 'padding: 0.2rem 0.4rem; font-family: monospace;'
      tdId.textContent = group.id

      const tdName = document.createElement('td')
      tdName.style.cssText = 'padding: 0.2rem 0.4rem;'
      tdName.textContent = group.name || ''

      tr.appendChild(tdId)
      tr.appendChild(tdName)
      tbody.appendChild(tr)
    }

    table.appendChild(tbody)
    listEl.appendChild(table)
  }

  /**
   * Render a read-only table of projects the selected user is a member of.
   * @param {string} username
   */
  #renderUserProjectsSection(username) {
    const section = this.#ui.querySelector('[name="userProjectsSection"]')
    if (!section) return
    section.style.display = 'block'

    const listEl = this.#ui.querySelector('[name="userProjectsList"]')
    listEl.innerHTML = ''

    const userProjects = this.#entityManagers.project.getAll()
      .filter(p => (p.members || []).includes(username))

    if (userProjects.length === 0) {
      const empty = document.createElement('div')
      empty.style.cssText = 'color: var(--sl-color-neutral-500); font-size: 0.8em; padding: 0.2rem 0;'
      empty.textContent = t('rbac-manager:user.no_projects')
      listEl.appendChild(empty)
      return
    }

    const table = document.createElement('table')
    table.style.cssText = 'width: 100%; border-collapse: collapse; font-size: 0.82em;'
    table.innerHTML = `<thead><tr style="border-bottom: 1px solid var(--sl-color-neutral-200);">
      <th style="text-align:left; padding: 0.2rem 0.4rem; color: var(--sl-color-neutral-600); font-weight: 600;">${esc(t('rbac-manager:column.project_id'))}</th>
      <th style="text-align:left; padding: 0.2rem 0.4rem; color: var(--sl-color-neutral-600); font-weight: 600;">${esc(t('common:rbac.name'))}</th>
    </tr></thead>`
    const tbody = document.createElement('tbody')

    for (const project of userProjects) {
      const tr = document.createElement('tr')
      tr.style.cssText = 'border-bottom: 1px solid var(--sl-color-neutral-100);'

      const tdId = document.createElement('td')
      tdId.style.cssText = 'padding: 0.2rem 0.4rem; font-family: monospace;'
      tdId.textContent = project.id

      const tdName = document.createElement('td')
      tdName.style.cssText = 'padding: 0.2rem 0.4rem;'
      tdName.textContent = project.name || ''

      tr.appendChild(tdId)
      tr.appendChild(tdName)
      tbody.appendChild(tr)
    }

    table.appendChild(tbody)
    listEl.appendChild(table)
  }

  /**
   * Add a user to a group by appending groupId to the user's groups[] on the server.
   * @param {string} username
   * @param {string} groupId
   */
  async #addUserToGroup(username, groupId) {
    const user = this.#entityManagers.user.findById(username)
    if (!user) return
    const updatedGroups = [...(user.groups || []), groupId]
    try {
      await this.#entityManagers.user.update(username, { ...user, groups: updatedGroups })
      this.#renderGroupMembersWidget(groupId)
    } catch (err) {
      notify(t('rbac-manager:error.add_to_group', { error: String(err) }), 'danger', 'exclamation-octagon')
    }
  }

  /**
   * Remove a user from a group by updating the user's groups[] on the server.
   * @param {string} username
   * @param {string} groupId
   */
  async #removeUserFromGroup(username, groupId) {
    const user = this.#entityManagers.user.findById(username)
    if (!user) return
    const updatedGroups = (user.groups || []).filter(g => g !== groupId)
    try {
      await this.#entityManagers.user.update(username, { ...user, groups: updatedGroups })
      this.#renderGroupMembersWidget(groupId)
    } catch (err) {
      notify(t('rbac-manager:error.remove_from_group', { error: String(err) }), 'danger', 'exclamation-octagon')
    }
  }

  /**
   * Delete a config key override from the server.
   * @param {string} entityId
   * @param {string} key
   */
  async #deleteCollectionConfigKey(entityId, key) {
    try {
      const apiClient = this.getDependency('client').apiClient
      await apiClient.projectsConfig(entityId, key)
      delete this.#collectionConfig[key]
      this.#renderCollectionConfigList(entityId)
    } catch (err) {
      notify(t('rbac-manager:config.delete_failed', { error: String(err) }), 'danger', 'exclamation-octagon')
    }
  }
}

export default RbacManagerPlugin
