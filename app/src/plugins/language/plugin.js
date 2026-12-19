/**
 * Language chooser (#1227): a "Language" submenu in the user menu that lists every locale with a
 * catalog. Choosing one stores it as the user's preference (`i18n.locale`, which follows the user to
 * every browser) and in this browser, then reloads the page, since strings are translated once, at
 * startup. After a login, a preference that differs from the active locale is applied the same way.
 *
 * The locale is chosen at startup by app.js (see initI18n() in modules/i18n.js); without this plugin,
 * it follows the instance default and the browser languages.
 */

/**
 * @import { ApplicationState } from '../../state.js'
 * @import { PluginContext } from '../../modules/plugin-context.js'
 * @import { SlMenuItem } from '../../ui.js'
 * @import { languageMenuItemPart } from './language-menu.types.js'
 */

import { registerTemplate, createSingleFromTemplate } from '../../modules/ui-system.js'
import Plugin from '../../modules/plugin-base.js'
import ep from '../../extension-points.js'
import {
  cacheLocale, getAvailableLocales, getLocale, resolveLocale, LOCALE_PREFERENCE_KEY
} from '../../modules/i18n.js'

await registerTemplate('language-menu', new URL('./language-menu.html', import.meta.url))

/**
 * The name of a locale in its own language, capitalized ("Deutsch", "English"); the code if the
 * browser does not know it.
 * @param {string} locale
 * @returns {string}
 */
export function nativeLanguageName(locale) {
  try {
    const name = new Intl.DisplayNames([locale], { type: 'language' }).of(locale)
    return name ? name.charAt(0).toLocaleUpperCase(locale) + name.slice(1) : locale
  } catch {
    return locale
  }
}

export class LanguagePlugin extends Plugin {
  /**
   * @param {PluginContext} context
   */
  constructor(context) {
    super(context, {
      name: 'language',
      deps: ['client', 'logger']
    })
  }

  static extensionPoints = [ep.toolbar.menuItems]

  get #client() { return this.getDependency('client') }
  get #logger() { return this.getDependency('logger') }

  /** @type {SlMenuItem & languageMenuItemPart | null} */
  #menuItem = null

  /**
   * Reloads the page to apply a new locale; replaced in tests.
   * @type {() => void}
   */
  reload = () => window.location.reload();

  /**
   * The submenu in the "account" section of the user menu, after "User Profile".
   * @returns {Array<{element: HTMLElement, section: string, order: number}>}
   */
  [ep.toolbar.menuItems]() {
    return this.#menuItem ? [{ element: this.#menuItem, section: 'account', order: 10 }] : []
  }

  /**
   * @param {ApplicationState} initialState
   */
  async install(initialState) {
    await super.install(initialState)
    const menuItem = /** @type {SlMenuItem} */ (createSingleFromTemplate('language-menu'))
    this.#menuItem = /** @type {SlMenuItem & languageMenuItemPart} */ (this.createUi(menuItem))
    this.#buildSubmenu()
    this.#menuItem.languageSubmenu.addEventListener('sl-select', event => {
      const item = /** @type {SlMenuItem} */ (/** @type {CustomEvent} */ (event).detail.item)
      // a checkbox item toggles itself: keep only the active locale checked until the reload
      item.checked = item.value === getLocale()
      this.chooseLocale(item.value)
    })
  }

  /** One checkbox item per available locale, the active one checked. */
  #buildSubmenu() {
    const submenu = /** @type {languageMenuItemPart} */ (this.#menuItem).languageSubmenu
    const active = getLocale()
    for (const locale of getAvailableLocales()) {
      const item = document.createElement('sl-menu-item')
      item.setAttribute('type', 'checkbox')
      item.setAttribute('value', locale)
      item.setAttribute('lang', locale)
      if (locale === active) item.setAttribute('checked', '')
      item.textContent = nativeLanguageName(locale)
      submenu.append(item)
    }
  }

  /**
   * After a login, apply the user's preference if it names another available locale. Not awaited:
   * state handlers must not wait for the network.
   * @param {ApplicationState['user']} user
   */
  onUserChange(user) {
    if (user) this.applyPreference()
  }

  /**
   * Load the user's preference and reload in that locale if it differs from the active one.
   * A preference for a locale without a catalog is ignored.
   * @returns {Promise<void>}
   */
  async applyPreference() {
    try {
      const { value } = await this.#client.apiClient.userPreferencesGet(LOCALE_PREFERENCE_KEY)
      if (typeof value !== 'string') return
      const locale = resolveLocale([value], getAvailableLocales(), '')
      if (!locale || locale === getLocale()) return
      this.#logger.info(`Switching to the preferred locale "${locale}"`)
      cacheLocale(locale)
      this.reload()
    } catch (error) {
      this.#logger.warn('language: could not load the preferred locale: ' + String(error))
    }
  }

  /**
   * Make a locale the user's choice: store it on the server (if logged in) and in this browser,
   * then reload the page in it.
   * @param {string} locale
   * @returns {Promise<void>}
   */
  async chooseLocale(locale) {
    if (locale === getLocale()) return
    if (this.state?.user) {
      try {
        await this.#client.apiClient.userPreferencesSet(LOCALE_PREFERENCE_KEY, { value: locale })
      } catch (error) {
        this.#logger.warn('language: could not store the locale preference: ' + String(error))
      }
    }
    cacheLocale(locale)
    this.reload()
  }
}

export default LanguagePlugin
