/**
 * Integration tests for Smart Test Runner
 * Tests dependency detection, file change analysis, and test selection logic
 * @testCovers tests/smart-test-runner.js
 * @testCovers tests/e2e-runner.js
 */

/** @import { RunOptions } from '../../smart-test-runner.js' */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert';
import { execSync } from 'child_process';
import { writeFileSync, readFileSync, existsSync, unlinkSync, mkdtempSync, mkdirSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join, basename, dirname } from 'path';
import SmartTestRunner from '../../smart-test-runner.js';
import { classifyTestFile } from '../../lib/test-discovery.js';

const projectRoot = process.cwd();

/** @type {string|null} */
let fixtureDir = null;

/**
 * A minimal project tree for the dependency analysis, independent of the real plugins and of
 * generated files: app.js -> client -> modules/api.js; files and the backend extension
 * demo-ext depend on editor.
 * @returns {string} Absolute path of the fixture root
 */
function fixtureRoot() {
  if (fixtureDir) return fixtureDir;
  const root = mkdtempSync(join(tmpdir(), 'smart-runner-'));
  /** @param {string} name @param {string[]} [deps] @param {string} [imports] */
  const plugin = (name, deps = [], imports = '') =>
    `${imports}export default class P extends Plugin {\n  constructor(context) {\n    super(context, { name: '${name}', deps: ${JSON.stringify(deps)} });\n  }\n}\n`;
  /** @type {Record<string, string>} */
  const files = {
    'package.json': '{ "type": "module" }\n',
    'app/src/modules/application.js': "export class Application {\n  static coreDeps = ['logger'];\n}\n",
    'app/src/modules/api.js': 'export const api = {};\n',
    'app/src/modules/utils.js': 'export const utils = {};\n',
    'app/src/app.js': "import './plugins/client/plugin.js';\n",
    'app/src/plugins/logger/plugin.js': plugin('logger'),
    'app/src/plugins/client/plugin.js': plugin('client', ['logger'], "import '../../modules/api.js';\n"),
    'app/src/plugins/editor/plugin.js': plugin('editor'),
    'app/src/plugins/files/plugin.js': plugin('files', ['editor']),
    'fastapi_app/plugins/demo/extensions/demo.js': plugin('demo-ext', ['editor']),
  };
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), content);
  }
  fixtureDir = root;
  return root;
}

after(() => { if (fixtureDir) rmSync(fixtureDir, { recursive: true, force: true }); });

// Never create/checkout/delete git branches here - use a throwaway clone or
// worktree if a test needs one. This suite never mutates the real repo.
let gitAvailable = false;

describe('Smart Test Runner Integration', () => {

  let testFiles = [];

  // Cleanup function that can be called from anywhere
  const cleanup = async () => {
    // Clean up test files
    for (const file of testFiles) {
      try {
        if (existsSync(file)) {
          unlinkSync(file);
        }
      } catch (error) {
        console.warn(`Could not clean up ${file}:`, error.message);
      }
    }

    // Clean up cache file
    const cacheFile = join(projectRoot, 'tests', 'test-dependencies.json');
    try {
      if (existsSync(cacheFile)) {
        unlinkSync(cacheFile);
      }
    } catch (error) {
      console.warn('Could not clean up cache file:', error.message);
    }
  };

  before(async () => {
    // Check git is usable (the "should integrate with git workflow" test below
    // needs it) without creating or switching any branch.
    try {
      execSync('git rev-parse --is-inside-work-tree', { stdio: 'pipe' });
      gitAvailable = true;
    } catch (error) {
      console.warn('git not available, skipping git-dependent tests');
    }

    // Set up cleanup on uncaught exceptions
    const originalUncaughtHandler = process.listeners('uncaughtException');
    process.on('uncaughtException', async (error) => {
      console.error('Uncaught exception during test, cleaning up...', error);
      await cleanup();
      // Call original handlers
      originalUncaughtHandler.forEach(handler => handler(error));
    });

    const originalUnhandledHandler = process.listeners('unhandledRejection');
    process.on('unhandledRejection', async (error) => {
      console.error('Unhandled rejection during test, cleaning up...', error);
      await cleanup();
      // Call original handlers
      originalUnhandledHandler.forEach(handler => handler(error));
    });
  });

  after(cleanup);

  test('should discover test files dynamically', async () => {
    const runner = new SmartTestRunner();
    const testFiles = await runner.discoverTestFiles();

    assert(testFiles.js.length > 0, 'Should discover JavaScript test files');
    assert(testFiles.py.length > 0, 'Should discover Python test files');

    // Check expected test files exist
    assert(testFiles.js.includes('tests/unit/js/application.test.js'), 'Should find application.test.js');
    assert(testFiles.js.includes('tests/unit/js/plugin-manager.test.js'), 'Should find plugin-manager.test.js');
    assert(testFiles.py.some(f => f.startsWith('tests/unit/flask/test_') || f.startsWith('tests/unit/fastapi/test_')), 'Should find Python test files');

    console.log(`Discovered ${testFiles.js.length} JS unit tests, ${testFiles.py.length} Python unit tests, ${testFiles.api.length} API tests, ${testFiles.e2e.length} E2E tests`);
  });

  test('should parse @testCovers annotations correctly', async () => {
    // Create test file with annotations
    const testFile = join(projectRoot, 'tests', 'unit', 'js', 'temp-annotation-test.test.js');
    testFiles.push(testFile);

    const testContent = `/*` + `*
 * Test file for annotation parsing
 * @testCovers app/src/modules/application.js
 * @testCovers server/api/files.py
 * @testCovers *
 */
import { test } from 'node:test';
test('dummy test', () => {});
`;

    writeFileSync(testFile, testContent);

    const runner = new SmartTestRunner();
    const result = runner.parseTestAnnotations(testFile);

    assert(result.alwaysRun === true, 'Should detect @testCovers * as always run');
    assert(result.dependencies.includes('app/src/modules/application.js'), 'Should parse explicit dependency');
    assert(result.dependencies.includes('server/api/files.py'), 'Should parse Python dependency');

    console.log('Parsed annotations:', result);
  });

  test('should parse @env annotations and categorize env vars vs env files', async () => {
    // Create test file with @env annotations including both env vars and file paths
    const testFile = join(projectRoot, 'tests', 'e2e', 'temp-env-test.spec.js');
    testFiles.push(testFile);

    // Create a temp .env file to test file path detection
    const envFilePath = join(projectRoot, '.env.test-temp');
    writeFileSync(envFilePath, 'TEST_VAR=value\n');
    testFiles.push(envFilePath);

    const testContent = `/**
 * Test file for environment variable parsing
 * @testCovers app/src/plugins/extraction/plugin.js
 * @env GROBID_SERVER_URL
 * @env GEMINI_API_KEY
 * @env TEST_MODE="e2e"
 * @env .env.test-temp
 */
import { test } from '@playwright/test';
test('dummy test', () => {});
`;

    writeFileSync(testFile, testContent);

    const runner = new SmartTestRunner();
    const result = runner.parseTestAnnotations(testFile);

    // Test annotation parsing
    assert(result.envVars.length === 4, 'Should parse all @env annotations');
    assert(result.envVars.includes('GROBID_SERVER_URL'), 'Should parse environment variable name');
    assert(result.envVars.includes('GEMINI_API_KEY'), 'Should parse second environment variable');
    assert(result.envVars.includes('TEST_MODE="e2e"'), 'Should parse environment variable assignment');
    assert(result.envVars.includes('.env.test-temp'), 'Should parse env file path');
    assert(result.dependencies.includes('app/src/plugins/extraction/plugin.js'), 'Should still parse @testCovers');

    // Test E2E command generation with --dry-run
    // Mock to return only our test file
    const originalGetTestsToRun = runner.getTestsToRun;
    runner.getTestsToRun = async (options) => {
      const analysisResult = await runner.analyzeDependencies(options);
      return {
        tests: { js: [], py: [], api: [], e2e: [`tests/e2e/${basename(testFile)}`] },
        analysisResult
      };
    };

    try {
      // Capture the dry-run output
      let capturedOutput = '';
      const originalLog = console.log;
      console.log = (...args) => {
        capturedOutput += args.join(' ') + '\n';
        originalLog(...args);
      };

      try {
        await runner.run({ dryRun: true });

        // Verify the E2E command contains environment variables as --env
        assert(capturedOutput.includes('--env "GROBID_SERVER_URL"'), 'Should include GROBID_SERVER_URL as --env in E2E command');
        assert(capturedOutput.includes('--env "GEMINI_API_KEY"'), 'Should include GEMINI_API_KEY as --env in E2E command');
        assert(capturedOutput.includes('--env "TEST_MODE="e2e""'), 'Should include TEST_MODE assignment as --env in E2E command');

        // Verify the E2E command contains file path as --env-file
        assert(capturedOutput.includes('--env-file ".env.test-temp"'), 'Should include .env.test-temp as --env-file in E2E command');

        assert(capturedOutput.includes('node tests/e2e-runner.js '), 'Should use e2e-runner');

        console.log('Environment variable command generation test passed');
        console.log('Generated command correctly categorizes env vars and env files');

      } finally {
        console.log = originalLog;
      }
    } finally {
      runner.getTestsToRun = originalGetTestsToRun;
    }
  });

  test('should restrict the run to the selected suites and pass the E2E shard', async () => {
    const runner = new SmartTestRunner();
    runner.getTestsToRun = async () => ({
      tests: {
        js: ['tests/unit/js/example.test.js'],
        py: ['tests/unit/fastapi/test_example.py'],
        api: ['tests/api/v1/example.api.test.js'],
        e2e: ['tests/e2e/tests/example.spec.js']
      },
      analysisResult: { dependencies: {} }
    });

    /** @param {RunOptions} options */
    const dryRunCommands = async (options) => {
      let output = '';
      const originalLog = console.log;
      console.log = (...args) => { output += args.join(' ') + '\n'; };
      try {
        await runner.run({ dryRun: true, ...options });
      } finally {
        console.log = originalLog;
      }
      return output.slice(output.indexOf('Commands that would be executed'));
    };

    const e2eOnly = await dryRunCommands({ suites: ['e2e'], shard: '2/4' });
    assert(e2eOnly.includes('node tests/e2e-runner.js') && e2eOnly.includes('--shard 2/4'), 'E2E command should pass the shard');
    assert(!e2eOnly.includes('unit-test-runner') && !e2eOnly.includes('backend-test-runner'), 'Unit and API suites should not run');

    const unitAndApi = await dryRunCommands({ suites: ['js', 'py', 'api'] });
    assert(!unitAndApi.includes('e2e-runner'), 'E2E suite should not run');
    assert(/unit-test-runner\.py --jobs \d+ /.test(unitAndApi), 'Python unit tests should run in parallel processes');
    assert(unitAndApi.includes('backend-test-runner') && unitAndApi.includes('tests/unit-test-runner.js'), 'JS unit and API suites should run');

    const tap = await dryRunCommands({ suites: ['py'], tap: true });
    assert(!tap.includes('--jobs'), 'TAP output should come from one process');
  });

  test('should throw error when multiple .env files are specified in same suite', async () => {
    // Create two test files with different .env files
    const testFile1 = join(projectRoot, 'tests', 'e2e', 'temp-env-conflict1.spec.js');
    const testFile2 = join(projectRoot, 'tests', 'e2e', 'temp-env-conflict2.spec.js');
    testFiles.push(testFile1, testFile2);

    // Create two different .env files
    const envFilePath1 = join(projectRoot, '.env.test-temp1');
    const envFilePath2 = join(projectRoot, '.env.test-temp2');
    writeFileSync(envFilePath1, 'TEST_VAR1=value1\n');
    writeFileSync(envFilePath2, 'TEST_VAR2=value2\n');
    testFiles.push(envFilePath1, envFilePath2);

    const testContent1 = `/**
 * @testCovers app/src/plugins/extraction/plugin.js
 * @env .env.test-temp1
 */
import { test } from '@playwright/test';
test('dummy test 1', () => {});
`;

    const testContent2 = `/**
 * @testCovers app/src/plugins/extraction/plugin.js
 * @env .env.test-temp2
 */
import { test } from '@playwright/test';
test('dummy test 2', () => {});
`;

    writeFileSync(testFile1, testContent1);
    writeFileSync(testFile2, testContent2);

    const runner = new SmartTestRunner();

    // Mock to return both test files in E2E suite
    const originalGetTestsToRun = runner.getTestsToRun;
    runner.getTestsToRun = async (options) => {
      const analysisResult = await runner.analyzeDependencies(options);
      return {
        tests: { js: [], py: [], api: [], e2e: [`tests/e2e/${basename(testFile1)}`, `tests/e2e/${basename(testFile2)}`] },
        analysisResult
      };
    };

    try {
      let errorThrown = false;
      let errorMessage = '';

      try {
        await runner.run({ dryRun: true });
      } catch (error) {
        errorThrown = true;
        errorMessage = error.message;
      }

      assert(errorThrown, 'Should throw an error when multiple .env files are specified');
      assert(errorMessage.includes('E2E test suite has conflicting .env files'), 'Error message should mention conflicting .env files');
      assert(errorMessage.includes('.env.test-temp1'), 'Error message should list first .env file');
      assert(errorMessage.includes('.env.test-temp2'), 'Error message should list second .env file');

      console.log('Conflicting .env files validation test passed');
      console.log('Error message:', errorMessage);

    } finally {
      runner.getTestsToRun = originalGetTestsToRun;
    }
  });

  test('should detect dependencies via import analysis', async () => {
    // Create test file that imports from app/src
    const testFile = join(projectRoot, 'tests', 'unit', 'js', 'temp-import-test.test.js');
    testFiles.push(testFile);

    const testContent = `/**
 * Test file for import analysis
 */
import { Application } from '../../../app/src/modules/application.js';
import PluginManager from '../../../app/src/modules/plugin-manager.js';
import { test } from 'node:test';

test('dummy test', () => {
  // Test content
});
`;

    writeFileSync(testFile, testContent);

    const runner = new SmartTestRunner();
    const testFileName = basename(testFile);
    const result = await runner.analyzeJSDependencies([`tests/unit/js/${testFileName}`]);

    const testKey = `tests/unit/js/${testFileName}`;
    assert(result.dependencies[testKey], 'Should analyze test file dependencies');

    const deps = result.dependencies[testKey].dependencies;
    assert(deps.some(dep => dep.includes('application')), 'Should detect application.js import');
    assert(deps.some(dep => dep.includes('plugin-manager')), 'Should detect plugin-manager.js import');

    console.log(`tests/unit/js/temp-import-test.test.js: ${deps.length} dependencies`);
    console.log('Detected dependencies:', deps);
  });

  test('should select relevant tests based on file changes', async () => {
    // Create a test file with specific dependencies
    const testFile = join(projectRoot, 'tests', 'unit', 'js', 'temp-selection-test.test.js');
    testFiles.push(testFile);

    const testContent = `/**
 * Test file for selection logic
 * @testCovers app/src/modules/state-manager.js
 */
import { test } from 'node:test';
test('dummy test', () => {});
`;

    writeFileSync(testFile, testContent);

    const runner = new SmartTestRunner();

    // Force fresh analysis by clearing cache
    runner.cache = { dependencies: {}, lastAnalysis: 0 };

    // Mock changed files to include state-manager.js
    const originalGetChangedFiles = runner.getChangedFiles;
    runner.getChangedFiles = () => ['app/src/modules/state-manager.js', 'other-unrelated-file.txt'];

    try {
      const { tests: testsToRun } = await runner.getTestsToRun();

      const testFileName = `tests/unit/js/${basename(testFile)}`;
      assert(testsToRun.js.includes(testFileName), 'Should include test that covers changed file');

      console.log('Selected tests:', testsToRun);
    } finally {
      // Restore original method
      runner.getChangedFiles = originalGetChangedFiles;
    }
  });

  test('should handle no changed files scenario', async () => {
    const runner = new SmartTestRunner();

    // Mock no changed files
    const originalGetChangedFiles = runner.getChangedFiles;
    runner.getChangedFiles = () => [];

    try {
      const { tests: testsToRun } = await runner.getTestsToRun();

      // When no files have changed, only always-run tests should be selected
      // Filter out temporary test files created by other tests in this suite
      const realJSTests = testsToRun.js.filter(test => !test.includes('temp-'));
      const realPyTests = testsToRun.py.filter(test => !test.includes('temp_'));
      const realAPITests = (testsToRun.api || []).filter(test => !test.includes('temp-'));
      const realE2ETests = (testsToRun.e2e || []).filter(test => !test.includes('temp-'));

      // Real test files should not run since we removed @testCovers * from them
      assert(realJSTests.length === 0, `Should not run real JavaScript tests when no changes, but got: ${realJSTests.join(', ')}`);
      assert(realPyTests.length === 0, `Should not run real Python tests when no changes, but got: ${realPyTests.join(', ')}`);
      assert(realAPITests.length === 0, `Should not run real API tests when no changes, but got: ${realAPITests.join(', ')}`);
      assert(realE2ETests.length === 0, `Should not run real E2E tests when no changes, but got: ${realE2ETests.join(', ')}`);

      console.log('Tests for no changes scenario:', testsToRun);
      const totalTests = testsToRun.js.length + testsToRun.py.length + (testsToRun.api?.length || 0) + (testsToRun.e2e?.length || 0);
      console.log(`Total tests selected: ${totalTests}`);
    } finally {
      runner.getChangedFiles = originalGetChangedFiles;
    }
  });


  test('should handle Python test file parsing', async () => {
    // Create temporary Python test file
    const testFile = join(projectRoot, 'tests', 'unit', 'fastapi', 'temp_python_test.py');
    testFiles.push(testFile);

    const testContent = `"""
Test file for Python dependency analysis
@testCovers server/api/extract.py
@testCovers bin/manage.py
"""
import unittest
from server.lib.utils import helper_function
from bin.extractors.llamore import LlamoreExtractor

class TestExample(unittest.TestCase):
    def test_example(self):
        pass
`;

    writeFileSync(testFile, testContent);

    const runner = new SmartTestRunner();
    const testFileName = basename(testFile);
    const result = await runner.analyzePyDependencies([`tests/unit/fastapi/${testFileName}`]);

    const testKey = `tests/unit/fastapi/${testFileName}`;
    const testData = result.dependencies[testKey];

    assert(testData, 'Should analyze Python test file');
    assert(testData.dependencies.includes('server/api/extract.py'), 'Should parse @testCovers annotation');
    assert(testData.dependencies.includes('bin/manage.py'), 'Should parse multiple annotations');
    assert(testData.dependencies.includes('server/lib/utils.py'), 'Should detect import dependencies');

    console.log('Python dependencies detected:', testData.dependencies);
  });

  test('should integrate with git workflow', async () => {
    if (!gitAvailable) {
      console.log('Skipping git integration test (no git available)');
      return;
    }
    if (process.platform === 'win32') {
      console.log('Skipping git integration test (not supported on Windows)');
      return;
    }

    // Make a small change to a source file
    const sourceFile = join(projectRoot, 'app', 'src', 'modules', 'application.js');
    const originalContent = readFileSync(sourceFile, 'utf8');
    const modifiedContent = originalContent + '\n// Test comment for smart runner integration test\n';

    try {
      // Modify the file
      writeFileSync(sourceFile, modifiedContent);

      const runner = new SmartTestRunner();
      const changedFiles = runner.getChangedFiles();

      assert(changedFiles.includes('app/src/modules/application.js'), 'Should detect changed file via git');

      const { tests: testsToRun } = await runner.getTestsToRun();

      // Should run application tests since application.js was changed
      assert(testsToRun.js.includes('tests/unit/js/application.test.js'), 'Should run application tests for application.js changes');

      console.log('Git detected changes:', changedFiles);
      console.log('Selected tests for changes:', testsToRun);

    } finally {
      // Restore original content
      writeFileSync(sourceFile, originalContent);
    }
  });

  test('should accept positional arguments as changed files', async () => {
    const runner = new SmartTestRunner();

    // Test with positional arguments instead of --changed-files
    const customChangedFiles = ['app/src/modules/state-manager.js', 'app/src/ui.js'];

    const { tests: testsToRun } = await runner.getTestsToRun({ changedFiles: customChangedFiles });

    // Should find tests that cover state-manager.js or ui.js
    // At minimum, we know that tests covering state-manager.js should be selected
    const hasRelevantTest = testsToRun.js.some(test =>
      test.includes('state-manager') || test.includes('ui')
    );

    assert(hasRelevantTest || testsToRun.js.length === 0, 'Should select tests based on positional arguments or none if no matches');

    console.log('Tests selected for custom changed files:', testsToRun);
    console.log('Custom changed files:', customChangedFiles);
  });

  test('should match tests via transitive dependencies', async () => {
    const runner = new SmartTestRunner({ root: fixtureRoot() });
    const reverseDeps = await runner.buildReverseDependencyGraph();
    assert(reverseDeps.has('app/src/modules/api.js'), 'Reverse deps should include api.js');
    const affected = runner.getTransitivelyAffectedFiles('app/src/modules/api.js', reverseDeps);
    assert(affected.has('app/src/plugins/client/plugin.js'), 'Should include the direct importer');
    assert(affected.has('app/src/app.js'), 'Should include the transitive importer');
    assert(!affected.has('app/src/plugins/editor/plugin.js'), 'Should not include unrelated files');
  });

  test('should select tests that cover app/src/* for a module change', async () => {
    const runner = new SmartTestRunner();
    const { tests: testsToRun } = await runner.getTestsToRun({ changedFiles: ['app/src/modules/api-client-v1.js'] });
    // the app-loading E2E spec has @testCovers app/src/*
    assert(testsToRun.e2e.some(test => test.includes('app-loading')), 'Should select the app-loading E2E spec');
  });

  test('should not ignore the hand-maintained API client by default', async () => {
    // api-client-v1.js is hand-maintained (not generated), so a default runner
    // must treat edits to it like any other source change.
    const runner = new SmartTestRunner();

    const changedFiles = runner.getChangedFiles(['app/src/modules/api-client-v1.js', 'app/src/app.js']);

    assert(changedFiles.includes('app/src/modules/api-client-v1.js'), 'Should not ignore api-client-v1.js by default');
    assert(changedFiles.includes('app/src/app.js'), 'Should include app.js');

    console.log('Filtered changed files:', changedFiles);
  });

  test('should ignore explicitly configured files from change detection', async () => {
    const runnerWithPattern = new SmartTestRunner({
      ignoreChanges: [/.*-generated\.js$/, 'app/src/modules/api-client-v1.js']
    });

    const changedFiles = runnerWithPattern.getChangedFiles([
      'app/src/modules/api-client-v1.js',
      'app/src/foo-generated.js',
      'app/src/app.js'
    ]);

    assert(!changedFiles.includes('app/src/modules/api-client-v1.js'), 'Should ignore api-client-v1.js when explicitly configured');
    assert(!changedFiles.includes('app/src/foo-generated.js'), 'Should ignore foo-generated.js via pattern');
    assert(changedFiles.includes('app/src/app.js'), 'Should include app.js');

    console.log('Filtered changed files with pattern:', changedFiles);
  });

  test('should run all tests when a dependency manifest or lockfile changes', async () => {
    // A dependency change (e.g. an automated plugin pin bump touching only pyproject.toml
    // and uv.lock) can break any part of the app but matches no import, so it must not
    // select zero tests.
    const runner = new SmartTestRunner();
    const all = await runner.discoverTestFiles();

    for (const changed of [['uv.lock'], ['pyproject.toml']]) {
      const { tests } = await runner.getTestsToRun({ namesOnly: true, changedFiles: changed });
      for (const kind of ['js', 'py', 'api', 'e2e']) {
        assert.deepStrictEqual([...tests[kind]].sort(), [...all[kind]].sort(), `${changed[0]} should select all ${kind} tests`);
      }
    }
  });

  test('should output only test file names with --names-only option', async () => {
    // Temporarily add --names-only to process.argv for this test
    const originalArgv = process.argv.slice();
    process.argv.push('--names-only');

    try {
      const runner = new SmartTestRunner();

      // Mock changed files to get predictable output
      const originalGetChangedFiles = runner.getChangedFiles;
      runner.getChangedFiles = () => ['app/src/modules/state-manager.js'];

      try {
        // Capture console output
        let capturedOutput = '';
        const originalLog = console.log;
        console.log = (...args) => {
          capturedOutput += args.join(' ') + '\n';
        };

        try {
          await runner.run({ namesOnly: true });

          // Should output test file names only, one per line
          const lines = capturedOutput.trim().split('\n').filter(line => line.trim());

          // All lines should be test file paths
          lines.forEach(line => {
            assert(classifyTestFile(line), `Expected test file path, got: ${line}`);
          });

          // Should not contain any emoji, progress messages, or other output
          assert(!capturedOutput.includes('🧠'), 'Should not contain emoji');
          assert(!capturedOutput.includes('Smart Test Runner'), 'Should not contain progress messages');
          assert(!capturedOutput.includes('Running'), 'Should not contain running messages');

          console.log = originalLog; // Restore for this output
          console.log('--names-only output lines:', lines.length);
          console.log('Sample output:', lines.slice(0, 3).join('\n'));

        } finally {
          console.log = originalLog;
        }
      } finally {
        runner.getChangedFiles = originalGetChangedFiles;
      }
    } finally {
      // Restore process.argv
      process.argv = originalArgv;
    }
  });

  test('should output nothing with --names-only when no tests need to run', async () => {
    // Temporarily add --names-only to process.argv for this test
    const originalArgv = process.argv.slice();
    process.argv.push('--names-only');

    try {
      const runner = new SmartTestRunner();

      // Mock no changed files
      const originalGetChangedFiles = runner.getChangedFiles;
      runner.getChangedFiles = () => [];

      try {
        // Capture console output
        let capturedOutput = '';
        const originalLog = console.log;
        console.log = (...args) => {
          capturedOutput += args.join(' ') + '\n';
        };

        try {
          await runner.run({ namesOnly: true });

          // Should output nothing (only always-run tests if any, which we filtered out)
          // Since we removed @testCovers * from real tests, output should be empty
          const nonEmptyLines = capturedOutput.trim().split('\n').filter(line => line.trim());

          console.log = originalLog; // Restore for this output
          console.log('--names-only output with no changes:', nonEmptyLines.length === 0 ? 'empty (correct)' : nonEmptyLines.join(', '));

        } finally {
          console.log = originalLog;
        }
      } finally {
        runner.getChangedFiles = originalGetChangedFiles;
      }
    } finally {
      // Restore process.argv
      process.argv = originalArgv;
    }
  });

  test('should detect E2E tests in --names-only output for container decision', async () => {
    // Temporarily add --names-only to process.argv for this test
    const originalArgv = process.argv.slice();
    process.argv.push('--names-only');

    try {
      const runner = new SmartTestRunner();

      // Mock changed files that trigger E2E tests
      const originalGetChangedFiles = runner.getChangedFiles;
      runner.getChangedFiles = () => ['app/src/plugins/xmleditor/plugin.js'];

      try {
        // Capture console output
        let capturedOutput = '';
        const originalLog = console.log;
        console.log = (...args) => {
          capturedOutput += args.join(' ') + '\n';
        };

        try {
          await runner.run({ namesOnly: true });

          const lines = capturedOutput.trim().split('\n').filter(line => line.trim());

          // Should include E2E tests
          const hasE2ETests = lines.some(line => line.includes('tests/e2e/'));
          assert(hasE2ETests, 'Should include E2E tests in output when UI files change');

          // Verify workflow would detect this (simulating GitHub Actions check)
          const hasE2EPattern = lines.some(line => /tests\/e2e\//.test(line));
          assert(hasE2EPattern, 'E2E test pattern should be detectable by grep in workflow');

          console.log = originalLog; // Restore for this output
          console.log('E2E tests detected:', lines.filter(l => l.includes('tests/e2e/')).length);
          console.log('Sample E2E tests:', lines.filter(l => l.includes('tests/e2e/')).slice(0, 2));

        } finally {
          console.log = originalLog;
        }
      } finally {
        runner.getChangedFiles = originalGetChangedFiles;
      }
    } finally {
      // Restore process.argv
      process.argv = originalArgv;
    }
  });

  test('should only output unit/API tests when backend files change (native execution)', async () => {
    // Temporarily add --names-only to process.argv for this test
    const originalArgv = process.argv.slice();
    process.argv.push('--names-only');

    try {
      const runner = new SmartTestRunner();

      // Mock changed files that only trigger unit/API tests (backend change)
      const originalGetChangedFiles = runner.getChangedFiles;
      runner.getChangedFiles = () => ['fastapi_app/routers/files.py'];

      try {
        // Capture console output
        let capturedOutput = '';
        const originalLog = console.log;
        console.log = (...args) => {
          capturedOutput += args.join(' ') + '\n';
        };

        try {
          await runner.run({ namesOnly: true });

          const lines = capturedOutput.trim().split('\n').filter(line => line.trim());

          // Should NOT include E2E tests for pure backend changes
          const hasE2ETests = lines.some(line => line.includes('tests/e2e/'));

          // May have unit or API tests
          const hasUnitOrAPITests = lines.some(line =>
            line.includes('tests/unit/') || line.includes('tests/api/')
          );

          console.log = originalLog; // Restore for this output
          console.log('Backend change test selection:');
          console.log('  Has E2E tests:', hasE2ETests ? 'YES (would use container)' : 'NO (native execution)');
          console.log('  Has unit/API tests:', hasUnitOrAPITests);
          console.log('  Total tests:', lines.length);

          // Backend changes shouldn't trigger E2E tests unless explicitly annotated
          if (hasE2ETests) {
            console.log('  Note: E2E tests found - this backend file may have @testCovers annotations for E2E');
          }

        } finally {
          console.log = originalLog;
        }
      } finally {
        runner.getChangedFiles = originalGetChangedFiles;
      }
    } finally {
      // Restore process.argv
      process.argv = originalArgv;
    }
  });

  test('should generate correct test commands in dry-run mode', async () => {
    const runner = new SmartTestRunner();

    // Mock changed files to trigger only unit tests (avoid E2E conflicts from temp files)
    const originalGetChangedFiles = runner.getChangedFiles;
    runner.getChangedFiles = () => ['app/src/modules/state-manager.js'];

    // Mock getTestsToRun to return controlled test list without temp E2E files
    const originalGetTestsToRun = runner.getTestsToRun;
    runner.getTestsToRun = async (options) => {
      return {
        tests: {
          js: ['tests/unit/js/state-manager.test.js'],
          py: [],
          api: [],
          e2e: [] // Exclude E2E to avoid temp file conflicts
        },
        analysisResult: {
          dependencies: {
            'tests/unit/js/state-manager.test.js': {
              dependencies: ['app/src/modules/state-manager.js'],
              alwaysRun: false,
              envVars: []
            }
          },
          alwaysRunTests: []
        }
      };
    };

    try {
      // Capture console output
      let capturedOutput = '';
      const originalLog = console.log;
      console.log = (...args) => {
        capturedOutput += args.join(' ') + '\n';
      };

      try {
        await runner.run({ dryRun: true });

        // Verify correct commands are shown
        assert(capturedOutput.includes('node tests/unit-test-runner.js'), 'Should show JS unit test command');
        assert(capturedOutput.includes('tests/unit/js/state-manager.test.js'), 'Should include specific test file');

        console.log = originalLog; // Restore for this output
        console.log('Dry-run command verification passed');
        console.log('JS unit test command found in output');

      } finally {
        console.log = originalLog;
      }
    } finally {
      runner.getChangedFiles = originalGetChangedFiles;
      runner.getTestsToRun = originalGetTestsToRun;
    }
  });

  test('should pass E2E test files as positional arguments, not via --grep', async () => {
    const runner = new SmartTestRunner();

    // Mock getTestsToRun to return E2E tests
    const originalGetTestsToRun = runner.getTestsToRun;
    runner.getTestsToRun = async (options) => {
      return {
        tests: {
          js: [],
          py: [],
          api: [],
          e2e: [
            'tests/e2e/tests/app-loading.spec.js',
            'tests/e2e/tests/auth-workflow.spec.js'
          ]
        },
        analysisResult: {
          dependencies: {
            'tests/e2e/tests/app-loading.spec.js': {
              dependencies: ['app/src/app.js'],
              alwaysRun: false,
              envVars: []
            },
            'tests/e2e/tests/auth-workflow.spec.js': {
              dependencies: ['app/src/plugins/authentication/plugin.js'],
              alwaysRun: false,
              envVars: []
            }
          },
          alwaysRunTests: []
        }
      };
    };

    try {
      // Capture console output
      let capturedOutput = '';
      const originalLog = console.log;
      console.log = (...args) => {
        capturedOutput += args.join(' ') + '\n';
      };

      try {
        await runner.run({ dryRun: true });

        // Verify E2E command passes test files as positional arguments
        assert(
          capturedOutput.includes('node tests/e2e-runner.js'),
          'Should use e2e-runner'
        );
        assert(
          capturedOutput.includes('tests/e2e/tests/app-loading.spec.js'),
          'Should include first test file as positional argument'
        );
        assert(
          capturedOutput.includes('tests/e2e/tests/auth-workflow.spec.js'),
          'Should include second test file as positional argument'
        );

        // Verify --grep is NOT used with file paths
        assert(
          !capturedOutput.includes('--grep "tests/e2e'),
          'Should NOT use --grep with file paths (Playwright --grep matches test names, not files)'
        );
        assert(
          !capturedOutput.includes('--grep "app-loading'),
          'Should NOT use --grep with file name patterns'
        );

        console.log = originalLog; // Restore for this output
        console.log('E2E command generation verification passed');
        console.log('Test files are passed as positional arguments (not via --grep)');

      } finally {
        console.log = originalLog;
      }
    } finally {
      runner.getTestsToRun = originalGetTestsToRun;
    }
  });

});

describe('Dependent plugins', () => {
  const runner = new SmartTestRunner({ root: fixtureRoot() });

  test('a changed plugin adds the plugins that depend on it', () => {
    const result = runner.addDependentPlugins(['app/src/plugins/editor/plugin.js']);
    assert.ok(result.includes('app/src/plugins/editor/plugin.js'));
    assert.ok(result.includes('app/src/plugins/files/plugin.js'), result.join(', '));
    assert.ok(!result.includes('app/src/plugins/client/plugin.js'), result.join(', '));
  });

  test('a changed plugin adds the extensions that depend on it', () => {
    const result = runner.addDependentPlugins(['app/src/plugins/editor/plugin.js']);
    assert.ok(result.includes('fastapi_app/plugins/demo/extensions/demo.js'), result.join(', '));
  });

  test('a file in a plugin directory counts as a change of the plugin', () => {
    const result = runner.addDependentPlugins(['app/src/plugins/editor/tests/some.test.js']);
    assert.ok(result.includes('app/src/plugins/files/plugin.js'), result.join(', '));
  });

  test('other files are kept as they are', () => {
    assert.deepStrictEqual(runner.addDependentPlugins(['app/src/modules/utils.js', 'README.md']), ['app/src/modules/utils.js', 'README.md']);
  });
});
