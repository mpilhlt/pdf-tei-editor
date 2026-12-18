#!/usr/bin/env node
/**
 * JavaScript Unit Test Runner
 *
 * Thin wrapper around Node's built-in test runner. Without file arguments, it runs all
 * JS unit tests (`*.test.js`, but not `*.api.test.js` or `*.integration.test.js`) in all test
 * locations, see tests/lib/test-discovery.js. Tests whose `@requiresPlugins` plugins are
 * missing are reported as skipped.
 *
 * Usage:
 *   node tests/unit-test-runner.js [options] [test-files...]
 *
 * Options:
 *   --tap                  Output in TAP format
 *   --plugin-tests <dir>   Also run the unit tests in this directory (repeatable)
 */

import { spawn } from 'child_process';
import { discoverTests, partitionByRequiredPlugins, projectRoot, reportSkipped } from './lib/test-discovery.js';

const args = process.argv.slice(2);
const tapMode = args.includes('--tap');
/** @type {string[]} */
const pluginTestDirs = [];
/** @type {string[]} */
const testFiles = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--plugin-tests') pluginTestDirs.push(args[++i]);
  else if (!args[i].startsWith('--')) testFiles.push(args[i]);
}

const candidates = testFiles.length > 0 ? testFiles : discoverTests('unit', pluginTestDirs);
const { runnable, skipped } = partitionByRequiredPlugins(candidates, pluginTestDirs);
// In TAP mode, stdout must contain TAP only
reportSkipped(skipped, tapMode ? line => console.error(line) : console.log);

if (runnable.length === 0) {
  console.log(tapMode ? 'TAP version 13\n1..0' : 'No unit tests to run');
  process.exit(0);
}

const nodeArgs = [
  '--test',
  // Enables node:test's mock.module() for stubbing heavy/non-vital imports
  // (e.g. DOM-dependent modules) in lightweight unit tests.
  '--experimental-test-module-mocks',
  '--disable-warning=ExperimentalWarning',
  // t() returns the English messages, not the keys (see the module)
  '--import', './tests/lib/english-catalogs.js',
  ...(tapMode ? ['--test-reporter=tap'] : []),
  ...runnable
];

const proc = spawn('node', nodeArgs, {
  cwd: projectRoot,
  stdio: 'inherit',
  shell: false
});

proc.on('exit', (code) => {
  process.exit(code);
});

proc.on('error', (err) => {
  console.error('Failed to run tests:', err);
  process.exit(1);
});
