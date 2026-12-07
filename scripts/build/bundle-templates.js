#!/usr/bin/env node

/**
 * Template Bundling Script
 *
 * Statically analyzes the JavaScript files in app/src to find registerTemplate() calls
 * and writes app/dist/templates.json with template ID -> HTML content mappings. This
 * allows templates to be bundled for production while maintaining dynamic loading in
 * development mode (see registerTemplate() in app/src/modules/ui-system.js).
 *
 * Recognized calls, with literal arguments only:
 *   registerTemplate('id', 'file.html')                              app/src/templates/file.html
 *   registerTemplate('id', '/path/file.html')                        app/src/path/file.html
 *   registerTemplate('id', '<div>...</div>')                         literal HTML
 *   registerTemplate('id', new URL('./file.html', import.meta.url))  relative to the calling file
 *
 * The tests of plugins (app/src/plugins/<name>/tests/) and app/src/generated are not scanned.
 * Template IDs must be unique: a second registration of an ID is an error.
 */

import { readFile, writeFile } from 'fs/promises';
import { join, dirname, relative, resolve } from 'path';
import { fileURLToPath } from 'url';
import { listSourceFiles } from './lib/plugin-files.js';
import { distDir, ensureParent, projectRoot, srcDir } from './lib/paths.js';

/**
 * @typedef {object} TemplateRegistration
 * @property {string} id - Template ID
 * @property {string} pathOrHtml - The literal: a path or HTML, or for `kind: 'url'` a URL relative to the source file
 * @property {'string'|'url'} kind - Whether the template was given as a string or as `new URL(..., import.meta.url)`
 * @property {string} sourceFile - Absolute path of the file with the call
 */

/**
 * A string literal in quotes, as the groups n (quote) and n + 1 (content).
 * @param {number} n - Number of the quote group
 * @returns {string}
 */
const string = n => `(['"\x60])((?:(?!\\${n}).)+)\\${n}`;
/** registerTemplate('id', 'path or html') */
const STRING_CALL = new RegExp(String.raw`registerTemplate\s*\(\s*${string(1)}\s*,\s*${string(3)}\s*,?\s*\)`, 'gs');
/** registerTemplate('id', new URL('relative path', import.meta.url)) */
const URL_CALL = new RegExp(String.raw`registerTemplate\s*\(\s*${string(1)}\s*,\s*new\s+URL\s*\(\s*${string(3)}\s*,\s*import\.meta\.url\s*,?\s*\)\s*,?\s*\)`, 'gs');

/**
 * Finds the registerTemplate() calls in a source text.
 * @param {string} content - JavaScript source
 * @param {string} sourceFile - Absolute path of the file
 * @returns {TemplateRegistration[]} In source order
 */
export function parseTemplateRegistrations(content, sourceFile) {
  /** @type {Array<TemplateRegistration & {index: number}>} */
  const found = [];
  for (const m of content.matchAll(STRING_CALL)) {
    found.push({ id: m[2], pathOrHtml: m[4], kind: 'string', sourceFile, index: m.index ?? 0 });
  }
  for (const m of content.matchAll(URL_CALL)) {
    found.push({ id: m[2], pathOrHtml: m[4], kind: 'url', sourceFile, index: m.index ?? 0 });
  }
  return found.sort((a, b) => a.index - b.index).map(({ index, ...registration }) => registration);
}

/**
 * Resolves the template file of a registration.
 * @param {TemplateRegistration} registration
 * @param {string} appSrcDir - Absolute path of app/src
 * @returns {string} Absolute path
 */
export function resolveTemplatePath({ pathOrHtml, kind, sourceFile }, appSrcDir) {
  if (kind === 'url' && !pathOrHtml.startsWith('/')) {
    // a URL relative to the module, e.g. './popup.html'
    return resolve(dirname(sourceFile), pathOrHtml);
  }
  if (pathOrHtml.startsWith('/')) {
    // a URL path: app/src is served under /src in development mode
    return join(appSrcDir, pathOrHtml.replace(/^\/(src\/)?/, ''));
  }
  return join(appSrcDir, 'templates', pathOrHtml);
}

/**
 * Collects the templates of all registerTemplate() calls below app/src.
 * @param {{appSrcDir?: string, log?: (message: string) => void}} [options]
 * @returns {Promise<{templates: Record<string, string>, errors: string[]}>}
 */
export async function collectTemplates({ appSrcDir = srcDir, log = () => {} } = {}) {
  const root = dirname(dirname(appSrcDir));
  const files = listSourceFiles(appSrcDir, ['.js', '.mjs']);
  log(`Found ${files.length} JavaScript files to analyze`);

  /** @type {TemplateRegistration[]} */
  const registrations = [];
  for (const file of files) {
    registrations.push(...parseTemplateRegistrations(await readFile(file, 'utf8'), file));
  }
  log(`Found ${registrations.length} template registrations`);

  /** @type {Record<string, string>} */
  const templates = {};
  /** @type {Record<string, string>} template ID -> file with the first registration */
  const registeredIn = {};
  /** @type {string[]} */
  const errors = [];
  for (const registration of registrations) {
    const { id, pathOrHtml, kind, sourceFile } = registration;
    const source = relative(root, sourceFile);
    if (id in registeredIn) {
      errors.push(`Template ID '${id}' is registered twice: in ${registeredIn[id]} and in ${source}`);
      continue;
    }
    registeredIn[id] = source;
    if (kind === 'string' && pathOrHtml.trim().startsWith('<')) {
      templates[id] = pathOrHtml.trim();
      log(`  ✓ ${id}: literal HTML (${templates[id].length} chars)`);
      continue;
    }
    const templatePath = resolveTemplatePath(registration, appSrcDir);
    try {
      templates[id] = (await readFile(templatePath, 'utf8')).trim();
      log(`  ✓ ${id}: ${relative(root, templatePath)} (${templates[id].length} chars)`);
    } catch (error) {
      errors.push(`Failed to load template '${id}' registered in ${source} from ${relative(root, templatePath)}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { templates, errors };
}

/**
 * Analyzes the templates and writes app/dist/templates.json.
 * @returns {Promise<void>}
 */
export async function main() {
  console.log('🔍 Analyzing template registrations...');
  const { templates, errors } = await collectTemplates({ log: message => console.log(message) });

  if (errors.length > 0) {
    console.error(`\n❌ ${errors.length} error(s) occurred:`);
    errors.forEach(error => console.error(`   ${error}`));
    process.exit(1);
  }

  const outputPath = ensureParent(join(distDir, 'templates.json'));
  await writeFile(outputPath, JSON.stringify(templates, null, 2), 'utf8');
  console.log(`\n📦 Generated templates.json with ${Object.keys(templates).length} templates`);
  console.log(`   Output: ${relative(projectRoot, outputPath)}`);
}

// Run the script if called directly
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error('Fatal error:', error);
    process.exit(1);
  });
}
