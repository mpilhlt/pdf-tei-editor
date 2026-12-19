#!/usr/bin/env node

/**
 * Container Management Script for PDF TEI Editor
 *
 * Comprehensive script for building, pushing, starting, stopping, and restarting containers.
 * Automatically detects Docker or Podman and uses the appropriate command.
 */

import { execSync, spawn } from 'child_process';
import fs from 'fs';
import readline from 'readline';
import { Command } from 'commander';
import { buildNginxConfig } from './nginx-config.js';
import { buildPortMapping, localUrl, DEFAULT_BIND_ADDRESS } from './port-mapping.js';

// ============================================================================
// Configuration
// ============================================================================

const APP_NAME = 'pdf-tei-editor';

/** Mount point of the host-wide shared data directory (--shared-dir) in the container */
const SHARED_DIR_MOUNT = '/app/shared';

/** @type {string|null} */
let containerCmd = null;

/** @type {{username?: string, token?: string}} */
let credentials = {};

// ============================================================================
// Utility Functions
// ============================================================================

/**
 * Detect container tool (podman or docker)
 */
function detectContainerTool() {
  try {
    execSync('podman --version', { stdio: 'ignore' });
    containerCmd = 'podman';
    console.log('[INFO] Using podman as container tool');
    return true;
  } catch {
    // podman not found, try docker
  }

  try {
    execSync('docker --version', { stdio: 'ignore' });
    containerCmd = 'docker';
    console.log('[INFO] Using docker as container tool');
    return true;
  } catch {
    // docker not found
  }

  console.log('[ERROR] Neither podman nor docker found. Please install one of them.');
  process.exit(1);
}

/**
 * Check whether the detected podman supports `--health-on-failure` (added in podman 4.3).
 * Docker has no equivalent flag, so this always returns false for docker.
 * @returns {boolean}
 */
function supportsHealthOnFailure() {
  if (containerCmd !== 'podman') {
    return false;
  }
  try {
    const output = execSync('podman --version', { encoding: 'utf8' });
    const match = output.match(/(\d+)\.(\d+)\.(\d+)/);
    if (!match) {
      return false;
    }
    const [, major, minor] = match.map(Number);
    return major > 4 || (major === 4 && minor >= 3);
  } catch {
    return false;
  }
}

/**
 * Load environment variables from .env file
 */
function loadEnv() {
  const envPath = '.env';
  if (fs.existsSync(envPath)) {
    console.log('[INFO] Loading environment variables from .env file...');
    const envContent = fs.readFileSync(envPath, 'utf8');

    envContent.split('\n').forEach(line => {
      line = line.trim();
      if (line && !line.startsWith('#')) {
        const [key, ...valueParts] = line.split('=');
        const value = valueParts.join('=');
        if (key && value) {
          const cleanValue = value.replace(/^["']|["']$/g, '');
          process.env[key] = process.env[key] || cleanValue;
        }
      }
    });
    console.log('[SUCCESS] Environment variables loaded');
  } else {
    console.log('[WARNING] No .env file found');
  }
}

/**
 * Validate required environment variables for push operations
 */
function validateEnv() {
  const requiredVars = ['DOCKER_HUB_USERNAME', 'DOCKER_HUB_TOKEN'];
  const missingVars = requiredVars.filter(varName => !process.env[varName]);

  if (missingVars.length > 0) {
    console.log(`[ERROR] Missing required environment variables: ${missingVars.join(', ')}`);
    console.log();
    console.log('[INFO] Please add these to your .env file:');
    missingVars.forEach(varName => {
      console.log(`  ${varName}=your_value_here`);
    });
    console.log();
    console.log('[INFO] For Docker Hub token, create a Personal Access Token at:');
    console.log('  https://hub.docker.com/settings/security');
    process.exit(1);
  }

  console.log('[SUCCESS] All required environment variables found');
  credentials.username = process.env.DOCKER_HUB_USERNAME;
  credentials.token = process.env.DOCKER_HUB_TOKEN;
}

/**
 * Get version tag from git or use provided/default value
 * @param {string|undefined} providedTag
 */
function getVersionTag(providedTag) {
  if (providedTag) {
    console.log(`[INFO] Using provided version tag: ${providedTag}`);
    return providedTag;
  }

  // Try to get version from git
  try {
    execSync('git rev-parse --git-dir', { stdio: 'ignore' });

    const gitHash = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
    const gitBranch = execSync('git rev-parse --abbrev-ref HEAD', { encoding: 'utf8' }).trim();

    let tag;
    if (gitBranch === 'main' || gitBranch === 'master') {
      tag = 'latest';
    } else {
      tag = `${gitBranch}-${gitHash}`;
    }
    console.log(`[INFO] Auto-generated version tag: ${tag}`);
    return tag;
  } catch {
    console.log('[WARNING] Not in a git repository, using \'latest\' tag');
    return 'latest';
  }
}

/**
 * Execute command with live output
 * @param {string} command
 * @param {string[]} args
 * @param {{silent?: boolean}} options
 */
function executeCommand(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const childProcess = spawn(command, args, {
      stdio: options.silent ? 'ignore' : 'inherit',
      ...options
    });

    childProcess.on('close', (code) => {
      if (code === 0) {
        resolve(undefined);
      } else {
        reject(new Error(`Command failed with exit code ${code}`));
      }
    });

    childProcess.on('error', (err) => {
      reject(err);
    });
  });
}

/**
 * Prompt user for confirmation
 * @param {string} question
 */
function askForConfirmation(question) {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.toLowerCase().startsWith('y'));
    });
  });
}

// ============================================================================
// Build Command
// ============================================================================

/**
 * Dockerfile stage that `build`, `push` and `start` build: `production`, or the value of `PTE_BUILD_TARGET`
 * (`demo`: default accounts, demo data and all plugins)
 * @returns {string}
 */
function defaultBuildTarget() {
  return process.env.PTE_BUILD_TARGET || 'production';
}

/**
 * Dockerfile stage an image was built from, recognized by its entrypoint
 * @param {string} imageName - image reference, e.g. `pdf-tei-editor:latest`
 * @returns {'production' | 'demo' | 'ci' | 'unknown'}
 */
function getImageStage(imageName) {
  try {
    const entrypoint = execSync(`${containerCmd} image inspect ${imageName} --format "{{json .Config.Entrypoint}}"`, { encoding: 'utf8', stdio: 'pipe' });
    if (entrypoint.includes('/entrypoint-demo.sh')) return 'demo';
    if (entrypoint.includes('/entrypoint-ci.sh')) return 'ci';
    if (entrypoint.includes('/entrypoint.sh')) return 'production';
  } catch {
    // image missing or not inspectable
  }
  return 'unknown';
}

/**
 * Build container image locally
 * @param {string} tag
 * @param {boolean} noCache
 * @param {string} [target] - Dockerfile stage: `production` or `demo` (default: see defaultBuildTarget())
 */
async function buildImage(tag, noCache, target = defaultBuildTarget()) {
  const imageName = APP_NAME;
  const fullTag = `${imageName}:${tag}`;
  const latestTag = `${imageName}:latest`;

  console.log(`[INFO] Building container image: ${fullTag} (stage: ${target})`);

  try {
    const buildArgs = [
      'build',
      '--target', target
    ];

    if (noCache) {
      buildArgs.push('--no-cache');
    }

    // Plugins to install (optional dependency names, see PTE_PLUGIN_EXTRAS in the Dockerfile); the demo stage
    // always has all of them
    if (process.env.PTE_PLUGIN_EXTRAS !== undefined && target !== 'demo') {
      buildArgs.push('--build-arg', `PTE_PLUGIN_EXTRAS=${process.env.PTE_PLUGIN_EXTRAS}`);
    }

    buildArgs.push('-t', fullTag);

    // Only a production image becomes `latest`, as on Docker Hub
    if (tag !== 'latest' && target === 'production') {
      buildArgs.push('-t', latestTag);
    }

    buildArgs.push('.');

    await executeCommand(containerCmd, buildArgs);
    console.log('[SUCCESS] Container image built successfully');

    console.log('[INFO] Image details:');
    try {
      execSync(`${containerCmd} images "${imageName}" --format "table {{.Repository}}\\t{{.Tag}}\\t{{.Size}}\\t{{.CreatedSince}}"`, { stdio: 'inherit' });
    } catch (err) {
      console.log('[WARNING] Could not display image details');
    }

    return true;
  } catch (err) {
    console.log('[ERROR] Container image build failed');
    console.log('[ERROR]', err instanceof Error ? err.message : String(err));
    return false;
  }
}

/**
 * Handle build command
 * @param {{tag?: string, cache?: boolean, yes?: boolean}} options
 */
async function handleBuild(options) {
  console.log('PDF TEI Editor - Container Build');
  console.log('================================');
  console.log();
  const tag = getVersionTag(options.tag);

  console.log();
  console.log('[INFO] Configuration:');
  console.log(`[INFO]   Version Tag: ${tag}`);
  console.log(`[INFO]   Image Name: ${APP_NAME}:${tag}`);
  console.log(`[INFO]   Build Target: ${defaultBuildTarget()}`);

  if (options.cache === false) {
    console.log(`[INFO]   Cache: Disabled (--no-cache - will rebuild all layers)`);
  } else {
    console.log(`[INFO]   Cache: Enabled (use --no-cache to force rebuild)`);
  }
  console.log();

  if (!options.yes) {
    const confirmed = await askForConfirmation('Continue with build? (y/N): ');
    if (!confirmed) {
      console.log('[INFO] Build cancelled by user');
      process.exit(0);
    }
  }

  console.log();
  console.log('[INFO] Starting build process...');

  if (!(await buildImage(tag, options.cache === false))) {
    process.exit(1);
  }

  console.log();
  console.log('[SUCCESS] Build completed successfully!');
  console.log('[INFO] Image available locally for testing:');
  console.log(`[INFO]   ${containerCmd} run -p 127.0.0.1:8000:8000 ${APP_NAME}:${tag}`);
  console.log(`[INFO] To push to registry, use: node scripts/deploy/container.js push --tag ${tag}`);
}

// ============================================================================
// Push Command
// ============================================================================

/**
 * Login to Docker Hub
 */
async function registryLogin() {
  console.log(`[INFO] Logging in to Docker Hub as ${credentials.username}...`);

  try {
    const childProcess = spawn(containerCmd, ['login', '--username', credentials.username || '', '--password-stdin', 'docker.io'], {
      stdio: ['pipe', 'inherit', 'inherit']
    });

    if (childProcess.stdin) {
      childProcess.stdin.write(credentials.token || '');
      childProcess.stdin.end();
    }

    await new Promise((resolve, reject) => {
      childProcess.on('close', (/** @type {number|null} */ code) => {
        if (code === 0) {
          resolve(undefined);
        } else {
          reject(new Error('Login failed'));
        }
      });
    });

    console.log('[SUCCESS] Successfully logged in to Docker Hub');
    return true;
  } catch (err) {
    console.log('[ERROR] Docker Hub login failed');
    console.log('[ERROR]', err instanceof Error ? err.message : String(err));
    return false;
  }
}

/**
 * Push image to Docker Hub
 * @param {string} tag
 */
async function pushImage(tag) {
  const imageName = `${credentials.username}/${APP_NAME}`;
  const fullTag = `${imageName}:${tag}`;
  const latestTag = `${imageName}:latest`;

  console.log('[INFO] Pushing image to Docker Hub...');

  try {
    console.log(`[INFO] Pushing ${fullTag}...`);
    await executeCommand(containerCmd, ['push', fullTag]);
    console.log(`[SUCCESS] Successfully pushed ${fullTag}`);

    if (tag !== 'latest') {
      console.log(`[INFO] Pushing ${latestTag}...`);
      try {
        await executeCommand(containerCmd, ['push', latestTag]);
        console.log(`[SUCCESS] Successfully pushed ${latestTag}`);
      } catch (err) {
        console.log('[WARNING] Failed to push latest tag (version tag push succeeded)');
      }
    }

    console.log('[SUCCESS] All images pushed successfully!');

    console.log();
    console.log('[INFO] Your image is now available at:');
    console.log(`[INFO]   ${containerCmd} pull ${fullTag}`);
    if (tag !== 'latest') {
      console.log(`[INFO]   ${containerCmd} pull ${latestTag}`);
    }
    console.log(`[INFO]   https://hub.docker.com/r/${credentials.username}/${APP_NAME}`);

    return true;
  } catch (err) {
    console.log('[ERROR] Failed to push images');
    console.log('[ERROR]', err instanceof Error ? err.message : String(err));
    return false;
  }
}

/**
 * Tag local image for registry
 * @param {string} tag
 */
function tagImageForRegistry(tag) {
  const localImageName = `${APP_NAME}:${tag}`;
  const registryImageName = `${credentials.username}/${APP_NAME}:${tag}`;

  try {
    console.log(`[INFO] Tagging local image for registry...`);
    execSync(`${containerCmd} tag ${localImageName} ${registryImageName}`, { stdio: 'inherit' });

    if (tag !== 'latest') {
      const localLatest = `${APP_NAME}:latest`;
      const registryLatest = `${credentials.username}/${APP_NAME}:latest`;
      try {
        execSync(`${containerCmd} tag ${localLatest} ${registryLatest}`, { stdio: 'inherit' });
      } catch {
        console.log('[WARNING] Could not tag latest image');
      }
    }

    console.log('[SUCCESS] Images tagged for registry');
    return true;
  } catch (err) {
    console.log('[ERROR] Failed to tag images');
    console.log('[ERROR]', err instanceof Error ? err.message : String(err));
    return false;
  }
}

/**
 * Cleanup function
 */
function cleanup() {
  console.log('[INFO] Logging out of Docker Hub...');
  try {
    if (containerCmd) {
      execSync(`${containerCmd} logout docker.io`, { stdio: 'ignore' });
    }
  } catch {
    // Ignore cleanup errors
  }
}

/**
 * Handle push command
 * @param {{tag?: string, build?: boolean, cache?: boolean, yes?: boolean}} options
 */
async function handlePush(options) {
  console.log('PDF TEI Editor - Container Push');
  console.log('================================');
  console.log();

  loadEnv();
  validateEnv();
  const tag = getVersionTag(options.tag);

  process.on('exit', cleanup);
  process.on('SIGINT', () => {
    cleanup();
    process.exit(0);
  });

  console.log();
  console.log('[INFO] Configuration:');
  console.log(`[INFO]   Docker Hub User: ${credentials.username}`);
  console.log(`[INFO]   Version Tag: ${tag}`);
  console.log(`[INFO]   Image Name: ${credentials.username}/${APP_NAME}:${tag}`);

  if (options.build !== false) {
    console.log(`[INFO]   Build Target: ${defaultBuildTarget()}`);
    if (options.cache === false) {
      console.log(`[INFO]   Cache: Disabled (--no-cache - will rebuild all layers)`);
    } else {
      console.log(`[INFO]   Cache: Enabled (use --no-cache to force rebuild)`);
    }
  } else {
    console.log(`[INFO]   Mode: Push only (--no-build)`);
  }
  console.log();

  const action = options.build === false ? 'push' : 'build and push';

  if (!options.yes) {
    const confirmed = await askForConfirmation(`Continue with ${action}? (y/N): `);
    if (!confirmed) {
      console.log(`[INFO] ${action.charAt(0).toUpperCase() + action.slice(1)} cancelled by user`);
      process.exit(0);
    }
  }

  console.log();
  console.log(`[INFO] Starting ${action} process...`);

  if (options.build !== false) {
    if (!(await buildImage(tag, options.cache === false))) {
      process.exit(1);
    }
    console.log();
    if (!tagImageForRegistry(tag)) {
      process.exit(1);
    }
  } else {
    console.log('[INFO] Skipping build step (--no-build option)');

    const imageName = `${credentials.username}/${APP_NAME}:${tag}`;
    try {
      execSync(`${containerCmd} image inspect ${imageName}`, { stdio: 'ignore' });
      console.log(`[INFO] Image ${imageName} found locally`);
    } catch {
      console.log(`[ERROR] Image ${imageName} not found locally. Please build it first or remove --no-build option.`);
      process.exit(1);
    }
  }

  console.log();
  if (!(await registryLogin())) {
    process.exit(1);
  }

  console.log();
  if (!(await pushImage(tag))) {
    process.exit(1);
  }

  console.log();
  console.log('[SUCCESS] Push completed successfully!');
}

// ============================================================================
// Environment Variable Processing
// ============================================================================

/**
 * Process --env parameters and add them to container run arguments
 * @param {string[]} runArgs - Container run arguments array
 * @param {string[] | undefined} envSpecs - Environment variable specifications
 */
function processEnvParameters(runArgs, envSpecs) {
  if (!envSpecs || !Array.isArray(envSpecs)) {
    return;
  }

  for (const envSpec of envSpecs) {
    if (envSpec.includes('=')) {
      // --env FOO=BAR format - use the specified value
      runArgs.push('-e', envSpec);
      const [key] = envSpec.split('=');
      console.log(`[INFO] Added environment variable: ${key}=<specified value>`);
    } else {
      // --env FOO format - transfer from host environment
      const value = process.env[envSpec];
      if (value !== undefined) {
        runArgs.push('-e', `${envSpec}=${value}`);
        console.log(`[INFO] Added environment variable from host: ${envSpec}`);
      } else {
        console.log(`[WARNING] Environment variable ${envSpec} not found in host environment, skipping`);
      }
    }
  }
}

// ============================================================================
// Start Command
// ============================================================================

/**
 * Start a container with specified configuration
 * @param {{
 *   name: string,
 *   imageName: string,
 *   port: number,
 *   bindAddress?: string,
 *   detach?: boolean,
 *   restart?: string,
 *   env?: string[],
 *   volumes?: Array<{host: string, container: string}>,
 *   additionalEnvVars?: Array<{key: string, value: string}>,
 *   health?: {cmd: string, interval?: string, timeout?: string, retries?: number, startPeriod?: string, onFailure?: string}
 * }} config
 * @returns {Promise<string|undefined>} Container ID if detached, undefined otherwise
 */
async function startContainer(config) {
  const {
    name,
    imageName,
    port,
    bindAddress = DEFAULT_BIND_ADDRESS,
    detach = true,
    restart,
    env = [],
    volumes = [],
    additionalEnvVars = [],
    health
  } = config;

  // Build run command
  const runArgs = [
    'run',
    detach ? '-d' : '',
    '--name', name,
    '-p', buildPortMapping(port, bindAddress),
    '-e', 'PORT=8000'
  ].filter(Boolean);

  // Add restart policy if specified
  if (restart) {
    runArgs.push('--restart', restart);
  }

  // Add healthcheck if specified - lets the container engine detect a hung
  // process (port refusing connections) even when it never exits, which a
  // bare --restart policy cannot catch since it only fires on process exit
  if (health && health.cmd) {
    runArgs.push('--health-cmd', health.cmd);
    runArgs.push('--health-interval', health.interval || '30s');
    runArgs.push('--health-timeout', health.timeout || '5s');
    runArgs.push('--health-retries', String(health.retries || 3));
    runArgs.push('--health-start-period', health.startPeriod || '30s');

    if (health.onFailure) {
      if (supportsHealthOnFailure()) {
        runArgs.push('--health-on-failure', health.onFailure);
      } else {
        console.log(`[WARNING] ${containerCmd} does not support --health-on-failure (requires podman >= 4.3)`);
        console.log('[WARNING] Container will be marked unhealthy but not automatically recovered');
      }
    }
  }

  // Add additional environment variables (e.g., DATA_ROOT)
  for (const envVar of additionalEnvVars) {
    runArgs.push('-e', `${envVar.key}=${envVar.value}`);
  }

  // Process environment variables from --env parameters
  processEnvParameters(runArgs, env);

  // Add volume mounts
  for (const volume of volumes) {
    if (!fs.existsSync(volume.host)) {
      fs.mkdirSync(volume.host, { recursive: true });
      console.log(`[INFO] Created directory: ${volume.host}`);
    }
    runArgs.push('-v', `${volume.host}:${volume.container}`);
    console.log(`[INFO] Mounted volume: ${volume.host} -> ${volume.container}`);
  }

  runArgs.push(imageName);

  console.log(`\n   Starting container...`);
  console.log(`   Command: ${containerCmd} ${runArgs.join(' ')}`);

  try {
    // Use spawn instead of execSync to avoid shell interpretation issues
    const childProcess = spawn(containerCmd, runArgs, {
      stdio: detach ? 'pipe' : 'inherit'
    });

    return new Promise((resolve, reject) => {
      let output = '';

      if (detach && childProcess.stdout) {
        childProcess.stdout.on('data', (data) => {
          output += data.toString();
        });
      }

      childProcess.on('close', (code) => {
        if (code === 0) {
          if (detach) {
            const containerId = output.trim();
            console.log(`\n   Container started successfully!`);
            console.log(`   Container ID: ${containerId.substring(0, 12)}`);
            console.log(`   Name: ${name}`);
            console.log(`   URL: ${localUrl(port, bindAddress)}`);
            resolve(containerId);
          } else {
            resolve(undefined);
          }
        } else {
          reject(new Error(`Container start failed with exit code ${code}`));
        }
      });

      childProcess.on('error', (err) => {
        console.error(`\n   Failed to start container: ${String(err)}`);
        reject(err);
      });
    });
  } catch (error) {
    console.error(`\n   Failed to start container: ${String(error)}`);
    throw error;
  }
}

/**
 * Handle start command
 * @param {{tag?: string, name?: string, port?: number, bindAddress?: string, detach?: boolean, rebuild?: boolean, cache?: boolean, env?: string[], volume?: string[], restart?: string, dataDir?: string, sharedDir?: string}} options
 */
async function handleStart(options) {
  console.log('PDF TEI Editor - Container Start');
  console.log('=================================');
  console.log();

  const tag = options.tag || 'latest';
  const name = options.name || `${APP_NAME}-${tag}`;
  const port = options.port || 8000;

  // Rebuild image if requested
  if (options.rebuild) {
    console.log('[INFO] Rebuilding image before starting container...');
    console.log();
    if (!(await buildImage(tag, options.cache === false))) {
      process.exit(1);
    }
    console.log();
  }
  const detach = options.detach !== false;

  console.log(`   Tag: ${tag}`);
  console.log(`   Name: ${name}`);
  console.log(`   Port: ${buildPortMapping(port, options.bindAddress)}`);
  console.log(`   Mode: ${detach ? 'detached' : 'foreground'}`);
  if (options.restart) {
    console.log(`   Restart policy: ${options.restart}`);
  }
  console.log(`   Engine: ${containerCmd}`);

  // Check if container with this name already exists
  try {
    const existingContainer = execSync(
      `${containerCmd} ps -a --filter "name=^${name}$" --format "{{.ID}}"`,
      { encoding: 'utf8', stdio: 'pipe' }
    ).trim();

    if (existingContainer) {
      console.log(`\n   Container '${name}' already exists (ID: ${existingContainer})`);
      console.log('   Stopping and removing...');
      execSync(`${containerCmd} stop ${name}`, { stdio: 'inherit' });
      execSync(`${containerCmd} rm ${name}`, { stdio: 'inherit' });
    }
  } catch (error) {
    // No existing container, continue
  }

  // Check for local image first, then registry image
  console.log(`\n   Checking for image...`);

  let imageName = null;
  const localImageName = `${APP_NAME}:${tag}`;
  // Use fully qualified registry name for podman compatibility
  const registryImageName = `docker.io/cboulanger/${APP_NAME}:${tag}`;

  // Try local image first
  try {
    execSync(`${containerCmd} image inspect ${localImageName}`, { stdio: 'pipe' });
    imageName = localImageName;
    console.log(`   Found local image: ${localImageName}`);
  } catch {
    // Try registry image
    try {
      execSync(`${containerCmd} image inspect ${registryImageName}`, { stdio: 'pipe' });
      imageName = registryImageName;
      console.log(`   Found registry image: ${registryImageName}`);
    } catch {
      // Neither exists, try to pull from registry
      console.log(`   No local image found, pulling from registry...`);
      try {
        execSync(`${containerCmd} pull ${registryImageName}`, { stdio: 'inherit' });
        imageName = registryImageName;
      } catch (error) {
        console.error(`\n   Failed to pull image`);
        console.error(`\nTried:`);
        console.error(`   1. Local image: ${localImageName}`);
        console.error(`   2. Registry image: ${registryImageName}`);
        console.error(`\nBuild locally with: node scripts/deploy/container.js build --tag ${tag}`);
        process.exit(1);
      }
    }
  }

  // Parse volume mappings
  const volumes = [];
  const additionalEnvVars = [];

  // Add data-dir as shorthand for /app/data mount
  if (options.dataDir) {
    volumes.push({ host: options.dataDir, container: '/app/data' });
    // Add DATA_ROOT env var when mounting data directory
    additionalEnvVars.push({ key: 'DATA_ROOT', value: '/app/data' });
  }

  // Add shared-dir as shorthand for the host-wide shared data directory (downloaded models etc.)
  if (options.sharedDir) {
    volumes.push({ host: options.sharedDir, container: SHARED_DIR_MOUNT });
    additionalEnvVars.push({ key: 'SHARED_DATA_DIR', value: SHARED_DIR_MOUNT });
  }

  // Add explicit volume mappings
  if (options.volume) {
    for (const volumeSpec of options.volume) {
      const [host, container] = volumeSpec.split(':');
      if (!host || !container) {
        console.error(`\n   Invalid volume mapping: ${volumeSpec}`);
        console.error('   Expected format: host_path:container_path');
        process.exit(1);
      }
      volumes.push({ host, container });
    }
  }

  try {
    await startContainer({
      name,
      imageName,
      port,
      bindAddress: options.bindAddress,
      detach,
      restart: options.restart,
      env: options.env,
      volumes,
      additionalEnvVars
    });

    if (detach) {
      console.log(`\nTo view logs:`);
      console.log(`   ${containerCmd} logs -f ${name}`);
      console.log(`\nTo stop:`);
      console.log(`   node scripts/deploy/container.js stop --name ${name}`);
    }
  } catch (error) {
    process.exit(1);
  }
}

// ============================================================================
// Stop Command
// ============================================================================

/**
 * Handle stop command
 * @param {{name?: string, all?: boolean, remove?: boolean}} options
 */
async function handleStop(options) {
  console.log('PDF TEI Editor - Container Stop');
  console.log('================================');
  console.log();

  if (options.all) {
    console.log(`   Stopping all ${APP_NAME} containers...`);

    try {
      const containers = execSync(
        `${containerCmd} ps -a --filter "name=${APP_NAME}" --format "{{.ID}} {{.Names}}"`,
        { encoding: 'utf8', stdio: 'pipe' }
      ).trim();

      if (!containers) {
        console.log(`   No ${APP_NAME} containers found`);
        return;
      }

      const containerLines = containers.split('\n');
      console.log(`   Found ${containerLines.length} container(s)`);

      for (const line of containerLines) {
        const [id, name] = line.split(' ');
        console.log(`\n   Stopping ${name}...`);
        try {
          execSync(`${containerCmd} stop ${id}`, { stdio: 'inherit' });
          if (options.remove) {
            console.log(`   Removing ${name}...`);
            execSync(`${containerCmd} rm ${id}`, { stdio: 'inherit' });
          }
        } catch (error) {
          console.error(`   Failed to stop ${name}: ${String(error)}`);
        }
      }

      console.log('\n   Done');
    } catch (error) {
      console.error(`\n   Failed to list containers: ${String(error)}`);
      process.exit(1);
    }
  } else {
    const name = options.name || `${APP_NAME}-latest`;
    console.log(`   Stopping container: ${name}`);

    try {
      const containerId = execSync(
        `${containerCmd} ps -a --filter "name=^${name}$" --format "{{.ID}}"`,
        { encoding: 'utf8', stdio: 'pipe' }
      ).trim();

      if (!containerId) {
        console.error(`\n   Container '${name}' not found`);
        console.log('\nRunning containers:');
        try {
          execSync(`${containerCmd} ps --filter "name=${APP_NAME}" --format "table {{.Names}}\\t{{.Status}}\\t{{.Ports}}"`, {
            stdio: 'inherit'
          });
        } catch {
          console.log(`   No ${APP_NAME} containers running`);
        }
        process.exit(1);
      }

      console.log(`   Container ID: ${containerId.substring(0, 12)}`);
      try {
        execSync(`${containerCmd} stop ${name}`, { stdio: 'inherit' });
        console.log('   Stopped successfully');

        if (options.remove) {
          console.log(`   Removing container...`);
          execSync(`${containerCmd} rm ${name}`, { stdio: 'inherit' });
          console.log('   Removed successfully');
        }

        console.log('\n   Done');
      } catch (error) {
        console.error(`\n   Failed to stop container: ${String(error)}`);
        process.exit(1);
      }
    } catch (error) {
      console.error(`\n   Error: ${String(error)}`);
      process.exit(1);
    }
  }
}

// ============================================================================
// Restart Command
// ============================================================================

/**
 * Handle restart command
 * @param {{name?: string, tag?: string, port?: number, bindAddress?: string, rebuild?: boolean, cache?: boolean, env?: string[], volume?: string[], restart?: string, dataDir?: string, sharedDir?: string}} options
 */
async function handleRestart(options) {
  console.log('PDF TEI Editor - Container Restart');
  console.log('===================================');
  console.log();

  const name = options.name || `${APP_NAME}-latest`;

  // Rebuild image if requested
  if (options.rebuild) {
    const tag = options.tag || 'latest';
    console.log('[INFO] Rebuilding image before restarting container...');
    console.log();
    if (!(await buildImage(tag, options.cache === false))) {
      process.exit(1);
    }
    console.log();
  }

  console.log(`   Restarting container: ${name}`);

  // Check if container exists
  try {
    const containerId = execSync(
      `${containerCmd} ps -a --filter "name=^${name}$" --format "{{.ID}}"`,
      { encoding: 'utf8', stdio: 'pipe' }
    ).trim();

    if (containerId) {
      // If rebuild was requested, remove the container to use the new image
      if (options.rebuild) {
        console.log(`   Container ID: ${containerId.substring(0, 12)}`);
        console.log('   Removing container to use rebuilt image...');
        try {
          execSync(`${containerCmd} stop ${name}`, { stdio: 'inherit' });
          execSync(`${containerCmd} rm ${name}`, { stdio: 'inherit' });
          console.log('   Removed successfully');
        } catch (error) {
          console.error(`   Failed to remove: ${String(error)}`);
          process.exit(1);
        }

        // Create and start new container with the rebuilt image
        console.log('   Creating new container with rebuilt image...');
        console.log();
        // Don't rebuild again - we already did it above
        const startOptions = { ...options, rebuild: false };
        await handleStart(startOptions);
      } else {
        // Container exists, stop and start it
        console.log(`   Container ID: ${containerId.substring(0, 12)}`);
        console.log('   The existing port mapping is kept; recreate the container (--rebuild, or deploy) to change it');
        console.log('   Stopping...');
        try {
          execSync(`${containerCmd} stop ${name}`, { stdio: 'inherit' });
          console.log('   Stopped successfully');
        } catch (error) {
          console.error(`   Failed to stop: ${String(error)}`);
          process.exit(1);
        }

        // Start the existing container
        console.log('   Starting...');
        try {
          execSync(`${containerCmd} start ${name}`, { stdio: 'inherit' });
          console.log('   Started successfully');
          console.log(`\n   Container '${name}' restarted`);
          console.log(`\nTo view logs:`);
          console.log(`   ${containerCmd} logs -f ${name}`);
        } catch (error) {
          console.error(`   Failed to start: ${String(error)}`);
          process.exit(1);
        }
      }
    } else {
      // Container doesn't exist, create and start it
      console.log(`   Container '${name}' not found, creating new container...`);
      console.log();
      await handleStart(options);
    }
  } catch (error) {
    console.error(`\n   Error: ${String(error)}`);
    process.exit(1);
  }
}

// ============================================================================
// Logs Command
// ============================================================================

/**
 * Handle logs command
 * @param {{name?: string, follow?: boolean, tail?: number}} options
 */
async function handleLogs(options) {
  console.log('PDF TEI Editor - Container Logs');
  console.log('================================');
  console.log();

  const name = options.name || `${APP_NAME}-latest`;

  // Check if container exists
  try {
    const containerId = execSync(
      `${containerCmd} ps -a --filter "name=^${name}$" --format "{{.ID}}"`,
      { encoding: 'utf8', stdio: 'pipe' }
    ).trim();

    if (!containerId) {
      console.error(`\n   Container '${name}' not found`);
      console.log('\nRunning containers:');
      try {
        execSync(`${containerCmd} ps --filter "name=${APP_NAME}" --format "table {{.Names}}\\t{{.Status}}\\t{{.Ports}}"`, {
          stdio: 'inherit'
        });
      } catch {
        console.log(`   No ${APP_NAME} containers running`);
      }
      process.exit(1);
    }

    console.log(`   Container: ${name}`);
    console.log(`   Container ID: ${containerId.substring(0, 12)}`);
    console.log();

    // Build logs command
    const logsArgs = ['logs'];

    if (options.follow) {
      logsArgs.push('-f');
    }

    if (options.tail !== undefined) {
      logsArgs.push('--tail', String(options.tail));
    }

    logsArgs.push(name);

    // Execute logs command
    execSync(`${containerCmd} ${logsArgs.join(' ')}`, { stdio: 'inherit' });

  } catch (error) {
    console.error(`\n   Error: ${String(error)}`);
    process.exit(1);
  }
}

// ============================================================================
// Deploy Command
// ============================================================================

/**
 * Check if a command is available
 * @param {string} command
 */
function isCommandAvailable(command) {
  try {
    // nginx uses -v instead of --version
    const versionFlag = command === 'nginx' ? '-v' : '--version';
    execSync(`${command} ${versionFlag}`, { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/**
 * Check required dependencies for deployment features
 * @param {{nginx: boolean, ssl: boolean}} features
 */
function checkDeployDependencies(features) {
  const missing = [];

  if (features.nginx && !isCommandAvailable('nginx')) {
    missing.push('nginx (required for reverse proxy setup)');
  }

  if (features.ssl && !isCommandAvailable('certbot')) {
    missing.push('certbot (required for SSL certificate setup)');
  }

  if (missing.length > 0) {
    console.log('[ERROR] Missing required dependencies:');
    missing.forEach(dep => console.log(`  - ${dep}`));
    console.log();
    return false;
  }

  return true;
}

/**
 * Setup nginx configuration for the deployment
 * @param {string} fqdn
 * @param {number} port
 * @param {boolean} ssl - Whether certbot adds HTTPS afterwards (enables HSTS)
 */
async function setupNginx(fqdn, port, ssl) {
  console.log('[INFO] Setting up nginx configuration...');

  const configFile = `/etc/nginx/sites-available/${APP_NAME}-${fqdn}`;
  const nginxConfig = buildNginxConfig({ fqdn, port, ssl });

  try {
    fs.writeFileSync(configFile, nginxConfig);
    console.log(`[INFO] Created nginx config: ${configFile}`);

    // Enable the site
    const enabledLink = `/etc/nginx/sites-enabled/${APP_NAME}-${fqdn}`;
    if (fs.existsSync(enabledLink)) {
      fs.unlinkSync(enabledLink);
    }
    fs.symlinkSync(configFile, enabledLink);
    console.log('[INFO] Enabled site');

    // Test and reload nginx
    console.log('[INFO] Testing nginx configuration...');
    execSync('nginx -t', { stdio: 'inherit' });

    console.log('[INFO] Reloading nginx...');
    try {
      execSync('systemctl reload nginx', { stdio: 'inherit' });
    } catch {
      execSync('systemctl restart nginx', { stdio: 'inherit' });
    }

    console.log('[SUCCESS] Nginx configured successfully');
    return true;
  } catch (err) {
    console.log('[ERROR] Failed to setup nginx');
    console.log('[ERROR]', err instanceof Error ? err.message : String(err));
    return false;
  }
}

/**
 * Check if domain resolves via DNS
 * @param {string} fqdn
 */
async function checkDNSResolution(fqdn) {
  console.log(`[INFO] Checking DNS resolution for ${fqdn}...`);

  try {
    // Try to resolve the domain using nslookup or dig
    let output;
    try {
      output = execSync(`nslookup ${fqdn}`, { encoding: 'utf8', stdio: 'pipe' });
    } catch {
      // Try dig if nslookup fails
      try {
        output = execSync(`dig +short ${fqdn}`, { encoding: 'utf8', stdio: 'pipe' });
      } catch {
        console.log('[ERROR] Neither nslookup nor dig command found');
        console.log('[WARNING] Cannot verify DNS resolution - proceeding anyway');
        return true;
      }
    }

    // Check if we got any IP address in the output
    const hasIP = /\d+\.\d+\.\d+\.\d+/.test(output);

    if (hasIP) {
      console.log(`[SUCCESS] Domain ${fqdn} resolves successfully`);
      return true;
    } else {
      console.log('[ERROR] Domain does not resolve to any IP address');
      console.log('[ERROR] DNS lookup output:');
      console.log(output);
      console.log();
      console.log('[ERROR] Please configure your DNS settings first:');
      console.log(`[ERROR]   1. Add an A record for ${fqdn} pointing to this server's IP address`);
      console.log('[ERROR]   2. Wait for DNS propagation (can take up to 48 hours)');
      console.log('[ERROR]   3. Verify with: nslookup ' + fqdn);
      console.log();
      console.log('[ERROR] Let\'s Encrypt requires the domain to be publicly resolvable');
      return false;
    }
  } catch (err) {
    console.log('[ERROR] Failed to check DNS resolution');
    console.log('[ERROR]', err instanceof Error ? err.message : String(err));
    return false;
  }
}

/**
 * Setup SSL certificate with certbot
 * @param {string} fqdn
 * @param {string} email
 */
async function setupSSL(fqdn, email) {
  console.log('[INFO] Setting up SSL certificate with Let\'s Encrypt...');

  // Check if domain resolves before attempting SSL
  if (!(await checkDNSResolution(fqdn))) {
    console.log('[ERROR] SSL setup aborted due to DNS resolution failure');
    return false;
  }

  try {
    await executeCommand('certbot', [
      '--nginx',
      '-d', fqdn,
      '--non-interactive',
      '--agree-tos',
      '--redirect',
      '--email', email
    ]);

    console.log('[SUCCESS] SSL certificate configured successfully');
    return true;
  } catch (err) {
    console.log('[ERROR] Failed to setup SSL certificate');
    console.log('[ERROR]', err instanceof Error ? err.message : String(err));
    return false;
  }
}

/**
 * Handle deploy command
 * @param {{
 *   fqdn: string,
 *   name?: string,
 *   tag?: string,
 *   port?: number,
 *   bindAddress?: string,
 *   type?: string,
 *   dataDir?: string,
 *   sharedDir?: string,
 *   nginx?: boolean,
 *   ssl?: boolean,
 *   email?: string,
 *   rebuild?: boolean,
 *   cache?: boolean,
 *   pull?: boolean,
 *   env?: string[],
 *   yes?: boolean
 * }} options
 */
async function handleDeploy(options) {
  console.log('PDF TEI Editor - Container Deploy');
  console.log('==================================');
  console.log();

  // Check platform - deploy only works on Linux
  if (process.platform === 'win32') {
    console.log('[ERROR] The deploy command is not supported on Windows');
    console.log('[ERROR] Deploy requires Linux-specific tools: nginx, certbot, systemctl');
    console.log();
    console.log('[INFO] For Windows deployment, use the basic start command:');
    console.log('[INFO]   node scripts/deploy/container.js start --tag <tag> --port <port>');
    console.log();
    console.log('[INFO] Or deploy on a Linux server using this command');
    process.exit(1);
  }

  // Validate FQDN
  if (!options.fqdn) {
    console.log('[ERROR] FQDN is required for deployment');
    console.log('[INFO] Usage: node scripts/deploy/container.js deploy --fqdn <FQDN>');
    process.exit(1);
  }

  // Note: --no-nginx creates options.nginx = false, --no-ssl creates options.ssl = false
  const useNginx = options.nginx !== false;
  const useSSL = options.ssl !== false;

  // Check for root access FIRST if nginx/ssl needed
  if ((useNginx || useSSL) && process.getuid && process.getuid() !== 0) {
    console.log('[ERROR] This command needs to be run with sudo for nginx/SSL configuration');
    console.log('[INFO] Usage: sudo env "PATH=$PATH" node scripts/deploy/container.js deploy --fqdn <FQDN>');
    console.log('[INFO] Or configure sudoers to preserve PATH: Defaults env_keep += "PATH"');
    console.log('[INFO] To skip nginx/SSL, use: node scripts/deploy/container.js deploy --fqdn <FQDN> --no-nginx --no-ssl');
    process.exit(1);
  }

  // Check dependencies
  if (!checkDeployDependencies({ nginx: useNginx, ssl: useSSL })) {
    process.exit(1);
  }

  const tag = options.tag || 'latest';
  const port = options.port || 8001;
  const bindAddress = options.bindAddress || DEFAULT_BIND_ADDRESS;
  const deploymentType = options.type || 'production';
  const email = options.email || `admin@${options.fqdn}`;
  const containerName = `${APP_NAME}-${options.fqdn.replace(/\./g, '-')}`;

  // Validate deployment type
  if (deploymentType !== 'production' && deploymentType !== 'demo') {
    console.log('[ERROR] Invalid deployment type. Must be "production" or "demo"');
    process.exit(1);
  }

  // Warn about demo deployment with external directories
  let dataDir = options.dataDir;

  if (dataDir) {
    if (deploymentType === 'demo') {
      console.log('[WARNING] Demo deployment: ignoring external data directory (data will not persist)');
      dataDir = undefined;
    }
  } else {
    if (deploymentType === 'production') {
      throw new Error("A production deployment requires --data-dir")
    }
  }

  console.log('[INFO] Configuration:');
  console.log(`[INFO]   FQDN: ${options.fqdn}`);
  console.log(`[INFO]   Container: ${containerName}`);
  console.log(`[INFO]   Image Tag: ${tag}`);
  console.log(`[INFO]   Port: ${buildPortMapping(port, bindAddress)}`);
  console.log(`[INFO]   Type: ${deploymentType}`);
  console.log(`[INFO]   Nginx: ${useNginx}`);
  console.log(`[INFO]   SSL: ${useSSL}`);

  // Show image source
  if (options.pull && options.rebuild) {
    console.log(`[INFO]   Image Source: Pull from registry (--rebuild ignored)`);
  } else if (options.pull) {
    console.log(`[INFO]   Image Source: Pull from registry`);
  } else if (options.rebuild) {
    console.log(`[INFO]   Image Source: Rebuild locally`);
  } else {
    console.log(`[INFO]   Image Source: Use existing local image`);
  }

  if (deploymentType === 'production') {
    console.log(`[INFO]   Data root: ${dataDir || '(container internal)'}`);
  }
  console.log(`[INFO]   Shared data: ${options.sharedDir || '(in the data root)'}`);

  console.log();
  console.log('[INFO] See env-templates/production.env for available environment variables');
  console.log('[INFO] Key variables: LOG_LEVEL; plugins document their own variables in their READMEs');
  console.log();

  if (!options.yes) {
    const confirmed = await askForConfirmation('Continue with deployment? (y/N): ');
    if (!confirmed) {
      console.log('[INFO] Deployment cancelled by user');
      process.exit(0);
    }
  }

  console.log();
  console.log('[INFO] Starting deployment process...');
  console.log();

  // Validate mutually exclusive options
  if (options.rebuild && options.pull) {
    console.log('[WARNING] Both --rebuild and --pull specified');
    console.log('[WARNING] --rebuild will be ignored, using --pull instead');
    console.log('[INFO] Use --rebuild for local development, --pull for production');
    console.log();
  }

  // Rebuild if requested (unless pull is also requested)
  if (options.rebuild && !options.pull) {
    console.log('[INFO] Rebuilding image...');
    // The deployment type names the Dockerfile stage
    if (!(await buildImage(tag, options.cache === false, deploymentType))) {
      process.exit(1);
    }
    console.log();
  }

  // Pull from registry if requested
  if (options.pull) {
    console.log('[INFO] Pulling latest image from registry...');
    // Use fully qualified registry name for podman compatibility
    const registryImageName = `docker.io/cboulanger/${APP_NAME}:${tag}`;
    const localImageName = `${APP_NAME}:${tag}`;

    try {
      // Remove existing local image if it exists
      try {
        execSync(`${containerCmd} rmi -f ${localImageName}`, { stdio: 'ignore' });
        console.log(`[INFO] Removed local image: ${localImageName}`);
      } catch {
        // Image doesn't exist locally, that's fine
      }

      // Pull from registry
      execSync(`${containerCmd} pull ${registryImageName}`, { stdio: 'inherit' });

      // Tag as local image
      execSync(`${containerCmd} tag ${registryImageName} ${localImageName}`, { stdio: 'inherit' });
      console.log(`[SUCCESS] Pulled and tagged: ${localImageName}`);
    } catch (err) {
      console.log('[ERROR] Failed to pull image from registry');
      console.log('[ERROR]', err instanceof Error ? err.message : String(err));
      process.exit(1);
    }
    console.log();
  }

  // Check for image
  const imageName = `${APP_NAME}:${tag}`;
  try {
    execSync(`${containerCmd} image inspect ${imageName}`, { stdio: 'ignore' });
    console.log(`[INFO] Using image: ${imageName}`);
  } catch {
    console.log(`[ERROR] Image ${imageName} not found. Build it first or use --rebuild or --pull`);
    process.exit(1);
  }

  // A demo deployment needs the demo image (accounts, demo data, all plugins); a production deployment must not
  // get its default passwords
  const imageStage = getImageStage(imageName);
  if (imageStage !== 'unknown' && imageStage !== deploymentType) {
    console.log(`[ERROR] Image ${imageName} was built from the "${imageStage}" stage, but the deployment type is "${deploymentType}"`);
    if (deploymentType === 'demo') {
      console.log('[ERROR] Use the demo image: --tag demo (DEPLOY_TAG=demo) with --pull, or --rebuild, which builds the demo stage');
    } else {
      console.log('[ERROR] Use a production image, e.g. --tag latest, or --rebuild');
    }
    process.exit(1);
  }

  // Stop existing container
  try {
    const existingContainer = execSync(
      `${containerCmd} ps -a --filter "name=^${containerName}$" --format "{{.ID}}"`,
      { encoding: 'utf8', stdio: 'pipe' }
    ).trim();

    if (existingContainer) {
      console.log(`[INFO] Stopping existing container: ${containerName}`);
      execSync(`${containerCmd} stop ${containerName}`, { stdio: 'inherit' });
      execSync(`${containerCmd} rm -f ${containerName}`, { stdio: 'inherit' });
    }
  } catch {
    // No existing container
  }

  // Prepare volumes and environment variables
  const volumes = [];
  const additionalEnvVars = [];

  if (deploymentType === 'production' && dataDir) {
    volumes.push({ host: dataDir, container: '/app/data' });
    additionalEnvVars.push({ key: 'DATA_ROOT', value: '/app/data' });
    console.log(`[INFO] Data root: ${dataDir} -> /app/data (contains files/ and db/ subdirectories)`);
  } else {
    console.log('[INFO] Demo deployment: using container-internal storage (non-persistent)');
  }

  if (options.sharedDir) {
    volumes.push({ host: options.sharedDir, container: SHARED_DIR_MOUNT });
    additionalEnvVars.push({ key: 'SHARED_DATA_DIR', value: SHARED_DIR_MOUNT });
    console.log(`[INFO] Shared data: ${options.sharedDir} -> ${SHARED_DIR_MOUNT} (downloaded models, shared by all instances on this host)`);
  }

  // Start container
  console.log();
  try {
    await startContainer({
      name: containerName,
      imageName,
      port,
      bindAddress,
      detach: true,
      restart: 'unless-stopped',
      env: options.env,
      volumes,
      additionalEnvVars,
      health: {
        cmd: 'curl -fsS http://localhost:8000/health || exit 1',
        interval: '30s',
        timeout: '5s',
        retries: 3,
        startPeriod: '30s',
        onFailure: 'restart'
      }
    });
  } catch (err) {
    console.log('[ERROR] Failed to start container');
    console.log('[ERROR]', err instanceof Error ? err.message : String(err));
    console.log();
    console.log(`[INFO] You can retry with:`);
    console.log(`   node scripts/deploy/container.js start \\`);
    console.log(`     --name ${containerName} \\`);
    console.log(`     --port ${port} \\`);
    console.log(`     --bind-address ${bindAddress} \\`);
    console.log(`     --restart unless-stopped`);
    if (volumes.length > 0) {
      volumes.forEach(v => {
        console.log(`     --volume ${v.host}:${v.container} \\`);
      });
    }
    if (options.env && options.env.length > 0) {
      options.env.forEach(e => {
        console.log(`     --env ${e} \\`);
      });
    }
    process.exit(1);
  }

  // Wait for container to be ready
  console.log();
  console.log('[INFO] Waiting for container to be ready...');
  let ready = false;
  for (let attempt = 1; attempt <= 30; attempt++) {
    try {
      execSync(`curl -s ${localUrl(port, bindAddress)}`, { stdio: 'ignore' });
      console.log('[SUCCESS] Container is ready');
      ready = true;
      break;
    } catch {
      if (attempt % 5 === 0) {
        console.log(`[INFO] Attempt ${attempt}/30 - waiting for container...`);
      }
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
  }

  if (!ready) {
    console.log('[WARNING] Container may not be fully ready yet, but continuing...');
  }

  // Setup nginx
  if (useNginx) {
    console.log();
    if (!(await setupNginx(options.fqdn, port, useSSL))) {
      console.log('[WARNING] Nginx setup failed, but container is running');
    }
  }

  // Setup SSL
  if (useSSL) {
    console.log();
    if (!(await setupSSL(options.fqdn, email))) {
      console.log('[WARNING] SSL setup failed, but container is running');
    }
  }

  // Final status
  console.log();
  console.log('[SUCCESS] Deployment completed successfully!');
  console.log();

  const urlScheme = useSSL ? 'https' : 'http';
  console.log(`[INFO] 📍 Application URL: ${urlScheme}://${options.fqdn}`);
  console.log(`[INFO] 🐳 Container: ${containerName}`);
  console.log(`[INFO] 📊 Monitor logs: ${containerCmd} logs -f ${containerName}`);
  console.log(`[INFO] 🛑 Stop container: ${containerCmd} stop ${containerName}`);

  if (deploymentType === 'demo') {
    console.log('[INFO] 🔄 Note: Demo deployment - data will not persist across container restarts');
  }
}

// ============================================================================
// Main CLI Setup
// ============================================================================

// Detect container tool before running any commands
detectContainerTool();

const program = new Command();

program
  .name('container')
  .description('Container management for PDF TEI Editor')
  .version('1.0.0');

// Build command
program
  .command('build')
  .description('Build container image locally')
  .option('--tag <tag>', 'Version tag (default: auto-generated from git)')
  .option('--no-cache', 'Force rebuild all layers')
  .option('--yes', 'Skip confirmation prompt')
  .action(handleBuild);

// Push command
program
  .command('push')
  .description('Build and push image to Docker Hub registry')
  .option('--tag <tag>', 'Version tag (default: auto-generated from git)')
  .option('--no-build', 'Skip build step, push existing image only')
  .option('--no-cache', 'Force rebuild all layers')
  .option('--yes', 'Skip confirmation prompt')
  .action(handlePush);

// Start command
program
  .command('start')
  .description('Start a container')
  .option('--tag <tag>', 'Image tag to use (default: latest)')
  .option('--name <name>', `Container name (default: ${APP_NAME}-<tag>)`)
  .option('--port <port>', 'Host port to bind (default: 8000)', parseInt)
  .option('--bind-address <address>', `Host address to publish the port on; 0.0.0.0 for all interfaces (default: ${DEFAULT_BIND_ADDRESS})`)
  .option('--env <var>', 'Environment variable (FOO or FOO=bar, can be used multiple times)', (value, previous) => previous ? [...previous, value] : [value])
  .option('--volume <mapping>', 'Volume mount (host:container, can be used multiple times)', (value, previous) => previous ? [...previous, value] : [value])
  .option('--data-dir <dir>', 'Mount external data directory to /app/data')
  .option('--shared-dir <dir>', 'Mount a host-wide shared data directory (downloaded models etc., shared by all instances) to /app/shared')
  .option('--restart <policy>', 'Restart policy (no, on-failure, always, unless-stopped)')
  .option('--rebuild', 'Rebuild image before starting')
  .option('--no-cache', 'Force rebuild all layers (use with --rebuild)')
  .option('--no-detach', 'Run in foreground')
  .action(handleStart);

// Stop command
program
  .command('stop')
  .description('Stop a running container')
  .option('--name <name>', `Container name (default: ${APP_NAME}-latest)`)
  .option('--all', `Stop all ${APP_NAME} containers`)
  .option('--remove', 'Remove container after stopping')
  .action(handleStop);

// Restart command
program
  .command('restart')
  .description('Restart a container (stop then start)')
  .option('--name <name>', `Container name (default: ${APP_NAME}-latest)`)
  .option('--tag <tag>', 'Image tag (used if container doesn\'t exist)')
  .option('--port <port>', 'Host port (used if container doesn\'t exist)', parseInt)
  .option('--bind-address <address>', `Host address to publish the port on; 0.0.0.0 for all interfaces, used if container doesn't exist (default: ${DEFAULT_BIND_ADDRESS})`)
  .option('--env <var>', 'Environment variable (FOO or FOO=bar, can be used multiple times)', (value, previous) => previous ? [...previous, value] : [value])
  .option('--volume <mapping>', 'Volume mount (host:container, can be used multiple times)', (value, previous) => previous ? [...previous, value] : [value])
  .option('--data-dir <dir>', 'Mount external data directory to /app/data')
  .option('--shared-dir <dir>', 'Mount a host-wide shared data directory (downloaded models etc., shared by all instances) to /app/shared')
  .option('--restart <policy>', 'Restart policy (no, on-failure, always, unless-stopped)')
  .option('--rebuild', 'Rebuild image before restarting')
  .option('--no-cache', 'Force rebuild all layers (use with --rebuild)')
  .action(handleRestart);

// Logs command
program
  .command('logs')
  .description('View container logs')
  .option('--name <name>', `Container name (default: ${APP_NAME}-latest)`)
  .option('-f, --follow', 'Follow log output')
  .option('--tail <lines>', 'Number of lines to show from the end of the logs', parseInt)
  .action(handleLogs);

// Deploy command
program
  .command('deploy')
  .description('Deploy container with nginx reverse proxy and SSL (requires sudo)')
  .requiredOption('--fqdn <fqdn>', 'Fully qualified domain name')
  .option('--name <name>', 'Container name (default: pdf-tei-editor-latest)')
  .option('--tag <tag>', 'Image tag to use (default: latest)')
  .option('--port <port>', 'Host port to bind (default: 8001)', parseInt)
  .option('--bind-address <address>', `Host address to publish the port on; 0.0.0.0 for all interfaces (default: ${DEFAULT_BIND_ADDRESS})`)
  .option('--type <type>', 'Deployment type: production|demo (default: production)')
  .option('--data-dir <dir>', 'External data root directory (contains files/ and db/ subdirectories, production only)')
  .option('--shared-dir <dir>', 'Mount a host-wide shared data directory (downloaded models etc., shared by all instances) to /app/shared')
  .option('--env <var>', 'Environment variable (FOO or FOO=bar, can be used multiple times)', (value, previous) => previous ? [...previous, value] : [value])
  .option('--no-nginx', 'Skip nginx configuration')
  .option('--no-ssl', 'Skip SSL certificate setup')
  .option('--email <email>', 'Email for SSL certificate (default: admin@<fqdn>)')
  .option('--rebuild', 'Rebuild image before deploying')
  .option('--pull', 'Pull latest image from registry before deploying')
  .option('--no-cache', 'Force rebuild all layers (use with --rebuild)')
  .option('--yes', 'Skip confirmation prompt')
  .addHelpText('after', `
Examples:
  # Production deployment with external data directory
  sudo env "PATH=$PATH" node scripts/deploy/container.js deploy \\
    --fqdn editor.company.com \\
    --data-dir /opt/${APP_NAME}/data \\
    --shared-dir /opt/${APP_NAME}-shared \\
    --pull

  # Demo deployment (no external volumes, no persistence)
  sudo env "PATH=$PATH" node scripts/deploy/container.js deploy \\
    --fqdn demo.example.com \\
    --type demo \\
    --pull

  # Deploy without SSL (HTTP only)
  sudo env "PATH=$PATH" node scripts/deploy/container.js deploy \\
    --fqdn local.test \\
    --no-ssl

  # Deploy without nginx/SSL (just container)
  node scripts/deploy/container.js deploy \\
    --fqdn test.local \\
    --no-nginx --no-ssl

  # With environment variables (transfer from host)
  GEMINI_API_KEY=your-key LOG_LEVEL=WARNING sudo env "PATH=$PATH" node scripts/deploy/container.js deploy \\
    --fqdn app.example.com \\
    --env GEMINI_API_KEY \\
    --env LOG_LEVEL

  # With environment variables (specify values directly)
  sudo env "PATH=$PATH" node scripts/deploy/container.js deploy \\
    --fqdn app.example.com \\
    --env GEMINI_API_KEY=your-key \\
    --env LOG_LEVEL=WARNING

  # Automated deployment (skip confirmation)
  sudo env "PATH=$PATH" node scripts/deploy/container.js deploy \\
    --fqdn app.example.com \\
    --data-dir /opt/${APP_NAME}/data \\
    --yes

Environment Variables:
  See env-templates/production.env for all available environment variables.
  Use --env to pass variables to the container:
    --env FOO         Transfer FOO from host environment
    --env FOO=bar     Set FOO to "bar" in container

  Key variables include:
    - LOG_LEVEL, LOG_CATEGORIES (logging)
    - DOCS_FROM_GITHUB (documentation source)
    - Plugin settings (extractor servers, API keys, sync backends): see each plugin's README

Notes:
  - Requires sudo for nginx and SSL setup
  - Use --no-nginx --no-ssl to run without sudo
  - Demo deployments ignore external directories
  - Nginx and certbot must be installed for full deployment
  - data-dir must contain files/ and db/ subdirectories (created automatically)
`)
  .action(handleDeploy);

// Parse arguments
program.parse();
