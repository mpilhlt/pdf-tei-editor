/**
 * Translation of the fixed texts of the standalone components `<pte-photographs>` and
 * `<pte-metadata-form>` (`app/public/components/`), which have no access to the catalogs
 */

import { t, hasTranslation } from '../../modules/i18n.js'

/**
 * Translates a fixed text of a standalone component, see `TEXTS` in its module
 * @typedef {(key: string, params?: Record<string, string|number>) => string|undefined} TextTranslator
 */

/**
 * The translator of the fixed texts of a standalone component, from `image-upload:components.<component>.*`
 * @param {string} component
 * @returns {TextTranslator}
 */
export function componentTranslator(component) {
  return (key, params) => {
    const catalogKey = `image-upload:components.${component}.${key}`
    return hasTranslation(catalogKey) ? t(catalogKey, params) : undefined
  }
}
