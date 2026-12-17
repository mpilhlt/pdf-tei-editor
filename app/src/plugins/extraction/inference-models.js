/**
 * The models an extractor that runs on an LLM can use: the models of all providers that have the
 * capabilities the extractor declares (`inference.capabilities` of its info), grouped by provider
 * with whose key each provider runs on.
 */

import { t } from '../../modules/i18n.js'

/**
 * @import { ProviderResponse } from '../../modules/api-client-v1.js'
 */

/**
 * @typedef {object} ExtractorInferenceInfo
 * @property {{capabilities?: string[]}|null} [inference] - Capabilities the model must have
 * @property {boolean} [uses_inference_model] - Alias of `inference: {capabilities: ['chat']}`
 */

/**
 * @typedef {object} ModelGroup
 * @property {string} providerId
 * @property {string} label - Group header: provider label and whose key it runs on
 * @property {Array<{providerId: string, modelId: string, label: string}>} models
 */

/**
 * How the key sources of the provider list are named in the group headers
 * @type {Record<string, string>}
 */
export const KEY_SOURCE_LABELS = {
  get user_key() { return t('extraction:key_source.user_key') },
  get user_account() { return t('extraction:key_source.user_account') },
  get shared() { return t('extraction:key_source.shared') }
}

/**
 * How capabilities are named for the user
 * @type {Record<string, string>}
 */
export const CAPABILITY_LABELS = {
  get chat() { return t('extraction:capability.chat') },
  get vision() { return t('extraction:capability.vision') }
}

/**
 * The capabilities the model of an extractor must have, or null if the extractor does not run on
 * an LLM. `chat` is always included.
 * @param {ExtractorInferenceInfo|null|undefined} extractor
 * @returns {string[]|null}
 */
export function requiredCapabilities(extractor) {
  if (!extractor) return null
  /** @type {string[]} */
  let capabilities
  if (extractor.inference) {
    capabilities = extractor.inference.capabilities ?? []
  } else if (extractor.uses_inference_model) {
    capabilities = []
  } else {
    return null
  }
  return [...new Set(['chat', ...capabilities])].sort()
}

/**
 * The models of the providers that have all capabilities, grouped by provider in provider order.
 * Providers without such models are left out.
 * @param {ProviderResponse[]} providers
 * @param {string[]} capabilities
 * @returns {ModelGroup[]}
 */
export function qualifyingModelGroups(providers, capabilities) {
  /** @type {ModelGroup[]} */
  const groups = []
  for (const provider of providers) {
    const models = provider.models
      .filter(model => capabilities.every(c => model.capabilities.includes(c)))
      .map(model => ({ providerId: provider.id, modelId: model.id, label: model.label }))
    if (models.length === 0) continue
    const source = KEY_SOURCE_LABELS[provider.key_source ?? 'shared'] ?? KEY_SOURCE_LABELS.shared
    groups.push({ providerId: provider.id, label: `${provider.label} (${source})`, models })
  }
  return groups
}

/**
 * The model to preselect: the first of the preferred models (e.g. the previous choice, then the
 * one of AI tools > Model) that qualifies, else the first qualifying model, else null.
 * @param {ModelGroup[]} groups
 * @param {Array<{providerId: string, modelId: string}|null>} preferred
 * @returns {{providerId: string, modelId: string}|null}
 */
export function defaultModelChoice(groups, preferred) {
  const models = groups.flatMap(group => group.models)
  for (const pair of preferred) {
    const match = pair && models.find(m => m.providerId === pair.providerId && m.modelId === pair.modelId)
    if (match) return { providerId: match.providerId, modelId: match.modelId }
  }
  return models[0] ? { providerId: models[0].providerId, modelId: models[0].modelId } : null
}

/**
 * The capabilities for the user, e.g. "image input".
 * @param {string[]} capabilities
 * @returns {string}
 */
export function describeCapabilities(capabilities) {
  const shown = capabilities.filter(c => c !== 'chat')
  const list = shown.length ? shown : capabilities
  return list.map(c => CAPABILITY_LABELS[c] ?? c).join(', ')
}
