/**
 * Unit tests for the dependency kinds of the plugin manager (deps, lazyDeps, optionalDeps),
 * unavailable plugins and the core plugins (coreDeps).
 *
 * @testCovers app/src/modules/plugin-manager.js
 * @testCovers app/src/modules/plugin-base.js
 * @testCovers app/src/modules/plugin-context.js
 * @testCovers app/src/modules/application.js
 */

import { describe, it, mock } from 'node:test';
import assert from 'node:assert';
import PluginManager from '../../../app/src/modules/plugin-manager.js';
import Plugin from '../../../app/src/modules/plugin-base.js';
import StateManager from '../../../app/src/modules/state-manager.js';
import { Application } from '../../../app/src/modules/application.js';

// Application registers a shutdown handler on window
// @ts-ignore
global.window = { addEventListener: () => {} };

/**
 * @param {PluginManager} pm
 * @returns {string[]}
 */
const order = pm => pm.getPlugins().map(p => p.name);

describe('plugin dependency kinds', () => {
  it('optionalDeps order the plugin after the dependency if it is present', () => {
    const pm = new PluginManager();
    pm.register({ name: 'menu-item', optionalDeps: ['menu'] });
    pm.register({ name: 'menu' });
    assert.deepStrictEqual(order(pm), ['menu', 'menu-item']);
  });

  it('a missing optional dependency does not switch the plugin off', () => {
    const pm = new PluginManager();
    pm.register({ name: 'a', optionalDeps: ['absent'] });
    assert.deepStrictEqual(order(pm), ['a']);
    assert.deepStrictEqual(pm.getMissingDependencies(), []);
    assert.strictEqual(pm.hasDependency('absent'), false);
  });

  it('lazyDeps do not affect the order and allow what deps would turn into a cycle', () => {
    const pm = new PluginManager();
    pm.register({ name: 'xmleditor', lazyDeps: ['filedata'] });
    pm.register({ name: 'filedata', deps: ['xmleditor'] });
    assert.deepStrictEqual(order(pm), ['xmleditor', 'filedata']);
  });

  it('a cycle through deps is still detected', () => {
    const pm = new PluginManager();
    pm.register({ name: 'a', deps: ['b'] });
    assert.throws(() => pm.register({ name: 'b', deps: ['a'] }), /Circular dependency/);
  });

  it('a missing lazy dependency makes the plugin unavailable', () => {
    const pm = new PluginManager();
    const warn = mock.method(console, 'warn', () => {});
    try {
      pm.register({ name: 'a', lazyDeps: ['absent'] });
      assert.deepStrictEqual(order(pm), []);
      assert.deepStrictEqual(pm.getMissingDependencies(), [{ plugin: 'a', missing: ['absent'], unavailable: [] }]);
    } finally {
      warn.mock.restore();
    }
  });

  it('unavailability cascades to dependents, and the warning is logged once per plugin', () => {
    const pm = new PluginManager();
    const warn = mock.method(console, 'warn', () => {});
    try {
      pm.register({ name: 'base', deps: ['absent'] });
      pm.register({ name: 'dependent', deps: ['base'] });
      pm.register({ name: 'lazy-dependent', lazyDeps: ['dependent'] });
      pm.register({ name: 'other' });
      assert.deepStrictEqual(order(pm), ['other']);
      order(pm);
      pm.getPlugins('install');
      assert.strictEqual(warn.mock.callCount(), 3);
      assert.deepStrictEqual(pm.getMissingDependencies().map(r => r.plugin).sort(), ['base', 'dependent', 'lazy-dependent']);
      assert.deepStrictEqual(pm.getMissingDependencies().find(r => r.plugin === 'dependent'),
        { plugin: 'dependent', missing: [], unavailable: ['base'] });
      assert.strictEqual(pm.hasDependency('base'), false);
      assert.strictEqual(pm.hasDependency('other'), true);
    } finally {
      warn.mock.restore();
    }
  });

  it('Plugin instances pass all three kinds to the manager', () => {
    const app = new Application(new PluginManager(), new StateManager());
    class Host extends Plugin {
      constructor(context) { super(context, { name: 'host' }); }
    }
    class Guest extends Plugin {
      constructor(context) {
        super(context, { name: 'guest', deps: [], lazyDeps: ['host'], optionalDeps: ['nobody'] });
      }
    }
    app.registerPlugins([Guest, Host]);
    const guest = Guest.getInstance();
    assert.strictEqual(guest.hasDependency('host'), true);
    assert.strictEqual(guest.hasDependency('nobody'), false);
    assert.deepStrictEqual(app.getPluginManager().getPlugin('guest')?.lazyDeps, ['host']);
    assert.deepStrictEqual(app.getPluginManager().getPlugin('guest')?.optionalDeps, ['nobody']);
  });
});

describe('Application core dependencies and missing-dependency reports', () => {
  /**
   * @param {object[]} plugins
   * @returns {Application}
   */
  function makeApp(plugins) {
    const app = new Application(new PluginManager(), new StateManager(), { coreDeps: CORE_DEPS });
    app.registerPlugins(plugins);
    return app;
  }
  const CORE_DEPS = ['logger', 'client', 'config', 'services'];
  const core = CORE_DEPS.map(name => ({ name }));

  it('takes the core plugins from the options', () => {
    assert.deepStrictEqual([...makeApp([]).coreDeps], CORE_DEPS);
    assert.deepStrictEqual([...new Application(new PluginManager(), new StateManager()).coreDeps], []);
  });

  it('getCoreDependency returns core plugins and rejects other names', () => {
    const app = makeApp([...core, { name: 'other' }]);
    assert.strictEqual(app.getCoreDependency('client').name, 'client');
    assert.throws(() => app.getCoreDependency('other'), /not listed in the core plugins/);
  });

  it('a missing core plugin is an error', () => {
    const app = makeApp([{ name: 'logger' }]);
    assert.throws(() => app.reportMissingDependencies(), /Core plugins are not registered: client, config, services/);
  });

  it('reports unavailable plugins as warnings, or as errors in strict mode', () => {
    const app = makeApp([...core, { name: 'a', deps: ['absent'] }]);
    const warn = mock.method(console, 'warn', () => {});
    const error = mock.method(console, 'error', () => {});
    try {
      /** @type {object[]} */
      const reported = [];
      assert.strictEqual(app.reportMissingDependencies().length, 1);
      assert.strictEqual(warn.mock.callCount(), 1);
      assert.strictEqual(error.mock.callCount(), 0);
      app.reportMissingDependencies({ strict: true, onError: report => reported.push(report) });
      assert.strictEqual(error.mock.callCount(), 1);
      assert.match(String(error.mock.calls[0].arguments[0]), /Plugin a is not loaded because its dependencies do not exist: absent/);
      assert.deepStrictEqual(reported, [{ plugin: 'a', missing: ['absent'], unavailable: [] }]);
    } finally {
      warn.mock.restore();
      error.mock.restore();
    }
  });
});
