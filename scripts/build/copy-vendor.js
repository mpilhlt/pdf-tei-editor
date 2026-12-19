#!/usr/bin/env node

/**
 * The `vendor` build step: copy the third-party files that the production build loads from
 * node_modules to app/dist/third-party/. In development mode (`?dev`), the same files are loaded from
 * /node_modules/: the stylesheets through app/src/generated/styles.css (scripts/build/generate-css.js).
 */

import fs from 'fs';
import path from 'path';
import { distDir, projectRoot } from './lib/paths.js';

const nodeModules = path.join(projectRoot, 'node_modules');
const targetDir = path.join(distDir, 'third-party');

/**
 * Single files: path below app/dist/third-party/ → path below node_modules/
 * @type {Record<string, string>}
 */
export const VENDOR_FILES = {
  'light.css': '@shoelace-style/shoelace/dist/themes/light.css',
  'highlight-light.css': 'highlight.js/styles/github.css',
  'github-markdown.css': 'github-markdown-css/github-markdown.css',
  // For backend plugin pages (fastapi_app/lib/plugins/plugin_tools.py, VENDOR_URLS). The served
  // paths keep the DataTables 1.x file names, so that plugin pages do not change with the versions.
  'jquery/jquery.min.js': 'jquery/dist/jquery.min.js',
  'jquery/LICENSE.txt': 'jquery/LICENSE.txt',
  'datatables/jquery.dataTables.min.js': 'datatables.net/js/dataTables.min.js',
  'datatables/jquery.dataTables.min.css': 'datatables.net-dt/css/dataTables.dataTables.min.css',
  'datatables/License.txt': 'datatables.net/License.txt',
};

/** The parts of pdfjs-dist that the PDF viewer loads (see app/src/modules/pdfviewer.js), copied to third-party/pdfjs/ */
export const PDFJS_FILES = [
  'build/pdf.mjs',
  'build/pdf.mjs.map',
  'build/pdf.worker.mjs',
  'build/pdf.worker.mjs.map',
  'web/pdf_viewer.mjs',
  'web/pdf_viewer.mjs.map',
  'web/pdf_viewer.css',
  'LICENSE',
  // Directories; loaded by the worker via the getDocument() asset URLs
  'web/images',
  'wasm',
  'iccs',
  'cmaps',
  'standard_fonts',
];

/**
 * Copy a file or directory, creating the parent directories.
 * @param {string} src
 * @param {string} dest
 */
function copy(src, dest) {
  if (!fs.existsSync(src)) {
    console.error(`Error: ${path.relative(projectRoot, src)} not found. Run "npm install" first.`);
    process.exit(1);
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(src, dest, { recursive: true });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const [dest, src] of Object.entries(VENDOR_FILES)) {
    copy(path.join(nodeModules, src), path.join(targetDir, dest));
  }
  for (const file of PDFJS_FILES) {
    copy(path.join(nodeModules, 'pdfjs-dist', file), path.join(targetDir, 'pdfjs', file));
  }
  console.log(`Copied ${Object.keys(VENDOR_FILES).length} files and PDF.js to ${path.relative(projectRoot, targetDir)}`);
}
