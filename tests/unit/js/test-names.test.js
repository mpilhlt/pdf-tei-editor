/**
 * Checks that all test files in the project follow the suffix naming scheme
 * (see tests/lib/test-discovery.js and scripts/build/check-test-names.js).
 * @testCovers tests/
 * @testCovers app/src/plugins/
 * @testCovers fastapi_app/plugins/
 */

import { test } from 'node:test';
import assert from 'node:assert';
import { findNamingProblems, TEST_ROOTS } from '../../lib/test-discovery.js';

test('test file names follow the naming scheme', () => {
  const problems = findNamingProblems(TEST_ROOTS);
  assert.deepStrictEqual(problems.map(({ file, problem }) => `${file}: ${problem}`), []);
});
