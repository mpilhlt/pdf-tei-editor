#!/usr/bin/env node

/**
 * Unit tests for the inference-settings plugin (shared default LLM model).
 * @testCovers app/src/plugins/inference-settings.js
 */

import { describe, it, beforeEach, mock } from 'node:test';
import assert from 'node:assert';
import { JSDOM } from 'jsdom';

// Set up jsdom globals for the DOM the plugin builds (sl-menu / sl-menu-item
// / sl-tooltip / sl-icon are unregistered custom elements under jsdom - they
// behave as plain HTMLElement, which is enough to assert structure/attributes).
const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>');
global.window = dom.window;
global.document = dom.window.document;

// UIStorage defaults to the global `localStorage` binding. jsdom only
// provides window.localStorage when constructed with a `url` option, so
// stub the global directly instead - same pattern as
// tests/unit/js/ui-storage-plugin-integration.test.js.
global.localStorage = (() => {
  const store = {};
  return {
    getItem: (key) => store[key] ?? null,
    setItem: (key, value) => { store[key] = value; },
    removeItem: (key) => { delete store[key]; },
    clear: () => { Object.keys(store).forEach(k => delete store[k]); }
  };
})();

global.sessionStorage = (() => {
  const store = {};
  return {
    getItem: (key) => store[key] ?? null,
    setItem: (key, value) => { store[key] = String(value); },
    removeItem: (key) => { delete store[key]; },
    clear: () => { Object.keys(store).forEach(k => delete store[k]); }
  };
})();

// notify()'s real implementation instantiates Shoelace's SlAlert and calls
// .toast(), which under jsdom leaves a dangling promise (waiting on a CSS
// transitionend event that jsdom never fires) - stub it, following the
// precedent in config-editor-masked-value.test.js.
const notifyCalls = [];
mock.module('../../../app/src/modules/sl-utils.js', {
  namedExports: {
    notify: (...args) => { notifyCalls.push(args); }
  }
});

const { default: PluginManager } = await import('../../../app/src/modules/plugin-manager.js');
const { default: StateManager } = await import('../../../app/src/modules/state-manager.js');
const { Application } = await import('../../../app/src/modules/application.js');
const { InferenceSettingsPlugin } = await import('../../../app/src/plugins/inference-settings.js');

/** @returns {InstanceType<typeof InferenceSettingsPlugin>} */
function makePlugin() {
  const app = new Application(new PluginManager(), new StateManager());
  const ctx = app.getPluginContext();
  const plugin = new InferenceSettingsPlugin(ctx);
  // most tests run as a logged-in user; unauthenticated ones override this
  Object.defineProperty(plugin, 'state', { get: () => ({ sessionId: 'test-session' }), configurable: true });
  return plugin;
}

/**
 * Let any pending microtask chains (e.g. start()'s fire-and-forget
 * _refresh() call) settle before asserting on their result. A macrotask
 * tick (setImmediate) drains the whole microtask queue first, which is
 * more robust than counting await hops through internal implementation
 * details.
 * @returns {Promise<void>}
 */
function flushMicrotasks() {
  return new Promise((resolve) => setImmediate(resolve));
}

// Every test in this file shares the module-level global.localStorage stub
// (UIStorage's persistence layer), so a selection persisted by one test
// (setDefaultModel/_onSelect/a submenu 'sl-select' dispatch) would otherwise
// leak into unrelated later tests - previously invisible because the menu
// item's label was static, but now that it reflects the stored default
// (_updateMenuItemLabel()), a leaked selection changes what later tests see.
beforeEach(() => { global.localStorage.clear(); global.sessionStorage.clear(); });

describe('InferenceSettingsPlugin construction', () => {
  it('has the expected name and dependencies', () => {
    const plugin = makePlugin();
    assert.strictEqual(plugin.name, 'inference-settings');
    assert.deepStrictEqual(plugin.deps, ['client', 'tools', 'api-keys', 'dialog']);
  });
});

describe('InferenceSettingsPlugin copy model id button', () => {
  beforeEach(() => { notifyCalls.length = 0; });

  const provider = { id: 'kisski', label: 'KISSKI', models: [] };
  const model = { id: 'gemma-3-27b-it', label: 'Gemma 3', capabilities: ['chat'], status: null };

  it('is not shown to non-admins', () => {
    const plugin = makePlugin();
    plugin._isAdmin = () => false;
    const item = plugin._buildModelItem(provider, model, null);
    assert.strictEqual(item.querySelector('.inference-copy-model-id'), null);
  });

  it('is shown to admins in the suffix slot, carrying the full provider/model id', () => {
    const plugin = makePlugin();
    plugin._isAdmin = () => true;
    const item = plugin._buildModelItem(provider, model, null);
    const button = item.querySelector('.inference-copy-model-id');
    assert.ok(button);
    assert.strictEqual(button.slot, 'suffix');
    assert.strictEqual(button.name, 'clipboard');
    assert.strictEqual(button.dataset.copyModelId, 'kisski/gemma-3-27b-it');
    assert.strictEqual(item.textContent, 'Gemma 3');
  });

  it('copies the id without letting the click reach the menu', async () => {
    const plugin = makePlugin();
    plugin._isAdmin = () => true;
    const writeText = mock.fn(async () => {});
    Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText } }, configurable: true });
    const menu = document.createElement('sl-menu');
    const onMenuClick = mock.fn();
    menu.addEventListener('click', onMenuClick);
    const item = plugin._buildModelItem(provider, model, null);
    menu.appendChild(item);
    item.querySelector('.inference-copy-model-id').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    await flushMicrotasks();
    assert.strictEqual(onMenuClick.mock.callCount(), 0);
    assert.deepStrictEqual(writeText.mock.calls[0].arguments, ['kisski/gemma-3-27b-it']);
    assert.match(notifyCalls[0][0], /kisski\/gemma-3-27b-it/);
  });
});

describe('InferenceSettingsPlugin vision icon', () => {
  const provider = { id: 'kisski', label: 'KISSKI', models: [] };

  it('marks models that accept images', () => {
    const plugin = makePlugin();
    plugin._isAdmin = () => false;
    const item = plugin._buildModelItem(provider, { id: 'qwen-vl', label: 'Qwen VL', capabilities: ['chat', 'vision'], status: null }, null);
    const icon = item.querySelector('[data-test-id="inference-model-vision"]');
    assert.ok(icon);
    assert.strictEqual(icon.getAttribute('name'), 'eye');
    assert.strictEqual(icon.parentElement.slot, 'suffix');
    assert.strictEqual(item.textContent, 'Qwen VL');
  });

  it('shows no icon for text-only models', () => {
    const plugin = makePlugin();
    plugin._isAdmin = () => false;
    const item = plugin._buildModelItem(provider, { id: 'gemma-3', label: 'Gemma 3', capabilities: ['chat'], status: null }, null);
    assert.strictEqual(item.querySelector('[data-test-id="inference-model-vision"]'), null);
  });
});

describe('InferenceSettingsPlugin admin confirmation', () => {
  beforeEach(() => { notifyCalls.length = 0; });

  /**
   * @param {boolean} confirmed
   */
  function makeAdminPlugin(confirmed) {
    const plugin = makePlugin();
    plugin._submenu = document.createElement('sl-menu');
    const providers = [{ id: 'kisski', label: 'KISSKI', models: [{ id: 'gemma-3', label: 'Gemma 3', capabilities: ['chat'], status: null }] }];
    plugin._providers = providers;
    plugin._populateSubmenu(providers);
    plugin._isAdmin = () => true;
    const confirm = mock.fn(async () => confirmed);
    const llmUpdateDefaultModel = mock.fn(async () => {});
    plugin.getDependency = (name) => {
      if (name === 'dialog') return { confirm };
      if (name === 'client') return { apiClient: { llmUpdateDefaultModel } };
      return undefined;
    };
    return { plugin, confirm, llmUpdateDefaultModel, item: plugin._submenu.querySelector('sl-menu-item') };
  }

  it('asks before setting the default for all users and sets it when confirmed', async () => {
    const { plugin, confirm, llmUpdateDefaultModel, item } = makeAdminPlugin(true);

    await plugin._onSelect({ detail: { item } });

    assert.strictEqual(confirm.mock.calls[0].arguments[0], 'Set KISSKI/Gemma 3 as default model for all users?');
    assert.deepStrictEqual(llmUpdateDefaultModel.mock.calls[0].arguments[0], { provider_id: 'kisski', model_id: 'gemma-3' });
    assert.strictEqual(notifyCalls[0][0], 'Default inference model is now: KISSKI/Gemma 3');
  });

  it('leaves the default unchanged when cancelled', async () => {
    const { plugin, llmUpdateDefaultModel, item } = makeAdminPlugin(false);

    await plugin._onSelect({ detail: { item } });

    assert.strictEqual(llmUpdateDefaultModel.mock.calls.length, 0);
    assert.strictEqual(notifyCalls.length, 0);
    assert.strictEqual(item.checked, false);
  });
});

describe('InferenceSettingsPlugin.getDefaultModel/setDefaultModel', () => {
  beforeEach(() => { global.localStorage.clear(); });

  it('returns null when nothing has been selected yet', () => {
    const plugin = makePlugin();
    assert.strictEqual(plugin.getDefaultModel(), null);
  });

  it('persists a selection and returns it once a matching provider/model is cached', () => {
    const plugin = makePlugin();
    plugin._providers = [{
      id: 'kisski', label: 'KISSKI',
      models: [{ id: 'gemma-3', label: 'Gemma 3', capabilities: ['chat'], status: null }]
    }];
    plugin.setSessionModel('kisski', 'gemma-3');
    assert.deepStrictEqual(plugin.getDefaultModel(), { providerId: 'kisski', modelId: 'gemma-3' });
  });

  it('falls back to null when the stored default no longer matches an available provider/model', () => {
    const plugin = makePlugin();
    plugin._providers = [{
      id: 'kisski', label: 'KISSKI',
      models: [{ id: 'gemma-3', label: 'Gemma 3', capabilities: ['chat'], status: null }]
    }];
    plugin.setSessionModel('kisski', 'gemma-3');
    plugin._providers = []; // provider no longer present on the next fetch
    assert.strictEqual(plugin.getDefaultModel(), null);
  });

  it('falls back to null when the provider is still present but the model id is not', () => {
    const plugin = makePlugin();
    plugin._providers = [{
      id: 'kisski', label: 'KISSKI',
      models: [{ id: 'gemma-3', label: 'Gemma 3', capabilities: ['chat'], status: null }]
    }];
    plugin.setSessionModel('kisski', 'gemma-3');
    plugin._providers = [{ id: 'kisski', label: 'KISSKI', models: [] }]; // model removed
    assert.strictEqual(plugin.getDefaultModel(), null);
  });

  it('setDefaultModel does not throw when no submenu has been built yet', () => {
    const plugin = makePlugin();
    assert.doesNotThrow(() => plugin.setSessionModel('kisski', 'gemma-3'));
  });
});

describe('InferenceSettingsPlugin.getModelLabel', () => {
  it('returns "<provider label>/<model label>" for a known pair', () => {
    const plugin = makePlugin();
    plugin._providers = [{
      id: 'kisski', label: 'KISSKI',
      models: [{ id: 'gemma-3', label: 'Gemma 3', capabilities: ['chat'], status: null }]
    }];
    assert.strictEqual(plugin.getModelLabel('kisski', 'gemma-3'), 'KISSKI/Gemma 3');
  });

  it('falls back to the raw ids for an unknown pair', () => {
    const plugin = makePlugin();
    assert.strictEqual(plugin.getModelLabel('kisski', 'gemma-3'), 'kisski/gemma-3');
  });
});

describe('InferenceSettingsPlugin.getModels', () => {
  const kisski = {
    id: 'kisski', label: 'KISSKI', models: [
      { id: 'gemma-3', label: 'Gemma 3', capabilities: ['chat'], status: null },
      { id: 'llama-3', label: 'Llama 3', capabilities: ['chat'], status: null },
    ]
  };
  const anthropic = {
    id: 'anthropic', label: 'Anthropic', models: [
      { id: 'opus', label: 'Opus', capabilities: ['chat'], status: null },
    ]
  };

  /** @param {Array<object>} providers */
  function stubFetch(plugin, providers) {
    plugin.getDependency = (name) => {
      if (name === 'client') return { apiClient: {
        llmProviders: async () => providers,
        llmListDefaultModel: async () => null,
      } };
      throw new Error(`unexpected dependency: ${name}`);
    };
  }

  it('returns an empty list before the first fetch', () => {
    const plugin = makePlugin();
    assert.deepStrictEqual(plugin.getModels(), []);
  });

  it('flattens the fetched models in provider order, with labels from getModelLabel', async () => {
    const plugin = makePlugin();
    stubFetch(plugin, [kisski, { id: 'google', label: 'Google Gemini', models: [] }, anthropic]);
    await plugin._refresh();
    assert.deepStrictEqual(plugin.getModels(), [
      { providerId: 'kisski', modelId: 'gemma-3', label: 'KISSKI/Gemma 3' },
      { providerId: 'kisski', modelId: 'llama-3', label: 'KISSKI/Llama 3' },
      { providerId: 'anthropic', modelId: 'opus', label: 'Anthropic/Opus' },
    ]);
  });

  it('reflects the list of a later refresh', async () => {
    const plugin = makePlugin();
    stubFetch(plugin, [kisski, anthropic]);
    await plugin._refresh();
    stubFetch(plugin, [{ ...kisski, models: [kisski.models[1]] }]);
    await plugin._refresh();
    assert.deepStrictEqual(plugin.getModels(), [
      { providerId: 'kisski', modelId: 'llama-3', label: 'KISSKI/Llama 3' },
    ]);
  });
});

describe('InferenceSettingsPlugin._buildModelItem', () => {
  it('builds a checkbox item with provider/model data attributes', () => {
    const plugin = makePlugin();
    const provider = { id: 'kisski', label: 'KISSKI', models: [] };
    const model = { id: 'gemma-3', label: 'Gemma 3', capabilities: ['chat'], status: null };
    const item = plugin._buildModelItem(provider, model, null);
    assert.strictEqual(item.tagName.toLowerCase(), 'sl-menu-item');
    assert.strictEqual(item.type, 'checkbox');
    assert.strictEqual(item.textContent, 'Gemma 3');
    assert.strictEqual(item.dataset.providerId, 'kisski');
    assert.strictEqual(item.dataset.modelId, 'gemma-3');
    assert.strictEqual(item.checked, false);
  });

  it('checks the item matching the current default', () => {
    const plugin = makePlugin();
    const provider = { id: 'kisski', label: 'KISSKI', models: [] };
    const model = { id: 'gemma-3', label: 'Gemma 3', capabilities: ['chat'], status: null };
    const item = plugin._buildModelItem(provider, model, { providerId: 'kisski', modelId: 'gemma-3' });
    assert.strictEqual(item.checked, true);
  });

  it('does not check an item that does not match the current default', () => {
    const plugin = makePlugin();
    const provider = { id: 'kisski', label: 'KISSKI', models: [] };
    const model = { id: 'gemma-3', label: 'Gemma 3', capabilities: ['chat'], status: null };
    const item = plugin._buildModelItem(provider, model, { providerId: 'kisski', modelId: 'other-model' });
    assert.strictEqual(item.checked, false);
  });

  it('adds no tooltip when status is null', () => {
    const plugin = makePlugin();
    const provider = { id: 'kisski', label: 'KISSKI', models: [] };
    const model = { id: 'gemma-3', label: 'Gemma 3', capabilities: ['chat'], status: null };
    const item = plugin._buildModelItem(provider, model, null);
    assert.strictEqual(item.querySelector('sl-tooltip'), null);
  });

  it('adds no tooltip when status.availability is "available"', () => {
    const plugin = makePlugin();
    const provider = { id: 'kisski', label: 'KISSKI', models: [] };
    const model = {
      id: 'gemma-3', label: 'Gemma 3', capabilities: ['chat'],
      status: { availability: 'available', detail: 'demand: 0' }
    };
    const item = plugin._buildModelItem(provider, model, null);
    assert.strictEqual(item.querySelector('sl-tooltip'), null);
  });

  it('adds a warning tooltip+icon when status.availability is "busy"', () => {
    const plugin = makePlugin();
    const provider = { id: 'kisski', label: 'KISSKI', models: [] };
    const model = {
      id: 'gemma-3', label: 'Gemma 3', capabilities: ['chat'],
      status: { availability: 'busy', detail: 'demand: 3' }
    };
    const item = plugin._buildModelItem(provider, model, null);
    const tooltip = item.querySelector('sl-tooltip');
    assert.ok(tooltip, 'expected an sl-tooltip child');
    assert.strictEqual(tooltip.slot, 'suffix');
    assert.match(tooltip.content, /currently busy/);
    assert.match(tooltip.content, /demand: 3/);
    const icon = tooltip.querySelector('sl-icon');
    assert.ok(icon, 'expected an sl-icon inside the tooltip');
    assert.strictEqual(icon.name, 'exclamation-triangle');
  });

  it('adds a warning tooltip when status.availability is "very_busy"', () => {
    const plugin = makePlugin();
    const provider = { id: 'kisski', label: 'KISSKI', models: [] };
    const model = {
      id: 'gemma-3', label: 'Gemma 3', capabilities: ['chat'],
      status: { availability: 'very_busy', detail: 'demand: 9' }
    };
    const item = plugin._buildModelItem(provider, model, null);
    const tooltip = item.querySelector('sl-tooltip');
    assert.ok(tooltip);
    assert.match(tooltip.content, /currently very busy/);
  });
});

describe('InferenceSettingsPlugin._populateSubmenu', () => {
  it('renders one <small> label plus one item per model, grouped by provider', () => {
    const plugin = makePlugin();
    plugin._submenu = document.createElement('sl-menu');
    const providers = [{
      id: 'kisski', label: 'KISSKI', models: [
        { id: 'gemma-3', label: 'Gemma 3', capabilities: ['chat'], status: null },
        { id: 'llama-3', label: 'Llama 3', capabilities: ['chat'], status: null },
      ]
    }];
    plugin._populateSubmenu(providers);
    const children = [...plugin._submenu.children];
    assert.strictEqual(children.length, 3);
    assert.strictEqual(children[0].tagName.toLowerCase(), 'small');
    assert.strictEqual(children[0].textContent, 'KISSKI');
    assert.strictEqual(children[1].textContent, 'Gemma 3');
    assert.strictEqual(children[2].textContent, 'Llama 3');
  });

  it('offers to add the API key of a provider that needs one', () => {
    const plugin = makePlugin();
    plugin._submenu = document.createElement('sl-menu');
    plugin._populateSubmenu([{ id: 'anthropic', label: 'Anthropic Claude', models: [], key_required: true, secret_service: 'anthropic' }]);
    const children = [...plugin._submenu.children];
    assert.strictEqual(children.length, 2);
    assert.strictEqual(children[0].textContent, 'Anthropic Claude');
    assert.strictEqual(children[1].dataset.secretService, 'anthropic');
  });

  it('shows the error of a provider whose models could not be listed, linked to its key', () => {
    const plugin = makePlugin();
    plugin._submenu = document.createElement('sl-menu');
    plugin._populateSubmenu([{ id: 'kisski', label: 'KISSKI', models: [], secret_service: 'kisski', error: 'Could not list models: 401' }]);
    const children = [...plugin._submenu.children];
    assert.strictEqual(children.length, 2);
    assert.strictEqual(children[0].textContent, 'KISSKI');
    assert.strictEqual(children[1].dataset.secretService, 'kisski');
    assert.strictEqual(children[1].title, 'Could not list models: 401');
  });

  it('shows a disabled error entry for a provider without user keys', () => {
    const plugin = makePlugin();
    plugin._submenu = document.createElement('sl-menu');
    plugin._populateSubmenu([{ id: 'p', label: 'P', models: [], secret_service: null, error: 'Could not list models: timeout' }]);
    const item = /** @type {any} */ (plugin._submenu.children[1]);
    assert.strictEqual(item.disabled, true);
    assert.strictEqual(item.dataset.secretService, undefined);
  });

  it('clears previous contents on repeated calls', () => {
    const plugin = makePlugin();
    plugin._submenu = document.createElement('sl-menu');
    const providers = [{ id: 'a', label: 'A', models: [{ id: 'm', label: 'M', capabilities: [], status: null }] }];
    plugin._populateSubmenu(providers);
    plugin._populateSubmenu(providers);
    assert.strictEqual(plugin._submenu.children.length, 2); // not 4
  });

  it('checks the item matching the currently stored default', () => {
    const plugin = makePlugin();
    plugin._submenu = document.createElement('sl-menu');
    const providers = [{ id: 'kisski', label: 'KISSKI', models: [{ id: 'gemma-3', label: 'Gemma 3', capabilities: ['chat'], status: null }] }];
    plugin._providers = providers;
    plugin.setSessionModel('kisski', 'gemma-3');
    plugin._populateSubmenu(providers);
    const item = plugin._submenu.querySelector('sl-menu-item');
    assert.strictEqual(item.checked, true);
  });
});

describe('InferenceSettingsPlugin._onSelect', () => {
  it("persists the clicked item's provider/model and updates checked state across siblings", () => {
    const plugin = makePlugin();
    plugin._submenu = document.createElement('sl-menu');
    const providers = [{
      id: 'kisski', label: 'KISSKI', models: [
        { id: 'gemma-3', label: 'Gemma 3', capabilities: ['chat'], status: null },
        { id: 'llama-3', label: 'Llama 3', capabilities: ['chat'], status: null },
      ]
    }];
    plugin._providers = providers;
    plugin._populateSubmenu(providers);
    const [gemmaItem, llamaItem] = plugin._submenu.querySelectorAll('sl-menu-item');

    plugin._onSelect({ detail: { item: llamaItem } });

    assert.deepStrictEqual(plugin.getDefaultModel(), { providerId: 'kisski', modelId: 'llama-3' });
    assert.strictEqual(llamaItem.checked, true);
    assert.strictEqual(gemmaItem.checked, false);
  });

  it('re-selecting a different item unchecks the previous one', () => {
    const plugin = makePlugin();
    plugin._submenu = document.createElement('sl-menu');
    const providers = [{
      id: 'kisski', label: 'KISSKI', models: [
        { id: 'gemma-3', label: 'Gemma 3', capabilities: ['chat'], status: null },
        { id: 'llama-3', label: 'Llama 3', capabilities: ['chat'], status: null },
      ]
    }];
    plugin._providers = providers;
    plugin._populateSubmenu(providers);
    const [gemmaItem, llamaItem] = plugin._submenu.querySelectorAll('sl-menu-item');

    plugin._onSelect({ detail: { item: gemmaItem } });
    plugin._onSelect({ detail: { item: llamaItem } });

    assert.strictEqual(gemmaItem.checked, false);
    assert.strictEqual(llamaItem.checked, true);
  });

  it('ignores a selected item with no provider/model data', () => {
    const plugin = makePlugin();
    plugin._submenu = document.createElement('sl-menu');
    const bareItem = document.createElement('sl-menu-item');
    plugin._onSelect({ detail: { item: bareItem } });
    assert.strictEqual(plugin.getDefaultModel(), null);
  });
});

describe('InferenceSettingsPlugin key prompt', () => {
  it('shows the key dialog for the service and refreshes once a key was saved', async () => {
    const plugin = makePlugin();
    plugin._providers = [{ id: 'anthropic', label: 'Anthropic Claude', models: [], key_required: true, secret_service: 'anthropic' }];
    const show = mock.fn(async () => true);
    plugin.getDependency = (name) => (name === 'api-keys' ? { show } : undefined);
    const refresh = mock.method(plugin, '_refresh', async () => {});
    const item = document.createElement('sl-menu-item');
    item.dataset.secretService = 'anthropic';
    await plugin._onSelect({ detail: { item } });
    assert.strictEqual(show.mock.calls[0].arguments[1], 'anthropic');
    assert.strictEqual(refresh.mock.calls.length, 1);
    assert.strictEqual(plugin.getDefaultModel(), null);
  });

  it('passes the provider error to the key dialog', async () => {
    const plugin = makePlugin();
    plugin._providers = [{ id: 'kisski', label: 'KISSKI', models: [], secret_service: 'kisski', error: 'Could not list models: 401' }];
    const show = mock.fn(async () => false);
    plugin.getDependency = (name) => (name === 'api-keys' ? { show } : undefined);
    const item = document.createElement('sl-menu-item');
    item.dataset.secretService = 'kisski';
    await plugin._onSelect({ detail: { item } });
    assert.strictEqual(show.mock.calls[0].arguments[0], 'KISSKI: Could not list models: 401');
  });
});

describe('InferenceSettingsPlugin toast notification on selection', () => {
  beforeEach(() => { global.localStorage.clear(); global.sessionStorage.clear(); notifyCalls.length = 0; });

  it('shows a toast naming the newly selected provider/model', () => {
    const plugin = makePlugin();
    plugin._submenu = document.createElement('sl-menu');
    const providers = [{
      id: 'kisski', label: 'KISSKI', models: [
        { id: 'gemma-3', label: 'Gemma 3', capabilities: ['chat'], status: null },
      ]
    }];
    plugin._providers = providers;
    plugin._populateSubmenu(providers);
    const item = plugin._submenu.querySelector('sl-menu-item');

    plugin._onSelect({ detail: { item } });

    assert.strictEqual(notifyCalls.length, 1);
    assert.strictEqual(notifyCalls[0][0], 'Inference model for this session is now: KISSKI/Gemma 3');
  });

  it('does not show a toast for a selected item with no provider/model data', () => {
    const plugin = makePlugin();
    plugin._submenu = document.createElement('sl-menu');
    const bareItem = document.createElement('sl-menu-item');
    plugin._onSelect({ detail: { item: bareItem } });
    assert.strictEqual(notifyCalls.length, 0);
  });
});

describe('InferenceSettingsPlugin default-model menu item label', () => {
  beforeEach(() => { global.localStorage.clear(); global.sessionStorage.clear(); notifyCalls.length = 0; });

  it('shows "Default Model" when nothing is selected yet', async () => {
    const plugin = makePlugin();
    let addedItems;
    const providers = [{
      id: 'kisski', label: 'KISSKI',
      models: [{ id: 'gemma-3', label: 'Gemma 3', capabilities: ['chat'], status: null }]
    }];
    plugin.getDependency = (name) => {
      if (name === 'tools') return { addMenuItems: (items) => { addedItems = items; } };
      if (name === 'client') return { apiClient: { llmProviders: async () => providers } };
      throw new Error(`unexpected dependency: ${name}`);
    };
    await plugin.start();
    await flushMicrotasks();
    assert.strictEqual(addedItems[0].childNodes[0].textContent, 'Default Model');
  });

  it('shows "Provider/Model" once a model has been selected through the submenu', async () => {
    const plugin = makePlugin();
    let addedItems;
    const providers = [{
      id: 'kisski', label: 'KISSKI',
      models: [{ id: 'gemma-3', label: 'Gemma 3', capabilities: ['chat'], status: null }]
    }];
    plugin.getDependency = (name) => {
      if (name === 'tools') return { addMenuItems: (items) => { addedItems = items; } };
      if (name === 'client') return { apiClient: { llmProviders: async () => providers } };
      throw new Error(`unexpected dependency: ${name}`);
    };
    await plugin.start();
    await flushMicrotasks();
    const submenu = addedItems[0].querySelector('sl-menu');
    const modelItem = submenu.querySelector('sl-menu-item');
    submenu.dispatchEvent(new dom.window.CustomEvent('sl-select', { detail: { item: modelItem } }));

    assert.strictEqual(addedItems[0].childNodes[0].textContent, 'KISSKI/Gemma 3');
  });

  it('reverts to "Default Model" once the selected model no longer appears in a refresh', async () => {
    const plugin = makePlugin();
    let addedItems;
    const providers = [{
      id: 'kisski', label: 'KISSKI',
      models: [{ id: 'gemma-3', label: 'Gemma 3', capabilities: ['chat'], status: null }]
    }];
    plugin.getDependency = (name) => {
      if (name === 'tools') return { addMenuItems: (items) => { addedItems = items; } };
      if (name === 'client') return { apiClient: { llmProviders: async () => providers } };
      throw new Error(`unexpected dependency: ${name}`);
    };
    await plugin.start();
    await flushMicrotasks();
    plugin.setSessionModel('kisski', 'gemma-3');
    assert.strictEqual(addedItems[0].childNodes[0].textContent, 'KISSKI/Gemma 3');

    plugin.getDependency = (name) => {
      if (name === 'client') return { apiClient: { llmProviders: async () => [] } };
      throw new Error(`unexpected dependency: ${name}`);
    };
    await plugin._refresh();
    assert.strictEqual(addedItems[0].childNodes[0].textContent, 'Default Model');
  });
});

describe('InferenceSettingsPlugin._refresh', () => {
  it('populates _providers and rebuilds the submenu on success', async () => {
    const plugin = makePlugin();
    plugin._submenu = document.createElement('sl-menu');
    const providers = [{
      id: 'kisski', label: 'KISSKI',
      models: [{ id: 'gemma-3', label: 'Gemma 3', capabilities: ['chat'], status: null }]
    }];
    plugin.getDependency = (name) => {
      if (name === 'client') return { apiClient: { llmProviders: async () => providers } };
      throw new Error(`unexpected dependency: ${name}`);
    };
    await plugin._refresh();
    assert.deepStrictEqual(plugin._providers, providers);
    assert.strictEqual(plugin._submenu.children.length, 2); // <small> + one item
  });

  it('leaves _providers untouched and does not throw when the fetch fails', async () => {
    const plugin = makePlugin();
    const stale = [{ id: 'stale', label: 'Stale', models: [] }];
    plugin._providers = stale;
    plugin.getDependency = (name) => {
      if (name === 'client') {
        return { apiClient: { llmProviders: async () => { throw new Error('network error'); } } };
      }
      throw new Error(`unexpected dependency: ${name}`);
    };
    await assert.doesNotReject(() => plugin._refresh());
    assert.deepStrictEqual(plugin._providers, stale);
  });

  it('leaves the existing submenu DOM untouched when a later fetch fails', async () => {
    const plugin = makePlugin();
    plugin._submenu = document.createElement('sl-menu');
    const providers = [{
      id: 'kisski', label: 'KISSKI',
      models: [{ id: 'gemma-3', label: 'Gemma 3', capabilities: ['chat'], status: null }]
    }];
    plugin.getDependency = (name) => {
      if (name === 'client') return { apiClient: { llmProviders: async () => providers } };
      throw new Error(`unexpected dependency: ${name}`);
    };
    await plugin._refresh();
    const childrenBefore = [...plugin._submenu.children];
    assert.strictEqual(childrenBefore.length, 2);

    plugin.getDependency = (name) => {
      if (name === 'client') {
        return { apiClient: { llmProviders: async () => { throw new Error('network error'); } } };
      }
      throw new Error(`unexpected dependency: ${name}`);
    };
    await assert.doesNotReject(() => plugin._refresh());

    const childrenAfter = [...plugin._submenu.children];
    assert.strictEqual(childrenAfter.length, 2);
    childrenBefore.forEach((node, i) => assert.strictEqual(childrenAfter[i], node));
  });

  it('skips rebuilding the submenu when the fetched data is unchanged (deep-equal)', async () => {
    const plugin = makePlugin();
    plugin._submenu = document.createElement('sl-menu');
    const providers = [{
      id: 'kisski', label: 'KISSKI',
      models: [{ id: 'gemma-3', label: 'Gemma 3', capabilities: ['chat'], status: null }]
    }];
    plugin.getDependency = (name) => {
      if (name === 'client') return { apiClient: { llmProviders: async () => providers } };
      throw new Error(`unexpected dependency: ${name}`);
    };
    await plugin._refresh();
    const nodeBefore = plugin._submenu.children[1]; // the model item

    // Second refresh with a deep-equal but distinct array/object graph.
    const providersAgain = JSON.parse(JSON.stringify(providers));
    plugin.getDependency = (name) => {
      if (name === 'client') return { apiClient: { llmProviders: async () => providersAgain } };
      throw new Error(`unexpected dependency: ${name}`);
    };
    await plugin._refresh();

    assert.strictEqual(plugin._submenu.children.length, 2);
    assert.strictEqual(plugin._submenu.children[1], nodeBefore, 'expected the same DOM node reference, not just an equal one');
  });

  it('fires exactly one trailing refresh when called again while a fetch is in flight', async () => {
    const plugin = makePlugin();
    plugin._submenu = document.createElement('sl-menu');
    let callCount = 0;
    /** @type {(value: Array<object>) => void} */
    let resolveFirst;
    const staleProviders = [{ id: 'stale', label: 'Stale', models: [] }];
    const freshProviders = [{
      id: 'fresh', label: 'Fresh',
      models: [{ id: 'm', label: 'M', capabilities: ['chat'], status: null }]
    }];
    plugin.getDependency = (name) => {
      if (name === 'client') {
        return {
          apiClient: {
            llmProviders: () => {
              callCount++;
              if (callCount === 1) return new Promise((resolve) => { resolveFirst = resolve; });
              return Promise.resolve(freshProviders);
            }
          }
        };
      }
      throw new Error(`unexpected dependency: ${name}`);
    };

    const firstRefresh = plugin._refresh();
    // These join the in-flight fetch (dedup) rather than starting new ones,
    // but each marks _refreshQueued - only one trailing refresh should
    // fire regardless of how many calls arrived while the fetch was busy.
    const secondRefresh = plugin._refresh();
    const thirdRefresh = plugin._refresh();
    assert.strictEqual(callCount, 1, 'expected the in-flight fetch to be reused, not re-triggered');

    resolveFirst(staleProviders);
    await Promise.all([firstRefresh, secondRefresh, thirdRefresh]);
    // The trailing refresh is itself fire-and-forget (kicked off from
    // _refresh()'s finally block without an await), so let it settle too.
    if (plugin._refreshPromise) await plugin._refreshPromise;
    await flushMicrotasks();

    assert.strictEqual(callCount, 2, 'expected exactly one trailing refresh, not one per queued call');
    assert.deepStrictEqual(plugin._providers, freshProviders);
  });
});

describe('InferenceSettingsPlugin.onSessionIdChange', () => {
  it('re-fetches and populates _providers (this is what recovers from the pre-auth 401)', async () => {
    const plugin = makePlugin();
    plugin._submenu = document.createElement('sl-menu');
    const providers = [{
      id: 'kisski', label: 'KISSKI',
      models: [{ id: 'gemma-3', label: 'Gemma 3', capabilities: ['chat'], status: null }]
    }];
    plugin.getDependency = (name) => {
      if (name === 'client') return { apiClient: { llmProviders: async () => providers } };
      throw new Error(`unexpected dependency: ${name}`);
    };

    assert.strictEqual(plugin._providers.length, 0);
    // onSessionIdChange() no longer awaits its own fetch (fire-and-forget -
    // see the module doc-comment and the "resolves without waiting" test
    // below), so explicitly let it settle before asserting on its result.
    plugin.onSessionIdChange();
    await flushMicrotasks();
    assert.deepStrictEqual(plugin._providers, providers);
  });

  it('resolves without waiting for a slow/pending provider fetch', async () => {
    const plugin = makePlugin();
    /** @type {(value: Array<object>) => void} */
    let resolveFetch;
    const pending = new Promise((resolve) => { resolveFetch = resolve; });
    plugin.getDependency = (name) => {
      if (name === 'client') return { apiClient: { llmProviders: () => pending } };
      throw new Error(`unexpected dependency: ${name}`);
    };

    // onSessionIdChange() must not be an async function that awaits its
    // own fetch - it fires the refresh but returns immediately, even
    // though the mocked fetch never settles within this call.
    const result = plugin.onSessionIdChange();
    assert.strictEqual(result, undefined, 'expected a synchronous (non-Promise) return, not an awaited fetch');

    assert.strictEqual(plugin._providers.length, 0); // fetch still pending
    assert.ok(plugin._refreshPromise, 'expected the fire-and-forget refresh to still be in flight');

    // Clean up: resolve the pending fetch so it doesn't leak into other tests.
    resolveFetch([]);
    await plugin._refreshPromise;
  });
});

describe('InferenceSettingsPlugin.start', () => {
  it('adds a "Default Model" item to the Tools menu under the "inference" category', async () => {
    const plugin = makePlugin();
    let addedItems, addedCategory;
    const providers = [{
      id: 'kisski', label: 'KISSKI',
      models: [{ id: 'gemma-3', label: 'Gemma 3', capabilities: ['chat'], status: null }]
    }];
    plugin.getDependency = (name) => {
      if (name === 'tools') return { addMenuItems: (items, category) => { addedItems = items; addedCategory = category; } };
      if (name === 'client') return { apiClient: { llmProviders: async () => providers } };
      throw new Error(`unexpected dependency: ${name}`);
    };

    await plugin.start();
    // start() no longer awaits its own fetch (fire-and-forget - see the
    // module doc-comment on startup-blocking), so explicitly let it settle
    // before asserting on its result.
    await flushMicrotasks();

    assert.strictEqual(addedCategory, 'inference');
    assert.strictEqual(addedItems.length, 1);
    // Not addedItems[0].textContent - by the time the refresh resolves,
    // _populateSubmenu() has already populated the submenu, and
    // textContent aggregates ALL descendant text (the submenu's provider
    // labels and model names too). The item's own label is its first
    // child text node, set before the (then-empty) submenu was appended.
    assert.strictEqual(addedItems[0].childNodes[0].textContent, 'Default Model');
    assert.strictEqual(plugin._providers.length, 1);
  });

  it('selecting a model through the built submenu persists it', async () => {
    const plugin = makePlugin();
    let addedItems;
    const providers = [{
      id: 'kisski', label: 'KISSKI',
      models: [{ id: 'gemma-3', label: 'Gemma 3', capabilities: ['chat'], status: null }]
    }];
    plugin.getDependency = (name) => {
      if (name === 'tools') return { addMenuItems: (items) => { addedItems = items; } };
      if (name === 'client') return { apiClient: { llmProviders: async () => providers } };
      throw new Error(`unexpected dependency: ${name}`);
    };

    await plugin.start();
    // See the comment in the previous test - wait for the fire-and-forget
    // refresh to complete so the submenu actually has a model item built.
    await flushMicrotasks();
    const submenu = addedItems[0].querySelector('sl-menu');
    const modelItem = submenu.querySelector('sl-menu-item');
    submenu.dispatchEvent(new dom.window.CustomEvent('sl-select', { detail: { item: modelItem } }));

    assert.deepStrictEqual(plugin.getDefaultModel(), { providerId: 'kisski', modelId: 'gemma-3' });
  });

  it('resolves without waiting for a slow/pending provider fetch', async () => {
    const plugin = makePlugin();
    let addedItems;
    /** @type {(value: Array<object>) => void} */
    let resolveFetch;
    const pending = new Promise((resolve) => { resolveFetch = resolve; });
    plugin.getDependency = (name) => {
      if (name === 'tools') return { addMenuItems: (items) => { addedItems = items; } };
      if (name === 'client') return { apiClient: { llmProviders: () => pending } };
      throw new Error(`unexpected dependency: ${name}`);
    };

    // start() must resolve even though the mocked fetch never settles
    // within this call - it fires the refresh but does not await it.
    await plugin.start();

    assert.strictEqual(addedItems.length, 1);
    assert.strictEqual(plugin._providers.length, 0); // fetch still pending
    assert.ok(plugin._refreshPromise, 'expected the fire-and-forget refresh to still be in flight');

    // Clean up: resolve the pending fetch so it doesn't leak into other tests.
    resolveFetch([]);
    await plugin._refreshPromise;
  });

  it('re-fetches on mouseenter over the parent menu item', async () => {
    const plugin = makePlugin();
    let addedItems;
    let callCount = 0;
    const providers = [{
      id: 'kisski', label: 'KISSKI',
      models: [{ id: 'gemma-3', label: 'Gemma 3', capabilities: ['chat'], status: null }]
    }];
    plugin.getDependency = (name) => {
      if (name === 'tools') return { addMenuItems: (items) => { addedItems = items; } };
      if (name === 'client') {
        return { apiClient: { llmProviders: async () => { callCount++; return providers; } } };
      }
      throw new Error(`unexpected dependency: ${name}`);
    };

    await plugin.start();
    await flushMicrotasks(); // let the start()-triggered fetch settle
    assert.strictEqual(callCount, 1);

    addedItems[0].dispatchEvent(new dom.window.Event('mouseenter'));
    await flushMicrotasks(); // let the mouseenter-triggered fetch settle

    assert.strictEqual(callCount, 2);
  });

  it('hides the parent menu item when the fetch returns no providers', async () => {
    const plugin = makePlugin();
    let addedItems;
    plugin.getDependency = (name) => {
      if (name === 'tools') return { addMenuItems: (items) => { addedItems = items; } };
      if (name === 'client') return { apiClient: { llmProviders: async () => [] } };
      throw new Error(`unexpected dependency: ${name}`);
    };

    await plugin.start();
    await flushMicrotasks();

    assert.strictEqual(addedItems[0].style.display, 'none');
  });

  it('shows the parent menu item when the fetch returns at least one provider', async () => {
    const plugin = makePlugin();
    let addedItems;
    const providers = [{
      id: 'kisski', label: 'KISSKI',
      models: [{ id: 'gemma-3', label: 'Gemma 3', capabilities: ['chat'], status: null }]
    }];
    plugin.getDependency = (name) => {
      if (name === 'tools') return { addMenuItems: (items) => { addedItems = items; } };
      if (name === 'client') return { apiClient: { llmProviders: async () => providers } };
      throw new Error(`unexpected dependency: ${name}`);
    };

    await plugin.start();
    await flushMicrotasks();

    assert.strictEqual(addedItems[0].style.display, '');
  });
});

describe('InferenceSettingsPlugin default vs session model', () => {
  const providers = [{
    id: 'kisski', label: 'KISSKI', models: [
      { id: 'gemma-3', label: 'Gemma 3', capabilities: ['chat'], status: null, free: true },
      { id: 'llama-3', label: 'Llama 3', capabilities: ['chat'], status: null, free: true },
    ]
  }, {
    id: 'anthropic', label: 'Anthropic', models: [
      { id: 'opus', label: 'Opus', capabilities: ['chat'], status: null, free: false },
      { id: 'haiku', label: 'Haiku', capabilities: ['chat'], status: null, free: false },
    ]
  }];

  beforeEach(() => { global.sessionStorage.clear(); notifyCalls.length = 0; });

  /** @param {{admin?: boolean, configured?: object|null, updateImpl?: Function}} [opts] */
  function setup(opts = {}) {
    const plugin = makePlugin();
    plugin._submenu = document.createElement('sl-menu');
    plugin._providers = providers;
    plugin._isAdmin = () => !!opts.admin;
    plugin._configuredDefault = opts.configured ?? null;
    const updates = [];
    plugin.getDependency = (name) => {
      if (name === 'client') return { apiClient: {
        llmProviders: async () => providers,
        llmListDefaultModel: async () => opts.configured
          ? { provider_id: opts.configured.providerId, model_id: opts.configured.modelId } : null,
        llmUpdateDefaultModel: async (body) => { updates.push(body); if (opts.updateImpl) return opts.updateImpl(body); },
      } };
      if (name === 'dialog') return { confirm: async () => true };
      throw new Error(`unexpected dependency: ${name}`);
    };
    plugin._populateSubmenu(providers);
    return { plugin, updates };
  }

  const itemFor = (plugin, modelId) => [...plugin._submenu.querySelectorAll('sl-menu-item')].find(i => i.dataset.modelId === modelId);

  it('the configured default is used when the session has no choice', () => {
    const { plugin } = setup({ configured: { providerId: 'kisski', modelId: 'gemma-3' } });
    assert.deepStrictEqual(plugin.getDefaultModel(), { providerId: 'kisski', modelId: 'gemma-3' });
  });

  it('a session choice takes precedence over the configured default', () => {
    const { plugin } = setup({ configured: { providerId: 'kisski', modelId: 'gemma-3' } });
    plugin.setSessionModel('kisski', 'llama-3');
    assert.deepStrictEqual(plugin.getDefaultModel(), { providerId: 'kisski', modelId: 'llama-3' });
  });

  it('every listed model is selectable: the server already hides models the user may not use', () => {
    const { plugin } = setup();
    for (const id of ['gemma-3', 'llama-3', 'opus', 'haiku']) {
      assert.strictEqual(!!itemFor(plugin, id).disabled, false);
    }
  });

  it('providers without (visible) models get no section label', () => {
    const { plugin } = setup();
    plugin._populateSubmenu([...providers, { id: 'google', label: 'Google Gemini', models: [] }]);
    const labels = [...plugin._submenu.querySelectorAll('small')].map(el => el.textContent);
    assert.deepStrictEqual(labels, ['KISSKI', 'Anthropic']);
  });

  it('a non-admin selection is session-only: no server call, toast says so', async () => {
    const { plugin, updates } = setup();
    await plugin._onSelect({ detail: { item: itemFor(plugin, 'llama-3') } });
    assert.deepStrictEqual(updates, []);
    assert.deepStrictEqual(plugin.getDefaultModel(), { providerId: 'kisski', modelId: 'llama-3' });
    assert.match(notifyCalls[0][0], /for this session/);
  });

  it('an admin selection is stored on the server, replaces the default and clears the own session choice', async () => {
    const { plugin, updates } = setup({ admin: true, configured: { providerId: 'kisski', modelId: 'gemma-3' } });
    plugin.setSessionModel('kisski', 'llama-3');
    await plugin._onSelect({ detail: { item: itemFor(plugin, 'opus') } });
    assert.deepStrictEqual(updates, [{ provider_id: 'anthropic', model_id: 'opus' }]);
    assert.deepStrictEqual(plugin.getDefaultModel(), { providerId: 'anthropic', modelId: 'opus' });
    assert.strictEqual(notifyCalls[0][0], 'Default inference model is now: Anthropic/Opus');
  });

  it('a failed admin update keeps the previous state and reports the error', async () => {
    const { plugin } = setup({ admin: true, configured: { providerId: 'kisski', modelId: 'gemma-3' }, updateImpl: async () => { throw new Error('boom'); } });
    await plugin._onSelect({ detail: { item: itemFor(plugin, 'opus') } });
    assert.deepStrictEqual(plugin.getDefaultModel(), { providerId: 'kisski', modelId: 'gemma-3' });
    assert.match(notifyCalls[0][0], /Could not set the default model: boom/);
  });

  it('_refresh loads the configured default from the server', async () => {
    const { plugin } = setup({ configured: { providerId: 'kisski', modelId: 'llama-3' } });
    plugin._configuredDefault = null;
    await plugin._refresh();
    assert.deepStrictEqual(plugin.getDefaultModel(), { providerId: 'kisski', modelId: 'llama-3' });
  });

  it('_refresh rebuilds the submenu from the models the server lists for the user', async () => {
    const { plugin } = setup();
    let listed = [providers[0], { ...providers[1], models: [] }];
    plugin.getDependency = () => ({ apiClient: { llmProviders: async () => listed, llmListDefaultModel: async () => null } });
    await plugin._refresh();
    assert.strictEqual(itemFor(plugin, 'opus'), undefined);
    listed = providers;
    plugin._isAdmin = () => true;
    await plugin._refresh();
    assert.ok(itemFor(plugin, 'opus'));
  });
});

describe('InferenceSettingsPlugin without a session', () => {
  it('makes no request and resets when there is no sessionId (logged out)', async () => {
    const plugin = makePlugin();
    Object.defineProperty(plugin, 'state', { get: () => ({ sessionId: null }), configurable: true });
    let requested = false;
    plugin.getDependency = () => ({ apiClient: { llmProviders: async () => { requested = true; return []; }, llmListDefaultModel: async () => null } });
    plugin._providers = [{ id: 'k', label: 'K', models: [{ id: 'm', label: 'M', free: true }] }];
    plugin._configuredDefault = { providerId: 'k', modelId: 'm' };
    plugin.setSessionModel('k', 'm');
    plugin._menuItem = document.createElement('sl-menu-item');
    plugin.onUserChange();
    await flushMicrotasks();
    assert.strictEqual(requested, false);
    assert.deepStrictEqual(plugin._providers, []);
    assert.strictEqual(plugin.getDefaultModel(), null);
    assert.strictEqual(plugin._menuItem.style.display, 'none');
  });
});

describe('InferenceSettingsPlugin favorites', () => {
  beforeEach(() => { notifyCalls.length = 0; });

  const providers = [
    { id: 'e2e', label: 'E2E Provider', models: [{ id: 'gemma', label: 'Gemma', capabilities: ['chat'], status: null }] },
    { id: 'kisski', label: 'KISSKI', models: [
      { id: 'glm', label: 'GLM', capabilities: ['chat'], status: null },
      { id: 'qwen', label: 'Qwen', capabilities: ['chat'], status: null },
    ] },
  ];

  /**
   * @param {{set?: Function}} [api]
   */
  function favoritesPlugin(api = {}) {
    const plugin = makePlugin();
    plugin._submenu = document.createElement('sl-menu');
    plugin._providers = providers;
    const userPreferencesSet = api.set ?? mock.fn(async (key, body) => ({ key, value: body.value }));
    plugin.getDependency = (name) => (name === 'client' ? { apiClient: { userPreferencesSet } } : undefined);
    return { plugin, userPreferencesSet };
  }

  /** @param {Element} menu */
  const texts = (menu) => [...menu.children].map(el => `${el.tagName.toLowerCase()}:${el.textContent}`);

  it('shows no Favorites group without favorites, but a star on every model', () => {
    const { plugin } = favoritesPlugin();
    plugin._populateSubmenu(providers);
    assert.deepStrictEqual(texts(plugin._submenu), [
      'small:E2E Provider', 'sl-menu-item:Gemma', 'small:KISSKI', 'sl-menu-item:GLM', 'sl-menu-item:Qwen',
    ]);
    const star = plugin._submenu.querySelector('.inference-favorite-toggle');
    assert.strictEqual(star.name, 'star');
    assert.strictEqual(star.label, 'Add to favorites');
    assert.ok(!star.classList.contains('is-favorite'));
  });

  it('lists favorites first in provider order, with the provider label, then unlisted ones greyed out', () => {
    const { plugin } = favoritesPlugin();
    plugin._favorites = [
      { provider_id: 'gone', model_id: 'old', label: 'Gone/Old' },
      { provider_id: 'kisski', model_id: 'glm', label: 'KISSKI/GLM' },
      { provider_id: 'e2e', model_id: 'gemma', label: 'E2E Provider/Gemma' },
    ];
    plugin._populateSubmenu(providers);
    assert.deepStrictEqual(texts(plugin._submenu).slice(0, 5), [
      'small:Favorites', 'sl-menu-item:GemmaE2E Provider', 'sl-menu-item:GLMKISSKI', 'sl-menu-item:Gone/Old', 'sl-divider:',
    ]);
    const unavailable = plugin._submenu.children[3];
    assert.ok(unavailable.classList.contains('inference-favorite-unavailable'));
    assert.strictEqual(unavailable.dataset.providerId, undefined);
    assert.strictEqual(unavailable.querySelector('.inference-favorite-toggle').name, 'star-fill');
    const glmStars = [...plugin._submenu.querySelectorAll('[data-favorite-toggle="kisski/glm"]')];
    assert.strictEqual(glmStars.length, 2);
    assert.ok(glmStars.every(star => star.name === 'star-fill' && star.classList.contains('is-favorite')));
  });

  it('checks the selected model in its provider group and in Favorites', () => {
    const { plugin } = favoritesPlugin();
    plugin._favorites = [{ provider_id: 'kisski', model_id: 'glm', label: 'KISSKI/GLM' }];
    plugin._populateSubmenu(providers);
    plugin.setSessionModel('kisski', 'glm');
    const checked = [...plugin._submenu.querySelectorAll('sl-menu-item')].filter(el => el.checked);
    assert.strictEqual(checked.length, 2);
    assert.ok(checked.every(el => el.dataset.modelId === 'glm'));
  });

  it('toggles a favorite with the star without the click reaching the menu, and stores the list', async () => {
    const { plugin, userPreferencesSet } = favoritesPlugin();
    plugin._populateSubmenu(providers);
    const onMenuClick = mock.fn();
    plugin._submenu.addEventListener('click', onMenuClick);
    plugin._submenu.querySelector('[data-favorite-toggle="kisski/qwen"]')
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    await flushMicrotasks();
    assert.strictEqual(onMenuClick.mock.callCount(), 0);
    assert.deepStrictEqual(plugin.getFavorites(), [{ providerId: 'kisski', modelId: 'qwen', label: 'KISSKI/Qwen' }]);
    assert.deepStrictEqual(userPreferencesSet.mock.calls[0].arguments, [
      'inference-settings.favorites', { value: [{ provider_id: 'kisski', model_id: 'qwen', label: 'KISSKI/Qwen' }] },
    ]);
    assert.strictEqual(plugin._submenu.children[0].textContent, 'Favorites');

    plugin._submenu.querySelector('[data-favorite-toggle="kisski/qwen"]')
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    await flushMicrotasks();
    assert.strictEqual(plugin.isFavorite('kisski', 'qwen'), false);
    assert.deepStrictEqual(userPreferencesSet.mock.calls[1].arguments[1], { value: [] });
    // No entry is removed while the submenu may be open; the next rebuild drops it
    const stars = [...plugin._submenu.querySelectorAll('[data-favorite-toggle="kisski/qwen"]')];
    assert.strictEqual(stars.length, 2);
    assert.ok(stars.every(star => star.name === 'star' && !star.classList.contains('is-favorite')));
    assert.strictEqual(plugin._menuSignature, '');
    plugin._populateSubmenu(providers);
    assert.strictEqual(plugin._submenu.children[0].textContent, 'E2E Provider');
  });

  it('inserts an added favorite into the open submenu in provider order, removing nothing', () => {
    const { plugin } = favoritesPlugin();
    plugin._favorites = [{ provider_id: 'kisski', model_id: 'qwen', label: 'KISSKI/Qwen' }];
    plugin._populateSubmenu(providers);
    const before = [...plugin._submenu.children];
    plugin.toggleFavorite('kisski', 'glm');
    plugin.toggleFavorite('e2e', 'gemma');
    assert.ok(before.every(el => el.parentNode === plugin._submenu));
    assert.deepStrictEqual(texts(plugin._submenu).slice(0, 5), [
      'small:Favorites', 'sl-menu-item:GemmaE2E Provider', 'sl-menu-item:GLMKISSKI', 'sl-menu-item:QwenKISSKI', 'sl-divider:',
    ]);
    assert.strictEqual(plugin._menuSignature, plugin._signature(providers));
  });

  it('restores the previous favorites and warns when storing fails', async () => {
    const { plugin } = favoritesPlugin({ set: async () => { throw new Error('offline'); } });
    plugin._populateSubmenu(providers);
    await plugin.toggleFavorite('e2e', 'gemma');
    assert.deepStrictEqual(plugin.getFavorites(), []);
    const stars = [...plugin._submenu.querySelectorAll('[data-favorite-toggle="e2e/gemma"]')];
    assert.ok(stars.length > 0 && stars.every(star => !star.classList.contains('is-favorite')));
    assert.match(notifyCalls[0][0], /offline/);
  });

  it('ignores selecting an unlisted favorite', async () => {
    const { plugin } = favoritesPlugin();
    plugin._favorites = [{ provider_id: 'gone', model_id: 'old', label: 'Gone/Old' }];
    plugin._populateSubmenu(providers);
    const item = plugin._submenu.querySelector('.inference-favorite-unavailable');
    await plugin._onSelect(new window.CustomEvent('sl-select', { detail: { item } }));
    assert.strictEqual(plugin.getDefaultModel(), null);
    assert.strictEqual(notifyCalls.length, 0);
  });

  it('loads the favorites on refresh and drops them on logout', async () => {
    const plugin = makePlugin();
    plugin._submenu = document.createElement('sl-menu');
    const favorites = [{ provider_id: 'kisski', model_id: 'glm', label: 'KISSKI/GLM' }];
    plugin.getDependency = (name) => (name === 'client' ? { apiClient: {
      llmProviders: async () => providers,
      llmListDefaultModel: async () => null,
      userPreferencesGet: async (key) => ({ key, value: favorites }),
    } } : undefined);
    await plugin._refresh();
    assert.deepStrictEqual(plugin._favorites, favorites);
    assert.strictEqual(plugin._submenu.children[0].textContent, 'Favorites');
    Object.defineProperty(plugin, 'state', { get: () => ({ sessionId: null }), configurable: true });
    await plugin._refresh();
    assert.deepStrictEqual(plugin._favorites, []);
  });
});
