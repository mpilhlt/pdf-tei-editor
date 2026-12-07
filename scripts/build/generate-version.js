#!/usr/bin/env node

/**
 * Generates app/dist/version.js from package.json version
 */

import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { distDir, ensureParent, projectRoot } from './lib/paths.js';

// Read package.json
const packageJson = JSON.parse(readFileSync(join(projectRoot, 'package.json'), 'utf-8'));
const version = packageJson.version || '0.0.0';

// Generate version.js content
const content = `// Auto-generated file - do not edit manually
// This file is created during the build process from package.json
export const version = '${version}';
`;

const outputPath = ensureParent(join(distDir, 'version.js'));
writeFileSync(outputPath, content, 'utf-8');

console.log(`Generated version.js with version ${version}`);
