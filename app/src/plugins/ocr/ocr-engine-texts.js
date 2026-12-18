/**
 * The texts of OCR engines and runs in the active locale: the engine's name, description and
 * options (`i18n_prefix` of the engine, see `fastapi_app/lib/ocr/base.py`) and the message of a run.
 *
 * @import { OcrEngineInfo, OcrOptionInfo, OcrResponse } from '../../modules/api-client-v1.js'
 */

import { t, hasTranslation, translateServerMessage } from '../../modules/i18n.js'

/**
 * The message of an OCR run in the active locale: its sentences translated, else its English text.
 * @param {OcrResponse} result
 * @returns {string}
 */
export function ocrResultMessage(result) {
  const parts = result.message_parts ?? []
  if (!parts.length) return result.message ?? ''
  return parts.map(part => translateServerMessage(part)).join(' ')
}

/**
 * An engine with its texts in the active locale, where the catalogs have them (`i18n_prefix`). The
 * labels of the values of a choice go into `valueLabels`.
 * @param {OcrEngineInfo} engine
 * @returns {OcrEngineInfo}
 */
export function localizeEngine(engine) {
  const prefix = engine.i18n_prefix
  if (!prefix) return engine
  /** @param {string} key @param {string|null|undefined} fallback */
  const text = (key, fallback) => hasTranslation(`${prefix}.${key}`) ? t(`${prefix}.${key}`) : fallback
  /** @type {Object<string, OcrOptionInfo>} */
  const options = {}
  for (const [key, info] of Object.entries(engine.options ?? {})) {
    /** @type {Object<string, string>} */
    const valueLabels = {}
    for (const value of info.options ?? []) {
      const label = text(`options.${key}.values.${value}`, null)
      if (label) valueLabels[value] = label
    }
    options[key] = {
      ...info,
      label: text(`options.${key}.label`, info.label),
      description: text(`options.${key}.description`, info.description),
      ...(Object.keys(valueLabels).length ? { valueLabels } : {})
    }
  }
  return {
    ...engine,
    name: text('name', engine.name) ?? engine.name,
    description: text('description', engine.description) ?? engine.description,
    options
  }
}
