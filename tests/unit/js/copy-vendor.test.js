/**
 * Unit tests for the `vendor` build step and its counterpart in bootstrap.js
 * @testCovers scripts/build/copy-vendor.js
 * @testCovers app/public/bootstrap.js
 */

import { test, describe } from 'node:test';
import assert from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PDFJS_FILES, VENDOR_FILES } from '../../../scripts/build/copy-vendor.js';
import { projectRoot, publicDir } from '../../../scripts/build/lib/paths.js';

describe('vendor files', () => {
  test('bootstrap.js maps the same files to node_modules as the vendor step', () => {
    const bootstrap = readFileSync(join(publicDir, 'bootstrap.js'), 'utf-8');
    const block = bootstrap.match(/const vendorFiles = \{([\s\S]*?)\n\}/);
    assert.ok(block, 'vendorFiles not found in bootstrap.js');
    const mapped = Object.fromEntries([...block[1].matchAll(/'([^']+)':\s*'([^']+)'/g)].map(m => [m[1], m[2]]));
    assert.deepStrictEqual(mapped, { ...VENDOR_FILES, 'pdfjs/': 'pdfjs-dist/' });
  });

  test('the source files exist in node_modules', () => {
    for (const src of Object.values(VENDOR_FILES)) {
      assert.ok(existsSync(join(projectRoot, 'node_modules', src)), src);
    }
    for (const file of PDFJS_FILES.filter(f => !f.endsWith('.map'))) {
      assert.ok(existsSync(join(projectRoot, 'node_modules', 'pdfjs-dist', file)), file);
    }
  });

  test('pages declare third-party stylesheets that bootstrap.js knows', () => {
    for (const page of ['index.html', 'manual.html', 'guide.html']) {
      const html = readFileSync(join(publicDir, page), 'utf-8');
      for (const m of html.matchAll(/data-vendor="([^"]+)"/g)) {
        assert.ok(m[1] in VENDOR_FILES, `${page}: ${m[1]}`);
      }
    }
  });
});
