/**
 * Unit tests for the `vendor` build step and the third-party stylesheets of the `css` step
 * @testCovers scripts/build/copy-vendor.js
 * @testCovers scripts/build/generate-css.js
 * @testCovers app/public/bootstrap.js
 */

import { test, describe } from 'node:test';
import assert from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PDFJS_FILES, VENDOR_FILES } from '../../../scripts/build/copy-vendor.js';
import { VENDOR_STYLESHEETS } from '../../../scripts/build/generate-css.js';
import { projectRoot, publicDir } from '../../../scripts/build/lib/paths.js';

describe('vendor files', () => {
  test('the vendor layer of the stylesheet uses files that the vendor step copies', () => {
    for (const { dev, dist } of VENDOR_STYLESHEETS) {
      if (dist.startsWith('third-party/pdfjs/')) {
        const file = dist.slice('third-party/pdfjs/'.length);
        assert.ok(PDFJS_FILES.includes(file), dist);
        assert.strictEqual(dev, `/node_modules/pdfjs-dist/${file}`);
      } else if (dist.startsWith('third-party/')) {
        assert.strictEqual(dev, `/node_modules/${VENDOR_FILES[dist.slice('third-party/'.length)]}`, dist);
      } else {
        // a file of app/public, served at the same path in both modes
        assert.strictEqual(dev, `/${dist}`);
        assert.ok(existsSync(join(publicDir, dist)), dist);
      }
    }
  });

  test('the source files exist in node_modules', () => {
    for (const src of Object.values(VENDOR_FILES)) {
      assert.ok(existsSync(join(projectRoot, 'node_modules', src)), src);
    }
    for (const file of PDFJS_FILES.filter(f => !f.endsWith('.map'))) {
      assert.ok(existsSync(join(projectRoot, 'node_modules', 'pdfjs-dist', file)), file);
    }
  });

  test('pages load the app stylesheet through bootstrap.js, not third-party CSS directly', () => {
    for (const page of ['index.html', 'manual.html', 'guide.html']) {
      const html = readFileSync(join(publicDir, page), 'utf-8');
      assert.match(html, /<link rel="stylesheet" data-stylesheet="app">/, page);
      assert.doesNotMatch(html, /data-vendor=|href="\/?app\.css"/, page);
    }
  });
});
