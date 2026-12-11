#!/usr/bin/env node

/**
 * The `icons` build step: copy the complete Shoelace (Bootstrap) icon set to app/dist/assets/icons/.
 *
 * All icons are shipped, not only those named in the sources: backend plugins send icon names as
 * endpoint metadata, frontend extensions and code set them at runtime, and plugins installed at
 * runtime are not known at build time. The browser fetches an icon only when it is displayed.
 * In development mode (`?dev`), the icons are loaded from /node_modules/.
 */

import fs from 'fs';
import path from 'path';
import { distDir, projectRoot } from './lib/paths.js';

/** The Shoelace icon directory below node_modules/ */
export const ICONS_SOURCE = '@shoelace-style/shoelace/dist/assets/icons';

/** The icon directory below app/dist/ */
export const ICONS_TARGET = 'assets/icons';

if (import.meta.url === `file://${process.argv[1]}`) {
  const src = path.join(projectRoot, 'node_modules', ICONS_SOURCE);
  const dest = path.join(distDir, ICONS_TARGET);
  if (!fs.existsSync(src)) {
    console.error(`Error: node_modules/${ICONS_SOURCE} not found. Run "npm install" first.`);
    process.exit(1);
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(src, dest, { recursive: true });
  console.log(`Copied ${fs.readdirSync(dest).length} icons to ${path.relative(projectRoot, dest)}`);
}
