#!/usr/bin/env node

/**
 * Project-level config overrides in the config plugin: the configuration loaded at startup applies
 * the overrides of the project restored from the session (`state.project`), a project change
 * reloads them, and values read during the reload wait for it (the variant filter of the Model
 * Variant selectbox reads `variant-filter.include` right after the project changes).
 *
 * @testCovers app/src/plugins/config/plugin.js
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>');
global.window = dom.window;
global.document = dom.window.document;
global.HTMLElement = dom.window.HTMLElement;
global.customElements = dom.window.customElements;
global.CustomEvent = dom.window.CustomEvent;
global.Event = dom.window.Event;
global.Node = dom.window.Node;

const { default: PluginManager } = await import('../../../modules/plugin-manager.js');
const { default: StateManager } = await import('../../../modules/state-manager.js');
const { Application } = await import('../../../modules/application.js');
const { default: ConfigPlugin } = await import('../plugin.js');
const { getVariantFilter } = await import('../../../modules/variant-options.js');

const GLOBAL = { 'variant-filter.include': '', 'other': 1 };
/** @type {Record<string, Record<string, any>>} */
const OVERRIDES = { p1: { 'variant-filter.include': '"^grobid.training"' } };

/**
 * Creates the plugin with a stubbed client whose responses resolve when `release()` is called.
 * @param {{project: string|null}} state
 */
function makePlugin(state) {
  const app = new Application(new PluginManager(), new StateManager());
  const plugin = new ConfigPlugin(app.getPluginContext());
  Object.defineProperty(plugin, 'state', { get: () => state, configurable: true });
  /** @type {Array<string|null>} */
  const requests = [];
  /** @type {Array<() => void>} */
  const pending = [];
  const client = {
    apiClient: {
      configList: (/** @type {{project?: string}} */ params) => {
        const project = params.project ?? null;
        requests.push(project);
        return new Promise(resolve => pending.push(() =>
          resolve({ ...GLOBAL, ...(project ? OVERRIDES[project] : {}) })));
      }
    }
  };
  const logger = { debug() {}, info() {}, warn() {}, error() {} };
  /** @type {Record<string, any>} */
  const deps = { client, logger };
  plugin.getDependency = (/** @type {string} */ name) => deps[name];
  const release = () => { while (pending.length) pending.shift()?.(); };
  return { plugin, requests, release };
}

describe('ConfigPlugin project overrides', () => {
  it('applies the overrides of the restored project when loading at startup', async () => {
    const { plugin, requests, release } = makePlugin({ project: 'p1' });
    const loading = plugin.load();
    release();
    await loading;
    assert.deepStrictEqual(requests, ['p1']);
    assert.strictEqual(await plugin.get('variant-filter.include'), '"^grobid.training"');
  });

  it('loads the global config without a project', async () => {
    const { plugin, requests, release } = makePlugin({ project: null });
    const loading = plugin.load();
    release();
    await loading;
    assert.deepStrictEqual(requests, [null]);
    assert.strictEqual(await plugin.get('variant-filter.include'), '');
  });

  it('reloads on a project change, and values read meanwhile wait for the new project', async () => {
    const state = { project: null };
    const { plugin, requests, release } = makePlugin(state);
    const initial = plugin.load();
    release();
    await initial;

    state.project = 'p1';
    const update = plugin.onStateUpdate(['project'], /** @type {any} */ (state));
    // read before the reload has finished, as the variant selectbox does
    const filterPromise = getVariantFilter(plugin);
    release();
    await update;
    const filter = await filterPromise;
    assert.deepStrictEqual(requests, [null, 'p1']);
    assert.deepStrictEqual(filter.include.map(r => r.source), ['^grobid.training']);

    // and back to a collection without project
    state.project = null;
    const back = plugin.onStateUpdate(['project'], /** @type {any} */ (state));
    release();
    await back;
    assert.strictEqual(await plugin.get('variant-filter.include'), '');
  });

  it('does not reload on other state changes', async () => {
    const { plugin, requests, release } = makePlugin({ project: 'p1' });
    const initial = plugin.load();
    release();
    await initial;
    await plugin.onStateUpdate(['xml'], /** @type {any} */ ({ project: 'p1' }));
    assert.deepStrictEqual(requests, ['p1']);
  });
});
