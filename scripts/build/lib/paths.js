/**
 * The directories of the frontend layout (see docs/code-assistant/architecture-frontend.md)
 *
 * - `app/src`: hand-written source, served under `/src` in development mode, not shipped
 * - `app/src/generated`: written by `npm run generate` (and `npm run build`), gitignored
 * - `app/public`: committed static files, served at `/`
 * - `app/dist`: written by `npm run build`, gitignored, served at `/` over `app/public`
 */

import { mkdirSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

export const projectRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const appDir = path.join(projectRoot, 'app');
export const srcDir = path.join(appDir, 'src');
export const generatedDir = path.join(srcDir, 'generated');
export const publicDir = path.join(appDir, 'public');
export const distDir = path.join(appDir, 'dist');

/**
 * Create the directory of an output file.
 * @param {string} file - Absolute path of the file
 * @returns {string} The file
 */
export function ensureParent(file) {
  mkdirSync(path.dirname(file), { recursive: true });
  return file;
}
