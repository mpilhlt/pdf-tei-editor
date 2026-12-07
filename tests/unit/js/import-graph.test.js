/**
 * Unit tests for the import graph used by the smart test runner
 * @testCovers tests/lib/import-graph.js
 */

import { test, describe, after } from 'node:test';
import assert from 'node:assert';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildImportGraph, importSpecifiers, importsOfFile, mapSubpathImport } from '../../lib/import-graph.js';

const root = mkdtempSync(join(tmpdir(), 'import-graph-'));
after(() => rmSync(root, { recursive: true, force: true }));

/**
 * @param {string} rel
 * @param {string} content
 */
function write(rel, content) {
  const file = join(root, rel);
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, content);
}

write('package.json', JSON.stringify({
  type: 'module',
  imports: { '#helpers/*': './tests/lib/*', '#exact': './tests/lib/exact.js' },
}));
write('src/modules/a.js', "import { b } from './b.js';\nexport const a = b;\n");
write('src/modules/b.js', 'export const b = 1;\n');
write('src/modules/dir/index.js', 'export default 1;\n');
write('src/plugins/p.js', "import { a } from '../modules/a';\nimport d from '../modules/dir';\nimport x from 'some-package';\nconst lazy = await import('../modules/b.js');\nconst computed = await import(`./${lazy}.js`);\n/** @import { T } from '../modules/types.js' */\n");
write('tests/lib/helper.js', "import { a } from '../../src/modules/a.js';\nexport const h = a;\n");
write('tests/lib/exact.js', 'export const e = 1;\n');
write('src/plugins/p/tests/p.test.js', "import { h } from '#helpers/helper.js';\nimport { e } from '#exact';\nimport { missing } from '#nope/x.js';\n");

describe('mapSubpathImport', () => {
  const entries = [{ key: '#helpers/*', target: './tests/lib/*' }, { key: '#exact', target: './tests/lib/exact.js' }];
  test('maps wildcard and exact entries', () => {
    assert.strictEqual(mapSubpathImport('#helpers/sub/x.js', entries), 'tests/lib/sub/x.js');
    assert.strictEqual(mapSubpathImport('#exact', entries), 'tests/lib/exact.js');
    assert.strictEqual(mapSubpathImport('#other/x.js', entries), null);
  });
});

describe('importSpecifiers', () => {
  test('returns static and literal dynamic imports, not computed or type-only ones', () => {
    const specifiers = importSpecifiers("import a from './a.js';\nexport { b } from './b.js';\nawait import('./c.js');\nawait import(name);\n");
    assert.deepStrictEqual(specifiers, ['./a.js', './b.js', './c.js']);
  });
});

describe('buildImportGraph', () => {
  test('resolves relative, extensionless, directory and # imports', async () => {
    const { imports, importers } = await buildImportGraph(['src', 'tests'], { root });
    assert.deepStrictEqual([...(imports.get('src/plugins/p.js') ?? [])].sort(),
      ['src/modules/a.js', 'src/modules/b.js', 'src/modules/dir/index.js']);
    assert.deepStrictEqual([...(imports.get('src/plugins/p/tests/p.test.js') ?? [])].sort(),
      ['tests/lib/exact.js', 'tests/lib/helper.js']);
    assert.ok(importers.get('src/modules/a.js')?.has('tests/lib/helper.js'));
    assert.ok(importers.get('tests/lib/helper.js')?.has('src/plugins/p/tests/p.test.js'));
  });

  test('importsOfFile resolves a single file', async () => {
    assert.deepStrictEqual(await importsOfFile(join(root, 'tests/lib/helper.js'), root), ['src/modules/a.js']);
  });
});
