#!/usr/bin/env node

/**
 * Helpers of the "Document from images" dialog: settings of backend upload endpoints, values kept
 * for the next document of a batch, file names in ZIP archives.
 *
 * @testCovers app/src/plugins/image-upload/image-upload-config.js
 */

import { describe, it } from 'node:test'
import assert from 'node:assert'
import { baseName, configFromEndpoint, sharedValues } from '../image-upload-config.js'

describe('image-upload config', () => {
  it('reads the image_upload settings of an endpoint', () => {
    const config = configFromEndpoint('archival-edition/upload', 'Archival document from images…', {
      variant: 'archival-edition', extractor: 'archival-edition-embedded', extractor_options: { version_label: 'Upload from images' },
      doc_id_field: 'archival.doc_id', label_scheme: 'recto-verso'
    })
    assert.deepStrictEqual(config, {
      id: 'archival-edition/upload',
      title: 'Archival document from images…',
      description: undefined,
      variant: 'archival-edition',
      extractor: 'archival-edition-embedded',
      extractorOptions: { version_label: 'Upload from images' },
      ocr: false,
      labelScheme: 'recto-verso',
      docIdField: 'archival.doc_id'
    })
  })

  it('keeps the values of shared fields', () => {
    const fields = [
      { id: 'a.repository', label: 'Repository', kind: 'text', help: '', section: '', order: 0, required: false, repeatable: false, choices: [], xmp: null, tei: null, shared: true },
      { id: 'a.title', label: 'Title', kind: 'text', help: '', section: '', order: 1, required: false, repeatable: false, choices: [], xmp: null, tei: null }
    ]
    assert.deepStrictEqual(sharedValues(fields, { 'a.repository': 'Archive', 'a.title': 'Letter' }), { 'a.repository': 'Archive' })
  })

  it('strips paths in archives', () => {
    assert.strictEqual(baseName('box.zip/folder/p1.jpg'), 'p1.jpg')
    assert.strictEqual(baseName('p1.jpg'), 'p1.jpg')
  })
})
