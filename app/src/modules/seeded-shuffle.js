/**
 * Deterministic shuffling for tests
 *
 * Used by the `#shufflePlugins=<seed>` URL hash parameter (app/src/app.js), which registers the
 * plugins in a shuffled order to check that the application does not depend on the order of the
 * plugin registry (tests/e2e/tests/plugin-order.spec.js).
 */

/**
 * A 32-bit hash of a string (FNV-1a), to turn a seed string into a number.
 * @param {string} text
 * @returns {number}
 */
export function hashSeed(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * A pseudo-random number generator (mulberry32) returning numbers in [0, 1).
 * @param {number} seed
 * @returns {() => number}
 */
export function createRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A shuffled copy of an array (Fisher-Yates); the same seed always gives the same order.
 * @template T
 * @param {readonly T[]} array
 * @param {string|number} seed
 * @returns {T[]}
 */
export function seededShuffle(array, seed) {
  const random = createRandom(typeof seed === 'number' ? seed : hashSeed(seed));
  const result = [...array];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
