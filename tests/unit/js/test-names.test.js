/**
 * Checks that all test files in the project follow the suffix naming scheme
 * (see tests/lib/test-discovery.js and scripts/build/check-test-names.js).
 * @testCovers tests/lib/test-discovery.js
 * @testCovers tests/*test
 * @testCovers tests/*spec
 * @testCovers app/src/plugins/*tests/
 * @testCovers fastapi_app/plugins/*tests/
 */

import { test } from 'node:test';
import assert from 'node:assert';
import { findNamingProblems, TEST_ROOTS } from '../../lib/test-discovery.js';

test('test file names follow the naming scheme', () => {
  const problems = findNamingProblems(TEST_ROOTS);
  assert.deepStrictEqual(problems.map(({ file, problem }) => `${file}: ${problem}`), []);
});
