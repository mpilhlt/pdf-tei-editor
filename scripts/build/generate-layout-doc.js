#!/usr/bin/env node

/**
 * The `layout` build step (#1113): writes docs/development/frontend-layout.md, the reference of the
 * frontend layout, from
 *   - the source tree (app/public, app/src),
 *   - the dependency declarations of the plugins (scripts/build/lib/plugin-deps.js): which plugins are
 *     removable, and which plugins and extensions depend on the others,
 *   - app/src/generated/build-manifest.json: which build step wrote which generated or built file.
 *
 * The document must not depend on the machine: it counts only the extensions of the backend plugins in
 * this repository (fastapi_app/plugins), not installed ones, and it lists directories, not single files,
 * where their content varies (modules, icons, vendor files, Rollup chunks).
 *
 * Usage:
 *   node scripts/build/generate-layout-doc.js           # write the document (after a full build)
 *   node scripts/build/generate-layout-doc.js --check   # fail if the committed document is out of date
 */

/** @import { Dirent } from 'fs' */

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { collectPluginDeps } from './lib/plugin-deps.js';
import { generatedDir, projectRoot } from './lib/paths.js';

export const DOC_PATH = path.join(projectRoot, 'docs', 'development', 'frontend-layout.md');

/** What the directories of the layout contain */
const DIRECTORY_NOTES = {
  'app/public': 'committed static files, served at `/`',
  'app/src': 'hand-written source, served under `/src` in development mode (`?dev`)',
  'app/src/css': 'stylesheets of the `base` and `components` layers, and `*.override.css`',
  'app/src/generated': 'written by `npm run generate` and `npm run build`, gitignored',
  'app/src/locales': 'translation catalogs of the core (namespace `common`), see modules/i18n.js',
  'app/src/modules': 'library modules, no plugin imports',
  'app/src/plugins': 'one folder per frontend plugin, see below',
  'app/src/templates': 'templates shared by several plugins or used by modules',
  'app/dist': 'written by `npm run build`, gitignored, served at `/` over `app/public`',
};

/** A directory with more files than this, all written by one step, is listed as a whole */
const COLLAPSE_THRESHOLD = 5;

/** Directories listed as a whole whatever their size: their files change with the available languages */
const ALWAYS_COLLAPSED = ['app/src/generated/locales/', 'app/dist/locales/'];

/**
 * @param {string} dir - Absolute path
 * @returns {Dirent[]}
 */
function entries(dir) {
  return existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)) : [];
}

/**
 * The source tree: app/public with its files, app/src with its files and directories, but not the
 * content of the directories, which changes with every module or plugin.
 * @param {string} root
 * @returns {string}
 */
export function renderTree(root) {
  /** @type {string[]} */
  const lines = ['app/'];
  /** @param {string} rel @param {string} label */
  const note = (rel, label) => DIRECTORY_NOTES[/** @type {keyof typeof DIRECTORY_NOTES} */ (rel)] ? `${label}  # ${DIRECTORY_NOTES[/** @type {keyof typeof DIRECTORY_NOTES} */ (rel)]}` : label;
  lines.push(note('app/public', '├── public/'));
  const publicEntries = entries(path.join(root, 'app/public')).filter(e => !e.name.startsWith('.'));
  publicEntries.forEach((e, i) => lines.push(`│   ${i === publicEntries.length - 1 ? '└──' : '├──'} ${e.name}${e.isDirectory() ? '/' : ''}`));
  lines.push(note('app/src', '├── src/'));
  const srcEntries = entries(path.join(root, 'app/src')).filter(e => !e.name.startsWith('.'));
  srcEntries.forEach((e, i) => {
    const label = `│   ${i === srcEntries.length - 1 ? '└──' : '├──'} ${e.name}${e.isDirectory() ? '/' : ''}`;
    lines.push(e.isDirectory() ? note(`app/src/${e.name}`, label) : label);
  });
  lines.push(note('app/dist', '└── dist/'));
  return lines.join('\n');
}

/**
 * The generated and built files and the step that wrote them, with directories collapsed whose
 * files were all written by one step (when there are more than COLLAPSE_THRESHOLD of them, or the directory is
 * in ALWAYS_COLLAPSED).
 * @param {Record<string, string>} files - Path -> step
 * @returns {Array<[string, string]>} Path (directories with a trailing slash) -> step
 */
export function collapseOutputs(files) {
  /** @type {Map<string, Set<string>>} */
  const stepsByDir = new Map();
  /** @type {Map<string, number>} */
  const countByDir = new Map();
  for (const [file, step] of Object.entries(files)) {
    const parts = file.split('/');
    for (let i = 1; i < parts.length; i++) {
      const dir = parts.slice(0, i).join('/') + '/';
      if (!stepsByDir.has(dir)) stepsByDir.set(dir, new Set());
      stepsByDir.get(dir)?.add(step);
      countByDir.set(dir, (countByDir.get(dir) ?? 0) + 1);
    }
  }
  const collapsible = (/** @type {string} */ dir) =>
    (stepsByDir.get(dir)?.size ?? 0) === 1 && ((countByDir.get(dir) ?? 0) > COLLAPSE_THRESHOLD || ALWAYS_COLLAPSED.includes(dir))
    // never the output roots themselves
    && !['app/', 'app/src/', 'app/src/generated/', 'app/dist/'].includes(dir);
  /** @type {Map<string, string>} */
  const result = new Map();
  for (const [file, step] of Object.entries(files)) {
    const parts = file.split('/');
    let entry = file;
    for (let i = 1; i < parts.length; i++) {
      const dir = parts.slice(0, i).join('/') + '/';
      if (collapsible(dir)) { entry = dir; break; }
    }
    result.set(entry, step);
  }
  return [...result.entries()].sort(([a], [b]) => a.localeCompare(b));
}

/**
 * @param {{root?: string, manifest: {files: Record<string, string>}}} options
 * @returns {string}
 */
export function renderLayoutDoc({ root = projectRoot, manifest }) {
  const deps = collectPluginDeps({ root });
  const removable = new Set(deps.removable);
  const pluginRows = Object.values(deps.plugins).sort((a, b) => a.name.localeCompare(b.name)).map(plugin => {
    const kind = deps.core.includes(plugin.name) ? 'core' : removable.has(plugin.name) ? 'removable' : 'required';
    const dependents = deps.dependents[plugin.name].filter(d => d !== 'core').map(d => `\`${d}\``).join(', ');
    return `| \`${plugin.name}\` | ${kind} | ${dependents || '-'} |`;
  });
  const extensionRows = Object.values(deps.extensions).sort((a, b) => a.name.localeCompare(b.name)).map(ext =>
    `| \`${ext.name}\` | \`${ext.backendPlugin}\` | ${[...ext.deps, ...ext.lazyDeps].map(d => `\`${d}\``).join(', ') || '-'} |`);
  const outputRows = collapseOutputs(manifest.files).map(([file, step]) => `| \`${file}\` | \`${step}\` |`);

  return [
    '# Frontend layout',
    '',
    '<!-- Generated by scripts/build/generate-layout-doc.js (the `layout` step of `npm run build`). Do not edit: CI fails if it differs from the generated version. -->',
    '',
    'The directories of the frontend, its plugins with what depends on them, and the build step that writes each generated file. The rules behind it are in [Plugin Isolation](plugin-isolation.md) and [Frontend Architecture](../code-assistant/architecture-frontend.md).',
    '',
    '## Directories',
    '',
    '```text',
    renderTree(root),
    '```',
    '',
    '## Plugins',
    '',
    `Core plugins are listed in \`coreDeps\` in \`app/src/app.js\` (${deps.core.map(c => `\`${c}\``).join(', ')}). Entry points are \`app/src/plugins/<name>/plugin.js\`. A plugin is removable when no plugin, backend plugin extension or core names it in \`deps\` or \`lazyDeps\`: the app must build and its core tests pass without it (the \`isolation\` CI job deletes all of them). Extensions of backend plugins installed from other repositories are not counted here; in the CI image, plugins they depend on are kept.`,
    '',
    '| Plugin | Kind | Dependents |',
    '| --- | --- | --- |',
    ...pluginRows,
    '',
    '## Backend plugin extensions',
    '',
    'Frontend extensions of the backend plugins in `fastapi_app/plugins`, with the frontend plugins they depend on.',
    '',
    '| Extension | Backend plugin | Dependencies |',
    '| --- | --- | --- |',
    ...extensionRows,
    '',
    '## Generated and built files',
    '',
    'Written by the steps of `scripts/build/build.js` (from `app/src/generated/build-manifest.json`). A directory stands for all its files when one step wrote them.',
    '',
    '| File | Step |',
    '| --- | --- |',
    ...outputRows,
    '',
  ].join('\n');
}

function main() {
  const manifestPath = path.join(generatedDir, 'build-manifest.json');
  if (!existsSync(manifestPath)) {
    console.error(`ERROR: ${path.relative(projectRoot, manifestPath)} is missing; run \`npm run build\` first`);
    process.exit(1);
  }
  const doc = renderLayoutDoc({ manifest: JSON.parse(readFileSync(manifestPath, 'utf-8')) });
  const rel = path.relative(projectRoot, DOC_PATH);
  if (process.argv.includes('--check')) {
    const current = existsSync(DOC_PATH) ? readFileSync(DOC_PATH, 'utf-8') : '';
    if (current !== doc) {
      console.error(`ERROR: ${rel} is out of date. Run \`npm run build\` and commit it.`);
      process.exit(1);
    }
    console.log(`${rel} is up to date`);
    return;
  }
  writeFileSync(DOC_PATH, doc);
  console.log(`Generated ${rel}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
