#!/usr/bin/env node

/**
 * Playwright E2E Test Runner
 *
 * Focused runner for Playwright browser tests with flexible backend options.
 * Backend integration tests are handled by backend-test-runner.js.
 *
 * Features:
 * - Dynamic fixture selection (--fixture minimal|standard)
 * - Automatic .env file detection from test directories
 * - Commander.js for automatic help generation
 * - Playwright-specific options (browser, headed, debugger)
 *
 * Run with --help to see all options and examples.
 *
 * Environment Variables:
 *   E2E_BASE_URL - Override base URL for tests
 *   CI=true      - Automatically use container mode
 */

import { spawn, execSync } from 'child_process';
import { fileURLToPath } from 'url';
import { existsSync, statSync } from 'fs';
import { dirname, relative, resolve, sep } from 'path';
import { Option } from 'commander';
import { LocalServerManager } from './lib/local-server-manager.js';
// import { ContainerServerManager } from './lib/container-server-manager.js'; // Removed - not used in new container approach
import { createTestRunnerCommand, processEnvArgs, resolveMode, validateFixture } from './lib/cli-builder.js';
import { loadEnvFile } from './lib/env-loader.js';
import { isPluginTestFile, removeStagedPluginTests, stagePluginTests, stagedPathOf } from './lib/plugin-tests.js';
import { discoverTests, partitionByRequiredPlugins, reportSkipped } from './lib/test-discovery.js';
import { loadFixture, importFixtureFiles } from './lib/fixture-loader.js';
import { logger } from './api/helpers/test-logger.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const projectRoot = dirname(__dirname);

// Create Commander program with E2E-specific options
const program = createTestRunnerCommand({
  name: 'e2e-runner',
  description: 'Run Playwright E2E tests against local or containerized backend',
  extraOptions: [
    new Option('--browser <name>', 'browser to use')
      .choices(['chromium', 'firefox', 'webkit'])
      .default('chromium'),
    new Option('--headed', 'run tests in headed mode (show browser)'),
    new Option('--debugger', 'enable Playwright debugger'),
    new Option('--debug-messages', 'enable verbose E2E debug output'),
    new Option('--debug-on-failure', 'capture extended debug artifacts on test failure'),
    new Option('--workers <number>', 'number of parallel workers')
      .default('1'),
    new Option('--bail', 'abort on first test failure'),
    new Option('--shard <shard>', 'run only this shard of the test files, e.g. 2/4 (Playwright --shard, split by file)'),
  ],
  examples: [
    '# Fast local iteration',
    'node tests/e2e-runner.js',
    '',
    '# Run specific tests (grep matches test names, not file paths)',
    'node tests/e2e-runner.js --keep-db --grep "upload"',
    'node tests/e2e-runner.js --grep "should create new version"',
    '',
    '# Run specific test files',
    'node tests/e2e-runner.js tests/e2e/tests/app-loading.spec.js',
    'node tests/e2e-runner.js tests/e2e/tests/auth-workflow.spec.js tests/e2e/tests/export-workflow.spec.js',
    '',
    '# Debug with browser visible',
    'node tests/e2e-runner.js --headed --debugger',
    '',
    '# Capture debug artifacts on failure',
    'node tests/e2e-runner.js --debug-on-failure',
    'node tests/e2e-runner.js --debug-on-failure --grep "new version"',
    '',
    '# Run the second of four shards (as the CI jobs do)',
    'node tests/e2e-runner.js --shard 2/4',
    '',
    '# Use minimal fixture for smoke tests',
    'node tests/e2e-runner.js --fixture minimal',
    '',
    '# With environment variables',
    'node tests/e2e-runner.js --env-file .env.testing',
    'node tests/e2e-runner.js --env OPENAI_API_KEY',
  ],
});

// Accept test file paths as positional arguments
program.arguments('[testFiles...]');

// Parse arguments - Commander handles --help automatically
program.parse(process.argv);
const cliOptions = program.opts();
const testFiles = program.args;

/**
 * @typedef {Object} ServerOptions
 * @property {string} mode - Execution mode ('local' or 'container')
 * @property {string} fixture - Fixture preset name
 * @property {boolean} cleanDb - Whether to wipe database before tests
 * @property {boolean} verbose - Show server output
 * @property {Record<string, string>} envVars - Environment variables from --env
 * @property {string} [envFile] - Path to .env file
 * @property {boolean} noRebuild - Skip image rebuild (container mode)
 * @property {string} [host] - Server host (--host)
 * @property {number} [port] - Server port (--port); without it, the first free port from 8010
 */

/**
 * @typedef {Object} PlaywrightOptions
 * @property {string} browser - Browser to use
 * @property {boolean} headed - Run in headed mode
 * @property {boolean} debugger - Enable debugger
 * @property {boolean} debugMessages - Enable debug output
 * @property {boolean} debugOnFailure - Capture debug artifacts on failure
 * @property {number} workers - Number of parallel workers
 * @property {string|null} grep - Test filter pattern (matches test names)
 * @property {string|null} grepInvert - Test exclude pattern (matches test names)
 * @property {boolean} bail - Abort on first failure
 * @property {string|null} shard - Shard to run, e.g. `2/4`
 * @property {string[]} testFiles - Specific test files to run
 * @property {string[]} [ignoredFiles] - Absolute paths of spec files to skip (missing @requiresPlugins plugins)
 */

/**
 * Playwright E2E test runner with flexible backend
 */
class PlaywrightRunner {
  constructor() {
    /** @type {LocalServerManager | null} */
    this.serverManager = null;
  }

  /**
   * Check if Playwright is installed
   */
  async checkPlaywrightInstalled() {
    logger.info('Checking Playwright installation...');
    try {
      execSync('npx playwright --version', { stdio: 'pipe' });
      logger.success('Playwright is available');
      return true;
    } catch (error) {
      logger.error('Playwright is not installed');
      console.error('');
      console.error('Please install Playwright:');
      console.error('  npm install @playwright/test');
      console.error('  npx playwright install');
      console.error('');
      console.error('Or run: npm install');
      return false;
    }
  }

  /**
   * Check if application is built and build if necessary
   */
  async ensureApplicationBuilt() {
    const { existsSync, statSync } = await import('fs');
    const appJsPath = resolve(projectRoot, 'app/dist/app.js');
    const srcDir = resolve(projectRoot, 'app/src');

    logger.info('Checking if application is built...');

    // Check if build exists
    if (!existsSync(appJsPath)) {
      logger.info('Built application not found, building...');
      execSync('npm run build', { stdio: 'inherit', cwd: projectRoot });
      logger.success('Application built successfully');
      return true;
    }

    // Check if build is outdated (compare timestamps)
    const appJsTime = statSync(appJsPath).mtimeMs;
    let needsRebuild = false;

    // Check if any source files are newer than the build
    try {
      // templates (*.html) are bundled as well; the generated files are written by every `npm run generate`
      const { readdirSync } = await import('fs');
      const srcFiles = readdirSync(srcDir, { recursive: true, encoding: 'utf-8' })
        .filter(f => /\.(js|html)$/.test(f) && !f.startsWith(`generated${sep}`))
        .map(f => resolve(srcDir, f));

      for (const srcFile of srcFiles) {
        if (existsSync(srcFile)) {
          const srcTime = statSync(srcFile).mtimeMs;
          if (srcTime > appJsTime) {
            needsRebuild = true;
            break;
          }
        }
      }
    } catch (error) {
      // If we can't check, assume build is ok
      logger.info('Could not check source file timestamps, assuming build is current');
    }

    if (needsRebuild) {
      logger.info('Source files have changed, rebuilding...');
      execSync('npm run build', { stdio: 'inherit', cwd: projectRoot });
      logger.success('Application rebuilt successfully');
    } else {
      logger.success('Application is already built and up-to-date');
    }

    return true;
  }

  /**
   * Start the server (local or containerized)
   * @param {ServerOptions} options
   */
  async startServer(options) {
    const fixturesDir = 'tests/e2e/fixtures';
    const runtimeDir = 'tests/e2e/runtime';

    console.log('\n🚀 Starting server...');
    logger.info(`Mode: ${options.mode}`);

    // Phase 1: Load fixture config (local mode only)
    let fixtureFilesPath = null;
    if (options.mode === 'local') {
      validateFixture(options.fixture, resolve(projectRoot, fixturesDir));
      fixtureFilesPath = await loadFixture({
        fixtureName: options.fixture,
        fixturesDir,
        runtimeDir,
        projectRoot,
        verbose: options.verbose,
      });
    }

    // Load environment
    const envFromFile = loadEnvFile({
      envFile: options.envFile,
      testDir: 'tests/e2e',
      searchDirs: ['tests/e2e'],
      projectRoot,
      verbose: options.verbose,
    });

    // Merge with explicit --env options (--env takes precedence)
    const env = { ...envFromFile, ...options.envVars };

    if (options.mode === 'local') {
      this.serverManager = new LocalServerManager({ host: options.host, port: options.port });
      await this.serverManager.start({
        cleanDb: options.cleanDb,
        verbose: options.verbose,
        env,
        needsWebdav: false, // Playwright tests don't need WebDAV
        // Phase 2: Import fixture files before the server opens the databases
        beforeStart: fixtureFilesPath
          ? () => importFixtureFiles(fixtureFilesPath, resolve(projectRoot, runtimeDir), projectRoot, options.verbose)
          : undefined,
      });
    } else {
      // Container mode removed - use `npm run test:container` instead
      throw new Error(
        '--container mode is no longer supported. Use `npm run test:container` to run tests inside a container.'
      );
    }

    const baseUrl = this.serverManager.getBaseUrl();
    logger.success(`Server ready at ${baseUrl}`);
    return baseUrl;
  }

  /**
   * Run container infrastructure test
   * @returns {Promise<boolean>} - True if tests passed
   */
  async runContainerInfrastructureTest() {
    return new Promise((resolve) => {
      const child = spawn('npx', [
        'playwright',
        'test',
        'tests/e2e/tests/docker-infrastructure.spec.js',
        '--reporter=list'
      ], {
        stdio: 'inherit',
        cwd: projectRoot
      });

      child.on('close', (code) => {
        resolve(code === 0);
      });

      child.on('error', (error) => {
        console.error('Failed to run infrastructure test:', error.message);
        resolve(false);
      });
    });
  }

  /**
   * Run Playwright tests
   * @param {PlaywrightOptions} options
   */
  async runPlaywrightTests(options) {
    console.log('\n🧪 Running Playwright tests...');
    console.log(`🌐 Browser: ${options.browser}`);
    logger.info(`Mode: ${options.headed ? 'headed' : 'headless'}`);

    if (options.debugOnFailure) {
      logger.info('Debug-on-failure mode: Will stop on first failure and capture debug artifacts');
    }

    // Build Playwright command
    const cmd = ['playwright', 'test'];

    // Add test files as positional arguments (must come before options)
    if (options.testFiles && options.testFiles.length > 0) {
      cmd.push(...options.testFiles);
    }

    if (options.browser) {
      cmd.push(`--project=${options.browser}`);
    }
    if (options.headed) {
      cmd.push('--headed');
    }
    if (options.debugger) {
      cmd.push('--debug');
    }
    if (options.workers) {
      cmd.push('--workers', String(options.workers));
    }
    if (options.grep) {
      cmd.push('--grep', options.grep);
    }
    if (options.grepInvert) {
      cmd.push('--grep-invert', options.grepInvert);
    }
    if (options.shard) {
      cmd.push(`--shard=${options.shard}`);
    }
    if (options.bail || options.debugOnFailure) {
      // Debug-on-failure requires stopping on first failure
      cmd.push('--max-failures=1');
    }

    logger.info(`Executing: npx ${cmd.join(' ')}`);

    // Get base URL and mode from server manager
    const baseUrl = this.serverManager?.getBaseUrl();
    const mode = 'local'; // Always local - container mode removed

    // Run Playwright tests
    const testProcess = spawn('npx', cmd, {
      stdio: 'inherit',
      cwd: projectRoot,
      env: {
        ...process.env,
        E2E_BASE_URL: baseUrl,
        E2E_MODE: mode,
        E2E_DEBUG: options.debugMessages ? 'true' : 'false',
        E2E_DEBUG_ON_FAILURE: options.debugOnFailure ? 'true' : 'false',
        // Shards split by file, so that the tests of a file keep running in order (playwright.config.js)
        ...(options.shard ? { E2E_SHARD: options.shard } : {}),
        // Specs whose @requiresPlugins plugins are missing (playwright.config.js)
        ...(options.ignoredFiles?.length ? { E2E_IGNORE: JSON.stringify(options.ignoredFiles) } : {}),
      },
    });

    return new Promise((resolve, reject) => {
      testProcess.on('exit', (code) => {
        if (code === 0) {
          console.log('\n🎉 All Playwright tests passed!');
          resolve(code);
        } else {
          console.log('\n💥 Some Playwright tests failed!');
          if (options.debugOnFailure) {
            console.log('   Debug artifacts saved to tests/e2e/test-results/\n');
          }
          reject(new Error(`Tests failed with exit code ${code}`));
        }
      });

      testProcess.on('error', (error) => {
        console.error('\n💥 Playwright process error:', error.message);
        reject(error);
      });
    });
  }

  /**
   * Stop the server
   * @param {{noCleanup: boolean}} options
   */
  async stopServer(options) {
    if (this.serverManager) {
      await this.serverManager.stop({
        keepRunning: options.noCleanup,
      });
      this.serverManager = null;
    }
  }

  /**
   * Run the test suite
   */
  async run() {
    // Resolve mode from CLI options
    const mode = resolveMode(cliOptions);

    // Process --env arguments
    const envVars = processEnvArgs(cliOptions.env || []);

    // Convert Commander options to internal format
    /** @type {ServerOptions} */
    const serverOptions = {
      mode,
      fixture: cliOptions.fixture,
      cleanDb: cliOptions.keepDb ? false : cliOptions.cleanDb,
      verbose: cliOptions.verbose,
      envVars,
      envFile: cliOptions.envFile,
      noRebuild: cliOptions.rebuild === false,
      host: cliOptions.host,
      port: cliOptions.port ? parseInt(cliOptions.port, 10) : undefined,
    };

    /** @type {PlaywrightOptions} */
    const playwrightOptions = {
      browser: cliOptions.browser,
      headed: cliOptions.headed,
      debugger: cliOptions.debugger,
      debugMessages: cliOptions.debugMessages,
      debugOnFailure: cliOptions.debugOnFailure,
      workers: parseInt(cliOptions.workers, 10),
      grep: cliOptions.grep || null,
      grepInvert: cliOptions.grepInvert || null,
      bail: cliOptions.bail,
      shard: cliOptions.shard || null,
      testFiles: testFiles || [],
    };

    try {
      console.log('🧪 Playwright E2E Test Runner');
      console.log('==============================\n');

      // Check Playwright installation
      const hasPlaywright = await this.checkPlaywrightInstalled();
      if (!hasPlaywright) {
        return 1;
      }

      // Ensure application is built (E2E tests run against production build)
      const isBuilt = await this.ensureApplicationBuilt();
      if (!isBuilt) {
        return 1;
      }

      // Start server
      await this.startServer(serverOptions);

      // Stage plugin E2E tests next to the core ones; plugin test files given as
      // arguments are run from their staged copies
      const pluginTestDirs = cliOptions.pluginTests || [];
      stagePluginTests('e2e', pluginTestDirs);
      const runPath = (/** @type {string} */ file) => isPluginTestFile(file, 'e2e') ? stagedPathOf(file, 'e2e') : file;

      // Skip specs whose @requiresPlugins plugins are missing. A directory argument stands for the
      // specs below it, so that their annotations are read too
      const discovered = discoverTests('e2e', pluginTestDirs);
      const expand = (/** @type {string} */ file) => {
        const abs = resolve(projectRoot, file);
        if (!existsSync(abs) || !statSync(abs).isDirectory()) return [file];
        return discovered.filter(spec => resolve(projectRoot, spec).startsWith(abs + sep))
          .map(spec => relative(projectRoot, resolve(projectRoot, spec)));
      };
      const candidates = playwrightOptions.testFiles.length > 0
        ? playwrightOptions.testFiles.flatMap(expand)
        : discovered;
      const { runnable, skipped } = partitionByRequiredPlugins(candidates, pluginTestDirs);
      reportSkipped(skipped);
      if (playwrightOptions.testFiles.length > 0) {
        if (runnable.length === 0) {
          logger.info('All test files were skipped');
          await this.stopServer({ noCleanup: cliOptions.cleanup === false });
          removeStagedPluginTests('e2e');
          return 0;
        }
        playwrightOptions.testFiles = runnable.map(runPath);
      }
      playwrightOptions.ignoredFiles = skipped.map(({ file }) => resolve(projectRoot, runPath(file)));

      // Run tests
      try {
        await this.runPlaywrightTests(playwrightOptions);
      } finally {
        removeStagedPluginTests('e2e');
      }

      // Stop server
      await this.stopServer({ noCleanup: cliOptions.cleanup === false });

      return 0;
    } catch (error) {
      console.error('💥 Playwright runner failed:', String(error));
      await this.serverManager?.printServerTracebacks?.();

      // Ensure cleanup
      await this.stopServer({ noCleanup: false });

      return 1;
    }
  }
}

// Main execution
async function main() {
  const runner = new PlaywrightRunner();

  // Setup cleanup handlers
  const cleanup = async () => {
    await runner.stopServer({ noCleanup: false });
    process.exit(1);
  };

  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);

  const exitCode = await runner.run();
  process.exit(exitCode);
}

// Run if called directly
if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error('Unexpected error:', error.message);
    process.exit(1);
  });
}

// Export for use as module
export { PlaywrightRunner };
