/**
 * Unit tests for the `vendor` build step and the third-party stylesheets of the `css` step
 * @testCovers scripts/build/copy-vendor.js
 * @testCovers scripts/build/generate-css.js
 * @testCovers app/public/bootstrap.js
 * @testCovers fastapi_app/lib/plugins/plugin_tools.py
 */

import { test, describe } from 'node:test';
import assert from 'node:assert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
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

  test('backend and plugin pages reference third-party files that the vendor step copies', () => {
    /** @type {string[]} */
    const urls = [];
    /** @param {string} dir */
    const scan = dir => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) {
          if (!['__pycache__', 'tests'].includes(entry.name)) scan(path);
        } else if (['.py', '.html', '.js'].some(ext => entry.name.endsWith(ext))) {
          for (const m of readFileSync(path, 'utf-8').matchAll(/"\/third-party\/([^"]+)"/g)) {
            urls.push(`${relative(projectRoot, path)}: ${m[1]}`);
          }
        }
      }
    };
    scan(join(projectRoot, 'fastapi_app'));
    // at least VENDOR_URLS in plugin_tools.py
    assert.ok(urls.some(u => u.startsWith('fastapi_app/lib/plugins/plugin_tools.py')), urls.join(', '));
    for (const url of urls) {
      assert.ok(url.split(': ')[1] in VENDOR_FILES, url);
    }
  });

  test('shipped files do not load scripts or stylesheets from public CDNs', () => {
    const cdn = /https?:\/\/(cdn\.|code\.jquery\.com|unpkg\.com|cdnjs\.|esm\.sh|ajax\.googleapis\.com|fonts\.googleapis\.com)/;
    const extensions = ['.py', '.js', '.mjs', '.html', '.css'];
    /** @type {string[]} */
    const offenders = [];
    /** @param {string} dir */
    const scan = dir => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) {
          if (!['node_modules', '__pycache__', 'generated', 'tests'].includes(entry.name)) scan(path);
        } else if (extensions.some(ext => entry.name.endsWith(ext)) && cdn.test(readFileSync(path, 'utf-8'))) {
          offenders.push(relative(projectRoot, path));
        }
      }
    };
    for (const dir of ['app/src', 'app/public', 'fastapi_app', 'bin']) {
      scan(join(projectRoot, dir));
    }
    assert.deepStrictEqual(offenders, [], 'vendor these files with scripts/build/copy-vendor.js (see VENDOR_URLS in plugin_tools.py)');
  });

  test('pages load the app stylesheet through bootstrap.js, not third-party CSS directly', () => {
    for (const page of ['index.html', 'manual.html', 'guide.html']) {
      const html = readFileSync(join(publicDir, page), 'utf-8');
      assert.match(html, /<link rel="stylesheet" data-stylesheet="app">/, page);
      assert.doesNotMatch(html, /data-vendor=|href="\/?app\.css"/, page);
    }
  });
});
