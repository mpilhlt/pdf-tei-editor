#!/usr/bin/env node

/**
 * Formatting helpers of the trash dialog (#126).
 *
 * @testCovers app/src/plugins/trash/trash-utils.js
 */

/**
 * @import { TrashGroupItem } from '../../../modules/api-client-v1.js'
 */

import { describe, it } from 'node:test'
import assert from 'node:assert'
import { fileLabel, matchesFilter, formatTime } from '../trash-utils.js'

/** @type {TrashGroupItem} */
const GROUP = {
  deletion_id: 'd1', doc_id: '10.1234/abc', doc_label: 'A Title', collections: ['c1'],
  deleted_at: '2026-12-12T10:00:00Z', deleted_by: 'alice', purge_at: null, files: []
}

describe('trash utils', () => {
  it('labels PDFs, versions and gold versions', () => {
    assert.strictEqual(fileLabel({ stable_id: 'p', file_type: 'pdf', is_gold_standard: false, restorable: true }), 'PDF')
    assert.strictEqual(fileLabel({ stable_id: 't', file_type: 'tei', label: 'Version 2', is_gold_standard: false, restorable: true }), 'Version 2')
    assert.strictEqual(fileLabel({ stable_id: 't', file_type: 'tei', label: 'Gold', is_gold_standard: true, restorable: true }), 'Gold (gold)')
    assert.strictEqual(fileLabel({ stable_id: 't', file_type: 'tei', is_gold_standard: false, restorable: true }), 't')
  })

  it('filters by title and document id, case-insensitive', () => {
    assert.ok(matchesFilter(GROUP, ''))
    assert.ok(matchesFilter(GROUP, 'title'))
    assert.ok(matchesFilter(GROUP, '1234/ABC'))
    assert.ok(!matchesFilter(GROUP, 'other'))
  })

  it('formats timestamps and keeps unparsable values', () => {
    assert.strictEqual(formatTime(null), '')
    assert.strictEqual(formatTime('not a date'), 'not a date')
    assert.notStrictEqual(formatTime('2026-12-12T10:00:00Z'), '')
  })
})
