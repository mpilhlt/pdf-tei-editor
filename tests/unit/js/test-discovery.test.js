/**
 * Unit tests for suffix-based test discovery
 * @testCovers tests/lib/test-discovery.js
 */

import { test, describe, after } from 'node:test';
import assert from 'node:assert';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import {
  classifyTestFile, discoverAllTests, findNamingProblems, legacyKindOf, missingPlugins, namingProblemOf, parseRequiredPlugins,
  partitionByRequiredPlugins, pluginExists, projectRoot,
} from '../../lib/test-discovery.js';

// Built from parts so that the parser does not read the fixtures as annotations of this file
const OPEN = '/' + '**';
const TAG = '@' + 'requiresPlugins';

const tmp = mkdtempSync(join(tmpdir(), 'test-discovery-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

/**
 * @param {string} rel
 * @param {string} [content='']
 * @returns {string} Absolute path
 */
function touch(rel, content = '') {
  const file = join(tmp, rel);
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, content);
  return file;
}

describe('classifyTestFile', () => {
  const cases = [
    ['tests/unit/js/foo.test.js', 'unit'],
    ['app/src/plugins/bookmarks/tests/bookmarks.test.js', 'unit'],
    ['fastapi_app/plugins/dashboard/tests/dashboard.test.js', 'unit'],
    ['tests/api/v1/auth.api.test.js', 'api'],
    ['fastapi_app/plugins/tei_wizard/tests/api/enhancements.api.test.js', 'api'],
    ['fastapi_app/plugins/log_viewer/tests/sse.integration.test.js', 'integration'],
    ['tests/e2e/tests/app-loading.spec.js', 'e2e'],
    ['app/src/plugins/bookmarks/tests/e2e/bookmarks.spec.js', 'e2e'],
    ['tests/unit/fastapi/test_config.py', 'py'],
    ['tests/lib/test-discovery.js', null],
    ['tests/unit/fastapi/conftest.py', null],
    // transition: old names in external plugin directories
    ['pte-plugins/foo/tests/api/bar.test.js', 'api'],
    ['pte-plugins/foo/tests/api/sub/bar.test.js', 'api'],
    ['pte-plugins/foo/tests/integration/bar.test.js', 'integration'],
    ['tests/api/v1/auth.test.js', 'api'],
  ];
  for (const [file, kind] of cases) {
    test(`${file} -> ${kind}`, () => assert.strictEqual(classifyTestFile(/** @type {string} */ (file)), kind));
  }
});

describe('legacyKindOf', () => {
  test('only a tests/api/ or tests/integration/ ancestor counts', () => {
    assert.strictEqual(legacyKindOf('foo/api/bar.test.js'), null);
    assert.strictEqual(legacyKindOf('tests/apis/bar.test.js'), null);
    assert.strictEqual(legacyKindOf('x/tests/integration/bar.test.js'), 'integration');
  });
});

describe('namingProblemOf', () => {
  test('flags old-style names', () => {
    assert.match(namingProblemOf('tests/api/v1/auth.test.js') ?? '', /api\.test\.js/);
    assert.match(namingProblemOf('x/tests/integration/foo.test.js') ?? '', /integration\.test\.js/);
  });
  test('flags API tests outside tests/api/', () => {
    assert.match(namingProblemOf('tests/unit/js/foo.api.test.js') ?? '', /tests\/api/);
  });
  test('accepts the scheme', () => {
    for (const file of ['tests/api/v1/auth.api.test.js', 'tests/unit/js/foo.test.js', 'x/tests/foo.integration.test.js', 'tests/e2e/tests/a.spec.js']) {
      assert.strictEqual(namingProblemOf(file), null, file);
    }
  });
});

describe('discoverAllTests', () => {
  test('finds tests in extra directories by suffix and skips staged copies, fixtures and node_modules', () => {
    touch('ext/plugin_a/tests/a.test.js');
    touch('ext/plugin_a/tests/api/a.api.test.js');
    touch('ext/plugin_a/tests/api/old.test.js');
    touch('ext/plugin_a/tests/e2e/a.spec.js');
    touch('ext/plugin_a/tests/x.integration.test.js');
    touch('ext/plugin_a/tests/plugin--copy.test.js');
    touch('ext/plugin_a/tests/fixtures/f.test.js');
    touch('ext/node_modules/m/m.test.js');
    const result = discoverAllTests([join(tmp, 'ext')]);
    const ext = rel => relative(projectRoot, join(tmp, rel)).replace(/\\/g, '/');
    assert.ok(result.unit.includes(ext('ext/plugin_a/tests/a.test.js')));
    assert.ok(result.api.includes(ext('ext/plugin_a/tests/api/a.api.test.js')));
    assert.ok(result.api.includes(ext('ext/plugin_a/tests/api/old.test.js')));
    assert.ok(result.e2e.includes(ext('ext/plugin_a/tests/e2e/a.spec.js')));
    assert.ok(result.integration.includes(ext('ext/plugin_a/tests/x.integration.test.js')));
    const all = Object.values(result).flat();
    for (const excluded of ['plugin--copy', 'fixtures/f.test.js', 'node_modules']) {
      assert.ok(!all.some(f => f.includes(excluded)), excluded);
    }
  });

  test('finds the project tests', () => {
    const result = discoverAllTests();
    assert.ok(result.unit.includes('tests/unit/js/test-discovery.test.js'));
    assert.ok(result.e2e.some(f => f.startsWith('tests/e2e/tests/')));
    assert.ok(!result.unit.some(f => f.endsWith('.api.test.js') || f.endsWith('.integration.test.js')));
  });
});

describe('@requiresPlugins', () => {
  test('parses JS and Python annotations', () => {
    const js = touch('req/a.test.js', `${OPEN}\n * Test\n * ${TAG} foo, bar\n * ${TAG} baz */\n`);
    assert.deepStrictEqual(parseRequiredPlugins(js), ['foo', 'bar', 'baz']);
    const py = touch('req/test_a.py', `"""\nTest\n${TAG} foo bar\n"""\n`);
    assert.deepStrictEqual(parseRequiredPlugins(py), ['foo', 'bar']);
  });

  test('finds existing plugins and reports missing ones', () => {
    assert.ok(pluginExists('bookmarks'), 'frontend plugin');
    assert.ok(pluginExists('dashboard'), 'backend plugin');
    assert.ok(!pluginExists('no-such-plugin'));
    touch('plugins/sub/ext_plugin/plugin.py');
    assert.ok(pluginExists('ext_plugin', [join(tmp, 'plugins')]), 'plugin in extra directory');

    const file = touch('req/b.test.js', `${OPEN} ${TAG} bookmarks, no-such-plugin */`);
    assert.deepStrictEqual(missingPlugins(file), ['no-such-plugin']);
    const ok = touch('req/c.test.js', `${OPEN} ${TAG} bookmarks */`);
    const { runnable, skipped } = partitionByRequiredPlugins([file, ok]);
    assert.deepStrictEqual(runnable, [ok]);
    assert.deepStrictEqual(skipped, [{ file, missing: ['no-such-plugin'] }]);
  });
});

describe('findNamingProblems', () => {
  test('reports old-style names and names no runner picks up', () => {
    touch('names/p/tests/api/old.test.js');
    touch('names/p/tests/api/new.api.test.js');
    touch('names/p/tests/foo_test.js');
    touch('names/p/tests/foo.test.mjs');
    touch('names/p/tests/test_foo.js');
    touch('names/p/tests/ok.test.js');
    touch('names/p/tests/plugin-tests.js');
    touch('names/p/tests/test_ok.py');
    const problems = findNamingProblems([join(tmp, 'names')]).map(p => p.file.split('/').slice(-2).join('/'));
    assert.deepStrictEqual(problems.sort(), ['api/old.test.js', 'tests/foo.test.mjs', 'tests/foo_test.js', 'tests/test_foo.js']);
  });
});
