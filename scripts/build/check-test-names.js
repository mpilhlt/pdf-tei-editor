#!/usr/bin/env node
/**
 * Check that test file names follow the suffix scheme (see tests/lib/test-discovery.js):
 * `*.test.js` (unit), `*.api.test.js` (API, in a `tests/api/` directory), `*.integration.test.js`
 * (manual), `*.spec.js` (E2E) and `test_*.py` (Python). Fails on old-style names and on files that
 * look like tests but would not be picked up by any runner.
 *
 * Usage:
 *   node scripts/build/check-test-names.js [--plugin-tests <dir>]...
 *
 * Problems in the `--plugin-tests` directories are reported as warnings only, as long as
 * external plugins may still use the old names.
 */

import { findNamingProblems, TEST_ROOTS } from '../../tests/lib/test-discovery.js';

const args = process.argv.slice(2);
/** @type {string[]} */
const extraDirs = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--plugin-tests') extraDirs.push(args[++i]);
}

const errors = findNamingProblems(TEST_ROOTS);
const warnings = findNamingProblems(extraDirs);
for (const { file, problem } of warnings) console.warn(`warning: ${file}: ${problem}`);
for (const { file, problem } of errors) console.error(`error: ${file}: ${problem}`);
if (errors.length) {
  console.error(`\n${errors.length} test file name(s) break the naming scheme`);
  process.exit(1);
}
console.log('Test file names follow the naming scheme');
