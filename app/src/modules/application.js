/**
 * Application class - clean wrapper around plugin endpoint invocation and bootstrapping
 *
 * Generic: it knows no plugin names and no application-specific startup phases. The bootstrapping
 * code (`app.js`) passes the core plugins (`coreDeps`) and the startup phases ({@link StartupPhase}).
 * @import { ApplicationState } from '../state.js'
 * @import PluginManager from './plugin-manager.js'
 * @import StateManager from './state-manager.js'
 * @import { InvokeOptions, InvocationResult, MissingDependencyReport } from './plugin-manager.js'
 */

import { PluginContext } from './plugin-context.js';
import { describeMissing } from './plugin-manager.js';
import ep from '../extension-points.js';

/**
 * A phase of the startup lifecycle: an extension point invoked on all plugins, sequentially in
 * dependency order.
 * @typedef {object} StartupPhase
 * @property {string} endpoint - Extension point of the phase
 * @property {boolean} [gate=false] - Use the first handler's result, and abort the startup if a
 *   handler throws (e.g. a login). Otherwise a handler that throws is logged and skipped.
 * @property {(state: ApplicationState|null) => any[]} [args] - Arguments for the handlers, from the current state
 * @property {(state: ApplicationState|null) => void} [before] - Called before the phase
 * @property {(result: any, state: ApplicationState|null) => void} [after] - Called after the phase,
 *   with the first handler's result for a gate, otherwise with the results of all handlers
 */

/**
 * @typedef {object} ApplicationOptions
 * @property {string[]} [coreDeps=[]] - The plugins that the bootstrapping code uses by name; they
 *   cannot be removed, every other plugin is reached through dependency declarations
 */

/**
 * Application class that provides a clean API for plugin management and bootstrapping
 */
export class Application {
  /**
   * @param {PluginManager} pluginManager
   * @param {StateManager} stateManager
   * @param {ApplicationOptions} [options]
   */
  constructor(pluginManager, stateManager, { coreDeps = [] } = {}) {
    this.#coreDeps = Object.freeze([...coreDeps]);
    this.#currentState = null;
    this.#pluginManager = pluginManager;
    this.#stateManager = stateManager;
    this.#pluginContext = new PluginContext(this);
    
    // Set up shutdown handler
    window.addEventListener('beforeunload', () => {
      this.shutdown().catch(() => {});
    });
  }

  /** @type {readonly string[]} */
  #coreDeps;

  /**
   * The core plugins, as passed to the constructor.
   * @returns {readonly string[]}
   */
  get coreDeps() {
    return this.#coreDeps;
  }

  /** 
   * simple flag for controlling debug messages
   */
  debug = false;

  /** @type {ApplicationState|null} */
  #currentState;

  /** @type {PluginManager} */
  #pluginManager;

  /** @type {StateManager} */
  #stateManager;

  /** @type {PluginContext} */
  #pluginContext;

  /** @type {boolean} */
  #isUpdatingState = false;

  /**
   * Maximum time in milliseconds that a state change dispatched while another propagation
   * cycle is running waits for that cycle to end. Concurrent dispatches (e.g. a user click while
   * a slow plugin handler awaits the network) are queued; if the wait exceeds this limit, the
   * dispatch most likely comes from a handler of the running cycle awaiting its own nested
   * state change, which can never complete, and an error is thrown instead.
   * @type {number}
   */
  stateUpdateWaitTimeout = 15000;

  /**
   * Callbacks of dispatches waiting for the current propagation cycle to end
   * @type {Set<() => void>}
   */
  #idleWaiters = new Set();

  /**
   * State changes explicitly scheduled via scheduleStateChange() to run after the
   * current propagation cycle completes. Each entry is { changes, resolve, reject }.
   * @type {Array<{changes: Partial<ApplicationState>, resolve: (s: ApplicationState)=>void, reject: (e: Error)=>void}>}
   */
  #scheduledStateChanges = [];

  //
  // Application bootstrapping methods
  //

  /**
   * Initialize application state with final composed state and configure bootstrapping
   * @param {ApplicationState} finalState - The final composed initial state
   * @param {object} options - Configuration options
   * @param {string[]} [options.persistedStateVars] - State variable names to persist in sessionStorage
   * @param {boolean} [options.enableStatePreservation=true] - Whether to enable automatic state preservation
   * @returns {ApplicationState} The initialized state
   */
  initializeState(finalState, options = {}) {
    const {
      persistedStateVars = [],
      enableStatePreservation = true
    } = options;

    // Update current state
    this.#currentState = finalState;

    // Enable automatic state preservation if requested
    if (enableStatePreservation) {
      // Always include sessionId in persisted vars
      const allPersistedVars = [...persistedStateVars, 'sessionId'];
      this.#stateManager.preserveState(true, allPersistedVars);
    }

    return this.#currentState;
  }

  /**
   * Get the current state
   * @returns {ApplicationState}
   */
  getCurrentState() {
    if (!this.#currentState) {
      throw new Error("State has not been initialized yet")
    }
    return this.#currentState;
  }

  //
  // Plugin lifecycle management
  //

  /**
   * Register plugins with the plugin manager
   * Supports plugin objects, Plugin class instances, and Plugin classes.
   * @param {Array} plugins - Array of plugin objects, Plugin instances, or Plugin classes
   */
  registerPlugins(plugins) {
    // Convert classes to instances, leave everything else as-is
    const processedPlugins = plugins.map(plugin => {
      // Check if it's a Plugin class (constructor function)
      if (typeof plugin === 'function' && plugin.prototype && plugin.prototype.constructor === plugin) {
        this.debug && console.log(`Creating Plugin singleton instance from class '${plugin.name}' with context`);
        return plugin.createInstance(this.#pluginContext);
      }
      return plugin;
    });

    // Register plugins - PluginManager handles Plugin instance conversion
    for (const plugin of processedPlugins) {
      const pluginName = plugin.name || plugin.constructor?.name || 'unknown';
      const deps = plugin.deps || [];
      this.debug && console.log(`Registering plugin '${pluginName}' with deps: [${deps.join(', ') || 'none'}]`);
      this.#pluginManager.register(plugin);
    }
  }

  /**
   * Install all registered plugins with provided state
   * @param {ApplicationState} state - The state to pass to plugin install methods
   * @returns {Promise<Array>}
   */
  async installPlugins(state) {
    const results = await this.#pluginManager.invoke(ep.install, state, { mode: 'sequential', result: 'full' });
    return results;
  }

  /**
   * Run the startup lifecycle after installation: the phases one after the other, each invoked
   * on all plugins sequentially in dependency order. A handler that throws is logged and
   * skipped, except in a gate phase, whose failure aborts the startup.
   * @param {StartupPhase[]} phases - The phases, in order (see `app.js` and `extension-points.js`)
   * @returns {Promise<void>}
   * @throws {Error} If a handler of a gate phase throws
   */
  async start(phases) {
    for (const { endpoint, gate = false, args, before, after } of phases) {
      before?.(this.#currentState);
      const handlerArgs = args ? args(this.#currentState) : [];
      let result;
      if (gate) {
        try {
          result = await this.#pluginManager.invoke(endpoint, handlerArgs, { mode: 'sequential', result: 'first', throws: true });
        } catch (error) {
          console.error(`Startup aborted, the '${endpoint}' phase failed:`, error);
          throw error;
        }
      } else {
        result = await this.#runPhase(endpoint, ...handlerArgs);
      }
      after?.(result, this.#currentState);
    }
  }

  /**
   * Invoke a lifecycle phase on all plugins, sequentially in dependency order. A handler that
   * throws is logged by the plugin manager and skipped.
   * @param {string} phase - Extension point of the phase
   * @param {...any} args - Arguments for the handlers
   * @returns {Promise<InvocationResult[]>}
   */
  async #runPhase(phase, ...args) {
    return await this.#pluginManager.invoke(phase, args, { mode: 'sequential', result: 'full' });
  }

  /**
   * Shutdown all plugins (called on beforeunload)
   * @returns {Promise<Array>}
   */
  async shutdown() {
    try {
      const results = await this.#pluginManager.invoke(ep.shutdown, [], { mode: 'sequential', result: 'full' });
      return results;
    } catch (error) {
      console.warn('Error during plugin shutdown:', error);
      return [];
    }
  }

  //
  // State management orchestration
  //

  /**
   * Update application state and notify plugins
   * @param {Partial<ApplicationState>} changes - Changes to apply  
   * @returns {Promise<ApplicationState>} New state after plugin notification
   */
  async updateState(changes = {}) {
    // A dispatch arriving while another cycle runs waits for it to end (see #waitForIdle)
    if (this.#isUpdatingState) {
      await this.#waitForIdle();
    }

    // Use current state as base for changes
    const currentState = this.#currentState;
    if (!currentState) {
      throw new Error('Application state not initialized. Call initializeState() first.');
    }

    const { newState, changedKeys } = this.#stateManager.applyStateChanges(currentState, changes);
    
    // Skip plugin notification if no actual changes (only legacy system)
    if (changedKeys.length === 0) {
      this.#isUpdatingState = true;
      try {
        const results = await this.#pluginManager.invoke(ep.state.update, currentState, { result: 'full' });
        this.#checkForStateChangeErrors(results);
      } finally {
        this.#endPropagation();
      }
      await this.#flushScheduledStateChanges();
      return currentState;
    }

    // Set lock to prevent nested state changes
    this.#isUpdatingState = true;
    let stateToReturn;

    try {
      // Invoke all state update endpoints by convention:

      // 1. Legacy system: state.update with full state
      const legacyResults = await this.#pluginManager.invoke(ep.state.update, newState, { result: 'full' });
      this.#checkForStateChangeErrors(legacyResults);

      // 2. New system: updateInternalState with full state (silent)
      const internalResults = await this.#pluginManager.invoke(ep.state.updateInternal, newState, { result: 'full' });
      this.#checkForStateChangeErrors(internalResults);

      // 3. New system: onStateUpdate with changed keys (catch-all)
      const changeResults = await this.#pluginManager.invoke(ep.state.onStateUpdate, [changedKeys, newState], { result: 'full' });
      this.#checkForStateChangeErrors(changeResults);

      // 4. Per-key dispatch: state.<key>(newVal, prevVal, state) for object plugins
      //    and onStateUpdate.<key>(newVal, prevVal) for class plugins (on<Key>Change methods)
      for (const key of changedKeys) {
        const newVal = newState[key];
        const prevVal = this.#stateManager.getPreviousStateValue(newState, key);
        const perKeyArgs = [newVal, prevVal, newState];
        const perKeyResults1 = await this.#pluginManager.invoke(`state.${key}`, perKeyArgs, { mode: 'sequential', result: 'full' });
        this.#checkForStateChangeErrors(perKeyResults1);
        const perKeyResults2 = await this.#pluginManager.invoke(`onStateUpdate.${key}`, [newVal, prevVal], { mode: 'sequential', result: 'full' });
        this.#checkForStateChangeErrors(perKeyResults2);
      }

      // Update current state after successful plugin notification
      this.#currentState = newState;
      stateToReturn = newState;
    } finally {
      this.#endPropagation();
    }

    await this.#flushScheduledStateChanges();
    return stateToReturn;
  }

  /**
   * Wait until no propagation cycle is running. Several waiters may be woken at once; the first
   * to resume starts the next cycle and the others wait again.
   * @throws {Error} If the wait exceeds `stateUpdateWaitTimeout`, which indicates a plugin
   *   state handler awaiting a state change it dispatched during its own propagation cycle
   * @returns {Promise<void>}
   */
  async #waitForIdle() {
    const deadline = Date.now() + this.stateUpdateWaitTimeout;
    while (this.#isUpdatingState) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new Error(`State changes are not allowed during state update propagation. The state change waited ${this.stateUpdateWaitTimeout} ms for the running propagation cycle to end, which usually means that a plugin state handler awaits a state change dispatched from within its own propagation cycle. Plugin state.update endpoints must be reactive observers only, not state mutators. Use scheduleStateChange() to dispatch after async work.`);
      }
      await new Promise(resolve => {
        const wake = () => {
          clearTimeout(timer);
          this.#idleWaiters.delete(wake);
          resolve(undefined);
        };
        const timer = setTimeout(wake, remaining);
        this.#idleWaiters.add(wake);
      });
    }
  }

  /**
   * Release the propagation lock and wake dispatches waiting for it
   */
  #endPropagation() {
    this.#isUpdatingState = false;
    for (const wake of [...this.#idleWaiters]) wake();
  }

  /**
   * Schedule a state change to run after the current propagation cycle completes.
   *
   * Use this only when a plugin needs to dispatch state changes as a result of async
   * work that was triggered by onStateUpdate (e.g. an API call whose result affects
   * state). Do NOT use it to work around the observer-only rule for synchronous work —
   * synchronous onStateUpdate handlers must remain pure observers.
   *
   * @param {Partial<ApplicationState>} changes
   * @returns {Promise<ApplicationState>}
   */
  isStateUpdating() {
    return this.#isUpdatingState;
  }

  scheduleStateChange(changes) {
    if (!this.#isUpdatingState) {
      return this.updateState(changes);
    }
    return new Promise((resolve, reject) => {
      this.#scheduledStateChanges.push({ changes, resolve, reject });
    });
  }

  /**
   * Flush state changes that were explicitly scheduled via scheduleStateChange().
   * Merges all pending changes into one update to avoid chained re-renders.
   * Must be called only after #endPropagation() has released the lock.
   */
  async #flushScheduledStateChanges() {
    if (this.#scheduledStateChanges.length === 0) return;
    const pending = this.#scheduledStateChanges.splice(0);
    const merged = Object.assign({}, ...pending.map(p => p.changes));
    try {
      const state = await this.updateState(merged);
      pending.forEach(p => p.resolve(state));
    } catch (err) {
      pending.forEach(p => p.reject(err));
    }
  }

  /**
   * Update extension properties in state and notify plugins
   * @param {Object} extChanges - Extension properties to update
   * @returns {Promise<ApplicationState>} New state after plugin notification
   */
  async updateStateExt(extChanges = {}) {
    if (this.#isUpdatingState) {
      await this.#waitForIdle();
    }

    // Use current state as base for changes
    const currentState = this.#currentState;
    if (!currentState) {
      throw new Error('Application state not initialized. Call initializeState() first.');
    }

    const { newState, changedKeys } = this.#stateManager.applyExtensionChanges(currentState, extChanges);
    
    if (changedKeys.length === 0) {
      this.#isUpdatingState = true;
      try {
        const results = await this.#pluginManager.invoke(ep.state.update, currentState, { result: 'full' });
        this.#checkForStateChangeErrors(results);
      } finally {
        this.#endPropagation();
      }
      await this.#flushScheduledStateChanges();
      return currentState;
    }

    this.#isUpdatingState = true;
    let stateToReturn;
    try {
      const results = await this.#pluginManager.invoke(ep.state.update, newState, { result: 'full' });
      this.#checkForStateChangeErrors(results);

      // Update current state after successful plugin notification
      this.#currentState = newState;
      stateToReturn = newState;
    } finally {
      this.#endPropagation();
    }

    await this.#flushScheduledStateChanges();
    return stateToReturn;
  }

  /**
   * Check plugin invocation results for errors and rethrow them.
   * @param {Array} results - Results from plugin manager invoke
   */
  #checkForStateChangeErrors(results) {
    for (const result of results) {
      if (result.status === 'rejected' && result.reason?.message?.includes('State changes are not allowed during state update propagation')) {
        throw result.reason;
      }
    }
  }

  /**
   * Get state manager for direct access to state utilities
   * @returns {StateManager}
   */
  getStateManager() {
    return this.#stateManager;
  }

  /**
   * Get plugin context for plugin instantiation
   * @returns {PluginContext}
   */
  getPluginContext() {
    return this.#pluginContext;
  }

  //
  // Convenience methods for common plugin operations
  //

  /**
   * Invoke an endpoint on all plugins that implement it, in dependency order.
   * By default, throws on the first error encountered, and returns the value of the 
   * first fulfilled promise (or synchronous function). For other options, see {InvokeOptions}
   * 
   * @param {string} endpoint - Endpoint to invoke
   * @param {*|Array} [args] - Arguments to pass to endpoint functions. If array, spread as parameters; if not array, pass as single parameter
   * @param {InvokeOptions} [options] - Optional configuration for this invocation. 
   * @returns {Promise<InvocationResult[] | any[] | any>} Result formatted depending on options.result
   */
  async invokePluginEndpoint(endpoint, args = [], options = {throws:true, result:'first'}) {
    const result = await this.#pluginManager.invoke(endpoint, args, options);
    return result
  }

  /**
   * Get the plugin manager for direct access (use with caution)
   * @returns {PluginManager}
   */
  getPluginManager() {
    return this.#pluginManager;
  }

  /**
   * Get the public API of a registered plugin by name.
   * For class-based plugins returns the Plugin instance; for object plugins returns the
   * `api` field (or the plugin descriptor as fallback).
   * @param {string} name - Plugin name
   * @returns {any} The plugin's public API
   */
  getDependency(name) {
    return this.#pluginManager.getDependency(name);
  }

  /**
   * Whether a plugin is registered and available (all its hard dependencies exist).
   * @param {string} name - Plugin name
   * @returns {boolean}
   */
  hasDependency(name) {
    return this.#pluginManager.hasDependency(name);
  }

  /**
   * Get one of the core plugins listed in {@link Application#coreDeps}.
   * @param {string} name - Plugin name
   * @returns {any} The plugin's public API
   * @throws {Error} If the name is not a core dependency or the plugin is not registered
   */
  getCoreDependency(name) {
    if (!this.#coreDeps.includes(name)) {
      throw new Error(`'${name}' is not listed in the core plugins (coreDeps)`);
    }
    const api = this.#pluginManager.getDependency(name);
    if (api === undefined) {
      throw new Error(`Core plugin '${name}' is not registered`);
    }
    return api;
  }

  /**
   * Report plugins that are not loaded because hard dependencies (`deps`, `lazyDeps`) are
   * missing. A missing core plugin is always an error. Otherwise, in strict mode (the testing
   * application mode) each unavailable plugin is reported as a console error, which fails E2E
   * tests, and through `onError` (e.g. `testLog`); outside strict mode as a warning.
   * @param {object} [options]
   * @param {boolean} [options.strict=false] - Report unavailable plugins as errors
   * @param {(report: MissingDependencyReport) => void} [options.onError] - Called for each unavailable plugin in strict mode
   * @returns {MissingDependencyReport[]} The unavailable plugins
   * @throws {Error} If a core plugin is missing
   */
  reportMissingDependencies({ strict = false, onError } = {}) {
    const missingCore = this.#coreDeps.filter(name => this.#pluginManager.getDependency(name) === undefined);
    if (missingCore.length) {
      throw new Error(`Core plugins are not registered: ${missingCore.join(', ')}`);
    }
    const reports = this.#pluginManager.getMissingDependencies();
    for (const report of reports) {
      const message = `Plugin ${report.plugin} is not loaded because ${describeMissing(report)}`;
      if (strict) {
        console.error(message);
        onError?.(report);
      } else {
        console.warn(message);
      }
    }
    return reports;
  }
}

export default Application;