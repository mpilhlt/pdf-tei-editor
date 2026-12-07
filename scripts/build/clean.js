#!/usr/bin/env node

/**
 * The `clean` build step: delete the build output (app/dist/) and the generated files
 * (app/src/generated/), and the generated files of the layout before #1113 phase 4, which
 * would otherwise remain as untracked files in existing checkouts.
 */

import fs from 'fs';
import path from 'path';
import { distDir, generatedDir, projectRoot } from './lib/paths.js';

const LEGACY = [
  ...['app.js', 'manual.js', 'guide.js', 'templates.json', 'version.js', 'sandbox-client.js', 'assets', 'pdfjs', 'importmap.json', 'highlight.js']
    .map(name => `app/web/${name}`),
  'app/src/plugin-registry.js',
  'app/src/module-registry.js',
  'app/src/plugin-deps.json',
];

for (const dir of [distDir, generatedDir, ...LEGACY.map(p => path.join(projectRoot, p))]) {
  if (fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true, force: true });
    console.log(`Deleted ${path.relative(projectRoot, dir)}`);
  }
}

// app/web held only generated files besides the moved static files
const legacyWeb = path.join(projectRoot, 'app', 'web');
if (fs.existsSync(legacyWeb) && fs.readdirSync(legacyWeb).length === 0) fs.rmdirSync(legacyWeb);
