/**
 * Unit tests for the deterministic shuffle used by `#shufflePlugins`
 * @testCovers app/src/modules/seeded-shuffle.js
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import { seededShuffle } from '../../../app/src/modules/seeded-shuffle.js';

describe('seededShuffle', () => {
  const items = Array.from({ length: 20 }, (_, i) => i);

  it('returns a permutation and leaves the input unchanged', () => {
    const shuffled = seededShuffle(items, 'a');
    assert.deepStrictEqual([...shuffled].sort((a, b) => a - b), items);
    assert.deepStrictEqual(items, Array.from({ length: 20 }, (_, i) => i));
  });

  it('gives the same order for the same seed and different orders for different seeds', () => {
    assert.deepStrictEqual(seededShuffle(items, 'a'), seededShuffle(items, 'a'));
    assert.notDeepStrictEqual(seededShuffle(items, 'a'), seededShuffle(items, 'b'));
    assert.notDeepStrictEqual(seededShuffle(items, 1), items);
  });
});
