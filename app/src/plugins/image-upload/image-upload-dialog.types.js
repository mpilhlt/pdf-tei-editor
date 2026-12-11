// AUTO-GENERATED from image-upload-dialog.html — do not edit
// Regenerate with: npm run build:ui-types

/**
 * @typedef {object} imageUploadDialogPart
 * @property {HTMLDivElement} steps
 * @property {HTMLDivElement & mainPart} main
 * @property {import('../../ui.js').SlButton} loadDraft
 * @property {import('../../ui.js').SlButton} saveDraft
 * @property {import('../../ui.js').SlButton} newFromThis
 * @property {HTMLInputElement} draftFile
 * @property {HTMLSpanElement} status
 * @property {HTMLSpanElement} missing
 * @property {import('../../ui.js').SlButton} cancel
 * @property {import('../../ui.js').SlButton} back
 * @property {import('../../ui.js').SlButton} next
 * @property {import('../../ui.js').SlButton} create
 */

/**
 * @typedef {object} mainPart
 * @property {HTMLDivElement & editViewPart} editView
 * @property {HTMLDivElement & checkViewPart} checkView
 */

/**
 * @typedef {object} editViewPart
 * @property {HTMLElement} intro
 * @property {HTMLSpanElement} photographsSummary
 * @property {HTMLDivElement} photographsSlot
 * @property {HTMLDivElement} formSlot
 */

/**
 * @typedef {object} checkViewPart
 * @property {HTMLSpanElement} pdfSummary
 * @property {HTMLDivElement} pdfPages
 * @property {HTMLElement} summary
 * @property {HTMLElement} warnings
 * @property {import('../../ui.js').SlSelect} collection
 * @property {import('../../ui.js').SlInput} docId
 * @property {HTMLElement & createInfoPart} createInfo
 */

/**
 * @typedef {object} createInfoPart
 * @property {HTMLSpanElement} createInfoText
 */

export {}
