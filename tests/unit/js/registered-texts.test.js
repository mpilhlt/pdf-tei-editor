/**
 * Unit tests for the translation of texts of registrations (`i18n_prefix` of extractors, OCR
 * engines, garbage-collection tasks, secret services, metadata fields) and of manual pages of
 * plugins (#1227).
 *
 * @testCovers app/src/modules/registered-texts.js
 */

import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import * as i18n from '../../../app/src/modules/i18n.js'
import {
  localizeExtractor,
  localizeLabeled,
  localizeManualContribution,
  localizeMetadataField,
  localizeOptions,
  localizeRegisteredInfo,
  metadataWarningText,
  registeredText,
  registeredValueLabels
} from '../../../app/src/modules/registered-texts.js'

beforeEach(() => {
  i18n.resetCatalogs()
  i18n.addCatalog('en', {
    'plugin.x:extractor.name': 'Example extractor',
    'plugin.x:extractor.options.mode.label': 'Mode',
    'plugin.x:extractor.options.mode.values.fast': 'Fast',
    'plugin.x:gc.cache.label': 'Cache',
    'plugin.x:fields.kind.label': 'Kind',
    'plugin.x:fields.kind.values.letter': 'Letter',
    'plugin.x:manual.tutorial.title': 'Tutorial',
    'plugin.x:metadata.name': 'Example',
    'server:metadata.required_empty': 'The required field {{label}} is empty.'
  })
  i18n.addCatalog('de', {
    'plugin.x:extractor.name': 'Beispielextraktor',
    'plugin.x:extractor.options.mode.label': 'Modus',
    'plugin.x:extractor.options.mode.values.fast': 'Schnell',
    'plugin.x:extractor.variants.v1.label': 'Variante 1',
    'plugin.x:gc.cache.label': 'Zwischenspeicher',
    'plugin.x:secrets.endpoint.description': 'Inferenz-Endpunkt {{url}}',
    'plugin.x:fields.kind.label': 'Art',
    'plugin.x:fields.kind.values.letter': 'Brief',
    'plugin.x:manual.tutorial.title': 'Anleitung',
    'plugin.x:metadata.name': 'Beispiel',
    'server:metadata.required_empty': 'Das Pflichtfeld {{label}} ist leer.'
  })
  i18n.setLocale('de')
})

describe('registeredText', () => {
  it('translates a key below the prefix and falls back to the English text', () => {
    assert.equal(registeredText('plugin.x:extractor', 'name', 'Example'), 'Beispielextraktor')
    assert.equal(registeredText('plugin.x:extractor', 'description', 'Extracts'), 'Extracts')
    assert.equal(registeredText(null, 'name', 'Example'), 'Example')
    assert.equal(registeredText('', 'name', 'Example'), 'Example')
  })

  it('collects the labels of the values that have a message', () => {
    assert.deepEqual(registeredValueLabels('plugin.x:extractor', 'options.mode', ['fast', 'slow']), { fast: 'Schnell' })
    assert.deepEqual(registeredValueLabels('plugin.x:extractor', 'options.mode', undefined), {})
    assert.deepEqual(registeredValueLabels('plugin.x:fields.kind', '', ['letter']), { letter: 'Brief' })
  })
})

describe('localizeOptions / localizeRegisteredInfo', () => {
  const extractor = () => ({
    id: 'x',
    name: 'Example extractor',
    description: 'Extracts',
    i18n_prefix: 'plugin.x:extractor',
    options: { mode: { type: 'string', label: 'Mode', description: 'How', options: ['fast', 'slow'] }, plain: { type: 'boolean' } }
  })

  it('translates the name, the description and the options', () => {
    const localized = localizeRegisteredInfo(extractor())
    assert.equal(localized.name, 'Beispielextraktor')
    assert.equal(localized.description, 'Extracts')
    assert.equal(localized.options.mode.label, 'Modus')
    assert.equal(localized.options.mode.description, 'How')
    assert.deepEqual(localized.options.mode.valueLabels, { fast: 'Schnell' })
    assert.equal(localized.options.plain.label, undefined)
    assert.equal('valueLabels' in localized.options.plain, false)
  })

  it('leaves a registration without prefix as it is', () => {
    const plain = { ...extractor(), i18n_prefix: null }
    assert.equal(localizeRegisteredInfo(plain), plain)
    const options = { mode: { label: 'Mode' } }
    assert.deepEqual(localizeOptions(undefined, options), options)
  })
})

describe('localizeExtractor', () => {
  it('also translates the labels of the variants', () => {
    const extractor = { id: 'x', name: 'Example extractor', description: '', input: ['pdf'], output: ['xml'], available: true, i18n_prefix: 'plugin.x:extractor', variantInfo: { v1: { label: 'Variant 1', description: 'First' } } }
    const localized = localizeExtractor(extractor)
    assert.equal(localized.name, 'Beispielextraktor')
    assert.deepEqual(localized.variantInfo, { v1: { label: 'Variante 1', description: 'First' } })
    assert.equal(localizeExtractor({ ...extractor, i18n_prefix: null }).variantInfo?.v1.label, 'Variant 1')
  })
})

describe('localizeLabeled', () => {
  it('translates the label and keeps a description without message', () => {
    const task = { id: 'cache', label: 'Cache', i18n_prefix: 'plugin.x:gc.cache' }
    assert.equal(localizeLabeled(task).label, 'Zwischenspeicher')
    const service = { id: 's', label: 'Service', description: 'A key', i18n_prefix: 'plugin.x:gc.cache' }
    assert.deepEqual(localizeLabeled(service), { ...service, label: 'Zwischenspeicher' })
    const plain = { id: 'tmp', label: 'Temporary files', i18n_prefix: null }
    assert.equal(localizeLabeled(plain), plain)
  })

  it('fills in the parameters of the registration', () => {
    const service = { id: 'e', label: 'Endpoint', description: 'Inference endpoint https://e.example', i18n_prefix: 'plugin.x:secrets.endpoint', i18n_params: { url: 'https://e.example' } }
    assert.equal(localizeLabeled(service).description, 'Inferenz-Endpunkt https://e.example')
  })
})

describe('metadata fields', () => {
  const field = {
    id: 'x.kind', label: 'Kind', kind: 'choice', help: 'The kind', section: 'Description', order: 1,
    required: true, repeatable: false, choices: ['letter', 'note'], xmp: null, tei: null, i18n_prefix: 'plugin.x:fields.kind'
  }

  it('translates the label, the help, the section and the choices', () => {
    const localized = localizeMetadataField(field)
    assert.equal(localized.label, 'Art')
    assert.equal(localized.help, 'The kind')
    assert.equal(localized.section, 'Description')
    assert.deepEqual(localized.valueLabels, { letter: 'Brief' })
    assert.deepEqual(localized.choices, ['letter', 'note'])
  })

  it('translates a warning with the translated label of its field', () => {
    const warning = {
      field: 'x.kind', label: 'Kind', message: 'The required field Kind is empty.',
      message_detail: { code: 'metadata.required_empty', params: { label: 'Kind' }, message: 'The required field Kind is empty.' }
    }
    assert.equal(metadataWarningText(warning, [field]), 'Das Pflichtfeld Art ist leer.')
    assert.equal(metadataWarningText({ ...warning, message_detail: null }, [field]), 'The required field Kind is empty.')
  })
})

describe('localizeManualContribution', () => {
  it('translates the title and the plugin name from the plugin catalog', () => {
    const page = { plugin_id: 'x', plugin_name: 'Example', id: 'tutorial', title: 'Tutorial', description: 'Step by step', slot: 'tutorials' }
    assert.deepEqual(localizeManualContribution(page), { ...page, title: 'Anleitung', plugin_name: 'Beispiel' })
  })
})
