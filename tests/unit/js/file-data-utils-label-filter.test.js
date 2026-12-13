#!/usr/bin/env node

/**
 * @testCovers app/src/modules/file-data-utils.js
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import { filterFileDataByLabel, groupFilesByCollection } from '../../../app/src/modules/file-data-utils.js';

/** @param {string} doc_id @param {object} source @param {object} [doc_metadata] @param {string[]} [collections] */
const doc = (doc_id, source, doc_metadata = {}, collections = ['c1']) =>
  /** @type {any} */ ({ doc_id, source, doc_metadata, collections, artifacts: [] });

describe('filterFileDataByLabel', () => {
  const data = [
    doc('d1', { id: 's1', label: 'Smith 2020' }, {}, ['c1']),
    doc('d2', { id: 's2' }, { title: 'Jones on Law' }, ['c2']),
    doc('d3', { id: 's3' }, {}, ['c3']),
  ];

  it('returns all documents for an empty search', () => {
    assert.strictEqual(filterFileDataByLabel(data, '  ').length, 3);
  });

  it('matches the source label case-insensitively', () => {
    assert.deepStrictEqual(filterFileDataByLabel(data, 'smith').map(d => d.doc_id), ['d1']);
  });

  it('matches the title of a document without a source label, as displayed in the drawer', () => {
    assert.deepStrictEqual(filterFileDataByLabel(data, 'jones').map(d => d.doc_id), ['d2']);
  });

  it('matches the document id of a document without label or title', () => {
    assert.deepStrictEqual(filterFileDataByLabel(data, 'd3').map(d => d.doc_id), ['d3']);
  });

  it('leaves only the collections of matching documents after grouping', () => {
    assert.deepStrictEqual(Object.keys(groupFilesByCollection(filterFileDataByLabel(data, 'smith'))), ['c1']);
  });
});
