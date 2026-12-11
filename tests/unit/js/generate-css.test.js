/**
 * Unit tests for the `css` build step (#1113 phase 9): pieces by layer, the development entry and
 * the production bundle.
 * @testCovers scripts/build/generate-css.js
 */

import { test, describe } from 'node:test';
import assert from 'node:assert';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { collectStylesheets, renderBundle, renderDevEntry } from '../../../scripts/build/generate-css.js';

const FILES = {
  'css/base.css': 'body { margin: 0; }',
  'css/toolbar.css': 'tool-bar { height: 1px; }',
  'css/codemirror.override.css': '.cm-tooltip { max-width: 1px; }',
  'plugins/zeta/zeta.css': '.zeta { color: red; }',
  'plugins/alpha/alpha.css': '.alpha { color: blue; }',
  'plugins/alpha/alpha.override.css': '.cm-alpha { color: green; }',
  'plugins/alpha/tests/fixture.css': '.never { color: black; }',
};

describe('generate-css', () => {
  const root = mkdtempSync(join(tmpdir(), 'generate-css-'));
  for (const [file, content] of Object.entries(FILES)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), content);
  }
  const sheets = collectStylesheets(root);

  test('collects the pieces by layer, overrides last, plugin tests skipped', () => {
    assert.deepStrictEqual(sheets, {
      base: ['css/base.css'],
      components: ['css/toolbar.css'],
      plugins: ['plugins/alpha/alpha.css', 'plugins/zeta/zeta.css'],
      overrides: ['css/codemirror.override.css', 'plugins/alpha/alpha.override.css'],
    });
  });

  test('the development entry imports the pieces into their layers', () => {
    const entry = renderDevEntry(sheets);
    const lines = entry.split('\n');
    assert.strictEqual(lines[1], '@layer base, vendor, components, plugins, extensions;');
    assert.match(entry, /@import url\("\/node_modules\/@shoelace-style\/shoelace\/dist\/themes\/light\.css"\) layer\(vendor\);/);
    assert.ok(entry.indexOf('../css/base.css") layer(base)') < entry.indexOf('../css/toolbar.css") layer(components)'));
    assert.match(entry, /@import url\("\.\.\/plugins\/alpha\/alpha\.override\.css"\);\n/);
  });

  test('the bundle wraps the pieces in their layers and keeps the vendor imports first', () => {
    const bundle = renderBundle(sheets, rel => readFileSync(join(root, rel), 'utf-8'));
    assert.match(bundle, /^\/\*.*\*\/\n@layer base, vendor, components, plugins, extensions;\n@import url\("third-party\/github-markdown\.css"\) layer\(vendor\);/);
    assert.match(bundle, /@layer plugins \{\n\.alpha \{ color: blue; \}\n\}/);
    assert.match(bundle, /\(unlayered override\) \*\/\n\.cm-alpha \{ color: green; \}/);
    assert.doesNotMatch(bundle, /\.never/);
    assert.throws(() => renderBundle({ ...sheets, base: ['x.css'] }, () => '@import url(y.css);'), /@import is not supported/);
  });

  test.after(() => rmSync(root, { recursive: true, force: true }));
});
