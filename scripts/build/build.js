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
 *   - locales: Merge the translation catalogs into generated/locales/<locale>.json and index.json; the build also
 *     writes them to dist/locales/; writes generated/component-translations.js (scripts/build/generate-locales.js);
 *     runs before importmap, which maps the Shoelace translations that file imports
 *   - icons: Copy the Shoelace icon set to dist/assets/icons/ (scripts/build/copy-icons.js)
 *   - templates: Bundle templates to dist/templates.json
 *   - version: Generate dist/version.js from package.json
 *   - vendor: Copy third-party files (PDF.js, Shoelace theme, highlight and markdown CSS) to dist/third-party/
 *   - bundle: Bundle the application to dist/ with Rollup
 *   - layout: Write docs/development/frontend-layout.md from the build manifest, plugin-deps.json and the
 *     source tree (scripts/build/generate-layout-doc.js; `--check` in CI fails if it is out of date)
 *
 * Every run records which step wrote which file of app/src/generated/ and app/dist/ in
 * generated/build-manifest.json (merged with the entries of earlier runs, see writeManifest()).
 */

import { execSync } from 'child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'fs';
import path from 'path';
import { distDir, generatedDir, projectRoot } from './lib/paths.js';

/** Steps of `npm run build`, in order */
const BUILD_STEPS = ['clean', 'plugins', 'boundaries', 'modules', 'locales', 'importmap', 'highlight', 'css', 'icons', 'templates', 'version', 'vendor', 'bundle', 'layout'];
/** Steps of `npm run generate`: they write only to app/src/generated/ */
const GENERATE_STEPS = ['plugins', 'boundaries', 'modules', 'locales', 'importmap', 'highlight', 'css'];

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
  icons: () => runCommand('node scripts/build/copy-icons.js', 'Copying the icons'),
  templates: () => runCommand('node scripts/build/bundle-templates.js', 'Bundling templates'),
  version: () => runCommand('node scripts/build/generate-version.js', 'Generating version file'),
  vendor: () => runCommand('node scripts/build/copy-vendor.js', 'Copying third-party files'),
  css: () => runCommand(`node scripts/build/generate-css.js${generateOnly ? '' : ' --dist'}`, 'Assembling the stylesheet'),
  locales: () => runCommand(`node scripts/build/generate-locales.js${generateOnly ? '' : ' --dist'}`, 'Merging the translation catalogs'),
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
  },
  // after writeManifest() of the other steps, see below
  layout: () => runCommand('node scripts/build/generate-layout-doc.js', 'Writing the frontend layout reference'),
};

/** Directories whose files the manifest records */
const OUTPUT_DIRS = [generatedDir, distDir];
const manifestPath = path.join(generatedDir, 'build-manifest.json');

/**
 * Modification time and size of every file below the output directories, by path relative to
 * the project root.
 * @returns {Map<string, string>}
 */
function snapshot() {
  /** @type {Map<string, string>} */
  const files = new Map();
  /** @param {string} dir */
  const walk = dir => {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (file !== manifestPath) {
        const stat = statSync(file);
        files.set(path.relative(projectRoot, file).replace(/\\/g, '/'), `${stat.mtimeMs}:${stat.size}`);
      }
    }
  };
  OUTPUT_DIRS.forEach(walk);
  return files;
}

/**
 * Record the files that the steps of this run wrote, merged with the manifest of earlier runs:
 * `{ files: { <path>: <step> } }`. Entries of files that no longer exist are dropped.
 * @param {Record<string, string>} written - Path -> step, of this run
 */
function writeManifest(written) {
  /** @type {Record<string, string>} */
  let files = {};
  if (existsSync(manifestPath)) {
    try { files = JSON.parse(readFileSync(manifestPath, 'utf-8')).files ?? {}; } catch { files = {}; }
  }
  Object.assign(files, written);
  const existing = snapshot();
  const sorted = Object.fromEntries(Object.entries(files).filter(([file]) => existing.has(file)).sort(([a], [b]) => a.localeCompare(b)));
  mkdirSync(generatedDir, { recursive: true });
  writeFileSync(manifestPath, JSON.stringify({ files: sorted }, null, 2) + '\n');
}

// Execute selected steps in order, recording the files each step writes
/** @type {Record<string, string>} */
const written = {};
for (const step of BUILD_STEPS) {
  if (!stepsToRun.has(step) || !buildSteps[step]) continue;
  if (step === 'layout') writeManifest(written);
  const before = snapshot();
  buildSteps[step]();
  for (const [file, signature] of snapshot()) {
    if (before.get(file) !== signature) written[file] = step;
  }
}
writeManifest(written);