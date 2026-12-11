/**
 * Unit tests for the generated frontend layout reference (#1113)
 * @testCovers scripts/build/generate-layout-doc.js
 */

import { test, describe } from 'node:test';
import assert from 'node:assert';
import { collapseOutputs } from '../../../scripts/build/generate-layout-doc.js';

describe('generate-layout-doc', () => {
  test('collapses directories whose many files one step wrote, keeps the others', () => {
    const icons = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`app/dist/assets/icons/i${i}.svg`, 'icons']));
    const rows = collapseOutputs({
      ...icons,
      'app/dist/app.js': 'bundle',
      'app/dist/app.css': 'css',
      'app/src/generated/plugins.js': 'plugins',
      'app/src/generated/styles.css': 'css',
    });
    assert.deepStrictEqual(rows, [
      ['app/dist/app.css', 'css'],
      ['app/dist/app.js', 'bundle'],
      ['app/dist/assets/', 'icons'],
      ['app/src/generated/plugins.js', 'plugins'],
      ['app/src/generated/styles.css', 'css'],
    ]);
  });

  test('never collapses the output roots, even when one step wrote everything', () => {
    const files = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`app/src/generated/f${i}.js`, 'plugins']));
    assert.strictEqual(collapseOutputs(files).length, 8);
  });
});
