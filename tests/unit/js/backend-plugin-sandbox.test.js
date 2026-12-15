/**
 * Unit tests for PluginSandbox: the postMessage command handler, SSE forwarding, plugin API
 * calls, window handling and the document-loading methods.
 *
 * The sl-utils module is stubbed via node:test's mock.module() so that only a
 * minimal `window.addEventListener` stub is needed. The plugins the sandbox
 * uses come from its host object, built here from a stub `getDependency()`.
 *
 * @testCovers app/src/modules/backend-plugin-sandbox.js
 */

import { describe, it, beforeEach, mock } from 'node:test';
import assert from 'node:assert';

/** Listeners registered on the stub window, to check that destroy() removes the message handler */
const windowListeners = new Map();
global.window = {
  addEventListener: (type, fn) => { windowListeners.set(fn, type); },
  removeEventListener: (type, fn) => { if (windowListeners.get(fn) === type) windowListeners.delete(fn); },
  location: { origin: 'http://localhost' }
};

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

/**
 * A sandbox whose host and context are made of mocks, for the tests below
 * @param {{state?: Record<string, any>}} [options]
 */
function makeFullSandbox({ state = {} } = {}) {
  const sseListeners = new Map();
  const sse = {
    addEventListener: mock.fn((type, fn) => { sseListeners.set(fn, type); }),
    removeEventListener: mock.fn((type, fn) => { sseListeners.delete(fn); })
  };
  const host = {
    client: () => ({ apiClient: { pluginsLaunchToken: async () => ({ token: 'tok' }) } }),
    services: () => services,
    sse: () => sse,
    config: () => ({ get: async (_key, def) => def }),
    openDocumentAtLine: mock.fn(async () => {}),
    executePlugin: mock.fn(async () => {})
  };
  const services = { load: mock.fn(async () => {}) };
  const context = {
    getCurrentState: () => ({ sessionId: 'sess-1', ...state }),
    updateState: mock.fn(async () => {}),
    invokePluginEndpoint: mock.fn(async () => [])
  };
  const iframe = { src: '' };
  const resultDialog = {
    hide: mock.fn(),
    content: { querySelector: (sel) => (sel === 'iframe' ? iframe : null) }
  };
  const sandbox = new PluginSandbox(/** @type {any} */ (context), /** @type {any} */ (resultDialog), /** @type {any} */ (host));
  return { sandbox, host, services, sse, sseListeners, context, resultDialog, iframe };
}

/** A fake source window that records the messages posted to it */
function makeSourceWindow() {
  return { closed: false, postMessage: mock.fn(), close: mock.fn() };
}

/**
 * Deliver a message to the sandbox's message handler as the browser would
 * @param {PluginSandbox} sandbox
 * @param {any} data
 * @param {ReturnType<typeof makeSourceWindow>} source
 */
async function deliver(sandbox, data, source) {
  await sandbox.messageHandler({ data, source });
}

describe('PluginSandbox message handler: SANDBOX_COMMAND', () => {
  it('calls the named public method with the arguments and posts back the result', async () => {
    const { sandbox, context } = makeFullSandbox();
    const source = makeSourceWindow();

    await deliver(sandbox, { type: 'SANDBOX_COMMAND', method: 'updateState', args: [{ xml: 'x1' }], requestId: 7 }, source);

    assert.deepStrictEqual(context.updateState.mock.calls[0].arguments, [{ xml: 'x1' }]);
    assert.strictEqual(source.postMessage.mock.callCount(), 1);
    const [message, targetOrigin] = source.postMessage.mock.calls[0].arguments;
    assert.deepStrictEqual(message, { type: 'SANDBOX_RESPONSE', requestId: 7, result: undefined });
    assert.strictEqual(targetOrigin, '*');
  });

  it('posts back the return value of the method', async () => {
    const { sandbox } = makeFullSandbox({ state: { xml: 'doc-1' } });
    const source = makeSourceWindow();

    await deliver(sandbox, { type: 'SANDBOX_COMMAND', method: 'getCurrentState', args: [], requestId: 'r1' }, source);

    const [message] = source.postMessage.mock.calls[0].arguments;
    assert.strictEqual(message.requestId, 'r1');
    assert.strictEqual(message.result.xml, 'doc-1');
    assert.strictEqual(message.error, undefined);
  });

  it('posts back the error message when the method throws', async () => {
    const { sandbox, services } = makeFullSandbox();
    services.load.mock.mockImplementation(async () => { throw new Error('load failed'); });
    const source = makeSourceWindow();

    await deliver(sandbox, { type: 'SANDBOX_COMMAND', method: 'openPdf', args: ['pdf-1'], requestId: 3 }, source);

    assert.deepStrictEqual(source.postMessage.mock.calls[0].arguments[0], { type: 'SANDBOX_RESPONSE', requestId: 3, error: 'load failed' });
  });

  it('refuses unknown methods and properties that are no functions', async () => {
    const { sandbox } = makeFullSandbox();
    const source = makeSourceWindow();

    await deliver(sandbox, { type: 'SANDBOX_COMMAND', method: 'noSuchMethod', args: [], requestId: 1 }, source);
    await deliver(sandbox, { type: 'SANDBOX_COMMAND', method: 'context', args: [], requestId: 2 }, source);

    const errors = source.postMessage.mock.calls.map(c => c.arguments[0].error);
    assert.match(errors[0], /Unknown or non-callable sandbox method: noSuchMethod/);
    assert.match(errors[1], /Unknown or non-callable sandbox method: context/);
  });

  it('refuses private methods', async () => {
    const { sandbox, sse } = makeFullSandbox();
    sandbox.subscribeSSE('progress');
    const source = makeSourceWindow();

    await deliver(sandbox, { type: 'SANDBOX_COMMAND', method: '_cleanupSSESubscriptions', args: [], requestId: 1 }, source);

    assert.match(source.postMessage.mock.calls[0].arguments[0].error, /Cannot call private method: _cleanupSSESubscriptions/);
    assert.strictEqual(sse.removeEventListener.mock.callCount(), 0);
  });

  it('ignores messages of other types and messages without data', async () => {
    const { sandbox, context } = makeFullSandbox();
    const source = makeSourceWindow();

    await deliver(sandbox, { type: 'SOMETHING_ELSE', method: 'updateState', args: [{}], requestId: 1 }, source);
    await deliver(sandbox, null, source);
    await deliver(sandbox, 'a string', source);

    assert.strictEqual(context.updateState.mock.callCount(), 0);
    assert.strictEqual(source.postMessage.mock.callCount(), 0);
  });

  it('sets the active command source only while the command runs', async () => {
    const { sandbox } = makeFullSandbox();
    const source = makeSourceWindow();
    let seen = null;
    sandbox.probe = function () { seen = this._activeCommandSource; };

    await deliver(sandbox, { type: 'SANDBOX_COMMAND', method: 'probe', args: [], requestId: 1 }, source);

    assert.strictEqual(seen, source);
    assert.strictEqual(sandbox._activeCommandSource, null);
  });
});

describe('PluginSandbox message handler: DOWNLOAD_REQUEST', () => {
  let originalFetch;
  beforeEach(() => { originalFetch = global.fetch; });

  it('fetches the URL with credentials and posts back the blob', async () => {
    const blob = { size: 3 };
    const fetchMock = mock.fn(async () => ({ ok: true, blob: async () => blob }));
    global.fetch = fetchMock;
    const { sandbox } = makeFullSandbox();
    const source = makeSourceWindow();

    try {
      await deliver(sandbox, { type: 'DOWNLOAD_REQUEST', requestId: 'd1', url: '/api/plugins/demo/file.csv' }, source);
    } finally {
      global.fetch = originalFetch;
    }

    assert.deepStrictEqual(fetchMock.mock.calls[0].arguments, ['/api/plugins/demo/file.csv', { credentials: 'include' }]);
    assert.deepStrictEqual(source.postMessage.mock.calls[0].arguments[0], { type: 'DOWNLOAD_RESPONSE', requestId: 'd1', blob });
  });

  it('posts back the HTTP status when the download fails', async () => {
    global.fetch = async () => ({ ok: false, status: 404, statusText: 'Not Found' });
    const { sandbox } = makeFullSandbox();
    const source = makeSourceWindow();

    try {
      await deliver(sandbox, { type: 'DOWNLOAD_REQUEST', requestId: 'd2', url: '/missing' }, source);
    } finally {
      global.fetch = originalFetch;
    }

    assert.deepStrictEqual(source.postMessage.mock.calls[0].arguments[0], { type: 'DOWNLOAD_RESPONSE', requestId: 'd2', error: 'HTTP 404: Not Found' });
  });
});

describe('PluginSandbox SSE subscriptions', () => {
  it('forwards events to the window that subscribed through a command', async () => {
    const { sandbox, sseListeners } = makeFullSandbox();
    const source = makeSourceWindow();

    await deliver(sandbox, { type: 'SANDBOX_COMMAND', method: 'subscribeSSE', args: ['progress'], requestId: 1 }, source);
    const subscriptionId = source.postMessage.mock.calls[0].arguments[0].result;
    assert.match(subscriptionId, /^sse_/);

    const [listener] = [...sseListeners.keys()];
    listener({ data: '{"pct":50}' });

    assert.deepStrictEqual(source.postMessage.mock.calls[1].arguments[0], {
      type: 'SSE_EVENT', eventType: 'progress', data: '{"pct":50}', subscriptionId
    });
  });

  it('does not forward events of a subscription that has no source window yet', () => {
    const { sandbox, sseListeners } = makeFullSandbox();
    sandbox.subscribeSSE('progress');

    const [listener] = [...sseListeners.keys()];
    assert.doesNotThrow(() => listener({ data: 'x' }));
  });

  it('unsubscribes when posting to the source window fails', async () => {
    const { sandbox, sse, sseListeners } = makeFullSandbox();
    const source = makeSourceWindow();
    await deliver(sandbox, { type: 'SANDBOX_COMMAND', method: 'subscribeSSE', args: ['progress'], requestId: 1 }, source);
    source.postMessage.mock.mockImplementation(() => { throw new Error('window closed'); });

    const [listener] = [...sseListeners.keys()];
    listener({ data: 'x' });

    assert.strictEqual(sse.removeEventListener.mock.callCount(), 1);
    assert.strictEqual(sandbox._sseSubscriptions.size, 0);
  });

  it('unsubscribeSSE() removes the listener once and ignores unknown ids', () => {
    const { sandbox, sse, sseListeners } = makeFullSandbox();
    const id = sandbox.subscribeSSE('progress');

    sandbox.unsubscribeSSE(id);
    sandbox.unsubscribeSSE(id);
    sandbox.unsubscribeSSE('unknown');

    assert.strictEqual(sse.removeEventListener.mock.callCount(), 1);
    assert.strictEqual(sse.removeEventListener.mock.calls[0].arguments[0], 'progress');
    assert.strictEqual(sseListeners.size, 0);
  });

  it('_cleanupSSESubscriptions() removes only the subscriptions of the given window', async () => {
    const { sandbox } = makeFullSandbox();
    const a = makeSourceWindow();
    const b = makeSourceWindow();
    await deliver(sandbox, { type: 'SANDBOX_COMMAND', method: 'subscribeSSE', args: ['progress'], requestId: 1 }, a);
    await deliver(sandbox, { type: 'SANDBOX_COMMAND', method: 'subscribeSSE', args: ['progress'], requestId: 2 }, b);
    const idB = b.postMessage.mock.calls[0].arguments[0].result;

    sandbox._cleanupSSESubscriptions(/** @type {any} */ (a));

    assert.deepStrictEqual([...sandbox._sseSubscriptions.keys()], [idB]);
  });

  it('destroy() removes all subscriptions and the message handler', () => {
    const { sandbox, sse } = makeFullSandbox();
    sandbox.subscribeSSE('progress');
    sandbox.subscribeSSE('done');
    assert.strictEqual(windowListeners.get(sandbox.messageHandler), 'message');

    sandbox.destroy();

    assert.strictEqual(sse.removeEventListener.mock.callCount(), 2);
    assert.strictEqual(sandbox._sseSubscriptions.size, 0);
    assert.strictEqual(windowListeners.has(sandbox.messageHandler), false);
  });
});

describe('PluginSandbox.callPluginApi()', () => {
  let originalFetch;
  beforeEach(() => { originalFetch = global.fetch; });

  /** @param {any} response */
  function stubFetch(response) {
    const fetchMock = mock.fn(async () => response);
    global.fetch = fetchMock;
    return fetchMock;
  }

  it('sends GET params as query parameters with the session header', async () => {
    const fetchMock = stubFetch({ ok: true, json: async () => ({ ok: 1 }) });
    const { sandbox } = makeFullSandbox();

    try {
      const result = await sandbox.callPluginApi('/api/plugins/demo/list', 'GET', { page: 2, q: 'a b' });
      assert.deepStrictEqual(result, { ok: 1 });
    } finally {
      global.fetch = originalFetch;
    }

    const [url, options] = fetchMock.mock.calls[0].arguments;
    assert.strictEqual(url, 'http://localhost/api/plugins/demo/list?page=2&q=a+b');
    assert.deepStrictEqual(options, { method: 'GET', headers: { 'X-Session-ID': 'sess-1' } });
  });

  it('sends params of other methods as a JSON body', async () => {
    const fetchMock = stubFetch({ ok: true, json: async () => ({}) });
    const { sandbox } = makeFullSandbox();

    try {
      await sandbox.callPluginApi('/api/plugins/demo/save', 'POST', { id: 1 });
    } finally {
      global.fetch = originalFetch;
    }

    const [url, options] = fetchMock.mock.calls[0].arguments;
    assert.strictEqual(url, 'http://localhost/api/plugins/demo/save');
    assert.deepStrictEqual(options, {
      method: 'POST',
      headers: { 'X-Session-ID': 'sess-1', 'Content-Type': 'application/json' },
      body: '{"id":1}'
    });
  });

  it('throws the detail of an error response', async () => {
    stubFetch({ ok: false, statusText: 'Bad Request', json: async () => ({ detail: 'missing id' }) });
    const { sandbox } = makeFullSandbox();

    try {
      await assert.rejects(() => sandbox.callPluginApi('/api/plugins/demo/save', 'POST', {}), /missing id/);
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('throws the status text when the error response is no JSON', async () => {
    stubFetch({ ok: false, statusText: 'Internal Server Error', json: async () => { throw new SyntaxError('no json'); } });
    const { sandbox } = makeFullSandbox();

    try {
      await assert.rejects(() => sandbox.callPluginApi('/api/plugins/demo/x'), /Internal Server Error/);
    } finally {
      global.fetch = originalFetch;
    }
  });
});

describe('PluginSandbox document methods', () => {
  it('openDocument() loads the TEI and the given PDF and closes the dialog', async () => {
    const { sandbox, services, resultDialog } = makeFullSandbox();

    await sandbox.openDocument('tei-1', 'pdf-1');

    assert.deepStrictEqual(services.load.mock.calls[0].arguments[0], { xml: 'tei-1', pdf: 'pdf-1' });
    assert.strictEqual(resultDialog.hide.mock.callCount(), 1);
  });

  it('openDocument() loads no PDF when none is given and no file data is loaded', async () => {
    const { sandbox, services, resultDialog } = makeFullSandbox();

    await sandbox.openDocument('tei-1', undefined, false);

    assert.deepStrictEqual(services.load.mock.calls[0].arguments[0], { xml: 'tei-1', pdf: undefined });
    assert.strictEqual(resultDialog.hide.mock.callCount(), 0);
  });

  it('openPdf() loads only the PDF', async () => {
    const { sandbox, services, resultDialog } = makeFullSandbox();

    await sandbox.openPdf('pdf-1', false);

    assert.deepStrictEqual(services.load.mock.calls[0].arguments[0], { pdf: 'pdf-1' });
    assert.strictEqual(resultDialog.hide.mock.callCount(), 0);
  });

  it('load() passes the files on and closes the dialog by default', async () => {
    const { sandbox, services, resultDialog } = makeFullSandbox();

    await sandbox.load({ xml: 'tei-1', pdf: 'pdf-1' });

    assert.deepStrictEqual(services.load.mock.calls[0].arguments[0], { xml: 'tei-1', pdf: 'pdf-1' });
    assert.strictEqual(resultDialog.hide.mock.callCount(), 1);
  });

  it('openDiff() loads the first document and shows the merge view with the second', async () => {
    const { sandbox, services, context, resultDialog } = makeFullSandbox();

    await sandbox.openDiff('tei-1', 'tei-2');

    assert.deepStrictEqual(services.load.mock.calls[0].arguments[0], { xml: 'tei-1' });
    assert.deepStrictEqual(context.invokePluginEndpoint.mock.calls[0].arguments, ['mergeView.show', ['tei-2'], { throws: true }]);
    assert.strictEqual(resultDialog.hide.mock.callCount(), 1);
  });

  it('openDiff() does not close the dialog when the merge view fails', async () => {
    const { sandbox, context, resultDialog } = makeFullSandbox();
    context.invokePluginEndpoint.mock.mockImplementation(async () => { throw new Error('no merge view'); });

    await assert.rejects(() => sandbox.openDiff('tei-1', 'tei-2'), /no merge view/);
    assert.strictEqual(resultDialog.hide.mock.callCount(), 0);
  });

  it('openDocumentAtLine() delegates to the host with the column defaulting to 0', async () => {
    const { sandbox, host, resultDialog } = makeFullSandbox();

    await sandbox.openDocumentAtLine('tei-1', 42);
    await sandbox.openDocumentAtLine('tei-1', 10, 5, false);

    assert.deepStrictEqual(host.openDocumentAtLine.mock.calls.map(c => c.arguments), [['tei-1', 42, 0], ['tei-1', 10, 5]]);
    assert.strictEqual(resultDialog.hide.mock.callCount(), 1);
  });
});

describe('PluginSandbox dialog, state and navigation', () => {
  it('updateState() passes the updates to the context', async () => {
    const { sandbox, context } = makeFullSandbox();

    await sandbox.updateState({ xml: 'tei-1' });

    assert.deepStrictEqual(context.updateState.mock.calls[0].arguments, [{ xml: 'tei-1' }]);
  });

  it('executePlugin() delegates to the host with empty params by default', async () => {
    const { sandbox, host } = makeFullSandbox();

    await sandbox.executePlugin('demo', 'show');

    assert.deepStrictEqual(host.executePlugin.mock.calls[0].arguments, ['demo', 'show', {}]);
  });

  it('navigateIframe() loads the plugin URL with a launch token into the iframe', async () => {
    const { sandbox, iframe } = makeFullSandbox();

    await sandbox.navigateIframe('/api/plugins/demo/page');

    assert.strictEqual(iframe.src, 'http://localhost/api/plugins/demo/page?launch=tok');
  });

  it('navigateIframe() throws when the dialog has no iframe', async () => {
    const { sandbox, resultDialog } = makeFullSandbox();
    resultDialog.content.querySelector = () => null;

    await assert.rejects(() => sandbox.navigateIframe('/api/plugins/demo/page'), /No iframe found in dialog/);
  });

  it('closeDialog() from a command of a controlled window also closes that window', async () => {
    const { sandbox, resultDialog } = makeFullSandbox();
    const popup = makeSourceWindow();
    sandbox._controlledWindows.add(/** @type {any} */ (popup));

    await deliver(sandbox, { type: 'SANDBOX_COMMAND', method: 'closeDialog', args: [], requestId: 1 }, popup);

    assert.strictEqual(resultDialog.hide.mock.callCount(), 1);
    assert.strictEqual(popup.close.mock.callCount(), 1);
    assert.strictEqual(sandbox._controlledWindows.has(/** @type {any} */ (popup)), false);
  });

  it('closeDialog() from a command of another window, such as the dialog iframe, closes no window', async () => {
    const { sandbox, resultDialog } = makeFullSandbox();
    const iframeWindow = makeSourceWindow();

    await deliver(sandbox, { type: 'SANDBOX_COMMAND', method: 'closeDialog', args: [], requestId: 1 }, iframeWindow);

    assert.strictEqual(resultDialog.hide.mock.callCount(), 1);
    assert.strictEqual(iframeWindow.close.mock.callCount(), 0);
  });
});
