/**
 * Unit tests for PluginSandbox's document-reload and toast-notification methods.
 *
 * The sl-utils module is stubbed via node:test's mock.module() so that only a
 * minimal `window.addEventListener` stub is needed. The plugins the sandbox
 * uses come from its host object, built here from a stub `getDependency()`.
 *
 * @testCovers app/src/modules/backend-plugin-sandbox.js
 */

import { describe, it, beforeEach, mock } from 'node:test';
import assert from 'node:assert';

global.window = { addEventListener: () => {}, location: { origin: 'http://localhost' } };

const notifyCalls = [];
mock.module('../../../app/src/modules/sl-utils.js', {
  namedExports: {
    notify: (...args) => { notifyCalls.push(args); }
  }
});

const { PluginSandbox } = await import('../../../app/src/modules/backend-plugin-sandbox.js');

/**
 * The sandbox host, as BackendPluginsPlugin builds it, from a stub `getDependency()`
 * @param {{getDependency: (name: string) => any}} context
 */
function hostFrom(context) {
  return {
    client: () => context.getDependency('client'),
    services: () => context.getDependency('services'),
    sse: () => context.getDependency('sse'),
    config: () => context.getDependency('config'),
    openDocumentAtLine: async () => {}
  };
}

function makeSandbox({ xml = null, pdf = null, servicesLoad = async () => {} } = {}) {
  const services = { load: mock.fn(servicesLoad) };
  const context = {
    getCurrentState: () => ({ xml, pdf }),
    getDependency: (name) => (name === 'services' ? services : undefined)
  };
  const sandbox = new PluginSandbox(/** @type {any} */ (context), /** @type {any} */ ({}), hostFrom(context));
  return { sandbox, services };
}

describe('PluginSandbox.openControlledWindow()', () => {
  let originalOpen;
  let originalSetInterval;
  let originalClearInterval;

  beforeEach(() => {
    originalOpen = window.open;
    originalSetInterval = global.setInterval;
    originalClearInterval = global.clearInterval;
    // Real timers would delay/hang the test runner for no benefit here -
    // openControlledWindow's own behavior under test finishes synchronously.
    global.setInterval = () => 0;
    global.clearInterval = () => {};
  });

  function restoreGlobals() {
    window.open = originalOpen;
    global.setInterval = originalSetInterval;
    global.clearInterval = originalClearInterval;
  }

  function makeWindowSandbox({ configValue = 'tab', windowOpenReturns = { closed: false, location: {} } } = {}) {
    const configGet = mock.fn(async (_key, defaultValue) => configValue ?? defaultValue);
    const client = { apiClient: { pluginsLaunchToken: async () => ({ token: 'tok', expires_in: 60 }) } };
    const context = {
      getCurrentState: () => ({ sessionId: null }),
      getDependency: (name) => ({ config: { get: configGet }, client })[name]
    };
    const sandbox = new PluginSandbox(/** @type {any} */ (context), /** @type {any} */ ({}), hostFrom(context));
    const windowOpen = mock.fn(() => windowOpenReturns);
    window.open = windowOpen;
    return { sandbox, windowOpen, configGet };
  }

  it("opens with no features (a plain tab) when config says 'tab' and none were given", async () => {
    const { sandbox, windowOpen, configGet } = makeWindowSandbox({ configValue: 'tab' });

    await sandbox.openControlledWindow('/some/url');

    assert.strictEqual(configGet.mock.callCount(), 1);
    assert.strictEqual(configGet.mock.calls[0].arguments[0], 'backend-plugins.open-target');
    assert.strictEqual(windowOpen.mock.calls[0].arguments[2], '');
    restoreGlobals();
  });

  it("opens a sized popup when config says 'window' and none were given", async () => {
    const { sandbox, windowOpen } = makeWindowSandbox({ configValue: 'window' });

    await sandbox.openControlledWindow('/some/url');

    assert.strictEqual(windowOpen.mock.calls[0].arguments[2], 'width=1200,height=800');
    restoreGlobals();
  });

  it('lets an explicit features argument override the config default', async () => {
    const { sandbox, windowOpen, configGet } = makeWindowSandbox({ configValue: 'window' });

    await sandbox.openControlledWindow('/some/url', '_blank', 'width=400,height=300');

    assert.strictEqual(configGet.mock.callCount(), 0);
    assert.strictEqual(windowOpen.mock.calls[0].arguments[2], 'width=400,height=300');
    restoreGlobals();
  });

  it('opens a blank window first and then navigates it with a launch token', async () => {
    const win = { closed: false, location: { href: '' } };
    const { sandbox, windowOpen } = makeWindowSandbox({ windowOpenReturns: win });

    await sandbox.openControlledWindow('/api/plugins/demo/view?x=1');

    assert.strictEqual(windowOpen.mock.calls[0].arguments[0], 'about:blank');
    assert.strictEqual(win.location.href, 'http://localhost/api/plugins/demo/view?x=1&launch=tok');
    restoreGlobals();
  });

  it('throws when window.open() returns null (popup blocked)', async () => {
    const { sandbox } = makeWindowSandbox({ windowOpenReturns: null });

    await assert.rejects(() => sandbox.openControlledWindow('/some/url'), /popup blocked/);
    restoreGlobals();
  });
});

describe('PluginSandbox.createLaunchUrl()', () => {
  function makeLaunchSandbox() {
    const pluginsLaunchToken = mock.fn(async () => ({ token: 'abc', expires_in: 60 }));
    const context = {
      getCurrentState: () => ({ sessionId: 'secret' }),
      getDependency: (name) => (name === 'client' ? { apiClient: { pluginsLaunchToken } } : undefined)
    };
    return { sandbox: new PluginSandbox(/** @type {any} */ (context), /** @type {any} */ ({}), hostFrom(context)), pluginsLaunchToken };
  }

  it('adds a launch token to URLs of plugin routes', async () => {
    const { sandbox } = makeLaunchSandbox();
    const url = await sandbox.createLaunchUrl('/api/plugins/demo/view?q=1');
    assert.strictEqual(url, 'http://localhost/api/plugins/demo/view?q=1&launch=abc');
  });

  it('adds no token to URLs outside the plugin routes', async () => {
    const { sandbox, pluginsLaunchToken } = makeLaunchSandbox();
    assert.strictEqual(await sandbox.createLaunchUrl('/web/help.html'), 'http://localhost/web/help.html');
    assert.strictEqual(await sandbox.createLaunchUrl('https://example.com/api/plugins/x'), 'https://example.com/api/plugins/x');
    assert.strictEqual(pluginsLaunchToken.mock.callCount(), 0);
  });
});

describe('PluginSandbox.reloadCurrentDocument()', () => {
  it('reloads both xml and pdf from current state when both are open', async () => {
    const { sandbox, services } = makeSandbox({ xml: 'tei-1', pdf: 'pdf-1' });

    await sandbox.reloadCurrentDocument();

    assert.strictEqual(services.load.mock.callCount(), 1);
    assert.deepStrictEqual(services.load.mock.calls[0].arguments[0], {
      xml: 'tei-1',
      pdf: 'pdf-1'
    });
  });

  it('omits xml/pdf from the reload call when not currently open', async () => {
    const { sandbox, services } = makeSandbox({ xml: null, pdf: null });

    await sandbox.reloadCurrentDocument();

    assert.deepStrictEqual(services.load.mock.calls[0].arguments[0], {
      xml: undefined,
      pdf: undefined
    });
  });

  it('propagates errors from the underlying services.load() call', async () => {
    const { sandbox } = makeSandbox({
      xml: 'tei-1',
      servicesLoad: async () => { throw new Error('boom'); }
    });

    await assert.rejects(() => sandbox.reloadCurrentDocument(), /boom/);
  });
});

describe('PluginSandbox.notify()', () => {
  beforeEach(() => { notifyCalls.length = 0; });

  it('delegates to the shared notify() utility with given arguments', () => {
    const { sandbox } = makeSandbox();

    sandbox.notify('Feature file refreshed', 'success', 'check-circle');

    assert.strictEqual(notifyCalls.length, 1);
    assert.deepStrictEqual(notifyCalls[0], ['Feature file refreshed', 'success', 'check-circle']);
  });

  it('defaults to primary variant and info-circle icon', () => {
    const { sandbox } = makeSandbox();

    sandbox.notify('Hello');

    assert.deepStrictEqual(notifyCalls[0], ['Hello', 'primary', 'info-circle']);
  });
});
