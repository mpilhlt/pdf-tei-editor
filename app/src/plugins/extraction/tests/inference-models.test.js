#!/usr/bin/env node

/**
 * Unit tests for the model choice of extractors that run on an LLM: required capabilities,
 * models grouped by provider with whose key they run on, and the preselected model.
 * @testCovers app/src/plugins/extraction/inference-models.js
 */

import { describe, it } from 'node:test'
import assert from 'node:assert'
import { requiredCapabilities, qualifyingModelGroups, defaultModelChoice, describeCapabilities } from '../inference-models.js'

/**
 * @param {string} id
 * @param {string[]} capabilities
 */
const model = (id, capabilities) => ({ id, label: id.toUpperCase(), capabilities, status: null, free: true })

const providers = [
  { id: 'anthropic', label: 'Anthropic', key_source: /** @type {const} */ ('user_key'), models: [model('claude', ['chat', 'vision'])] },
  { id: 'kisski', label: 'KISSKI', key_source: /** @type {const} */ ('shared'), models: [model('llama', ['chat']), model('qwen-vl', ['chat', 'vision'])] },
  { id: 'mpcdf', label: 'MPCDF', key_source: /** @type {const} */ ('user_account'), models: [model('mistral', ['chat'])] },
  { id: 'empty', label: 'Needs key', key_required: true, models: [] }
]

describe('requiredCapabilities', () => {
  it('is null for extractors without an LLM', () => {
    assert.strictEqual(requiredCapabilities({}), null)
    assert.strictEqual(requiredCapabilities(null), null)
  })
  it('treats uses_inference_model as chat', () => {
    assert.deepStrictEqual(requiredCapabilities({ uses_inference_model: true }), ['chat'])
  })
  it('adds chat to the declared capabilities', () => {
    assert.deepStrictEqual(requiredCapabilities({ inference: { capabilities: ['vision'] }, uses_inference_model: true }), ['chat', 'vision'])
  })
})

describe('qualifyingModelGroups', () => {
  it('offers only models with all capabilities, grouped by provider with the key source', () => {
    const groups = qualifyingModelGroups(providers, ['chat', 'vision'])
    assert.deepStrictEqual(groups.map(g => g.label), ['Anthropic (your key)', 'KISSKI (shared key)'])
    assert.deepStrictEqual(groups[1].models.map(m => m.modelId), ['qwen-vl'])
  })
  it('offers every chat model for chat', () => {
    const groups = qualifyingModelGroups(providers, ['chat'])
    assert.deepStrictEqual(groups.map(g => g.label), ['Anthropic (your key)', 'KISSKI (shared key)', 'MPCDF (your account)'])
  })
  it('names providers without key_source as shared', () => {
    const groups = qualifyingModelGroups([{ id: 'p', label: 'P', models: [model('m', ['chat'])] }], ['chat'])
    assert.strictEqual(groups[0].label, 'P (shared key)')
  })
})

describe('defaultModelChoice', () => {
  const groups = qualifyingModelGroups(providers, ['chat', 'vision'])
  it('takes the first preferred model that qualifies', () => {
    const choice = defaultModelChoice(groups, [{ providerId: 'mpcdf', modelId: 'mistral' }, { providerId: 'kisski', modelId: 'qwen-vl' }])
    assert.deepStrictEqual(choice, { providerId: 'kisski', modelId: 'qwen-vl' })
  })
  it('falls back to the first qualifying model', () => {
    assert.deepStrictEqual(defaultModelChoice(groups, [null, { providerId: 'kisski', modelId: 'llama' }]), { providerId: 'anthropic', modelId: 'claude' })
  })
  it('is null without qualifying models', () => {
    assert.strictEqual(defaultModelChoice([], [{ providerId: 'kisski', modelId: 'llama' }]), null)
  })
})

describe('describeCapabilities', () => {
  it('names the capabilities beyond chat', () => {
    assert.strictEqual(describeCapabilities(['chat', 'vision']), 'image input')
    assert.strictEqual(describeCapabilities(['chat']), 'text input')
  })
})
