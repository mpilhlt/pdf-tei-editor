/**
 * Texts that the server sends in English for things that the core and backend plugins register
 * (OCR engines, extractors, garbage-collection tasks, secret services, metadata fields), in the
 * active locale.
 *
 * A registration with an `i18n_prefix` (e.g. `plugin.grobid:extractor`) has its texts in the
 * catalogs under `<prefix>.<key>` (`<prefix>.name`, `<prefix>.label`, ...); a text without a
 * message stays English. See docs/code-assistant/i18n.md, "Backend plugins".
 *
 * @import { ExtractorInfo, MetadataFieldInfo, MetadataWarning, VariantInfo } from './api-client-v1.js'
 * @import { MessageParams } from './i18n.js'
 */

import { hasTranslation, t, translateServerMessage } from './i18n.js'

/**
 * An option of an engine or extractor: a value with a label, a description and, for a choice, its
 * values (`options`).
 * @typedef {object} RegisteredOption
 * @property {string|null=} label
 * @property {string|null=} description
 * @property {unknown} [options] - The values of a choice (an array of strings)
 * @property {Object<string, string>=} valueLabels - Labels of the values of a choice in the active locale
 */

/**
 * The message `<prefix>.<key>` in the active locale, else `fallback`.
 * @template {string|null|undefined} T
 * @param {string|null|undefined} prefix - The `i18n_prefix` of the registration; none: `fallback`
 * @param {string} key - Key below the prefix, e.g. `label` or `options.mode.description`
 * @param {T} fallback - The English text sent by the server
 * @param {MessageParams} [params] - Parameters of the message (the `i18n_params` of the registration)
 * @returns {string|T}
 */
export function registeredText(prefix, key, fallback, params = {}) {
  if (!prefix) return fallback
  const fullKey = `${prefix}.${key}`
  return hasTranslation(fullKey) ? t(fullKey, params) : fallback
}

/**
 * The labels of the values of a choice that have a message `<prefix>.<path>.values.<value>`.
 * @param {string|null|undefined} prefix
 * @param {string} path - Key of the choice below the prefix, e.g. `options.mode`; empty: directly below the prefix
 * @param {unknown} values - The values (an array of strings; anything else has no labels)
 * @returns {Object<string, string>} Empty if no value has a message
 */
export function registeredValueLabels(prefix, path, values) {
  /** @type {Object<string, string>} */
  const labels = {}
  if (!prefix || !Array.isArray(values)) return labels
  for (const value of values) {
    if (typeof value !== 'string') continue
    const label = registeredText(prefix, `${path ? `${path}.` : ''}values.${value}`, null)
    if (label) labels[value] = label
  }
  return labels
}

/**
 * Options with their labels, descriptions and value labels (`valueLabels`) in the active locale:
 * the messages `<prefix>.options.<option>.label`, `.description` and `.values.<value>`.
 * @template {RegisteredOption} O
 * @param {string|null|undefined} prefix
 * @param {Object<string, O>|null|undefined} options
 * @returns {Object<string, O>}
 */
export function localizeOptions(prefix, options) {
  /** @type {Object<string, O>} */
  const result = {}
  for (const [key, info] of Object.entries(options ?? {})) {
    if (!prefix || !info || typeof info !== 'object') {
      result[key] = info
      continue
    }
    const valueLabels = registeredValueLabels(prefix, `options.${key}`, info.options)
    result[key] = {
      ...info,
      label: registeredText(prefix, `options.${key}.label`, info.label),
      description: registeredText(prefix, `options.${key}.description`, info.description),
      ...(Object.keys(valueLabels).length ? { valueLabels } : {})
    }
  }
  return result
}

/**
 * An engine or extractor with its name, description and options in the active locale (its
 * `i18n_prefix`: `<prefix>.name`, `.description`, `.options.<option>.label`, `.description`,
 * `.values.<value>`).
 * @template {{name: string, description?: string|null, options?: Object<string, any>|null, i18n_prefix?: string|null}} I
 * @param {I} info
 * @returns {I}
 */
export function localizeRegisteredInfo(info) {
  const prefix = info.i18n_prefix
  if (!prefix) return info
  return {
    ...info,
    name: registeredText(prefix, 'name', info.name),
    description: registeredText(prefix, 'description', info.description),
    ...(info.options ? { options: localizeOptions(prefix, info.options) } : {})
  }
}

/**
 * An extractor with its texts in the active locale: those of {@link localizeRegisteredInfo} and the
 * labels and descriptions of its variants (`variantInfo`, shown in the Model Variant menu):
 * `<prefix>.variants.<variant id>.label` and `.description`.
 * @param {ExtractorInfo} extractor
 * @returns {ExtractorInfo}
 */
export function localizeExtractor(extractor) {
  const prefix = extractor.i18n_prefix
  if (!prefix) return extractor
  /** @type {Object<string, VariantInfo>} */
  const variantInfo = {}
  for (const [id, info] of Object.entries(extractor.variantInfo ?? {})) {
    variantInfo[id] = {
      ...info,
      label: registeredText(prefix, `variants.${id}.label`, info.label),
      description: registeredText(prefix, `variants.${id}.description`, info.description)
    }
  }
  return { ...localizeRegisteredInfo(extractor), ...(extractor.variantInfo ? { variantInfo } : {}) }
}

/**
 * A registration with a label and a description (a garbage-collection task, a secret service) with
 * these texts in the active locale: `<prefix>.label`, `<prefix>.description`, with the parameters
 * `i18n_params` (secret services).
 * @template {{label: string, description?: string, i18n_prefix?: string|null, i18n_params?: MessageParams}} L
 * @param {L} item
 * @returns {L}
 */
export function localizeLabeled(item) {
  const prefix = item.i18n_prefix
  if (!prefix) return item
  const params = item.i18n_params ?? {}
  return {
    ...item,
    label: registeredText(prefix, 'label', item.label, params),
    ...(typeof item.description === 'string' ? { description: registeredText(prefix, 'description', item.description, params) } : {})
  }
}

/**
 * A metadata field with its texts in the active locale: `<prefix>.label`, `.help`, `.section` and
 * the labels of its choices (`<prefix>.values.<choice>`, in `valueLabels`).
 * @template {MetadataFieldInfo} F
 * @param {F} field
 * @returns {F}
 */
export function localizeMetadataField(field) {
  const prefix = field.i18n_prefix
  if (!prefix) return field
  const valueLabels = registeredValueLabels(prefix, '', field.choices)
  return {
    ...field,
    label: registeredText(prefix, 'label', field.label),
    help: registeredText(prefix, 'help', field.help),
    section: registeredText(prefix, 'section', field.section),
    ...(Object.keys(valueLabels).length ? { valueLabels } : {})
  }
}

/**
 * The text of a warning about a metadata value in the active locale: its message code, with the
 * parameter `label` replaced by the translated label of the field; else its English text.
 * @param {MetadataWarning} warning
 * @param {Array<MetadataFieldInfo>} [fields] - The fields of the variant, for the translated label
 * @returns {string}
 */
export function metadataWarningText(warning, fields = []) {
  const detail = warning.message_detail
  if (!detail?.code) return warning.message
  const field = fields.find(f => f.id === warning.field)
  const params = { ...detail.params }
  if ('label' in params && field) params.label = localizeMetadataField(field).label
  return translateServerMessage({ code: detail.code, params, message: detail.message })
}

/**
 * A page that a plugin contributes to the user manual, with its title, description and plugin name
 * in the active locale: the messages `manual.<page id>.title`, `manual.<page id>.description` and
 * `metadata.name` of the plugin's catalog (namespace `plugin.<plugin id>`).
 * @template {{plugin_id: string, plugin_name: string, id: string, title: string, description: string}} C
 * @param {C} contribution
 * @returns {C}
 */
export function localizeManualContribution(contribution) {
  const prefix = `plugin.${contribution.plugin_id}:`
  /** @param {string} key @param {string} fallback */
  const text = (key, fallback) => hasTranslation(prefix + key) ? t(prefix + key) : fallback
  return {
    ...contribution,
    title: text(`manual.${contribution.id}.title`, contribution.title),
    description: text(`manual.${contribution.id}.description`, contribution.description),
    plugin_name: text('metadata.name', contribution.plugin_name)
  }
}
