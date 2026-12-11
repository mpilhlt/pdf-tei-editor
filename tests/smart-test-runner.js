#!/usr/bin/env node
import { execSync } from 'child_process';
import { availableParallelism } from 'os';
import { readFileSync, existsSync } from 'fs';
import { join, dirname, relative } from 'path';
import { fileURLToPath } from 'url';
import { Command } from 'commander';
import { logger } from './api/helpers/test-logger.js';
import { isPluginTestFile, stagedPathOf } from './lib/plugin-tests.js';
import { discoverAllTests } from './lib/test-discovery.js';
import { buildImportGraph, importsOfFile } from './lib/import-graph.js';
import { collectPluginDeps, DEP_KINDS } from '../scripts/build/lib/plugin-deps.js';

/** @import { ImportGraph } from './lib/import-graph.js' */

const __dirname = dirname(fileURLToPath(import.meta.url));
const projectRoot = dirname(__dirname); // Go up from tests to project root

let DEBUG = false;
/**
 * @param {...any} args
 */
const debugLog = (...args) => {
  if (DEBUG) {
    console.log('[DEBUG]', ...args);
  }
};

/**
 * Changed files that select the whole suite: a dependency change (e.g. an automated
 * pte-plugins pin bump) can break any part of the app but matches no import.
 * @type {string[]}
 */
const FULL_SUITE_TRIGGERS = ['pyproject.toml', 'uv.lock'];

/** Test suites that `--suites` can select */
const SUITE_NAMES = ['js', 'py', 'api', 'e2e'];

/** Maximum number of parallel processes for the Python unit tests */
const MAX_PYTHON_JOBS = 4;

/**
 * @typedef {Object} SmartTestRunnerOptions
 * @property {string[]} [pluginTestDirs=[]] - Additional plugin test directories (like `--plugin-tests` of the runners)
 * @property {(string|RegExp)[]} [ignoreChanges=[]] - Files or patterns to ignore from change detection (e.g., auto-generated files)
 * @property {string} [root] - Project root whose sources and plugin declarations are analyzed (default: this checkout; tests pass a fixture tree)
 */

/**
 * Smart test runner that analyzes dependencies to run only relevant tests
 *
 * Test files can use JSDoc annotations to control behavior:
 * - @testCovers path/to/file.js - Explicitly declare dependencies
 * - @testCovers * - Mark as critical test that always runs
 */
class SmartTestRunner {
  /**
   * @param {SmartTestRunnerOptions} [options]
   */
  constructor(options = {}) {
    this.options = {
      pluginTestDirs: options.pluginTestDirs || [],
      ignoreChanges: options.ignoreChanges || []
    };
    /** Project root of the analyzed sources */
    this.root = options.root ?? projectRoot;
    /** @type {ImportGraph | null} */
    this.importGraphCache = null;
    /** @type {Map<string, Set<string>>} Changed file -> files affected by the change */
    this.affectedCache = new Map();
  }

  /**
   * Build a reverse dependency graph showing what files depend on each file
   * @returns {Promise<Map<string, Set<string>>>} Map from file to set of files that import it
   */
  async buildReverseDependencyGraph() {
    return (await this.getImportGraph()).importers;
  }

  /**
   * The import graph of the frontend sources, the tests and the backend plugins' JavaScript
   * (extensions, tests), including the extra plugin test directories. Resolves `#` subpath
   * imports (see tests/lib/import-graph.js).
   * @returns {Promise<ImportGraph>}
   */
  async getImportGraph() {
    if (!this.importGraphCache) {
      const dirs = ['app/src', 'tests', 'fastapi_app/plugins', ...this.options.pluginTestDirs];
      debugLog('Building import graph for:', dirs);
      this.importGraphCache = await buildImportGraph(dirs, { root: this.root });
      debugLog(`Built import graph with ${this.importGraphCache.imports.size} files`);
    }
    return this.importGraphCache;
  }

  /**
   * Get all files transitively affected by a change to the given file
   * @param {string} changedFile - The file that changed
   * @param {Map<string, Set<string>>} reverseDeps - The reverse dependency graph
   * @returns {Set<string>} All files affected by the change
   */
  getTransitivelyAffectedFiles(changedFile, reverseDeps) {
    const cached = this.affectedCache.get(changedFile);
    if (cached) return cached;
    const affected = new Set([changedFile]);
    this.affectedCache.set(changedFile, affected);
    const queue = [changedFile];

    while (queue.length > 0) {
      const current = queue.shift();
      const importers = reverseDeps.get(current) || new Set();

      for (const importer of importers) {
        if (!affected.has(importer)) {
          affected.add(importer);
          queue.push(importer);
        }
      }
    }

    return affected;
  }

  /**
   * Add the files of the dependent plugins of changed plugins: a change in plugin P selects the
   * tests of every plugin and backend plugin extension that lists P in `deps`, `lazyDeps` or
   * `optionalDeps` (read from the declarations, see scripts/build/lib/plugin-deps.js), because a
   * dependent may break without importing P's files. A change in a plugin's directory
   * (`app/src/plugins/<name>/`) counts as a change of the plugin. Not transitive.
   * @param {string[]} changedFiles
   * @returns {string[]} The changed files and the files of the dependents
   */
  addDependentPlugins(changedFiles) {
    let pluginDeps;
    try {
      pluginDeps = collectPluginDeps({ root: this.root, extraDirs: this.options.pluginTestDirs });
    } catch (error) {
      logger.warn(`Cannot read the plugin dependencies: ${error instanceof Error ? error.message : String(error)}`);
      return changedFiles;
    }
    const declarations = [...Object.values(pluginDeps.plugins), ...Object.values(pluginDeps.extensions)];
    /** @type {Map<string, string>} */
    const nameOfFile = new Map(declarations.map(d => [d.file, d.name]));
    const result = new Set(changedFiles);
    for (const changed of changedFiles) {
      const dir = /^app\/src\/plugins\/([^/]+)\//.exec(changed)?.[1];
      const name = nameOfFile.get(changed) ?? (dir && pluginDeps.plugins[dir] ? dir : null);
      if (!name) continue;
      for (const d of declarations) {
        if (DEP_KINDS.some(kind => d[kind].includes(name)) && !result.has(d.file)) {
          debugLog(`${d.file} depends on changed plugin '${name}'`);
          result.add(d.file);
        }
      }
    }
    return [...result];
  }

  /**
   * Find all test files by suffix in all test locations (see tests/lib/test-discovery.js).
   * Backend plugin API and E2E tests are listed by their source path; they are staged into
   * the core test directories when they run (see tests/lib/plugin-tests.js).
   * @returns {Promise<{js: string[], py: string[], api: string[], e2e: string[]}>}
   */
  async discoverTestFiles() {
    const found = discoverAllTests(this.options.pluginTestDirs);
    const tests = { js: found.unit, py: found.py, api: found.api, e2e: found.e2e };
    if (!process.argv.includes('--tap') && !process.argv.includes('--names-only')) {
      logger.info(`Discovered ${tests.js.length} JS unit tests, ${tests.py.length} Python unit tests, ${tests.api.length} API tests, ${tests.e2e.length} E2E tests`);
    }
    return tests;
  }

  /**
   * @param {string} filePath
   */
  parseTestAnnotations(filePath) {
    debugLog(`ENTERING parseTestAnnotations for ${filePath}`);
    try {
      const content = readFileSync(filePath, 'utf8');

      // For JS files, parse JSDoc comments
      if (filePath.endsWith('.js')) {
        const coversTags = [];
        const envVars = [];
        let isAlwaysRun = false;

        const jsdocRegex = /\/\*\*([\s\S]*?)\*\//g;
        let commentMatch;
        while ((commentMatch = jsdocRegex.exec(content)) !== null) {
            const commentBlock = commentMatch[1];
            const coversRegex = /@testCovers\s+([^\s\n]+)/g;
            let match;
            while ((match = coversRegex.exec(commentBlock)) !== null) {
                const target = match[1].trim();
                if (target === '*') {
                    isAlwaysRun = true;
                } else if (target) {
                    coversTags.push(target);
                }
            }

            // Parse @env annotations (VAR_NAME, VAR=VALUE, or .env file paths)
            const envRegex = /@env\s+([^\n]+)/g;
            while ((match = envRegex.exec(commentBlock)) !== null) {
                const envSpec = match[1].trim();
                if (envSpec) {
                    envVars.push(envSpec);
                }
            }
        }
        debugLog(`Parsing ${filePath}`, { covers: coversTags, env: envVars, alwaysRun: isAlwaysRun });
        return { dependencies: coversTags, alwaysRun: isAlwaysRun, envVars };
      }

      // For Python files, parse docstring comments
      if (filePath.endsWith('.py')) {
        const coversTags = [];
        const envVars = [];
        let isAlwaysRun = false;

        // First extract docstring content
        const docstringRegex = /"""([\s\S]*?)"""/;
        const docstringMatch = content.match(docstringRegex);

        if (docstringMatch) {
          const docstring = docstringMatch[1];
          // Find all @testCovers annotations within the docstring
          const coversRegex = /@testCovers\s+([^\s\n]+)/g;
          let match;
          while ((match = coversRegex.exec(docstring)) !== null) {
            const target = match[1].trim();
            if (target === '*') {
              isAlwaysRun = true;
            } else if (target) {
              coversTags.push(target);
            }
          }

          // Parse @env annotations (VAR_NAME, VAR=VALUE, or .env file paths)
          const envRegex = /@env\s+([^\n]+)/g;
          while ((match = envRegex.exec(docstring)) !== null) {
            const envSpec = match[1].trim();
            if (envSpec) {
              envVars.push(envSpec);
            }
          }
        }
        debugLog(`Parsing ${filePath}`, { covers: coversTags, env: envVars, alwaysRun: isAlwaysRun });
        return { dependencies: coversTags, alwaysRun: isAlwaysRun, envVars };
      }

      return { dependencies: [], alwaysRun: false, envVars: [] };
    } catch (error) {
      return { dependencies: [], alwaysRun: false, envVars: [] };
    }
  }

  /**
   * The files a test depends on through imports: the test file itself and the project files it
   * imports directly, including shared helpers imported through `#` aliases. Files imported
   * indirectly are matched through the reverse graph in {@link SmartTestRunner#shouldRunTest}.
   * @param {string} testFile - Path relative to the project root
   * @returns {Promise<string[]>}
   */
  async importDependenciesOf(testFile) {
    const graph = await this.getImportGraph();
    const imports = graph.imports.get(testFile) ?? await importsOfFile(join(this.root, testFile), this.root);
    return [testFile, ...imports];
  }

  /**
   * @param {string[]} testFiles
   */
  async analyzeJSDependencies(testFiles) {
    if (!process.argv.includes('--tap') && !process.argv.includes('--names-only')) logger.info('Analyzing JavaScript dependencies...');
    /** @type {Record<string, {dependencies: string[], alwaysRun: boolean, envVars: string[]}>} */
    const jsDeps = {};
    /** @type {string[]} */
    const alwaysRunTests = [];

    for (const testFile of testFiles) {
      const fullPath = join(this.root, testFile);
      if (!existsSync(fullPath)) continue;

      try {
        // Parse @testCovers and @env annotations
        const { dependencies: explicitDeps, alwaysRun, envVars } = this.parseTestAnnotations(fullPath);
        
        if (alwaysRun) {
          alwaysRunTests.push(testFile);
        }
        
        const importDeps = await this.importDependenciesOf(testFile);

        // Combine explicit and discovered dependencies
        jsDeps[testFile] = {
          dependencies: [...new Set([...explicitDeps, ...importDeps])],
          alwaysRun,
          envVars
        };
        
        const depCount = jsDeps[testFile].dependencies.length;
        const alwaysRunFlag = alwaysRun ? ' (always run)' : '';
        debugLog(`  ${testFile}: ${depCount} dependencies${alwaysRunFlag}`);
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        console.warn(`  Could not analyze ${testFile}:`, errorMessage);
        jsDeps[testFile] = { dependencies: [], alwaysRun: false, envVars: [] };
      }
    }

    return { dependencies: jsDeps, alwaysRunTests };
  }

  /**
   * @param {string[]} testFiles
   */
  async analyzePyDependencies(testFiles) {
    if (!process.argv.includes('--tap') && !process.argv.includes('--names-only')) logger.info('Analyzing Python dependencies...');
    /** @type {Record<string, {dependencies: string[], alwaysRun: boolean, envVars: string[]}>} */
    const pyDeps = {};
    /** @type {string[]} */
    const alwaysRunTests = [];

    for (const testFile of testFiles) {
      const fullPath = join(this.root, testFile);
      if (!existsSync(fullPath)) continue;

      try {
        const content = readFileSync(fullPath, 'utf8');
        const dependencies = [];

        // Parse @testCovers and @env annotations
        const { dependencies: explicitDeps, alwaysRun, envVars } = this.parseTestAnnotations(fullPath);
        
        if (alwaysRun) {
          alwaysRunTests.push(testFile);
        }

        // Extract import statements
        const importRegex = /^(?:from|import)\s+([a-zA-Z_][a-zA-Z0-9_.]*)/gm;
        let match;
        while ((match = importRegex.exec(content)) !== null) {
          const module = match[1];
          // Convert module paths to file paths
          if (module.startsWith('server.') || module.startsWith('bin.')) {
            const filePath = module.replace(/\./g, '/') + '.py';
            dependencies.push(filePath);
          }
        }

        pyDeps[testFile] = {
          dependencies: [...new Set([...explicitDeps, ...dependencies])],
          alwaysRun,
          envVars
        };
        
        const depCount = pyDeps[testFile].dependencies.length;
        const alwaysRunFlag = alwaysRun ? ' (always run)' : '';
        debugLog(`  ${testFile}: ${depCount} dependencies${alwaysRunFlag}`);
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        console.warn(`  Could not analyze ${testFile}:`, errorMessage);
        pyDeps[testFile] = { dependencies: [], alwaysRun: false, envVars: [] };
      }
    }

    return { dependencies: pyDeps, alwaysRunTests };
  }

  /**
   * @param {string[]} testFiles
   */
  async analyzeE2EDependencies(testFiles) {
    if (!process.argv.includes('--tap') && !process.argv.includes('--names-only')) console.log('📱 Analyzing E2E test dependencies...');
    /** @type {Record<string, {dependencies: string[], alwaysRun: boolean, envVars: string[]}>} */
    const e2eDeps = {};
    /** @type {string[]} */
    const alwaysRunTests = [];

    for (const testFile of testFiles) {
      try {
        const testPath = join(this.root, testFile);
        const parseResult = this.parseTestAnnotations(testPath);

        const { dependencies: explicitDeps, alwaysRun, envVars } = parseResult;

        if (alwaysRun) {
          alwaysRunTests.push(testFile);
        }

        // E2E and API tests are selected by their @testCovers annotations, and by changes to
        // the files they import (shared helpers, fixtures)
        const dependencies = [...explicitDeps, ...await this.importDependenciesOf(testFile)];

        e2eDeps[testFile] = {
          dependencies: [...new Set(dependencies)],
          alwaysRun,
          envVars
        };

        const depCount = e2eDeps[testFile].dependencies.length;
        const alwaysRunFlag = alwaysRun ? ' (always run)' : '';
        debugLog(`  ${testFile}: ${depCount} dependencies${alwaysRunFlag}`);
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        console.warn(`  Could not analyze ${testFile}:`, errorMessage);
        e2eDeps[testFile] = { dependencies: [], alwaysRun: false, envVars: [] };
      }
    }

    return { dependencies: e2eDeps, alwaysRunTests };
  }

  /**
   * @param {{tap?: boolean, namesOnly?: boolean, all?: boolean, changedFiles?: string[] | null}} options
   */
  async analyzeDependencies(options = {}) {
    if (options.tap) {
        // No analysis needed for TAP mode, but we need to discover tests
        return { dependencies: {}, alwaysRunTests: [] };
    }

    if (!process.argv.includes('--tap') && !options.namesOnly) console.log('🔬 Running dependency analysis...');

    const testFiles = await this.discoverTestFiles();
    const [jsResult, pyResult, apiResult, e2eResult] = await Promise.all([
      this.analyzeJSDependencies(testFiles.js),
      this.analyzePyDependencies(testFiles.py),
      this.analyzeE2EDependencies(testFiles.api),
      this.analyzeE2EDependencies(testFiles.e2e)
    ]);

    const allDeps = { ...jsResult.dependencies, ...pyResult.dependencies, ...apiResult.dependencies, ...e2eResult.dependencies };
    const allAlwaysRun = [...jsResult.alwaysRunTests, ...pyResult.alwaysRunTests, ...apiResult.alwaysRunTests, ...e2eResult.alwaysRunTests];

    return {
      dependencies: allDeps,
      alwaysRunTests: allAlwaysRun
    };
  }

  /**
   * Categorize @env annotations into environment variables and .env files
   * @param {Set<string>} envVars - Set of env annotations
   * @returns {{vars: string[], files: string[]}} Categorized env vars and files
   */
  categorizeEnvVars(envVars) {
    const vars = [];
    const files = [];

    for (const envSpec of envVars) {
      // Check if it's a .env file path
      if (envSpec.startsWith('.env')) {
        files.push(envSpec);
      } else {
        vars.push(envSpec);
      }
    }

    return { vars, files };
  }

  /**
   * Check if a file should be ignored from change detection
   * @param {string} filePath - File path to check
   * @returns {boolean} True if file should be ignored
   */
  shouldIgnoreChange(filePath) {
    for (const pattern of this.options.ignoreChanges) {
      if (pattern instanceof RegExp) {
        if (pattern.test(filePath)) {
          debugLog(`Ignoring change to ${filePath} (matches pattern ${pattern})`);
          return true;
        }
      } else if (typeof pattern === 'string') {
        if (filePath === pattern) {
          debugLog(`Ignoring change to ${filePath} (exact match)`);
          return true;
        }
      }
    }
    return false;
  }

  /**
   * @param {string[] | null} customFiles
   * @returns {string[]}
   */
  getChangedFiles(customFiles = null) {
    if (customFiles) {
      debugLog('Using custom changed files:', customFiles);
      return customFiles.filter(f => !this.shouldIgnoreChange(f));
    }

    try {
      // Get staged files (suppress stderr to avoid git errors in containerized environments)
      const staged = execSync('git diff --cached --name-only 2>/dev/null', { encoding: 'utf8' });
      // Get modified files
      const modified = execSync('git diff --name-only 2>/dev/null', { encoding: 'utf8' });

      const allChanged = [...new Set([
        ...staged.split('\n').filter(f => f.trim()),
        ...modified.split('\n').filter(f => f.trim())
      ])].filter(f => !this.shouldIgnoreChange(f));

      debugLog('Found changed files from git:', allChanged);
      return allChanged;
    } catch (error) {
      console.warn('Could not get changed files, running all tests');
      return [];
    }
  }

  /**
   * @param {string} testFile
   * @param {string[]} changedFiles
   * @param {{dependencies: Record<string, {dependencies: string[], alwaysRun: boolean}>}} analysisResult
   * @param {Map<string, Set<string>>} reverseDeps
   */
  shouldRunTest(testFile, changedFiles, analysisResult, reverseDeps) {
    const testData = analysisResult.dependencies[testFile];
    if (!testData) {
      debugLog(`No analysis data for ${testFile}, skipping.`);
      return false;
    }

    // Always run if marked with @testCovers *
    if (testData.alwaysRun) {
      debugLog(`${testFile} is marked as always run.`);
      return true;
    }

    const testDeps = testData.dependencies || [];

    return changedFiles.some((/** @type {string} */ changedFile) => {
      // Build set of all files affected by this change (transitive)
      const affectedFiles = this.getTransitivelyAffectedFiles(changedFile, reverseDeps);

      return testDeps.some((/** @type {string} */ dep) => {
        let match = false;

        // Support wildcard matches (containing *, which matches any characters including /)
        if (dep.includes('*')) {
          const pattern = dep.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
          const regex = new RegExp(`^${pattern}`);
          match = regex.test(changedFile) || Array.from(affectedFiles).some(f => regex.test(f));
        }
        // Support directory matches (ending with /)
        else if (dep.endsWith('/')) {
          // Check if any affected file starts with this directory
          match = changedFile.startsWith(dep) || Array.from(affectedFiles).some(f => f.startsWith(dep));
        }
        // Support partial matches (ending with -)
        else if (dep.endsWith('-')) {
          match = changedFile.startsWith(dep) || Array.from(affectedFiles).some(f => f.startsWith(dep));
        }
        // Exact file match - check both changed file and all affected files
        else {
          match = changedFile === dep || affectedFiles.has(dep);
        }

        if (match) {
          debugLog(`Match found for ${testFile}: changed file '${changedFile}' (or its dependents) matches dependency '${dep}'`);
        }
        return match;
      });
    });
  }

  /**
   * @param {{all?: boolean, tap?: boolean, namesOnly?: boolean, changedFiles?: string[] | null}} options
   */
  async getTestsToRun(options = {}) {
    const testFiles = await this.discoverTestFiles();

    if (options.all) {
      if (!options.tap && !options.namesOnly) console.log('🏃 Running all tests...');
      // For --all mode, we still need analysis to get environment variables
      const analysisResult = await this.analyzeDependencies(options);
      return { tests: testFiles, analysisResult };
    }

    let changedFiles = this.getChangedFiles(options.changedFiles);
    if (!options.tap && !options.namesOnly) logger.info('Changed files:', changedFiles.length > 0 ? changedFiles.join(', ') : 'none');

    const fullSuiteTrigger = changedFiles.find(f => FULL_SUITE_TRIGGERS.includes(f));
    if (fullSuiteTrigger) {
      if (!options.tap && !options.namesOnly) console.log(`🏃 ${fullSuiteTrigger} changed, running all tests...`);
      const analysisResult = await this.analyzeDependencies(options);
      return { tests: testFiles, analysisResult };
    }

    const analysisResult = await this.analyzeDependencies(options);
    debugLog('Analysis result:', JSON.stringify(analysisResult, null, 2));

    // A change of a plugin also selects the tests of the plugins that depend on it
    const directlyChanged = changedFiles;
    changedFiles = this.addDependentPlugins(changedFiles);
    if (changedFiles.length > directlyChanged.length && !options.tap && !options.namesOnly) {
      logger.info('Dependent plugins:', changedFiles.filter(f => !directlyChanged.includes(f)).join(', '));
    }

    // Build reverse dependency graph for transitive matching
    const reverseDeps = await this.buildReverseDependencyGraph();

    if (changedFiles.length === 0) {
      // No changes, run only always-run tests
      const alwaysRunJs = testFiles.js.filter(test =>
        analysisResult.alwaysRunTests.includes(test)
      );
      const alwaysRunPy = testFiles.py.filter(test =>
        analysisResult.alwaysRunTests.includes(test)
      );
      const alwaysRunApi = testFiles.api.filter(test =>
        analysisResult.alwaysRunTests.includes(test)
      );
      const alwaysRunE2e = testFiles.e2e.filter(test =>
        analysisResult.alwaysRunTests.includes(test)
      );
      const tests = { js: alwaysRunJs, py: alwaysRunPy, api: alwaysRunApi, e2e: alwaysRunE2e };
      debugLog('No changed files, running only always-run tests:', tests);
      return { tests, analysisResult };
    }

    const jsTests = testFiles.js.filter(test =>
      this.shouldRunTest(test, changedFiles, analysisResult, reverseDeps)
    );

    const pyTests = testFiles.py.filter(test =>
      this.shouldRunTest(test, changedFiles, analysisResult, reverseDeps)
    );

    const apiTests = testFiles.api.filter(test =>
      this.shouldRunTest(test, changedFiles, analysisResult, reverseDeps)
    );

    const e2eTests = testFiles.e2e.filter(test =>
      this.shouldRunTest(test, changedFiles, analysisResult, reverseDeps)
    );

    const tests = { js: jsTests, py: pyTests, api: apiTests, e2e: e2eTests };
    debugLog('Selected tests to run based on changes:', tests);
    return { tests, analysisResult };
  }

  /**
   * @typedef {Object} RunOptions
   * @property {boolean} [tap] - Output in TAP format
   * @property {boolean} [dryRun] - Show which tests would run without executing
   * @property {boolean} [namesOnly] - Output only test file names (one per line)
   * @property {boolean} [all] - Run all tests regardless of changes
   * @property {boolean} [bail] - Stop after first test suite failure
   * @property {string[] | null} [changedFiles] - Custom list of changed files to analyze
   * @property {string[]} [suites] - Suites to run ('js', 'py', 'api', 'e2e'), default all
   * @property {string} [shard] - Playwright shard of the E2E tests to run, e.g. `2/4`
   */

  /**
   * @param {RunOptions} options
   */
  async run(options = {}) {
    const startTime = Date.now();
    const isTap = options.tap;
    const dryRun = options.dryRun;
    const namesOnly = options.namesOnly;
    const failFast = options.bail;

    if (isTap) {
        // In TAP mode, we don't show the smart runner's own logs, only the TAP output from the runners
    } else if (!namesOnly) {
        console.log('🧠 Smart Test Runner - Analyzing dependencies and changes...');
    }

    const { tests: testsToRun, analysisResult } = await this.getTestsToRun(options);

    // Restrict to the selected suites (CI runs unit/API tests and the E2E shards in separate jobs)
    if (options.suites) {
      for (const suite of SUITE_NAMES) {
        if (!options.suites.includes(suite)) testsToRun[suite] = [];
      }
    }

    // Handle --names-only mode: output only test file names
    if (namesOnly) {
      const allTests = [
        ...testsToRun.js,
        ...testsToRun.py,
        ...(testsToRun.api || []),
        ...(testsToRun.e2e || [])
      ];
      if (allTests.length > 0) {
        allTests.forEach(test => console.log(test));
      }
      // Exit silently with no output if no tests
      return;
    }

    const jsCommand = testsToRun.js.length > 0 ? `node tests/unit-test-runner.js ${isTap ? '--tap' : ''} ${testsToRun.js.join(' ')}`.trim() : null;
    // TAP output of parallel processes cannot be merged into one plan, so TAP runs in one process
    const pyJobs = isTap ? 1 : Math.min(MAX_PYTHON_JOBS, availableParallelism());
    const pyCommand = testsToRun.py.length > 0 ? `uv run python tests/unit-test-runner.py ${isTap ? '--tap' : `--jobs ${pyJobs}`} ${testsToRun.py.join(' ')}` : null;

    // Collect environment variables from API tests
    const apiEnvVars = new Set();
    if (testsToRun.api && testsToRun.api.length > 0) {
      for (const testFile of testsToRun.api) {
        const testData = analysisResult.dependencies[testFile];
        if (testData && testData.envVars) {
          testData.envVars.forEach(envVar => apiEnvVars.add(envVar));
        }
      }
    }

    // Collect environment variables from E2E tests
    const e2eEnvVars = new Set();
    if (testsToRun.e2e && testsToRun.e2e.length > 0) {
      for (const testFile of testsToRun.e2e) {
        const testData = analysisResult.dependencies[testFile];
        if (testData && testData.envVars) {
          testData.envVars.forEach(envVar => e2eEnvVars.add(envVar));
        }
      }
    }

    // Build API test command (backend API integration tests)
    let apiCommand = null;
    if (testsToRun.api && testsToRun.api.length > 0) {
      // Convert test file paths to grep pattern
      const testNames = testsToRun.api.map(f =>
        (isPluginTestFile(f, 'api') ? stagedPathOf(f, 'api') : f).replace('tests/api/v1/', '').replace(/(\.api)?\.test\.js$/, '')
      ).join('|');
      const grepArg = `--grep "${testNames}"`;

      const { vars: apiVars, files: apiFiles } = this.categorizeEnvVars(apiEnvVars);

      // Check for conflicting .env files
      if (apiFiles.length > 1) {
        throw new Error(
          `API test suite has conflicting .env files specified:\n${apiFiles.map(f => `  - ${f}`).join('\n')}\n` +
          `Please ensure all API tests use the same .env file or use --env variables instead.`
        );
      }

      const envArgsStr = apiVars.map(v => `--env "${v}"`).join(' ');
      const envFileArg = apiFiles.length > 0 ? `--env-file "${apiFiles[0]}"` : '';
      const extraArgs = [grepArg, envArgsStr, envFileArg].filter(Boolean).join(' ');
      // Route API tests to backend-test-runner (.env auto-detected from test directory)
      apiCommand = `node tests/backend-test-runner.js ${extraArgs}`.trim();
    }

    // Build E2E command (Playwright frontend tests)
    let e2eCommands = [];
    if (testsToRun.e2e && testsToRun.e2e.length > 0) {
      // Pass test files as positional arguments to e2e-runner
      // NOTE: Do NOT use --grep with file paths - Playwright --grep matches test NAMES, not file paths
      const testFilesArg = testsToRun.e2e.join(' ');
      const { vars: e2eVars, files: e2eFiles } = this.categorizeEnvVars(e2eEnvVars);

      // Check for conflicting .env files
      if (e2eFiles.length > 1) {
        throw new Error(
          `E2E test suite has conflicting .env files specified:\n${e2eFiles.map(f => `  - ${f}`).join('\n')}\n` +
          `Please ensure all E2E tests use the same .env file or use --env variables instead.`
        );
      }

      const envArgsStr = e2eVars.map(v => `--env "${v}"`).join(' ');
      const envFileArg = e2eFiles.length > 0 ? `--env-file "${e2eFiles[0]}"` : '';

      // Parse browsers - can be comma-separated list
      const browsers = options.browser ? options.browser.split(',').map(b => b.trim()) : ['chromium'];

      // Create E2E test suite entry for each browser
      // Test files must come AFTER options to e2e-runner (but will be placed before Playwright options internally)
      const shardArg = options.shard ? `--shard ${options.shard}` : '';
      const baseExtraArgs = [envArgsStr, envFileArg, failFast ? '--bail' : '', shardArg].filter(Boolean).join(' ');
      e2eCommands = browsers.map(browser => ({
        name: `E2E tests (${browser})`,
        command: `node tests/e2e-runner.js --browser ${browser} ${baseExtraArgs} ${testFilesArg}`.trim(),
        tap: false
      }));
    }

    const testSuites = [
        {name: 'JavaScript unit tests', command: jsCommand, tap: isTap},
        {name: 'Python unit tests', command: pyCommand, tap: isTap},
        {name: 'API tests', command: apiCommand, tap: false},
        ...(e2eCommands || [])
    ].filter(s => s.command);

    if (dryRun) {
        logger.info('Dry run - showing tests that would run:');
        if (testsToRun.js.length > 0) {
          console.log('\n  📄 JavaScript unit tests:');
          testsToRun.js.forEach(test => console.log(`    - ${test}`));
        }
        if (testsToRun.py.length > 0) {
          console.log('\n  🐍 Python unit tests:');
          testsToRun.py.forEach(test => console.log(`    - ${test}`));
        }
        if (testsToRun.api && testsToRun.api.length > 0) {
          console.log('\n  🔌 API tests:');
          testsToRun.api.forEach(test => console.log(`    - ${test}`));
        }
        if (testsToRun.e2e && testsToRun.e2e.length > 0) {
            console.log('\n  🌐 E2E tests:');
            testsToRun.e2e.forEach(test => console.log(`    - ${test}`));
        }

        if (testSuites.length === 0) {
            console.log('\n✅ No relevant tests would run');
        } else {
            const totalTests = testsToRun.js.length + testsToRun.py.length + (testsToRun.api?.length || 0) + (testsToRun.e2e?.length || 0);
            console.log(`\n📊 Total: ${totalTests} tests would run across ${testSuites.length} suite(s)`);
            console.log('\n📋 Commands that would be executed:');
            testSuites.forEach(suite => {
              if (suite.command) {
                console.log(`  ${suite.name}: ${suite.command}`);
              }
            });
        }
        const endTime = Date.now();
        const duration = ((endTime - startTime) / 1000).toFixed(2);
        console.log(`⏱️  Total time: ${duration}s`);
        return;
    }

    if (isTap) {
        console.log('TAP version 13');
        console.log(`1..${testSuites.length}`);
    }

    if (testSuites.length === 0) {
      if (!isTap) logger.success('No relevant tests to run');
      if (!isTap) {
        const endTime = Date.now();
        const duration = ((endTime - startTime) / 1000).toFixed(2);
        console.log(`⏱️  Total time: ${duration}s`);
      }
      return;
    }

    if (!isTap) {
        console.log(`🧪 Running ${testSuites.length} test suite(s):`);
        if (testsToRun.js.length > 0) {
          console.log('  JavaScript unit tests:');
          testsToRun.js.forEach(test => console.log(`    - ${test}`));
        }
        if (testsToRun.py.length > 0) {
          console.log('  Python unit tests:');
          testsToRun.py.forEach(test => console.log(`    - ${test}`));
        }
        if (testsToRun.api && testsToRun.api.length > 0) {
          console.log('  API tests:');
          testsToRun.api.forEach(test => console.log(`    - ${test}`));
        }
        if (testsToRun.e2e && testsToRun.e2e.length > 0) {
            console.log('  E2E tests:');
            testsToRun.e2e.forEach(test => console.log(`    - ${test}`));
        }
    }

    let testCounter = 1;
    let allTestsPassed = true;
    const failedSuites = [];

    for (const suite of testSuites) {
        try {
            if (!isTap) console.log(`\nRunning ${suite.name}...`);
            if (suite.command) {
              execSync(suite.command, {
                stdio: 'inherit',
                cwd: projectRoot
              });
            }
            if (isTap && !suite.tap) {
                console.log(`ok ${testCounter++} - ${suite.name}`);
            }
        } catch (error) {
            if (isTap && !suite.tap) {
                console.log(`not ok ${testCounter++} - ${suite.name}`);
            }
            allTestsPassed = false;
            failedSuites.push(suite.name);
            if (failFast) break;
        }
    }

    const endTime = Date.now();
    const duration = ((endTime - startTime) / 1000).toFixed(2);

    if (!allTestsPassed) {
        if (!isTap) {
          console.error('\n❌ Tests failed');
          console.error('\n📋 Failed test suites:');
          failedSuites.forEach(suite => console.error(`  ❌ ${suite}`));
        }
        if (!isTap) console.log(`⏱️  Total time: ${duration}s`);
        process.exit(1);
    }

    if (!isTap) console.log('\n✅ All tests passed');
    if (!isTap) console.log(`⏱️  Total time: ${duration}s`);
  }
}

// Run if called directly
if (import.meta.url === `file://${process.argv[1]}`) {
    // Create Commander program
    const program = new Command();

    program
        .name('smart-test-runner')
        .description('Intelligent test execution based on file dependencies')
        .version('1.0.0')
        .option('--all', 'run all tests regardless of changes')
        .option('--dry-run', 'show which tests would run without executing them')
        .option('--names-only', 'output only test file names (one per line), nothing if no tests')
        .option('--tap', 'output results in TAP format')
        .option('--bail', 'stop after first test suite failure')
        .option('--debug', 'enable debug logging')
        .option('--browser <browsers>', 'browser(s) to use for E2E tests (comma-separated, default: chromium)', 'chromium')
        .option('--suites <suites>', `comma-separated suites to run (${SUITE_NAMES.join(', ')}), default: all`)
        .option('--shard <shard>', 'run only this Playwright shard of the E2E tests, e.g. 2/4')
        .arguments('[files...]')
        .usage('[options] [files...]')
        .addHelpText('after', `
Arguments:
  files...    List of files for which tests should be run

Examples:
  node tests/smart-test-runner.js
  node tests/smart-test-runner.js --all
  node tests/smart-test-runner.js app/src/ui.js fastapi_app/routers/auth.py
  node tests/smart-test-runner.js app/src/ui.js --dry-run --debug
  node tests/smart-test-runner.js --names-only  # Output only test file names
  node tests/smart-test-runner.js --tap
  node tests/smart-test-runner.js --all --suites js,py,api
  node tests/smart-test-runner.js --all --suites e2e --shard 2/4

How it works:
  • Analyzes test files for @testCovers and @env annotations
  • Detects JavaScript import dependencies automatically
  • Runs only tests affected by changed files
  • Always runs tests marked with @testCovers *
  • @env annotations support VAR_NAME or VAR=VALUE format
  • .env files are auto-detected from test directories`);

    program.parse(process.argv);

    const options = program.opts();
    const files = program.args;

    // Set DEBUG flag for debugLog
    DEBUG = options.debug || false;

    const suites = options.suites ? options.suites.split(',').map(s => s.trim()).filter(Boolean) : undefined;
    const unknownSuites = (suites || []).filter(s => !SUITE_NAMES.includes(s));
    if (unknownSuites.length > 0) {
        console.error(`Unknown suite(s): ${unknownSuites.join(', ')}. Valid: ${SUITE_NAMES.join(', ')}`);
        process.exit(1);
    }
    if (options.shard && !/^[1-9]\d*\/[1-9]\d*$/.test(options.shard)) {
        console.error(`Invalid --shard ${options.shard}, expected <index>/<total>, e.g. 2/4`);
        process.exit(1);
    }

    const runner = new SmartTestRunner();

    const runOptions = {
        all: options.all || false,
        tap: options.tap || false,
        dryRun: options.dryRun || false,
        namesOnly: options.namesOnly || false,
        bail: options.bail || false,
        changedFiles: files.length > 0 ? files : null,
        browser: options.browser,
        suites,
        shard: options.shard
    };

    runner.run(runOptions).catch(error => {
        console.error('Smart test runner failed:', error);
        process.exit(1);
    });
}

export default SmartTestRunner;
