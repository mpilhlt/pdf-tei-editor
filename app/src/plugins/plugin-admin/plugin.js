/**
 * Plugin Manager UI
 *
 * Admin-only dialog (Admin menu, "System") to inspect backend plugins and
 * enable/disable them at runtime, with dependency cascade warnings. If the operator
 * enabled runtime install (PTE_PLUGIN_INSTALL), the "Available" tab lists the plugins
 * of the plugin repositories for installation and upgrade; upgrades and removals
 * take effect after the server processes restart ("Apply plugin changes").
 * When an administrator logs in, it checks the plugin repositories for updates of the
 * installed plugins and offers to open the dialog, where "Upgrade installed" applies them all.
 */

/**
 * @import { ToolsMenuContribution } from '../../modules/contributions.js'
 * @import { PluginContext } from '../../modules/plugin-context.js'
 * @import { ApplicationState } from '../../state.js'
 * @import { SlDialog } from '../../ui.js'
 * @import { pluginAdminDialogPart } from './plugin-admin-dialog.types.js'
 * @import { pluginAdminConfirmDialogPart } from './plugin-admin-confirm-dialog.types.js'
 * @import { pluginUpdateAlertPart } from './plugin-admin-update-alert.types.js'
 * @import { AvailablePlugin, AvailablePluginsResponse, ChangeResult, InstallErrorDetail, PluginAdminInfo, PropagationInfo, RestartJobInfo } from '../../modules/api-client-v1.js'
 */

import { Plugin } from '../../modules/plugin-base.js'
import ep from '../../extension-points.js'
import { registerTemplate, createSingleFromTemplate } from '../../modules/ui-system.js'
import { userIsAdmin } from '../../modules/acl-utils.js'
import { notify } from '../../modules/sl-utils.js'
import { t, translateServerMessage } from '../../modules/i18n.js'

// Register templates
await registerTemplate('plugin-admin-dialog', new URL('./plugin-admin-dialog.html', import.meta.url))
await registerTemplate('plugin-admin-confirm-dialog', new URL('./plugin-admin-confirm-dialog.html', import.meta.url))
await registerTemplate('plugin-admin-menu-item', new URL('./plugin-admin-menu-item.html', import.meta.url))
await registerTemplate('plugin-admin-update-alert', new URL('./plugin-admin-update-alert.html', import.meta.url))

/**
 * The label of a plugin status
 * @param {string} status - A plugin status or 'all'
 * @returns {string}
 */
function statusLabel(status) {
  switch (status) {
    case 'all': return t('plugin-admin:status.all')
    case 'active': return t('plugin-admin:status.active')
    case 'disabled': return t('plugin-admin:status.disabled')
    case 'inactive': return t('plugin-admin:status.inactive')
    case 'unavailable': return t('plugin-admin:status.unavailable')
    case 'incompatible': return t('plugin-admin:status.incompatible')
    case 'failed': return t('plugin-admin:status.failed')
    default: return status
  }
}
/** @type {Record<string, string>} */
const STATUS_VARIANTS = { active: 'success', disabled: 'neutral', inactive: 'warning', unavailable: 'warning', incompatible: 'danger', failed: 'danger' }
const STATUS_ORDER = ['all', 'active', 'disabled', 'inactive', 'unavailable', 'incompatible', 'failed']

// Waiting for the other server worker processes to apply a change (they check every 2 s)
const PROPAGATION_POLL_MS = 1000
const PROPAGATION_TIMEOUT_MS = 20000

// Waiting for the server processes to restart one after the other
const RESTART_POLL_MS = 2000
const RESTART_TIMEOUT_MS = 120000

/**
 * Escape a string for use in HTML text and attribute values
 * @param {string} s
 * @returns {string}
 */
function esc(s) {
  return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
}

/**
 * Key of an available plugin in the set of running installs
 * @param {AvailablePlugin} p
 * @returns {string}
 */
function installKey(p) {
  return `${p.repository}#${p.id}`
}

/**
 * The installed plugins that can be upgraded to a newer release
 * @param {AvailablePluginsResponse | null} available
 * @returns {AvailablePlugin[]}
 */
function upgradablePlugins(available) {
  return available ? available.plugins.filter(p => p.update_available && p.installable && p.installed_version && p.latest_version) : []
}

/**
 * The sentences about the running jobs that a restart of the server processes interrupts
 * @param {RestartJobInfo[]} jobs
 * @returns {string}
 */
function restartJobsText(jobs) {
  /** @param {RestartJobInfo[]} list */
  const names = list => list.map(j => `${j.title} (${j.owner})`).join(', ')
  const failing = jobs.filter(j => !j.resumes)
  const resuming = jobs.filter(j => j.resumes)
  const sentences = []
  if (failing.length) {
    sentences.push(t('plugin-admin:jobs.failing', { count: failing.length, jobs: names(failing) }))
  }
  if (resuming.length) {
    sentences.push(t('plugin-admin:jobs.resuming', { count: resuming.length, jobs: names(resuming) }))
  }
  return sentences.join(' ')
}

class PluginAdminPlugin extends Plugin {
  /** @param {PluginContext} context */
  constructor(context) {
    super(context, { name: 'plugin-admin', deps: ['client', 'logger', 'services'] })
  }

  static extensionPoints = [ep.tools.menuItems];

  /**
   * Extension point handler for `ep.tools.menuItems`.
   * Called by ToolsPlugin.start(), after all plugins are installed, to collect the "Manage Plugins" entry of the Admin menu (System section).
   * Delegates to {@link PluginAdminPlugin#getToolsMenuItems}.
   * @returns {ToolsMenuContribution[]}
   */
  [ep.tools.menuItems]() {
    return this.getToolsMenuItems()
  }

  /**
   * The entries of this plugin in the task menus of the toolbar: the "Manage Plugins" entry of the Admin menu (System section).
   * @returns {ToolsMenuContribution[]}
   */
  getToolsMenuItems() {
    return [{ element: this.#menuItem, section: 'admin-system', order: 20 }]
  }

  get #logger() { return this.getDependency('logger') }
  get #api() { return this.getDependency('client').apiClient }

  /** @type {SlDialog & pluginAdminDialogPart} */
  #dialogUi = null

  /** @type {SlDialog & pluginAdminConfirmDialogPart} */
  #confirmUi = null

  /** @type {HTMLElement | null} */
  #menuItem = null

  /** @type {PluginAdminInfo[]} */
  #plugins = []

  #statusFilter = 'all'

  /** True after a successful change; the banner asks the user to reload */
  #reloadPending = false

  /** @type {PropagationInfo | null} */
  #propagation = null

  /** @type {(() => void) | null} */
  #onConfirm = null

  /** Text the user must type to enable the OK button of the confirmation dialog, or null */
  #confirmExpected = null

  /** @type {AvailablePluginsResponse | null} */
  #available = null

  /** Whether the operator enabled runtime install */
  #installEnabled = false

  /**
   * Keys (`repository#id`) of the plugins whose install or upgrade is running; their buttons show a spinner
   * @type {Set<string>}
   */
  #installing = new Set()

  /** Whether the server can restart its worker processes itself */
  #restartSupported = false

  /** Whether "Upgrade installed" is running */
  #upgradingAll = false

  /**
   * Name of the admin user for whom the plugin updates were checked in this page
   * @type {string | null}
   */
  #updatesCheckedFor = null

  /** @returns {pluginAdminDialogPart['tabs']['installedPanel']} */
  get #installedUi() { return this.#dialogUi.tabs.installedPanel }

  /** @returns {pluginAdminDialogPart['tabs']['availablePanel']} */
  get #availableUi() { return this.#dialogUi.tabs.availablePanel }

  /**
   * @param {ApplicationState} _state
   */
  async install(_state) {
    await super.install(_state)
    this.#logger.debug(`Installing plugin "plugin-admin"`)

    this.#dialogUi = this.createUi(createSingleFromTemplate('plugin-admin-dialog', document.body))
    this.#confirmUi = this.createUi(createSingleFromTemplate('plugin-admin-confirm-dialog', document.body))

    this.#dialogUi.closeBtn.addEventListener('click', () => this.#dialogUi.hide())
    // Other clients reload when the plugins change; this one waits until the dialog is closed
    const services = this.getDependency('services')
    this.#dialogUi.addEventListener('sl-show', e => {
      if (e.target === this.#dialogUi) services.holdServerChangeReload(true)
    })
    this.#dialogUi.addEventListener('sl-after-hide', e => {
      if (e.target === this.#dialogUi) services.holdServerChangeReload(false)
    })
    this.#installedUi.searchInput.addEventListener('sl-input', () => this.#render())
    this.#dialogUi.reloadBanner.reloadBtn.addEventListener('click', () => window.location.reload())
    this.#dialogUi.restartBanner.restartBtn.addEventListener('click', () => this.#confirmRestart())

    this.#installedUi.statusChips.addEventListener('click', e => {
      const chip = /** @type {HTMLElement} */ (e.target).closest('[data-status]')
      if (chip instanceof HTMLElement) {
        this.#statusFilter = chip.dataset.status
        this.#render()
      }
    })
    this.#installedUi.pluginList.addEventListener('sl-change', e => {
      const sw = /** @type {HTMLElement} */ (e.target).closest('sl-switch')
      if (sw instanceof HTMLElement) this.#toggle(sw.dataset.id, /** @type {any} */ (sw).checked)
    })
    this.#installedUi.pluginList.addEventListener('click', e => {
      const target = /** @type {HTMLElement} */ (e.target)
      const link = target.closest('[data-go]')
      if (link instanceof HTMLElement) this.#goTo(link.dataset.go)
      const remove = target.closest('[data-remove]')
      if (remove instanceof HTMLElement) this.#confirmRemove(remove.dataset.remove)
    })

    this.#dialogUi.tabs.addEventListener('sl-tab-show', e => {
      if (/** @type {CustomEvent} */ (e).detail.name === 'available' && !this.#available) this.#loadAvailable(false)
    })
    this.#availableUi.availableSearch.addEventListener('sl-input', () => this.#renderAvailable())
    this.#availableUi.refreshBtn.addEventListener('click', () => this.#loadAvailable(true))
    this.#availableUi.upgradeAllBtn.addEventListener('click', () => this.#confirmUpgradeAll())
    this.#availableUi.availableList.addEventListener('click', e => {
      const button = /** @type {HTMLElement} */ (e.target).closest('[data-install]')
      if (button instanceof HTMLElement && !button.hasAttribute('disabled')) this.#confirmInstall(button.dataset.repo, button.dataset.install)
    })

    this.#confirmUi.confirmInput.addEventListener('sl-input', () => {
      this.#confirmUi.okBtn.disabled = this.#confirmUi.confirmInput.value.trim() !== this.#confirmExpected
    })
    this.#confirmUi.cancelBtn.addEventListener('click', () => {
      this.#onConfirm = null
      this.#confirmUi.hide()
      this.#render() // reset the switch the user just flipped
    })
    this.#confirmUi.okBtn.addEventListener('click', () => {
      const run = this.#onConfirm
      this.#onConfirm = null
      this.#confirmUi.hide()
      if (run) run()
    })

    this.#menuItem = createSingleFromTemplate('plugin-admin-menu-item')
    this.#menuItem.addEventListener('click', () => this.#open())
  }

  async start() {
    this.#menuItem.style.display = userIsAdmin(this.state.user) ? '' : 'none'
    this.#checkForUpdates(this.state.user)
  }

  /**
   * @param {any} newUser
   */
  async onUserChange(newUser) {
    if (this.#menuItem) {
      this.#menuItem.style.display = userIsAdmin(newUser) ? '' : 'none'
    }
    this.#checkForUpdates(newUser)
  }

  /**
   * Once per page and admin user: if runtime install is enabled, read the plugin repositories
   * (the server caches them for an hour) and tell the admin about updates of installed plugins.
   * Runs in the background; failures are only logged.
   * @param {any} user
   */
  async #checkForUpdates(user) {
    if (!userIsAdmin(user)) {
      this.#updatesCheckedFor = null
      return
    }
    if (this.#updatesCheckedFor === user.username) return
    this.#updatesCheckedFor = user.username
    try {
      await this.#load()
      if (!this.#installEnabled) return
      this.#available = await this.#api.pluginsAdminAvailable({ refresh: false })
    } catch (error) {
      this.#logger.warn('Could not check for plugin updates: ' + String(error))
      return
    }
    this.#renderAvailable()
    const updates = upgradablePlugins(this.#available)
    if (updates.length) this.#showUpdateAlert(updates)
  }

  /**
   * Show a toast listing the plugin updates, with a button that opens the "Available" tab
   * @param {AvailablePlugin[]} updates
   */
  #showUpdateAlert(updates) {
    /** @type {HTMLElement & pluginUpdateAlertPart & { toast: () => Promise<void>, hide: () => Promise<void> }} */
    const alert = this.createUi(createSingleFromTemplate('plugin-admin-update-alert', document.body))
    const names = updates.map(p => `${p.id} (v${p.installed_version} → v${p.latest_version})`).join(', ')
    alert.updateText.textContent = t('plugin-admin:update_alert.text', { count: updates.length, names })
    alert.openBtn.addEventListener('click', () => {
      alert.hide()
      this.#open('available')
    })
    alert.toast()
  }

  /**
   * Load the plugin list and open the dialog
   * @param {'installed' | 'available'} [tab] - Tab to show
   */
  async #open(tab) {
    try {
      await this.#load()
      this.#render()
      this.#dialogUi.show()
      if (tab === 'available' && this.#installEnabled) {
        this.#dialogUi.tabs.show('available')
        this.#renderAvailable()
      }
    } catch (error) {
      this.#logger.error('Failed to open plugin manager: ' + String(error))
      notify(t('plugin-admin:load_failed'), 'danger', 'exclamation-octagon')
    }
  }

  async #load() {
    const response = await this.#api.pluginsAdmin()
    this.#plugins = response.plugins
    this.#propagation = response.propagation
    this.#installEnabled = response.install_enabled
    this.#restartSupported = response.restart_supported
  }

  /**
   * Load the plugins of the plugin repositories and show them in the "Available" tab
   * @param {boolean} refresh - Read the repositories again instead of using the server's cache
   */
  async #loadAvailable(refresh) {
    const ui = this.#availableUi
    ui.refreshBtn.loading = true
    ui.availableNote.textContent = t('plugin-admin:available.reading')
    try {
      this.#available = await this.#api.pluginsAdminAvailable({ refresh })
    } catch (error) {
      this.#logger.error('Failed to load available plugins: ' + String(error))
      ui.availableNote.textContent = t('plugin-admin:available.read_failed', { error: error instanceof Error ? error.message : String(error) })
      return
    } finally {
      ui.refreshBtn.loading = false
    }
    this.#renderAvailable()
  }

  /**
   * Poll the plugin list until all server worker processes have applied a change
   * (each worker checks the shared plugin state every few seconds)
   * @param {number} generation - Generation of the change
   */
  async #awaitPropagation(generation) {
    const deadline = Date.now() + PROPAGATION_TIMEOUT_MS
    while (Date.now() < deadline) {
      await this.#load()
      const prop = this.#propagation
      if (!prop || prop.generation !== generation || prop.pending === 0) return
      this.#render()
      await new Promise(resolve => setTimeout(resolve, PROPAGATION_POLL_MS))
    }
    this.#logger.warn(`Plugin change ${generation} has not reached all server processes within ${PROPAGATION_TIMEOUT_MS} ms`)
  }

  /**
   * @param {string} id
   * @returns {PluginAdminInfo | undefined}
   */
  #byId(id) {
    return this.#plugins.find(p => p.id === id)
  }

  /** Re-render summary, status chips and plugin rows */
  #render() {
    const ui = this.#installedUi
    /** @type {Record<string, number>} */
    const counts = { all: this.#plugins.length }
    for (const p of this.#plugins) counts[p.status] = (counts[p.status] || 0) + 1
    this.#dialogUi.summary.textContent = t('plugin-admin:summary', { active: counts.active || 0, count: this.#plugins.length })
    this.#dialogUi.tabs.availableTab.style.display = this.#installEnabled ? '' : 'none'

    ui.statusChips.innerHTML = STATUS_ORDER
      .filter(k => k === 'all' || counts[k])
      .map(k => `<sl-button size="small" pill data-status="${k}" variant="${this.#statusFilter === k ? 'primary' : 'default'}">${esc(statusLabel(k))} (${counts[k]})</sl-button>`)
      .join('')

    const q = ui.searchInput.value.trim().toLowerCase()
    const rows = this.#plugins.filter(p =>
      (this.#statusFilter === 'all' || p.status === this.#statusFilter) &&
      (!q || `${p.id} ${p.name} ${p.description} ${p.category}`.toLowerCase().includes(q)))

    ui.pluginList.innerHTML = rows.length
      ? rows.map(p => this.#rowHtml(p)).join('')
      : `<div style="padding: 1.5rem; text-align: center; color: var(--sl-color-neutral-600);">${esc(t('plugin-admin:no_match'))}</div>`
    const banner = this.#dialogUi.reloadBanner
    banner.style.display = this.#reloadPending ? '' : 'none'
    const prop = this.#propagation
    banner.bannerText.textContent = prop && prop.pending > 0
      ? t('plugin-admin:banner.propagating', { done: prop.workers - prop.pending, total: prop.workers })
      : t('plugin-admin:banner.reload')

    const restart = this.#dialogUi.restartBanner
    const restartPending = prop ? prop.restart_pending : 0
    restart.style.display = restartPending > 0 ? '' : 'none'
    restart.restartBtn.style.display = this.#restartSupported ? '' : 'none'
    restart.restartText.textContent = this.#restartSupported
      ? t('plugin-admin:banner.restart_workers', { pending: restartPending, total: prop?.workers ?? 1 })
      : t('plugin-admin:banner.restart_server')
  }

  /** Render the "Available" tab */
  #renderAvailable() {
    const ui = this.#availableUi
    const data = this.#available
    if (!data) return
    const owners = data.trusted_owners.join(', ') || t('plugin-admin:available.no_owners')
    const errors = Object.entries(data.errors)
    ui.availableNote.innerHTML = esc(t('plugin-admin:available.note', { owners }))
      + ' ' + esc(data.trusted_only ? t('plugin-admin:available.others_hidden') : t('plugin-admin:available.others_unverified'))
      + errors.map(([source, message]) => `<div style="color: var(--sl-color-danger-700); margin-top: 0.25rem;">${esc(source)}: ${esc(message)}</div>`).join('')
    const q = ui.availableSearch.value.trim().toLowerCase()
    const rows = data.plugins.filter(p => !q || `${p.id} ${p.description} ${p.repository}`.toLowerCase().includes(q))
    ui.availableList.innerHTML = rows.length
      ? rows.map(p => this.#availableRowHtml(p)).join('')
      : `<div style="padding: 1.5rem; text-align: center; color: var(--sl-color-neutral-600);">${esc(t('plugin-admin:available.empty'))}</div>`
    const upgradable = upgradablePlugins(data).length
    ui.upgradeAllBtn.style.display = upgradable || this.#upgradingAll ? '' : 'none'
    ui.upgradeAllBtn.loading = this.#upgradingAll
    ui.upgradeAllBtn.disabled = this.#upgradingAll || this.#installing.size > 0
    ui.upgradeAllBtn.title = upgradable ? t('plugin-admin:upgrade_all.tooltip', { count: upgradable }) : ''
  }

  /**
   * @param {AvailablePlugin} p
   * @returns {string}
   */
  #availableRowHtml(p) {
    const installed = p.installed_version
    const busy = this.#installing.has(installKey(p)) ? ' loading disabled' : ''
    let action = ''
    if (p.installable && !installed) {
      action = `<sl-button size="small" variant="primary" data-install="${esc(p.id)}" data-repo="${esc(p.repository)}"${busy}><sl-icon slot="prefix" name="download"></sl-icon>${esc(t('plugin-admin:available.install', { version: p.latest_version ?? '' }))}</sl-button>`
    } else if (p.installable && p.update_available) {
      action = `<sl-button size="small" variant="primary" data-install="${esc(p.id)}" data-repo="${esc(p.repository)}"${busy}><sl-icon slot="prefix" name="download"></sl-icon>${esc(t('plugin-admin:available.upgrade', { version: p.latest_version ?? '' }))}</sl-button>`
    }
    const reason = !p.latest_version
      ? t('plugin-admin:available.no_wheel')
      : p.unmet_requirements.length
        ? t('plugin-admin:available.unmet', { packages: p.unmet_requirements.join(', ') })
        : p.incompatible_reason ?? (p.install_packages?.length ? t('plugin-admin:available.packages', { packages: p.install_packages.join(', ') }) : null)
    return `<div data-available="${esc(p.id)}" style="display: grid; grid-template-columns: 1fr auto; gap: 0.75rem; padding: 0.85rem 1rem; border-bottom: 1px solid var(--sl-color-neutral-200);">
      <div>
        <div style="display: flex; gap: 0.5rem; align-items: baseline; flex-wrap: wrap;">
          <strong>${esc(p.id)}</strong>${p.latest_version ? `<small>v${esc(p.latest_version)}</small>` : ''}
          ${p.trusted ? `<sl-badge variant="success" pill>${esc(t('plugin-admin:badge.trusted'))}</sl-badge>` : `<sl-badge variant="warning" pill>${esc(t('plugin-admin:badge.unverified'))}</sl-badge>`}
          ${installed ? `<sl-badge variant="neutral" pill>${esc(t('plugin-admin:badge.installed', { version: installed }))}</sl-badge>` : ''}
          ${p.update_available ? `<sl-badge variant="primary" pill>${esc(t('plugin-admin:badge.update'))}</sl-badge>` : ''}
        </div>
        <div style="color: var(--sl-color-neutral-600); margin-top: 0.15rem;">${esc(p.description)}</div>
        ${reason && !(installed && !p.update_available && p.compatible) ? `<div style="font-size: 0.85em; margin-top: 0.3rem; color: var(--sl-color-warning-700);">${esc(reason)}</div>` : ''}
        <div style="margin-top: 0.3rem; font-size: 0.8em; color: var(--sl-color-neutral-500); display: flex; gap: 0.75rem; flex-wrap: wrap;">
          <a href="https://github.com/${esc(p.repository)}" target="_blank" rel="noopener">${esc(p.repository)}</a>
          ${p.requires.length ? `<span>${esc(t('plugin-admin:available.requires', { plugins: p.requires.join(', ') }))}</span>` : ''}
        </div>
      </div>
      <div style="display: flex; flex-direction: column; gap: 0.35rem; align-items: flex-end;">
        ${action}
        ${p.readme_url ? `<sl-button size="small" href="${esc(p.readme_url)}" target="_blank" rel="noopener"><sl-icon slot="prefix" name="book"></sl-icon>README</sl-button>` : ''}
      </div>
    </div>`
  }

  /**
   * @param {PluginAdminInfo} p
   * @returns {string}
   */
  #rowHtml(p) {
    const canToggle = !p.protected && ['active', 'disabled', 'inactive'].includes(p.status)
    const dim = p.status === 'active' ? '' : 'opacity: 0.65;'
    /** @param {string[]} ids */
    const chips = ids => ids.map(id => `<sl-button size="small" variant="default" data-go="${esc(id)}" style="font-family: var(--sl-font-mono);">${esc(id)}</sl-button>`).join(' ')
    const directDependents = this.#plugins.filter(o => o.dependencies.includes(p.id)).map(o => o.id)
    const reasonColor = ['failed', 'incompatible'].includes(p.status) ? 'danger' : 'warning'
    return `<div id="plugin-row-${esc(p.id)}" style="display: grid; grid-template-columns: 3rem 1fr auto; gap: 0.75rem; padding: 0.85rem 1rem; border-bottom: 1px solid var(--sl-color-neutral-200);">
      <sl-switch style="align-self: start; justify-self: start; margin-top: 0.15rem;" data-id="${esc(p.id)}" ${p.enabled && !['unavailable', 'incompatible', 'failed'].includes(p.status) ? 'checked' : ''} ${canToggle ? '' : 'disabled'} title="${p.protected ? esc(t('plugin-admin:row.protected_tooltip')) : ''}"></sl-switch>
      <div style="${dim}">
        <div style="display: flex; gap: 0.5rem; align-items: baseline; flex-wrap: wrap;">
          <strong>${esc(p.name)}</strong><small>v${esc(p.version)}</small>
          <sl-badge variant="${STATUS_VARIANTS[p.status]}" pill>${esc(statusLabel(p.status))}</sl-badge>
          ${p.protected ? `<sl-badge variant="neutral" pill>${esc(t('plugin-admin:badge.protected'))}</sl-badge>` : ''}
          ${p.restart_pending ? `<sl-badge variant="primary" pill>${esc(t('plugin-admin:badge.restart_pending'))}</sl-badge>` : ''}
        </div>
        <div style="color: var(--sl-color-neutral-600); margin-top: 0.15rem;">${esc(p.description)}</div>
        ${p.status_reason ? `<div style="font-size: 0.85em; margin-top: 0.3rem; color: var(--sl-color-${reasonColor}-700);">${esc(p.status_reason_detail ? translateServerMessage(p.status_reason_detail) : p.status_reason)}</div>` : ''}
        ${p.dependencies.length || directDependents.length ? `<div style="margin-top: 0.4rem; display: flex; gap: 0.25rem 1rem; flex-wrap: wrap; font-size: 0.85em; color: var(--sl-color-neutral-600); align-items: center;">
          ${p.dependencies.length ? `<span>${esc(t('plugin-admin:row.requires'))} ${chips(p.dependencies)}</span>` : ''}
          ${directDependents.length ? `<span>${esc(t('plugin-admin:row.required_by'))} ${chips(directDependents)}</span>` : ''}</div>` : ''}
        <div style="margin-top: 0.3rem; font-size: 0.8em; color: var(--sl-color-neutral-500); display: flex; gap: 0.75rem; flex-wrap: wrap;">
          <span>${esc(p.category)}</span><span>${esc(p.source === 'site' ? t('plugin-admin:row.installed_from', { source: p.installed_from ?? '' }) : p.source === 'external' ? t('plugin-admin:row.external') : t('plugin-admin:row.builtin'))}</span>${p.requires_pte ? `<span>${esc(t('plugin-admin:row.requires_pte', { version: p.requires_pte }))}</span>` : ''}
          <span>${esc(t('plugin-admin:row.menu_items', { count: p.menu_endpoints }))}</span>${p.has_frontend_extension ? `<span>${esc(t('plugin-admin:row.frontend_extension'))}</span>` : ''}
        </div>
      </div>
      <div style="display: flex; flex-direction: column; gap: 0.35rem; align-items: flex-end;">
        ${p.readme_url ? `<sl-button size="small" href="${esc(p.readme_url)}" target="_blank" rel="noopener"><sl-icon slot="prefix" name="book"></sl-icon>README</sl-button>` : ''}
        ${p.removable ? `<sl-button size="small" data-remove="${esc(p.id)}"><sl-icon slot="prefix" name="trash"></sl-icon>${esc(t('plugin-admin:remove.button'))}</sl-button>` : ''}
      </div>
    </div>`
  }

  /**
   * Clear filters, scroll to a plugin row and highlight it briefly
   * @param {string} id
   */
  #goTo(id) {
    this.#statusFilter = 'all'
    this.#installedUi.searchInput.value = ''
    this.#render()
    const row = this.#installedUi.pluginList.querySelector(`#plugin-row-${CSS.escape(id)}`)
    if (row instanceof HTMLElement) {
      row.scrollIntoView({ block: 'center', behavior: 'smooth' })
      row.style.transition = 'background 0.3s'
      row.style.background = 'var(--sl-color-primary-100)'
      setTimeout(() => { row.style.background = '' }, 1200)
    }
  }

  /**
   * Show the confirmation dialog listing affected plugins
   * @param {string} title
   * @param {string} text
   * @param {string[]} ids
   * @param {string} okLabel
   * @param {'primary'|'danger'} variant
   * @param {() => void} onOk
   * @param {string | null} [expected] - Text the user must type to confirm
   */
  #confirm(title, text, ids, okLabel, variant, onOk, expected = null) {
    const c = this.#confirmUi
    this.#confirmExpected = expected
    c.confirmInput.value = ''
    c.confirmInput.style.display = expected ? '' : 'none'
    c.confirmInput.placeholder = expected ?? ''
    c.okBtn.disabled = Boolean(expected)
    c.label = title
    c.text.textContent = text
    c.affectedList.innerHTML = ids.map(id => {
      const p = this.#byId(id)
      const status = p?.status ?? 'inactive'
      return `<li style="display: flex; justify-content: space-between; align-items: center; padding: 0.4rem 0.6rem; border: 1px solid var(--sl-color-neutral-200); border-radius: var(--sl-border-radius-small);"><span><strong>${esc(p?.name ?? id)}</strong> <small>${esc(id)}</small></span><sl-badge variant="${STATUS_VARIANTS[status]}" pill>${esc(statusLabel(status))}</sl-badge></li>`
    }).join('')
    c.okBtn.textContent = okLabel
    c.okBtn.variant = variant
    this.#onConfirm = onOk
    c.show()
  }

  /**
   * Toggle a plugin. Asks for confirmation if other plugins are affected; the server
   * re-validates and answers 409 if a cascade was not confirmed.
   * @param {string} id
   * @param {boolean} enable
   */
  #toggle(id, enable) {
    const p = this.#byId(id)
    if (!p) return
    if (!enable) {
      const affected = p.dependents.filter(d => this.#byId(d)?.status === 'active')
      if (affected.length) {
        this.#confirm(
          t('plugin-admin:disable.title', { name: p.name }),
          t('plugin-admin:disable.text', { count: affected.length, name: p.name }),
          affected, t('plugin-admin:disable.ok'), 'danger', () => this.#apply(p, false, true))
        return
      }
      this.#apply(p, false, false)
      return
    }
    const needed = this.#requiredDisabled(p)
    if (needed.length) {
      this.#confirm(
        t('plugin-admin:enable.title', { name: p.name }),
        t('plugin-admin:enable.text', { count: needed.length, name: p.name }),
        needed, t('plugin-admin:enable.ok'), 'primary', () => this.#apply(p, true, true))
      return
    }
    this.#apply(p, true, false)
  }

  /**
   * @param {PluginAdminInfo} p
   * @returns {string[]} Explicitly disabled plugins that p depends on, directly or indirectly
   */
  #requiredDisabled(p) {
    /** @type {Set<string>} */
    const seen = new Set()
    /** @param {PluginAdminInfo} x */
    const walk = x => x.dependencies.forEach(d => {
      const dep = this.#byId(d)
      if (dep && !seen.has(d)) {
        seen.add(d)
        walk(dep)
      }
    })
    walk(p)
    return [...seen].filter(d => !this.#byId(d).enabled)
  }

  /**
   * Call the API, report the outcome and refresh the list
   * @param {PluginAdminInfo} p
   * @param {boolean} enable
   * @param {boolean} cascade
   */
  async #apply(p, enable, cascade) {
    /** @type {ChangeResult | null} */
    let result = null
    try {
      const requestBody = { cascade }
      result = enable
        ? await this.#api.pluginsAdminEnable(p.id, requestBody)
        : await this.#api.pluginsAdminDisable(p.id, requestBody)
      this.#reloadPending = true
      const others = Object.keys(result.changed).filter(id => id !== p.id).length
      const errors = Object.entries(result.errors)
      if (errors.length) {
        notify(`${p.name}: ${errors.map(([id, m]) => `${id}: ${m}`).join('; ')}`, 'danger', 'exclamation-octagon', 8000)
      } else {
        const done = others
          ? (enable ? t('plugin-admin:enable.done_with_others', { name: p.name, count: others }) : t('plugin-admin:disable.done_with_others', { name: p.name, count: others }))
          : (enable ? t('plugin-admin:enable.done', { name: p.name }) : t('plugin-admin:disable.done', { name: p.name }))
        notify(done, 'success', 'check-circle')
      }
    } catch (error) {
      this.#logger.error('Plugin change failed: ' + String(error))
      const params = { name: p.name, error: error instanceof Error ? error.message : String(error) }
      notify(enable ? t('plugin-admin:enable.failed', params) : t('plugin-admin:disable.failed', params), 'danger', 'exclamation-octagon')
    }
    try {
      if (result) {
        await this.#awaitPropagation(result.generation)
      } else {
        await this.#load()
      }
    } catch (error) {
      this.#logger.error('Failed to refresh plugin list: ' + String(error))
    }
    this.#render()
  }

  /**
   * Ask for confirmation and install or upgrade a plugin from the "Available" tab
   * @param {string} repository
   * @param {string} id
   */
  #confirmInstall(repository, id) {
    const p = this.#available?.plugins.find(x => x.id === id && x.repository === repository)
    if (!p || !p.latest_version) return
    const version = p.latest_version
    const upgrade = Boolean(p.installed_version)
    const text = [
      upgrade
        ? t('plugin-admin:install.upgrade_text', { id, from: p.installed_version, to: version, repository })
        : t('plugin-admin:install.install_text', { id, version, repository }),
      p.install_packages?.length ? t('plugin-admin:install.packages', { packages: p.install_packages.join(', ') }) : '',
      p.trusted ? '' : t('plugin-admin:install.untrusted', { repository })
    ].filter(Boolean).join(' ')
    this.#confirm(
      upgrade ? t('plugin-admin:install.upgrade_title', { id }) : t('plugin-admin:install.install_title', { id }),
      text, [], upgrade ? t('plugin-admin:install.upgrade_ok') : t('plugin-admin:install.install_ok'), p.trusted ? 'primary' : 'danger',
      () => this.#install(p, version), p.trusted ? null : repository)
  }

  /**
   * @param {AvailablePlugin} p
   * @param {string} version
   */
  async #install(p, version) {
    const key = installKey(p)
    if (this.#installing.has(key)) return
    this.#installing.add(key)
    this.#renderAvailable()
    const outcome = await this.#runInstall(p, version)
    if (outcome.ok) this.#markInstalled(p, version)
    const message = outcome.ok
      ? [outcome.text, 'success', 'check-circle', 6000]
      : [outcome.text, 'danger', 'exclamation-octagon', 12000]
    // Keep the spinner until the lists show the outcome, then report it
    try {
      await this.#refreshAll()
    } finally {
      this.#installing.delete(key)
      this.#renderAvailable()
    }
    notify(.../** @type {[string, 'success' | 'danger', string, number]} */ (message))
  }

  /**
   * Install or upgrade a plugin through the API
   * @param {AvailablePlugin} p
   * @param {string} version
   * @returns {Promise<{ok: boolean, restartRequired: boolean, text: string}>} Outcome and the message describing it
   */
  async #runInstall(p, version) {
    try {
      const result = await this.#api.pluginsAdminInstall({
        repository: p.repository, id: p.id, version, confirm: p.trusted ? undefined : p.repository
      })
      const params = { id: p.id, version: result.version, count: result.packages?.length ?? 0 }
      const upgraded = result.action === 'upgrade'
      const done = result.packages?.length
        ? (upgraded ? t('plugin-admin:result.upgraded_with_packages', params) : t('plugin-admin:result.installed_with_packages', params))
        : (upgraded ? t('plugin-admin:result.upgraded', params) : t('plugin-admin:result.installed', params))
      const hint = result.restart_required ? t('plugin-admin:result.apply_changes') : result.action === 'install' ? t('plugin-admin:result.enable_it') : ''
      return {
        ok: true,
        restartRequired: result.restart_required,
        text: hint ? `${done}; ${hint}` : done
      }
    } catch (error) {
      this.#logger.error('Plugin install failed: ' + String(error))
      /** @type {InstallErrorDetail | undefined} */
      const detail = /** @type {any} */ (error)?.detail
      const failed = t('plugin-admin:result.install_failed', { id: p.id, error: error instanceof Error ? error.message : String(error) })
      const unmet = detail?.unmet?.length ? ` ${t('plugin-admin:result.missing', { packages: detail.unmet.join(', ') })}` : ''
      return { ok: false, restartRequired: false, text: failed + unmet }
    }
  }

  /**
   * Ask for confirmation and upgrade all installed plugins that have a newer release.
   * Upgrades of plugins of untrusted owners require typing "upgrade".
   */
  async #confirmUpgradeAll() {
    const updates = upgradablePlugins(this.#available)
    if (!updates.length || this.#upgradingAll) return
    const jobs = this.#restartSupported ? await this.#restartJobsText() : ''
    const untrusted = updates.filter(p => !p.trusted)
    const versions = updates.map(p => `${p.id} v${p.installed_version} → v${p.latest_version}`).join(', ')
    const packages = [...new Set(updates.flatMap(p => p.install_packages ?? []))]
    const text = [
      t('plugin-admin:upgrade_all.text', { count: updates.length, versions }),
      this.#restartSupported ? t('plugin-admin:upgrade_all.restart_workers') : t('plugin-admin:upgrade_all.restart_server'),
      this.#restartSupported ? jobs : '',
      packages.length ? t('plugin-admin:upgrade_all.packages', { packages: packages.join(', ') }) : '',
      untrusted.length ? t('plugin-admin:upgrade_all.untrusted', { count: untrusted.length, repositories: untrusted.map(p => p.repository).join(', '), word: 'upgrade' }) : ''
    ].filter(Boolean).join(' ')
    this.#confirm(t('plugin-admin:upgrade_all.title', { count: updates.length }), text, updates.map(p => p.id),
      t('plugin-admin:upgrade_all.ok'), untrusted.length ? 'danger' : 'primary', () => this.#upgradeAll(updates), untrusted.length ? 'upgrade' : null)
  }

  /**
   * Show a plugin as installed in the given version in the "Available" tab, before the list is
   * reloaded from the server
   * @param {AvailablePlugin} p
   * @param {string} version
   */
  #markInstalled(p, version) {
    p.installed_version = version
    p.update_available = false
  }

  /**
   * Upgrade the plugins one after the other, restart the server processes once if an upgraded
   * plugin is in use, and report the outcome in one message
   * @param {AvailablePlugin[]} updates
   */
  async #upgradeAll(updates) {
    if (this.#upgradingAll) return
    this.#upgradingAll = true
    for (const p of updates) this.#installing.add(installKey(p))
    this.#renderAvailable()
    /** @type {string[]} */
    const upgraded = []
    /** @type {string[]} */
    const failures = []
    let restartRequired = false
    try {
      for (const p of updates) {
        const outcome = await this.#runInstall(p, /** @type {string} */ (p.latest_version))
        this.#installing.delete(installKey(p))
        if (outcome.ok) {
          this.#markInstalled(p, /** @type {string} */ (p.latest_version))
          upgraded.push(`${p.id} v${p.latest_version}`)
          restartRequired ||= outcome.restartRequired
        } else {
          failures.push(outcome.text)
        }
        this.#renderAvailable()
      }
      await this.#refreshAll()
    } finally {
      for (const p of updates) this.#installing.delete(installKey(p))
      this.#upgradingAll = false
      this.#renderAvailable()
    }
    const restartNow = restartRequired && this.#restartSupported
    if (upgraded.length) {
      const done = t('plugin-admin:upgrade_all.done', { plugins: upgraded.join(', ') })
      const hint = restartNow ? t('plugin-admin:upgrade_all.restarting') : restartRequired ? t('plugin-admin:upgrade_all.restart_needed') : ''
      notify(hint ? `${done}; ${hint}` : done, 'success', 'check-circle', 8000)
    }
    if (failures.length) {
      notify(failures.join(' '), 'danger', 'exclamation-octagon', 12000)
    }
    if (restartNow) await this.#restart()
  }

  /**
   * Ask for confirmation and remove a plugin installed in the plugin manager
   * @param {string} id
   */
  #confirmRemove(id) {
    const p = this.#byId(id)
    if (!p) return
    const affected = p.dependents.filter(d => this.#byId(d)?.status === 'active')
    const text = t('plugin-admin:remove.text', { name: p.name, source: p.installed_from })
      + (affected.length ? ` ${t('plugin-admin:remove.dependents', { count: affected.length })}` : '')
    this.#confirm(t('plugin-admin:remove.title', { name: p.name }), text, affected, t('plugin-admin:remove.button'), 'danger', () => this.#remove(p, affected.length > 0))
  }

  /**
   * @param {PluginAdminInfo} p
   * @param {boolean} cascade
   */
  async #remove(p, cascade) {
    try {
      const result = await this.#api.pluginsAdminRemove(p.id, { cascade })
      this.#reloadPending = true
      const done = t('plugin-admin:remove.done', { name: p.name })
      notify(result.restart_required ? `${done}; ${t('plugin-admin:remove.apply_changes')}` : done, 'success', 'check-circle')
    } catch (error) {
      this.#logger.error('Plugin removal failed: ' + String(error))
      notify(t('plugin-admin:remove.failed', { name: p.name, error: error instanceof Error ? error.message : String(error) }), 'danger', 'exclamation-octagon')
    }
    await this.#refreshAll()
  }

  /** Ask for confirmation and restart the server's worker processes */
  async #confirmRestart() {
    const jobs = await this.#restartJobsText()
    this.#confirm(t('plugin-admin:restart.title'),
      t('plugin-admin:restart.text') + (jobs ? ` ${jobs}` : ''),
      [], t('plugin-admin:restart.ok'), 'danger', () => this.#restart())
  }

  /**
   * The sentences about the running jobs that a restart interrupts: an empty string if none
   * runs, a general warning if the list cannot be loaded
   * @returns {Promise<string>}
   */
  async #restartJobsText() {
    try {
      return restartJobsText((await this.#api.pluginsAdminRestartJobs()).jobs)
    } catch (error) {
      this.#logger.warn('Could not list the running jobs: ' + String(error))
      return t('plugin-admin:jobs.unknown')
    }
  }

  /** Restart the worker processes and wait until none runs the previous plugin code */
  async #restart() {
    const button = this.#dialogUi.restartBanner.restartBtn
    button.loading = true
    try {
      await this.#api.pluginsAdminRestart()
      const deadline = Date.now() + RESTART_TIMEOUT_MS
      while (Date.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, RESTART_POLL_MS))
        try {
          await this.#load()
        } catch {
          continue // the process answering may be restarting
        }
        this.#render()
        if (this.#propagation && this.#propagation.restart_pending === 0) break
      }
      this.#reloadPending = true
      notify(t('plugin-admin:restart.done'), 'success', 'check-circle')
    } catch (error) {
      this.#logger.error('Restart failed: ' + String(error))
      notify(t('plugin-admin:restart.failed', { error: error instanceof Error ? error.message : String(error) }), 'danger', 'exclamation-octagon')
    } finally {
      button.loading = false
    }
    await this.#refreshAll()
  }

  /** Reload the installed and (if shown before) the available plugins */
  async #refreshAll() {
    try {
      await this.#load()
      if (this.#available) {
        this.#available = await this.#api.pluginsAdminAvailable({ refresh: false })
        this.#renderAvailable()
      }
    } catch (error) {
      this.#logger.error('Failed to refresh plugin lists: ' + String(error))
    }
    this.#render()
  }
}

export { PluginAdminPlugin }
export default PluginAdminPlugin
