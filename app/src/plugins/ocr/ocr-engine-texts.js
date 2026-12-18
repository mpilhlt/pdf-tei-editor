/**
 * The texts of OCR engines and runs in the active locale: the engine's name, description and
 * options (`i18n_prefix` of the engine, see `fastapi_app/lib/ocr/base.py`) and the message of a run.
 *
 * @import { OcrEngineInfo, OcrResponse } from '../../modules/api-client-v1.js'
 */

import { translateServerMessage } from '../../modules/i18n.js'
import { localizeRegisteredInfo } from '../../modules/registered-texts.js'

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
  return localizeRegisteredInfo(engine)
}
