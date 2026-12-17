/**
 * Errors of the text recognition (OCR) plugin that other plugins check for.
 */
import { t } from './i18n.js'


/**
 * Thrown by `OcrPlugin#recognize` when the run was cancelled before its result was stored:
 * the PDF is unchanged
 */
export class OcrCancelledError extends Error {
  constructor() {
    super(t('common:ocr.cancelled'))
    this.name = 'OcrCancelledError'
  }
}
