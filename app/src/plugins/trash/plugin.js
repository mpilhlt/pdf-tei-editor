/**
 * Trash plugin (#126): lists the deleted files the user may restore, restores them, and lets
 * admins delete them permanently or empty the trash.
 *
 * Opened from the "Trash" button in the footer of the file selection drawer (with the number of
 * delete requests in the trash) and from Tools > Files > Trash. One row per delete request: a
 * document deleted with all its versions comes back as a whole. Deleted files are purged
 * automatically after the retention configured in `files.trash.retention-days`.
 *
 * The rules live on the server (`fastapi_app/lib/services/trash.py`); this plugin only shows them.
 */

/**
 * @import { PluginContext } from '../../modules/plugin-context.js'
 * @import { ApplicationState } from '../../state.js'
 * @import { UserData } from '../../modules/user-data.js'
 * @import { SlDialog, SlCheckbox } from '../../ui.js'
 * @import { ToolsMenuContribution } from '../../modules/contributions.js'
 * @import { TrashGroupItem, TrashListResponse, TrashFileItem } from '../../modules/api-client-v1.js'
 * @import { trashDialogPart } from './trash-dialog.types.js'
 * @import { trashDrawerButtonPart } from './trash-drawer-button.types.js'
 */

import { Plugin } from '../../modules/plugin-base.js'
import ep from '../../extension-points.js'
import { registerTemplate, createSingleFromTemplate } from '../../modules/ui-system.js'
import { notify } from '../../modules/sl-utils.js'
import { fileLabel, matchesFilter, formatTime } from './trash-utils.js'

await registerTemplate('trash-dialog', new URL('./trash-dialog.html', import.meta.url))
await registerTemplate('trash-menu-item', new URL('./trash-menu-item.html', import.meta.url))
await registerTemplate('trash-drawer-button', new URL('./trash-drawer-button.html', import.meta.url))

/** Delay of the count refresh after file data changes, so that a burst of changes causes one request */
const COUNT_REFRESH_DELAY_MS = 500

class TrashPlugin extends Plugin {
  /** @param {PluginContext} context */
  constructor(context) {
    super(context, { name: 'trash', deps: ['logger', 'client', 'dialog', 'filedata'], lazyDeps: ['services'] })
  }

  static extensionPoints = [ep.tools.menuItems, ep.fileSelectionDrawer.footerItems];

  get #logger() { return this.getDependency('logger') }
  get #client() { return this.getDependency('client') }
  get #dialog() { return this.getDependency('dialog') }

  /** @type {SlDialog & trashDialogPart} */
  #ui = /** @type {any} */ (null)
  /** @type {HTMLElement} */
  #menuItem = /** @type {any} */ (null)
  /** @type {HTMLElement & trashDrawerButtonPart} the tooltip around the drawer button */
  #drawerItem = /** @type {any} */ (null)
  /** @type {TrashListResponse|null} */
  #trash = null
  /** @type {Set<string>} selected deletion ids */
  #selected = new Set()
  /** @type {ReturnType<typeof setTimeout>|null} */
  #countTimer = null

  /** @param {ApplicationState} state */
  async install(state) {
    await super.install(state)
    this.#logger.debug(`Installing plugin "trash"`)

    this.#ui = /** @type {SlDialog & trashDialogPart} */ (this.createUi(createSingleFromTemplate('trash-dialog', document.body)))
    this.#ui.closeBtn.addEventListener('click', () => this.#ui.hide())
    this.#ui.filterInput.addEventListener('sl-input', () => this.#render())
    this.#ui.restoreBtn.addEventListener('click', () => this.restoreSelected())
    this.#ui.purgeBtn.addEventListener('click', () => this.purgeSelected())
    this.#ui.emptyTrashBtn.addEventListener('click', () => this.emptyTrash())

    this.#menuItem = createSingleFromTemplate('trash-menu-item')
    this.#menuItem.addEventListener('click', () => this.show())

    this.#drawerItem = /** @type {HTMLElement & trashDrawerButtonPart} */ (this.createUi(createSingleFromTemplate('trash-drawer-button')))
    this.#drawerItem.trashButton.addEventListener('click', () => this.show())
  }

  /**
   * Extension point handler for `ep.tools.menuItems`.
   * Called by ToolsPlugin.start() to collect the "Trash" entry of the Tools menu (Files section).
   * Delegates to {@link TrashPlugin#getToolsMenuItems}.
   * @returns {ToolsMenuContribution[]}
   */
  [ep.tools.menuItems]() {
    return this.getToolsMenuItems()
  }

  /**
   * The "Trash" entry of the Tools menu (Files section).
   * @returns {ToolsMenuContribution[]}
   */
  getToolsMenuItems() {
    return [{ element: this.#menuItem, section: 'files', order: 10 }]
  }

  /**
   * Extension point handler for `ep.fileSelectionDrawer.footerItems`.
   * Called by FileSelectionDrawerPlugin.start() to collect the "Trash" button of the drawer footer.
   * Delegates to {@link TrashPlugin#getDrawerFooterItems}.
   * @returns {Array<{element: HTMLElement, order: number}>}
   */
  [ep.fileSelectionDrawer.footerItems]() {
    return this.getDrawerFooterItems()
  }

  /**
   * The "Trash" button of the file selection drawer footer, with the number of entries in the trash.
   * @returns {Array<{element: HTMLElement, order: number}>}
   */
  getDrawerFooterItems() {
    return [{ element: this.#drawerItem, order: 10 }]
  }

  /**
   * Hide the entries without a user, refresh the count after login.
   * @param {UserData|null} user
   */
  async onUserChange(user) {
    const display = user ? '' : 'none'
    this.#menuItem.style.display = display
    this.#drawerItem.style.display = display
    if (user) this.#scheduleCountRefresh()
  }

  /**
   * Refresh the count when the file data changes (a delete or restore, also in another session).
   * @param {string[]} changedKeys
   */
  async onStateUpdate(changedKeys) {
    if (changedKeys.includes('fileData') && this.state?.user) this.#scheduleCountRefresh()
  }

  #scheduleCountRefresh() {
    if (this.#countTimer) clearTimeout(this.#countTimer)
    this.#countTimer = setTimeout(() => {
      this.#countTimer = null
      this.#load().catch(error => this.#logger.warn('Could not load the trash: ' + String(error)))
    }, COUNT_REFRESH_DELAY_MS)
  }

  /** Load the trash from the server and update the count (and the dialog if it is open). */
  async #load() {
    this.#trash = await this.#client.apiClient.filesTrash()
    const ids = new Set(this.#trash.groups.map(g => g.deletion_id))
    this.#selected = new Set([...this.#selected].filter(id => ids.has(id)))
    const count = this.#trash.groups.length
    const badge = this.#drawerItem.trashButton.trashCount
    badge.textContent = String(count)
    badge.style.display = count ? '' : 'none'
    if (this.#ui.open) this.#render()
  }

  /** Open the dialog with the current trash. */
  async show() {
    this.#selected.clear()
    this.#ui.filterInput.value = ''
    try {
      await this.#load()
    } catch (error) {
      this.#dialog.error('Could not load the trash: ' + String(error))
      return
    }
    this.#render()
    await this.#ui.show()
  }

  /** @returns {boolean} */
  isOpen() {
    return Boolean(this.#ui.open)
  }

  #render() {
    const trash = this.#trash
    if (!trash) return
    const ui = this.#ui
    const days = trash.retention_days
    ui.intro.textContent = days
      ? `Deleted files are kept for ${days} days and then deleted permanently. Restore brings back all files deleted together.`
      : 'Deleted files are kept until an administrator deletes them permanently. Restore brings back all files deleted together.'
    const groups = trash.groups.filter(g => matchesFilter(g, String(ui.filterInput.value ?? '')))
    ui.emptyMessage.style.display = trash.groups.length ? 'none' : ''
    ui.emptyMessage.textContent = 'The trash is empty.'
    ui.purgeBtn.style.display = trash.can_purge ? '' : 'none'
    ui.emptyTrashBtn.style.display = trash.can_purge ? '' : 'none'
    ui.emptyTrashBtn.disabled = trash.groups.length === 0
    ui.list.replaceChildren()
    if (groups.length) ui.list.append(this.#table(groups, days > 0))
    else if (trash.groups.length) ui.list.textContent = 'No deleted document matches the filter.'
    this.#updateButtons()
  }

  /**
   * @param {TrashGroupItem[]} groups
   * @param {boolean} showPurgeDate
   * @returns {HTMLTableElement}
   */
  #table(groups, showPurgeDate) {
    const table = document.createElement('table')
    table.className = 'trash-table'
    const head = table.createTHead().insertRow()
    for (const title of ['', 'Document', 'Files', 'Deleted', ...(showPurgeDate ? ['Deleted permanently on'] : [])]) {
      const th = document.createElement('th')
      th.textContent = title
      head.append(th)
    }
    const body = table.createTBody()
    for (const group of groups) {
      const row = body.insertRow()
      row.dataset.deletionId = group.deletion_id

      const checkbox = /** @type {SlCheckbox} */ (document.createElement('sl-checkbox'))
      checkbox.size = 'small'
      checkbox.checked = this.#selected.has(group.deletion_id)
      checkbox.addEventListener('sl-change', () => {
        if (checkbox.checked) this.#selected.add(group.deletion_id)
        else this.#selected.delete(group.deletion_id)
        this.#updateButtons()
      })
      row.insertCell().append(checkbox)

      const docCell = row.insertCell()
      const title = document.createElement('div')
      title.textContent = group.doc_label
      const docId = document.createElement('div')
      docId.className = 'trash-doc-id'
      docId.textContent = [group.doc_id, ...group.collections].join(' · ')
      docCell.append(title, docId)

      const list = document.createElement('ul')
      list.className = 'trash-files'
      for (const file of group.files) {
        const item = document.createElement('li')
        item.textContent = fileLabel(file)
        if (!file.restorable) {
          const missing = document.createElement('span')
          missing.className = 'trash-missing'
          missing.textContent = ' (content missing, cannot be restored)'
          item.append(missing)
        }
        list.append(item)
      }
      row.insertCell().append(list)

      const deletedCell = row.insertCell()
      deletedCell.textContent = formatTime(group.deleted_at)
      if (group.deleted_by) {
        const by = document.createElement('div')
        by.className = 'trash-muted'
        by.textContent = `by ${group.deleted_by}`
        deletedCell.append(by)
      }
      if (showPurgeDate) row.insertCell().textContent = formatTime(group.purge_at)
    }
    return table
  }

  #updateButtons() {
    const none = this.#selected.size === 0
    this.#ui.restoreBtn.disabled = none
    this.#ui.purgeBtn.disabled = none
  }

  /** Restore the selected delete requests and reload the file data. */
  async restoreSelected() {
    const deletionIds = [...this.#selected]
    if (!deletionIds.length) return
    const groups = (this.#trash?.groups ?? []).filter(g => deletionIds.includes(g.deletion_id))
    try {
      const result = await this.#client.apiClient.filesRestore({ deletion_ids: deletionIds })
      const messages = [`Restored ${result.restored.length} file(s).`]
      if (result.gold_removed.length) {
        messages.push(`${result.gold_removed.length} restored gold version(s) became normal versions because the document has another gold version.`)
      }
      if (result.missing_content.length) {
        messages.push(`${result.missing_content.length} file(s) could not be restored because their content is missing.`)
      }
      notify(messages.join(' '), result.missing_content.length ? 'warning' : 'success', 'arrow-counterclockwise')
      this.#selected.clear()
      await this.getDependency('filedata').reload({ refresh: true })
      await this.#load()
      if (groups.length === 1 && result.restored.length) {
        await this.#openRestored(groups[0], result.restored)
      }
    } catch (error) {
      this.#dialog.error('Could not restore the files: ' + String(error))
    }
  }

  /**
   * Open the restored document after a restore of a single delete request.
   * @param {TrashGroupItem} group
   * @param {string[]} restored - stable ids
   */
  async #openRestored(group, restored) {
    const doc = this.state?.fileData?.find(d => d.doc_id === group.doc_id)
    if (!doc) return
    const tei = group.files.find(f => f.file_type === 'tei' && restored.includes(f.stable_id))
    const xml = tei?.stable_id ?? null
    const pdf = doc.source?.id ?? null
    this.#ui.hide()
    await this.getDependency('services').load({ pdf, xml })
  }

  /** Permanently delete the selected delete requests (admins), after confirmation. */
  async purgeSelected() {
    const deletionIds = [...this.#selected]
    if (!deletionIds.length) return
    const ok = await this.#dialog.confirm(
      `Delete the files of ${deletionIds.length} selected entr${deletionIds.length === 1 ? 'y' : 'ies'} permanently? This cannot be undone.`,
      'Delete permanently', 'warning'
    )
    if (!ok) return
    await this.#purge({ deletion_ids: deletionIds })
  }

  /** Empty the whole trash (admins), after confirmation. */
  async emptyTrash() {
    const ok = await this.#dialog.confirm(
      'Delete all files in the trash permanently? This cannot be undone.', 'Empty trash', 'warning'
    )
    if (!ok) return
    await this.#purge({ all: true })
  }

  /** @param {{deletion_ids?: string[], all?: boolean}} request */
  async #purge(request) {
    try {
      const result = await this.#client.apiClient.filesPurge(request)
      notify(`Deleted ${result.purged.length} file(s) permanently.`, 'success', 'trash3')
      if (result.errors.length) this.#logger.warn('Errors while purging: ' + result.errors.join('; '))
      this.#selected.clear()
      await this.#load()
    } catch (error) {
      this.#dialog.error('Could not delete the files: ' + String(error))
    }
  }
}

export default TrashPlugin
