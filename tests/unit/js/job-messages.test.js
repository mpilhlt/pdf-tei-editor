#!/usr/bin/env node

/**
 * Tests for the messages of jobs in the active locale (message codes of fastapi-jobqueue)
 *
 * @testCovers app/src/modules/job-client.js
 * @testCovers fastapi_app/locales/*.json
 */

import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert'
import { addCatalog, resetCatalogs, setLocale } from '../../../app/src/modules/i18n.js'
import { jobMessage, jobErrorMessage } from '../../../app/src/modules/job-client.js'

describe('job messages', () => {
  beforeEach(() => {
    resetCatalogs()
    addCatalog('en', { 'server:jobqueue.not_resumed': 'The job was not resumed in time.', 'plugin.ocr:pages': '{{done}} pages' })
    addCatalog('de', { 'server:jobqueue.not_resumed': 'Der Auftrag wurde nicht rechtzeitig fortgesetzt.', 'plugin.ocr:pages': '{{done}} Seiten' })
    setLocale('de')
  })

  it('translates the message code of a job', () => {
    assert.strictEqual(jobMessage({ message: '3 pages', message_detail: { code: 'plugin.ocr:pages', params: { done: 3 } } }), '3 Seiten')
    assert.strictEqual(jobMessage({ message: 'x', message_detail: { code: 'jobqueue.not_resumed', params: {} } }), 'Der Auftrag wurde nicht rechtzeitig fortgesetzt.')
  })

  it('falls back to the plain message', () => {
    assert.strictEqual(jobMessage({ message: 'plain', message_detail: null }), 'plain')
    assert.strictEqual(jobMessage({ message: 'English text', message_detail: { code: 'plugin.ocr:unknown', params: {} } }), 'English text')
    assert.strictEqual(jobMessage({ message: null }), null)
  })

  it('translates the code of a job error', () => {
    assert.strictEqual(jobErrorMessage({ message: 'x', status: 503, code: 'jobqueue.not_resumed', params: {} }), 'Der Auftrag wurde nicht rechtzeitig fortgesetzt.')
    assert.strictEqual(jobErrorMessage({ message: 'Failed', status: 500 }), 'Failed')
    assert.strictEqual(jobErrorMessage(null), null)
  })
})
