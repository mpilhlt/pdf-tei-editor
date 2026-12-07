/**
 * Errors of the text recognition (OCR) plugin that other plugins check for.
 */

/**
 * Thrown by `OcrPlugin#recognize` when the run was cancelled before its result was stored:
 * the PDF is unchanged
 */
export class OcrCancelledError extends Error {
  constructor() {
    super('Text recognition was cancelled.')
    this.name = 'OcrCancelledError'
  }
}
