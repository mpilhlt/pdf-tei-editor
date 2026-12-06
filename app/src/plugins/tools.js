/**
 * Tools Plugin
 *
 * Provides the task menus of the toolbar. The "Tools" button group holds three split buttons:
 * - "AI tools" (`ai`): everything that calls a language model,
 * - "Tools" (`tools`): document rules, the PDF text layer, GROBID, schemas, sync,
 * - "Reports" (`reports`): read-only views of the open document and of the collections.
 * A separate "Admin" button group holds the `admin` menu with the administration tools.
 *
 * Frontend plugins contribute entries through the `ep.tools.menuItems` extension point
 * ({@link ToolsMenuContribution}), collected once in `start()`. Entries that change at runtime, such
 * as the endpoints of backend plugins added by the backend-plugins plugin, use
 * `addMenuItems(items, section)` and `removeMenuItems(items)`, so a menu mixes entries of both
 * kinds. The section key decides the menu and the section label (see {@link SECTIONS}); an unknown
 * key opens a section of its own at the end of the "Tools" menu, unless the caller names another menu.
 *
 * A section label is hidden via MutationObserver when all items in it are hidden by the calling
 * plugin. A menu without visible items is taken out of its button group, and a group without
 * visible menus is hidden.
 */

/**
 * @import { PluginContext } from '../modules/plugin-context.js'
 * @import { ApplicationState } from '../state.js'
 * @import { SlDropdown, SlMenu, SlMenuItem, SlTooltip } from '../ui.js'
 * @import { toolsGroupPart } from '../templates/tools-button.types.js'
 * @import { adminGroupPart } from '../templates/admin-button.types.js'
 */

import { Plugin } from '../modules/plugin-base.js'
import ep from '../extension-points.js'
import { registerTemplate, createSingleFromTemplate } from '../modules/ui-system.js'

// Register templates
await registerTemplate('tools-button', 'tools-button.html')
await registerTemplate('admin-button', 'admin-button.html')

/**
 * Id of a task menu
 * @typedef {'ai'|'tools'|'reports'|'admin'} ToolsMenuId
 */

/** @type {ToolsMenuId[]} */
export const MENU_IDS = ['ai', 'tools', 'reports', 'admin']

/**
 * Known sections, in display order within their menu. Keys are the section keys that plugins pass
 * to {@link ToolsPlugin#addMenuItems} and that backend plugins use as endpoint `category`.
 * @type {Record<string, {menu: ToolsMenuId, label: string}>}
 */
export const SECTIONS = {
  'inference': { menu: 'ai', label: 'Model' },
  'annotation': { menu: 'ai', label: 'Annotation' },
  'ocr': { menu: 'ai', label: 'OCR' },
  'document-rules': { menu: 'tools', label: 'Document rules' },
  'text-layer': { menu: 'tools', label: 'PDF text layer' },
  'grobid': { menu: 'tools', label: 'GROBID' },
  'schema': { menu: 'tools', label: 'Schema' },
  'sync': { menu: 'tools', label: 'Sync' },
  'document': { menu: 'reports', label: 'This document' },
  'collection': { menu: 'reports', label: 'Collections' },
  'admin-access': { menu: 'admin', label: 'Users & access' },
  'admin-system': { menu: 'admin', label: 'System' },
  'admin-data': { menu: 'admin', label: 'Data' },
}

/**
 * Other names of known sections
 * @type {Record<string, string>}
 */
export const SECTION_ALIASES = {
  'admin': 'admin-system',
  'administration': 'admin-system',
  'converter': 'schema',
}

/**
 * Options of {@link ToolsPlugin#addMenuItems}
 * @typedef {object} AddMenuItemsOptions
 * @property {ToolsMenuId} [menu] - Menu of a section that is not in {@link SECTIONS}. Default: `tools`.
 * @property {string} [label] - Label of a section that is not in {@link SECTIONS}. Default: the key in title case.
 * @property {number} [order=0] - Position within the section: items with a higher order come after
 *   those with a lower one; among items with the same order, those with a `name` attribute are
 *   sorted by it, the others keep the order in which they were added. The backend-plugins plugin
 *   uses 100, so that endpoints of backend plugins follow the entries of frontend plugins.
 */

/**
 * A contribution to the task menus (`ep.tools.menuItems`)
 * @typedef {object} ToolsMenuContribution
 * @property {HTMLElement} element - The menu item
 * @property {string} section - Section key, see {@link SECTIONS}
 * @property {number} [order=0] - Position within the section, ascending; ties are broken by the item's `name`
 * @property {ToolsMenuId} [menu] - Menu of a section that is not in {@link SECTIONS}
 * @property {string} [label] - Label of a section that is not in {@link SECTIONS}
 */

/**
 * @typedef {object} SectionGroup
 * @property {string} key
 * @property {HTMLElement} label
 * @property {HTMLElement} divider
 * @property {HTMLElement[]} items
 */

/**
 * @typedef {object} TaskMenu
 * @property {ToolsMenuId} id
 * @property {HTMLElement} group - The button group that contains the menu
 * @property {SlTooltip} wrapper - The tooltip around the menu's dropdown, the child of the group
 * @property {SlDropdown} dropdown
 * @property {SlMenu} menu
 * @property {SectionGroup[]} sections - In display order
 */

class ToolsPlugin extends Plugin {
  /** @param {PluginContext} context */
  constructor(context) {
    super(context, { name: 'tools', deps: ['logger'] })
  }

  static extensionPoints = [ep.toolbar.contentItems];

  /** @type {HTMLElement & toolsGroupPart} */
  #ui = null

  /** @type {HTMLElement & adminGroupPart} */
  #adminUi = null

  /** @type {Map<ToolsMenuId, TaskMenu>} */
  #menus = new Map()

  /** @type {WeakMap<HTMLElement, number>} The `order` option of each item */
  #itemOrder = new WeakMap()

  /** MutationObserver that updates labels and menus when items are shown or hidden. */
  #observer = new MutationObserver(() => this.#updateAll());

  /**
   * Extension point handler for `ep.toolbar.contentItems`.
   * Called by ToolbarPlugin during start() to collect this plugin's toolbar contribution.
   * Creates the Tools and Admin button groups and wires the scoped UI on first call.
   * @returns {Array<{element: HTMLElement, section: 'right', order: number, priority: number}>}
   */
  [ep.toolbar.contentItems]() {
    this.#createGroups()
    return [
      { element: this.#ui, section: 'right', order: 0, priority: 0 },
      { element: this.#adminUi, section: 'right', order: 1, priority: 0 },
    ]
  }

  /** Create the button groups and the menu registry, once */
  #createGroups() {
    if (this.#ui) return
    this.#ui = this.createUi(createSingleFromTemplate('tools-button'))
    this.#adminUi = this.createUi(createSingleFromTemplate('admin-button'))
    /** @type {Array<[ToolsMenuId, HTMLElement, SlDropdown, SlMenu]>} */
    const dropdowns = [
      ['ai', this.#ui, this.#ui.aiDropdown, this.#ui.aiDropdown.aiMenu],
      ['tools', this.#ui, this.#ui.toolsDropdown, this.#ui.toolsDropdown.toolsMenu],
      ['reports', this.#ui, this.#ui.reportsDropdown, this.#ui.reportsDropdown.reportsMenu],
      ['admin', this.#adminUi, this.#adminUi.adminDropdown, this.#adminUi.adminDropdown.adminMenu],
    ]
    for (const [id, group, dropdown, menu] of dropdowns) {
      const wrapper = /** @type {SlTooltip} */ (dropdown.parentElement)
      // the tooltip would show again while the pointer is over the open menu, which is inside it
      // (tooltips inside the menu send the same events)
      dropdown.addEventListener('sl-show', event => {
        if (event.target === dropdown) { wrapper.disabled = true; wrapper.hide() }
      })
      dropdown.addEventListener('sl-after-hide', event => {
        if (event.target === dropdown) wrapper.disabled = false
      })
      this.#menus.set(id, { id, group, wrapper, dropdown, menu, sections: [] })
      wrapper.remove()
    }
  }

  /**
   * The menu element of a task menu
   * @param {ToolsMenuId} [id='tools']
   * @returns {SlMenu}
   */
  getMenu(id = 'tools') {
    this.#createGroups()
    const menu = this.#menus.get(id)
    if (!menu) throw new Error(`Unknown menu "${id}"`)
    return menu.menu
  }

  /** @returns {SlMenu} The "Tools" menu element */
  get menu() {
    return this.getMenu('tools')
  }

  /**
   * @param {ApplicationState} _state
   */
  async install(_state) {
    await super.install(_state)
    this.getDependency('logger').debug(`Installing plugin "tools"`)
  }

  /**
   * Collects the menu items contributed through `ep.tools.menuItems` (all plugins are installed
   * by now) and adds them to their sections.
   */
  async start() {
    this.getDependency('logger').debug(`Starting plugin "tools"`)
    const results = await this.context.invokePluginEndpoint(ep.tools.menuItems, [], { result: 'values', throws: false })
    /** @type {ToolsMenuContribution[]} */
    const contributions = results.flatMap(items => Array.isArray(items) ? items : [])
    for (const { element, section, order, menu, label } of contributions) {
      if (element instanceof HTMLElement) this.addMenuItems([element], section, { order, menu, label })
    }
  }

  /**
   * The menu and label of a section key
   * @param {string} section
   * @param {AddMenuItemsOptions} [options]
   * @returns {{key: string, menu: ToolsMenuId, label: string}}
   */
  resolveSection(section, options = {}) {
    const key = SECTION_ALIASES[section] ?? section
    const known = SECTIONS[key]
    if (known) return { key, ...known }
    return { key, menu: options.menu ?? 'tools', label: options.label ?? this.#formatSectionName(key) }
  }

  /**
   * Add menu items to a section of a task menu. The section key decides the menu, see
   * {@link SECTIONS}. Items of an existing section are inserted after its last item.
   * @param {HTMLElement[]} elements - Items to add
   * @param {string} [section='other'] - Section key, e.g. `annotation`, `grobid`, `admin-system`
   * @param {AddMenuItemsOptions} [options]
   */
  addMenuItems(elements, section = 'other', options = {}) {
    this.#createGroups()
    const resolved = this.resolveSection(section, options)
    const taskMenu = this.#menus.get(resolved.menu) ?? this.#menus.get('tools')
    let group = taskMenu.sections.find(s => s.key === resolved.key)
    if (!group) group = this.#createSection(taskMenu, resolved.key, resolved.label)
    // before the first item with a higher order (or the same order and a later name), else after
    // the section's last item, so that the result does not depend on which plugin adds first
    const order = options.order ?? 0
    const name = elements[0]?.getAttribute('name') ?? ''
    const index = group.items.findIndex(el => {
      const itemOrder = this.#itemOrder.get(el) ?? 0
      const itemName = el.getAttribute('name') ?? ''
      return itemOrder > order || (itemOrder === order && name !== '' && itemName.localeCompare(name) > 0)
    })
    const insertAt = index === -1 ? group.items.length : index
    let anchor = insertAt === 0 ? group.label : group.items[insertAt - 1]
    for (const el of elements) {
      anchor.after(el)
      anchor = el
      this.#itemOrder.set(el, order)
      this.#observer.observe(el, { attributes: true, attributeFilter: ['style', 'hidden'] })
    }
    group.items.splice(insertAt, 0, ...elements)
    this.#updateAll()
  }

  /**
   * Remove menu items added with {@link ToolsPlugin#addMenuItems}. Sections left empty are removed.
   * @param {HTMLElement[]} elements
   */
  removeMenuItems(elements) {
    for (const taskMenu of this.#menus.values()) {
      for (const group of taskMenu.sections) {
        group.items = group.items.filter(el => !elements.includes(el))
      }
      for (const group of taskMenu.sections.filter(g => g.items.length === 0)) {
        group.label.remove()
        group.divider.remove()
      }
      taskMenu.sections = taskMenu.sections.filter(g => g.items.length > 0)
    }
    elements.forEach(el => el.remove())
    this.#updateAll()
  }

  /**
   * Create a section at its place in the menu: known sections in the order of {@link SECTIONS},
   * other sections after them, sorted by key.
   * @param {TaskMenu} taskMenu
   * @param {string} key
   * @param {string} labelText
   * @returns {SectionGroup}
   */
  #createSection(taskMenu, key, labelText) {
    const knownKeys = Object.keys(SECTIONS)
    const rank = (/** @type {string} */ k) => knownKeys.includes(k) ? knownKeys.indexOf(k) : knownKeys.length
    const divider = document.createElement('sl-divider')
    const label = document.createElement('small')
    label.textContent = labelText
    label.dataset.section = key
    /** @type {SectionGroup} */
    const group = { key, label, divider, items: [] }
    const index = taskMenu.sections.findIndex(s => rank(s.key) > rank(key)
      || (rank(s.key) === knownKeys.length && rank(key) === knownKeys.length && s.key.localeCompare(key) > 0))
    if (index === -1) {
      taskMenu.menu.append(divider, label)
      taskMenu.sections.push(group)
    } else {
      taskMenu.sections[index].divider.before(divider, label)
      taskMenu.sections.splice(index, 0, group)
    }
    return group
  }

  /**
   * Open the dropdown of the menu that contains `item` with `item` focused; if `item` has a
   * submenu, also open the submenu and focus its first entry (the same as pressing the right arrow
   * key on the item).
   * @param {HTMLElement} item - An item added via addMenuItems()
   * @returns {Promise<void>}
   * @throws {Error} If `item` is not in one of the menus
   */
  async openMenuItem(item) {
    const taskMenu = [...this.#menus.values()].find(m => m.menu.contains(item))
    if (!taskMenu) throw new Error('The item is not in a toolbar menu')
    await taskMenu.dropdown.show()
    item.focus()
    item.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, composed: true }))
  }

  /**
   * Show/hide the menus and button groups based on the visibility of their items.
   */
  updateVisibility() {
    this.#updateAll()
  }

  /** Update section labels, menus and groups */
  #updateAll() {
    for (const taskMenu of this.#menus.values()) {
      let first = true
      for (const group of taskMenu.sections) {
        const hidden = group.items.every(el => this.#isHidden(el))
        group.label.style.display = hidden ? 'none' : ''
        // no divider above the first visible section
        group.divider.style.display = hidden || first ? 'none' : ''
        if (!hidden) first = false
      }
      this.#placeMenu(taskMenu, !first)
    }
    for (const group of [this.#ui, this.#adminUi]) {
      if (!group) continue
      group.style.display = group.children.length > 0 ? 'inline-flex' : 'none'
    }
  }

  /**
   * Put a menu into its button group, at its place, or take it out. A hidden child would still
   * count as first or last button of the group, which spoils the rounded corners.
   * @param {TaskMenu} taskMenu
   * @param {boolean} visible
   */
  #placeMenu(taskMenu, visible) {
    const { wrapper, group } = taskMenu
    if (!visible) {
      if (wrapper.parentElement) wrapper.remove()
      return
    }
    if (wrapper.parentElement === group) return
    const order = MENU_IDS.filter(id => this.#menus.get(id).group === group)
    const next = order.slice(order.indexOf(taskMenu.id) + 1)
      .map(id => this.#menus.get(id).wrapper)
      .find(el => el.parentElement === group)
    group.insertBefore(wrapper, next ?? null)
    // A menu item that rendered while detached renders its submenu as a hidden slot and does not
    // render again on reconnect, so its submenu would never open
    for (const item of wrapper.querySelectorAll('sl-menu-item')) {
      /** @type {SlMenuItem} */ (item).requestUpdate()
    }
  }

  /**
   * @param {HTMLElement} el
   * @returns {boolean}
   */
  #isHidden(el) {
    return el.style.display === 'none' || el.hidden
  }

  /**
   * Format a section key into a display label.
   * @param {string} key
   * @returns {string}
   */
  #formatSectionName(key) {
    const text = key.split('-').join(' ')
    return text.charAt(0).toUpperCase() + text.slice(1)
  }
}

export default ToolsPlugin
