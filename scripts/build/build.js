#!/usr/bin/env node

/**
 * PDF TEI Editor Build Script
 *
 * Usage:
 *   node scripts/build/build.js                    # Run all steps (`npm run build`)
 *   node scripts/build/build.js --generate         # Only the steps that write app/src/generated/ (`npm run generate`)
 *   node scripts/build/build.js --steps=step1,step2  # Run specific steps
 *   node scripts/build/build.js --skip=step1,step2   # Skip specific steps
 *
 * `generate` writes only to app/src/generated/, which is loaded in development mode (`?dev`).
 * `build` writes app/src/generated/ and app/dist/, which the server serves over app/public/.
 *
 * Available steps:
 *   - clean: Delete app/dist/ and app/src/generated/ (build only)
 *   - plugins: Generate generated/plugins.js (the plugin list), generated/plugin-registry.js and generated/plugin-deps.json
 *   - boundaries: Check the plugin isolation contract (scripts/build/check-plugin-boundaries.js)
 *   - modules: Generate generated/module-registry.js from @registerModule-tagged sources
 *   - importmap: Generate generated/importmap.json
 *   - highlight: Bundle highlight.js to generated/highlight.js; the build also copies it to dist/
 *   - css: Write generated/styles.css (the stylesheet pieces in cascade layers); the build also writes dist/app.css
 *   - icons: Compile the app icons to dist/assets/icons/
 *   - templates: Bundle templates to dist/templates.json
 *   - version: Generate dist/version.js from package.json
 *   - vendor: Copy third-party files (PDF.js, Shoelace theme, highlight and markdown CSS) to dist/vendor/
 *   - bundle: Bundle the application to dist/ with Rollup
 */

import { execSync } from 'child_process';
import { copyFileSync, mkdirSync } from 'fs';
import path from 'path';
import { distDir, generatedDir } from './lib/paths.js';

/** Steps of `npm run build`, in order */
const BUILD_STEPS = ['clean', 'plugins', 'boundaries', 'modules', 'importmap', 'highlight', 'css', 'icons', 'templates', 'version', 'vendor', 'bundle'];
/** Steps of `npm run generate`: they write only to app/src/generated/ */
const GENERATE_STEPS = ['plugins', 'boundaries', 'modules', 'importmap', 'highlight', 'css'];

/**
 * @param {string} command
 * @param {string} description
 */
function runCommand(command, description) {
  console.log(`${description}...`);
  try {
    execSync(command, { stdio: 'inherit', cwd: process.cwd() });
  } catch (error) {
    console.error(`Error running: ${command}`);
    process.exit(1);
  }
}

// Parse command line arguments
const args = process.argv.slice(2);
const generateOnly = args.includes('--generate');
let stepsToRun = new Set(generateOnly ? GENERATE_STEPS : BUILD_STEPS);
let stepsToSkip = new Set();

args.forEach(arg => {
  if (arg.startsWith('--steps=')) {
    const requestedSteps = arg.split('=')[1].split(',');
    stepsToRun = new Set(requestedSteps);
  } else if (arg.startsWith('--skip=')) {
    const skipSteps = arg.split('=')[1].split(',');
    stepsToSkip = new Set(skipSteps);
  }
});

// Remove skipped steps
stepsToSkip.forEach(step => stepsToRun.delete(step));

console.log(`[INFO] Running build steps: ${Array.from(stepsToRun).join(', ')}`);
if (stepsToSkip.size > 0) {
  console.log(`[INFO] Skipping steps: ${Array.from(stepsToSkip).join(', ')}`);
}

// Define build steps
/** @type {Record<string, () => void>} */
const buildSteps = {
  clean: () => runCommand('node scripts/build/clean.js', 'Deleting the build output and generated files'),
  plugins: () => runCommand('node scripts/build/generate-plugins.js', 'Generating plugin registry'),
  boundaries: () => runCommand('node scripts/build/check-plugin-boundaries.js --quiet', 'Checking plugin boundaries'),
  modules: () => runCommand('node scripts/build/generate-modules.js', 'Generating module registry'),
  importmap: () => runCommand('node scripts/build/generate-importmap.js', 'Updating the importmap'),
  icons: () => runCommand('uv run python scripts/build/compile-sl-icons.py', 'Compiling the app icons'),
  templates: () => runCommand('node scripts/build/bundle-templates.js', 'Bundling templates'),
  version: () => runCommand('node scripts/build/generate-version.js', 'Generating version file'),
  vendor: () => runCommand('node scripts/build/copy-vendor.js', 'Copying third-party files'),
  css: () => runCommand(`node scripts/build/generate-css.js${generateOnly ? '' : ' --dist'}`, 'Assembling the stylesheet'),
  highlight: () => {
    const rollupPath = path.join('node_modules', '.bin', 'rollup');
    runCommand(`"${rollupPath}" -c rollup.config.highlight.js`, 'Bundling highlight.js');
    if (!generateOnly) {
      mkdirSync(distDir, { recursive: true });
      copyFileSync(path.join(generatedDir, 'highlight.js'), path.join(distDir, 'highlight.js'));
    }
  },
  bundle: () => {
    const rollupPath = path.join('node_modules', '.bin', 'rollup');
    runCommand(`"${rollupPath}" -c rollup.config.js`, 'Bundling application');
  }
};

// Execute selected steps in order
BUILD_STEPS.forEach(step => {
  if (stepsToRun.has(step) && buildSteps[step]) {
    buildSteps[step]();
  }
});