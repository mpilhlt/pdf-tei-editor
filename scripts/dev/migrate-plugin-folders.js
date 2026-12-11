#!/usr/bin/env node
/**
 * Moves the frontend plugins into plugin folders (#1113, phase 6):
 *
 * - `app/src/plugins/<name>.js` -> `app/src/plugins/<name>/plugin.js`
 * - templates registered by a single plugin (`app/src/templates/<t>.html` and `<t>.types.js`) ->
 *   `app/src/plugins/<name>/`; the registration becomes `new URL('./<t>.html', import.meta.url)`
 * - the tests of a single plugin (`TEST_MOVES`) -> `app/src/plugins/<name>/tests/` (unit) and
 *   `app/src/plugins/<name>/tests/e2e/` (Playwright), helpers only they use -> `tests/e2e/helpers/`
 * - private modules of a single plugin (`MODULE_MOVES`, phase 8) -> `app/src/plugins/<name>/`
 *
 * Then it rewrites the references to moved files: relative imports (`from`, `import()`, `@import`,
 * `mock.module()`, `new URL()`), repository paths in comments and documentation (`@testCovers`)
 * and, in moved tests, imports of the shared test helpers to the `#` aliases of package.json.
 *
 * The script is idempotent. On a branch that was started before the move, rebase onto devel and
 * run it again: it moves what is still in the old place and rewrites the references in new files.
 *
 * Usage: node scripts/dev/migrate-plugin-folders.js [--root <dir>] [--step move|rewrite|all]
 *        [--no-git] [--dry-run]
 *
 * `--step move` only moves files (for a pure move commit), `--step rewrite` only rewrites.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Tests of a single plugin, by path relative to the root -> plugin name. Specs that need several
 * plugins without a dependency between them stay in `tests/`.
 * @type {Record<string, string>}
 */
export const TEST_MOVES = {
  'tests/e2e/tests/access-tokens-dialog.spec.js': 'access-tokens',
  'tests/e2e/tests/annotation-guide-toc.spec.js': 'annotation-guide',
  'tests/e2e/tests/annotation-guide-window.spec.js': 'annotation-guide',
  'tests/e2e/tests/annotator-teiheader-safeguard.spec.js': 'tei-tools',
  'tests/e2e/tests/api-keys-dialog.spec.js': 'api-keys',
  'tests/e2e/tests/bookmarks.spec.js': 'bookmarks',
  'tests/e2e/tests/config-editor.spec.js': 'config-editor',
  'tests/e2e/tests/diagnostics-drawer.spec.js': 'diagnostics-drawer',
  'tests/e2e/tests/document-actions.spec.js': 'document-actions',
  'tests/e2e/tests/document-rules.spec.js': 'document-rules',
  'tests/e2e/tests/extraction-language-conflict.spec.js': 'extraction',
  'tests/e2e/tests/file-drawer-batch-move.spec.js': 'file-selection-drawer',
  'tests/e2e/tests/file-selection-restore.spec.js': 'file-selection',
  'tests/e2e/tests/garbage-collection.spec.js': 'filedata',
  'tests/e2e/tests/jobs-admin.spec.js': 'jobs-admin',
  'tests/e2e/tests/jobs-progress.spec.js': 'jobs',
  'tests/e2e/tests/merge-view-side-by-side.spec.js': 'merge-view',
  'tests/e2e/tests/messages-selection.spec.js': 'messages',
  'tests/e2e/tests/ocr-extraction-option.spec.js': 'extraction',
  'tests/e2e/tests/ocr-llm-correction.spec.js': 'ocr',
  'tests/e2e/tests/ocr-review.spec.js': 'ocr-review',
  'tests/e2e/tests/ocr-text-corrections.spec.js': 'text-corrections',
  'tests/e2e/tests/pdfviewer-autosearch-scroll.spec.js': 'pdfviewer',
  'tests/e2e/tests/pdfviewer-no-match-message.spec.js': 'editor-sync',
  'tests/e2e/tests/plugin-admin.spec.js': 'plugin-admin',
  'tests/e2e/tests/role-permissions-ui.spec.js': 'access-control',
  'tests/e2e/tests/sse-progress.spec.js': 'progress',
  'tests/e2e/tests/sync-prompt.spec.js': 'sync-prompt',
  'tests/e2e/tests/tei-header-editor.spec.js': 'tei-header-editor',
  'tests/e2e/tests/unit-comments.spec.js': 'unit-comments',
  'tests/e2e/tests/user-manual-navigation.spec.js': 'info',
  'tests/e2e/tests/user-manual-window.spec.js': 'info',
  'tests/e2e/tests/variant-info-tooltip.spec.js': 'file-selection',
  'tests/e2e/tests/xml-annotation-badge-click.spec.js': 'xml-annotation',
  'tests/e2e/tests/xml-annotation-undo.spec.js': 'xml-annotation',
  'tests/e2e/tests/xml-editor-reload.spec.js': 'xmleditor',
  'tests/e2e/tests/xml-editor-split-element.spec.js': 'xmleditor',
  'tests/e2e/tests/xmleditor-cross-browser.spec.js': 'xmleditor',
  'tests/e2e/tests/xpath-navigation.spec.js': 'xpath-navigation',
  'tests/e2e/tests/helpers/version-cleanup.js': 'sync-prompt',
  'tests/unit/js/access-control-reload.test.js': 'access-control',
  'tests/unit/js/annotation-guide-personal-version.test.js': 'annotation-guide',
  'tests/unit/js/backend-plugins-download-error.test.js': 'backend-plugins',
  'tests/unit/js/backend-plugins-url-open.test.js': 'backend-plugins',
  'tests/unit/js/config-editor-masked-value.test.js': 'config-editor',
  'tests/unit/js/config-project-overrides.test.js': 'config',
  'tests/unit/js/document-rules.test.js': 'document-rules',
  'tests/unit/js/document-rules-editor-dialog-template.test.js': 'document-rules',
  'tests/unit/js/document-rules-propose-dialog-template.test.js': 'document-rules',
  'tests/unit/js/document-rules-update-dialog-template.test.js': 'document-rules',
  'tests/unit/js/help-topics.test.js': 'help',
  'tests/unit/js/tools-menu-categories.test.js': 'tools',
  // phase 8: the tests of the private modules below
  'tests/unit/js/review-message.test.js': 'unit-review',
  'tests/unit/js/xml-annotation-decorations.test.js': 'xml-annotation',
  'tests/unit/js/xml-annotation-ops.test.js': 'xml-annotation',
  'tests/unit/js/xml-annotation-popup.test.js': 'xml-annotation',
  'tests/unit/js/document-people.test.js': 'document-people',
  'tests/unit/js/document-rules-decorations.test.js': 'document-rules',
  'tests/unit/js/ocr-llm-corrections.test.js': 'ocr',
  'tests/unit/js/pdf-info.test.js': 'pdfviewer',
  'tests/unit/js/rbac-form-renderer.test.js': 'rbac-manager',
  'tests/unit/js/rbac-member-picker.test.js': 'rbac-manager',
  'tests/unit/js/sync-prompt.test.js': 'sync-prompt',
  'tests/unit/js/tei-header-form.test.js': 'tei-header-editor',
  'tests/unit/js/text-corrections.test.js': 'text-corrections',
  'tests/unit/js/job-tab-channel.test.js': 'jobs',
  'tests/unit/js/split-element.test.js': 'xmleditor',
};

/**
 * Private modules of a single plugin (phase 8), by path relative to the root -> plugin name. They
 * move into the plugin folder with their file name; subfolders (`codemirror/`, `rbac/`) are
 * dropped. Generic code (CodeMirror extensions, widgets, transports) stays in `modules/`.
 * @type {Record<string, string>}
 */
export const MODULE_MOVES = {
  'app/src/modules/codemirror/bookmark-gutter.js': 'bookmarks',
  'app/src/modules/codemirror/unit-comment-gutter.js': 'unit-comments',
  'app/src/modules/unit-comment-popover.js': 'unit-comments',
  'app/src/modules/codemirror/unit-review-gutter.js': 'unit-review',
  'app/src/modules/review-message.js': 'unit-review',
  'app/src/modules/codemirror/xml-annotation-decorations.js': 'xml-annotation',
  'app/src/modules/codemirror/xml-annotation-ops.js': 'xml-annotation',
  'app/src/modules/codemirror/xml-annotation-popup.js': 'xml-annotation',
  'app/src/modules/codemirror/xml-editor-context-menu.js': 'xmleditor',
  'app/src/modules/codemirror/split-element.js': 'xmleditor',
  'app/src/modules/xml-editor-draft-store.js': 'xmleditor',
  'app/src/modules/document-people.js': 'document-people',
  'app/src/modules/document-rules-decorations.js': 'document-rules',
  'app/src/modules/ocr-llm-corrections.js': 'ocr',
  'app/src/modules/pdf-info.js': 'pdfviewer',
  'app/src/modules/rbac/entity-manager.js': 'rbac-manager',
  'app/src/modules/rbac/form-renderer.js': 'rbac-manager',
  'app/src/modules/rbac/member-picker.js': 'rbac-manager',
  'app/src/modules/side-by-side-diff-window.js': 'merge-view',
  'app/src/modules/sync-prompt.js': 'sync-prompt',
  'app/src/modules/tei-header-form.js': 'tei-header-editor',
  'app/src/modules/text-corrections.js': 'text-corrections',
  'app/src/modules/job-tab-channel.js': 'jobs',
};

/** `#` aliases of package.json `imports`, most specific first: alias prefix -> directory. */
const ALIASES = [
  ['#e2e-helpers/', 'tests/e2e/tests/helpers/'],
  ['#e2e-fixtures/', 'tests/e2e/fixtures/'],
  ['#unit-fixtures/', 'tests/unit/fixtures/'],
  ['#api-helpers/', 'tests/api/helpers/'],
  ['#test-helpers/', 'tests/lib/'],
];

/** Paths (prefixes, relative to the root) whose text is never rewritten. */
const FROZEN = ['scripts/dev/migrate-plugin-folders.js', 'tests/unit/js/migrate-plugin-folders.test.js', 'CHANGELOG.md', 'docs/history/', 'docs/superpowers/', 'dev/', '.claude/', 'node_modules/',
  'app/dist/', 'app/src/generated/', 'data/', '.git/'];

const TEXT_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.md', '.json', '.py', '.yml', '.yaml', '.html', '.txt', '.toml']);
const PLUGINS = 'app/src/plugins';
const TEMPLATES = 'app/src/templates';

/**
 * @typedef {object} Options
 * @property {string} root - Repository root
 * @property {boolean} [git] - Move with `git mv` (default true)
 * @property {boolean} [dryRun]
 * @property {(msg: string) => void} [log]
 */

/**
 * Where a test moves inside its plugin folder.
 * @param {string} rel - Path of the test relative to the root
 * @param {string} plugin
 * @returns {string}
 */
function testTarget(rel, plugin) {
  const base = path.posix.basename(rel);
  if (rel.startsWith('tests/e2e/tests/helpers/')) return `${PLUGINS}/${plugin}/tests/e2e/helpers/${base}`;
  if (rel.startsWith('tests/e2e/')) return `${PLUGINS}/${plugin}/tests/e2e/${base}`;
  return `${PLUGINS}/${plugin}/tests/${base}`;
}

/**
 * The template files (`.html` relative to `app/src/templates`) that a plugin source registers,
 * with a string path or as `new URL('../templates/<t>.html', import.meta.url)`.
 * @param {string} source
 * @returns {string[]}
 */
function registeredTemplateFiles(source) {
  const files = [];
  const re = /registerTemplate\s*\(\s*(['"`])[^'"`]+\1\s*,\s*(['"`])([^'"`<]+\.html)\2/g;
  for (const m of source.matchAll(re)) if (!m[3].includes('/')) files.push(m[3]);
  const url = /registerTemplate\s*\(\s*(['"`])[^'"`]+\1\s*,\s*new\s+URL\s*\(\s*(['"`])(?:\.\.\/)+templates\/([^'"`/]+\.html)\2/g;
  for (const m of source.matchAll(url)) files.push(m[3]);
  return files;
}

/**
 * Compute the move map: every old path (relative to the root) -> its new path, for moves that are
 * still pending and for moves that were already done, so that references can be rewritten on
 * branches that still use the old paths.
 * @param {string} root
 * @returns {{ moves: Map<string, string>, pending: [string, string][] }}
 */
export function planMoves(root) {
  /** @type {Map<string, string>} */
  const moves = new Map();
  const abs = (/** @type {string} */ rel) => path.join(root, rel);
  const pluginsDir = abs(PLUGINS);
  const entries = existsSync(pluginsDir) ? readdirSync(pluginsDir, { withFileTypes: true }) : [];

  // plugins: flat files and folders that already have plugin.js
  /** @type {Map<string, string>} plugin name -> current path of its source */
  const sources = new Map();
  for (const e of entries) {
    if (e.isFile() && e.name.endsWith('.js')) {
      const name = e.name.slice(0, -3);
      sources.set(name, `${PLUGINS}/${e.name}`);
    } else if (e.isDirectory() && existsSync(path.join(pluginsDir, e.name, 'plugin.js'))) {
      sources.set(e.name, `${PLUGINS}/${e.name}/plugin.js`);
    }
  }
  for (const name of sources.keys()) moves.set(`${PLUGINS}/${name}.js`, `${PLUGINS}/${name}/plugin.js`);

  // templates: registered by exactly one plugin
  /** @type {Map<string, Set<string>>} template file -> plugins that register it */
  const registrants = new Map();
  for (const [name, rel] of sources) {
    for (const file of registeredTemplateFiles(readFileSync(abs(rel), 'utf-8'))) {
      if (!registrants.has(file)) registrants.set(file, new Set());
      registrants.get(file)?.add(name);
    }
  }
  for (const [file, names] of registrants) {
    if (names.size !== 1 || !existsSync(abs(`${TEMPLATES}/${file}`))) continue;
    const [name] = names;
    for (const f of [file, file.replace(/\.html$/, '.types.js')]) {
      moves.set(`${TEMPLATES}/${f}`, `${PLUGINS}/${name}/${f}`);
    }
  }
  // templates moved earlier: html files directly in a plugin folder
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    for (const f of readdirSync(path.join(pluginsDir, e.name))) {
      if (f.endsWith('.html') || f.endsWith('.types.js')) moves.set(`${TEMPLATES}/${f}`, `${PLUGINS}/${e.name}/${f}`);
    }
  }

  for (const [rel, plugin] of Object.entries(TEST_MOVES)) moves.set(rel, testTarget(rel, plugin));
  for (const [rel, plugin] of Object.entries(MODULE_MOVES)) moves.set(rel, `${PLUGINS}/${plugin}/${path.posix.basename(rel)}`);

  /** @type {[string, string][]} */
  const pending = [...moves].filter(([from, to]) => existsSync(abs(from)) && !existsSync(abs(to)));
  return { moves, pending };
}

/**
 * Move files, with `git mv` unless disabled.
 * @param {[string, string][]} pending
 * @param {Options} options
 */
export function applyMoves(pending, { root, git = true, dryRun = false, log = () => {} }) {
  for (const [from, to] of pending) {
    log(`move ${from} -> ${to}`);
    if (dryRun) continue;
    mkdirSync(path.dirname(path.join(root, to)), { recursive: true });
    if (git) execFileSync('git', ['mv', from, to], { cwd: root });
    else renameSync(path.join(root, from), path.join(root, to));
  }
}

/**
 * List the text files below the root that may contain references, as paths relative to the root.
 * @param {string} root
 * @param {boolean} git - Use `git ls-files` (tracked and untracked, not ignored files)
 * @returns {string[]}
 */
function listTextFiles(root, git) {
  /** @type {string[]} */
  let files;
  if (git) {
    files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf-8' })
      .split('\n').filter(Boolean).filter(f => existsSync(path.join(root, f)));
  } else {
    files = [];
    const walk = (/** @type {string} */ dir) => {
      for (const e of readdirSync(path.join(root, dir), { withFileTypes: true })) {
        const rel = dir ? `${dir}/${e.name}` : e.name;
        if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== '.git') walk(rel); } else files.push(rel);
      }
    };
    walk('');
  }
  return files.filter(f => TEXT_EXTENSIONS.has(path.extname(f)) && !FROZEN.some(p => f === p || f.startsWith(p)));
}

/**
 * Turn a path relative to the root into a module specifier for a file.
 * @param {string} fromFile - Importing file, relative to the root
 * @param {string} target - Imported path, relative to the root
 * @param {boolean} trailingSlash
 * @param {boolean} allowAlias - false in `new URL()`, where `#` starts a fragment
 * @returns {string}
 */
function specifierFor(fromFile, target, trailingSlash, allowAlias) {
  if (allowAlias && /^app\/src\/plugins\/[^/]+\/tests\//.test(fromFile)) {
    for (const [alias, dir] of ALIASES) {
      if (target.startsWith(dir)) return alias + target.slice(dir.length) + (trailingSlash ? '/' : '');
    }
  }
  let spec = path.posix.relative(path.posix.dirname(fromFile), target);
  if (!spec.startsWith('.')) spec = `./${spec}`;
  return spec + (trailingSlash ? '/' : '');
}

/** Relative specifiers in import forms and module-relative URLs. */
const SPECIFIER = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\bmock\.module\s*\(\s*|\brequire\s*\(\s*|\bnew\s+URL\s*\(\s*)(['"])(\.\.?\/[^'"\n]*)\2/g;

/**
 * Rewrite the relative specifiers of a JavaScript file.
 * @param {string} content
 * @param {string} file - Current path, relative to the root
 * @param {string|undefined} oldFile - Path before the move, if the file was moved
 * @param {Map<string, string>} moves
 * @param {(rel: string) => boolean} exists
 * @returns {string}
 */
export function rewriteSpecifiers(content, file, oldFile, moves, exists) {
  return content.replace(SPECIFIER, (match, prefix, quote, spec) => {
    const trailingSlash = spec.endsWith('/');
    const bare = trailingSlash ? spec.slice(0, -1) : spec;
    const bases = [path.posix.dirname(file), ...(oldFile ? [path.posix.dirname(oldFile)] : [])];
    for (const base of bases) {
      const resolved = path.posix.normalize(path.posix.join(base, bare));
      const target = moves.get(resolved) ?? resolved;
      if (!exists(target)) continue;
      if (target === resolved && base === bases[0]) return match;
      return `${prefix}${quote}${specifierFor(file, target, trailingSlash, !/^new\b/.test(prefix))}${quote}`;
    }
    return match;
  });
}

/**
 * Turn the string registrations of templates that sit next to a plugin into module-relative URLs.
 * @param {string} content
 * @param {string} file - Path of the plugin source, relative to the root
 * @param {(rel: string) => boolean} exists
 * @returns {string}
 */
export function rewriteTemplateRegistrations(content, file, exists) {
  const dir = path.posix.dirname(file);
  return content.replace(
    /(registerTemplate\s*\(\s*(['"`])[^'"`]+\2\s*,\s*)(['"`])([^'"`<\/]+\.html)\3/g,
    (match, head, _q, quote, html) => exists(`${dir}/${html}`) ? `${head}new URL(${quote}./${html}${quote}, import.meta.url)` : match
  );
}

/**
 * Rewrite repository paths of moved files in any text (comments, `@testCovers`, documentation).
 * Paths below `app/` are also matched without `app/` (`src/plugins/x.js`, as in URLs) and
 * without `app/src/` for plugin sources (`plugins/x.js`).
 * @param {string} content
 * @param {Map<string, string>} moves
 * @returns {string}
 */
export function rewritePaths(content, moves) {
  /** @type {[RegExp, string][]} */
  const rules = [];
  const esc = (/** @type {string} */ s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const [from, to] of moves) {
    // also after `../` (relative links in documentation), not after a directory name
    rules.push([new RegExp(`(?<![\\w.\\-]|[\\w\\-]/)${esc(from)}(?![\\w\\-/])`, 'g'), to]);
    if (from.startsWith('app/src/') && to.startsWith('app/src/')) {
      rules.push([new RegExp(`(?<![\\w.\\-])${esc(from.slice(4))}(?![\\w\\-/])`, 'g'), to.slice(4)]);
      // `plugins/x.js` only for plugin sources: `templates/x.html` is also used by backend extensions
      if (from.startsWith(`${PLUGINS}/`)) {
        rules.push([new RegExp(`(?<![\\w.\\-/])${esc(from.slice(8))}(?![\\w\\-/])`, 'g'), to.slice(8)]);
      }
    }
  }
  let out = content;
  for (const [re, to] of rules) out = out.replace(re, to);
  return out;
}

/**
 * Rewrite references in all text files.
 * @param {Map<string, string>} moves
 * @param {Options} options
 * @returns {string[]} Changed files
 */
export function rewriteReferences(moves, { root, git = true, dryRun = false, log = () => {} }) {
  const exists = (/** @type {string} */ rel) => existsSync(path.join(root, rel));
  /** @type {Map<string, string>} new path -> old path */
  const movedFrom = new Map([...moves].map(([from, to]) => [to, from]));
  const changed = [];
  for (const file of listTextFiles(root, git)) {
    const content = readFileSync(path.join(root, file), 'utf-8');
    let out = content;
    if (/\.(m|c)?js$/.test(file)) {
      out = rewriteSpecifiers(out, file, movedFrom.get(file), moves, exists);
      if (/^app\/src\/plugins\/[^/]+\/plugin\.js$/.test(file)) out = rewriteTemplateRegistrations(out, file, exists);
    }
    out = rewritePaths(out, moves);
    if (out === content) continue;
    changed.push(file);
    log(`rewrite ${file}`);
    if (!dryRun) writeFileSync(path.join(root, file), out);
  }
  return changed;
}

/**
 * Run the migration.
 * @param {Options & { step?: 'move'|'rewrite'|'all' }} options
 */
export function migrate(options) {
  const { step = 'all' } = options;
  const { moves, pending } = planMoves(options.root);
  if (step !== 'rewrite') applyMoves(pending, options);
  if (step !== 'move') rewriteReferences(moves, options);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  const value = (/** @type {string} */ name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
  const root = path.resolve(value('--root') ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..'));
  const step = /** @type {'move'|'rewrite'|'all'} */ (value('--step') ?? 'all');
  if (!['move', 'rewrite', 'all'].includes(step) || !statSync(root).isDirectory()) {
    console.error('Usage: migrate-plugin-folders.js [--root <dir>] [--step move|rewrite|all] [--no-git] [--dry-run]');
    process.exit(2);
  }
  migrate({ root, step, git: !args.includes('--no-git'), dryRun: args.includes('--dry-run'), log: msg => console.log(msg) });
}

