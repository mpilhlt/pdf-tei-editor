/**
 * Plugin providing an application configuration API.
 * Config is stored on the server and changes only when explicit, relatively permanent
 * changes to the application's behavior are intended.
 */

/**
 * @import { PluginContext } from '../../modules/plugin-context.js'
 * @import { ApplicationState } from '../../state.js'
 */

import Plugin from '../../modules/plugin-base.js';

class ConfigPlugin extends Plugin {
  /** @param {PluginContext} context */
  constructor(context) {
    super(context, {
      name: 'config',
      deps: ['client', 'logger']
    });
    /** @type {Object<string, any>|undefined} */
    this._configMap = undefined;
    /**
     * The running load of the configuration; `get()` waits for it, so that a value read right
     * after a project change has the overrides of the new project.
     * @type {Promise<void>|null}
     */
    this._loading = null;
    /** Counts the loads, so that only the result of the latest one is kept */
    this._loadCount = 0;
  }

  /**
   * Pre-seeds the configuration cache from an already-fetched data object.
   * Call this before installPlugins() to make config.get() work before authentication.
   * @param {Object<string, any>} data
   */
  preload(data) {
    this._configMap = data;
  }

  /**
   * Startup phase `authenticated`: loads the full configuration, which needs a login. Until then,
   * `get()` reads the public configuration passed to {@link ConfigPlugin#preload}.
   * @returns {Promise<void>}
   */
  async authenticated() {
    await this.load();
  }

  /**
   * Fetches the configuration data from the server and updates the local map. The overrides of the
   * project of the current collection (`state.project`) are applied.
   * @returns {Promise<void>}
   */
  async load() {
    await this.#load(this.state?.project ?? null);
  }

  /**
   * Fetches the configuration with the overrides of the given project. The fetch starts
   * synchronously, so a `get()` called after this method returns waits for it.
   * @param {string|null} project
   * @returns {Promise<void>}
   */
  #load(project) {
    this.getDependency('logger').debug(`Updating configuration data for project: ${project}`);
    const count = ++this._loadCount;
    const loading = (async () => {
      const data = await this.getDependency('client').apiClient.configList(project ? { project } : {});
      if (count === this._loadCount) this._configMap = data || {};
    })();
    this._loading = loading;
    loading.finally(() => {
      if (this._loading === loading) this._loading = null;
    }).catch(() => {});
    return loading;
  }

  /**
   * Returns all configuration as a Map.
   * @returns {Map<string, any>}
   */
  toMap() {
    return new Map(Object.entries(this._configMap));
  }

  /**
   * Retrieves a configuration value for a given key.
   * @param {string} key
   * @param {any} [defaultValue] Returned if key does not exist (instead of throwing)
   * @param {boolean} [updateFirst=false] If true, forces a server refresh first
   * @returns {Promise<any>}
   */
  async get(key, defaultValue, updateFirst = false) {
    if (!this._configMap || updateFirst) {
      await this.load();
    } else if (this._loading) {
      await this._loading.catch(() => {});
    }
    if (this._configMap === undefined) {
      throw new Error('Configuration data has not been loaded yet');
    }
    if (key in this._configMap) {
      return this._configMap[key];
    }
    if (defaultValue !== undefined) {
      return defaultValue;
    }
    throw new TypeError(`No configuration key "${key}" exists`);
  }

  /**
   * Reloads the configuration with the overrides of the new project when the project of the
   * current collection changes. Runs in the `onStateUpdate` phase, before the per-key handlers, so
   * that plugins reading config values on the same state change wait for the new values.
   * @param {string[]} changedKeys
   * @param {ApplicationState} state
   * @returns {Promise<void>}
   */
  async onStateUpdate(changedKeys, state) {
    if (!changedKeys.includes('project') || !this._configMap) return;
    try {
      await this.#load(state.project ?? null);
    } catch (error) {
      this.getDependency('logger').error('Failed to reload config for project:', String(error));
    }
  }

  /**
   * Sets a configuration value for a given key on the server.
   * @param {string} key
   * @param {any} value
   * @returns {Promise<void>}
   */
  async set(key, value) {
    // Verify key exists first
    await this.get(key);
    await this.getDependency('client').apiClient.configSet({ key, value });
  }
}

export default ConfigPlugin;


/** @deprecated Use ConfigPlugin class directly */
export const plugin = ConfigPlugin;
