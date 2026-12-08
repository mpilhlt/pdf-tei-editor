/**
 * Unit tests for the `icons` build step
 * @testCovers scripts/build/copy-icons.js
 */

import { test, describe } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { ICONS_SOURCE, ICONS_TARGET } from '../../../scripts/build/copy-icons.js';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

describe('icons build step', () => {
  test('copies from the Shoelace icon set, which has icons only plugin metadata names', () => {
    const src = path.join(projectRoot, 'node_modules', ICONS_SOURCE);
    for (const icon of ['list-check', 'pie-chart']) {
      assert.ok(fs.existsSync(path.join(src, `${icon}.svg`)), icon);
    }
  });

});
