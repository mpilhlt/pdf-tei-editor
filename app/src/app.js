/**
 * PDF-TEI-Editor
 * 
 * A viewer/editor web app to compare the PDF source and automated TEI extraction/annotation
 * 
 * @author Christian Boulanger (@cboulanger), Max Planck Institute for Legal History and Legal Theory
 * @license CC0 1.0 Universal
 */

/** @import { ApplicationState } from './state.js' */

// plugins
import plugins from './generated/plugins.js'
import { logLevel } from './modules/log-level.js'
import initialState from './state.js'

// core application orchestration classes
import PluginManager from './modules/plugin-manager.js'
import StateManager from './modules/state-manager.js'
import Application from './modules/application.js'
import { configureTestLog, testLog } from './modules/test-log.js'

// frontend extension system
import { loadExtensionsFromServer } from './modules/frontend-extension-registry.js'
import { FrontendExtensionPlugin } from './modules/frontend-extension-plugin.js'
import { registerModules } from './generated/module-registry.js'
import { seededShuffle } from './modules/seeded-shuffle.js'

//
// Application bootstrapping
//

// Create mutable copy of initial state
/** @type {ApplicationState} */
let state = { ...initialState }

// Create plugin manager and state manager singletons
const pluginManager = new PluginManager();
const stateManager = new StateManager();

// Create application instance
const app = new Application(pluginManager, stateManager)

// Register plugins. Test aid (#1113): `#shufflePlugins=<seed>` in the URL registers them in a
// shuffled order, to check that nothing depends on the order of the registry
// (tests/e2e/tests/plugin-order.spec.js). The dependency order is kept.
const shuffleSeed = new URLSearchParams(window.location.hash.slice(1)).get('shufflePlugins')
if (shuffleSeed) console.warn(`Registering the plugins in a shuffled order (seed "${shuffleSeed}")`)
app.registerPlugins(shuffleSeed ? seededShuffle(plugins, shuffleSeed) : plugins)

// Resolve the core plugins after registration (Application.coreDeps)
const client = app.getCoreDependency('client')
const config = app.getCoreDependency('config')
const services = app.getCoreDependency('services')

// Register utility modules so extensions (and other plugins) can access them via getDependency()
registerModules(pluginManager)

// Expose FrontendExtensionPlugin globally so IIFE extensions can extend it
window.FrontendExtensionPlugin = FrontendExtensionPlugin

// Load and register frontend extensions from backend plugins
await loadExtensionsFromServer(pluginManager, app.getPluginContext(), { shuffleSeed })

// Create logger and set log level
const logger = app.getCoreDependency('logger')
logger.setLogLevel(logLevel.DEBUG)

// Compose initial application state from various sources
let serverState = await client.state()

// Pre-seed config from the public (pre-auth) config returned by /config/state.
// This allows config.get() to work before authentication for all non-sensitive keys.
if (serverState.publicConfig) {
  config.preload(serverState.publicConfig)
}

let sessionState = stateManager.getStateFromSessionStorage();
if (sessionState) {
  logger.info("Loaded state from sessionStorage")
} else {
  logger.info("Loading initial state from server")
  sessionState = serverState
}

// server state overrides saved state on reload
sessionState.hasInternet = serverState.hasInternet

// Apply session state to current state
Object.assign(state, sessionState)

// Configure test logger based on application mode (read from publicConfig)
const applicationMode = serverState.publicConfig?.['application.mode']
configureTestLog(applicationMode)

// Plugins whose hard dependencies are missing are not loaded; in testing mode this is an error
app.reportMissingDependencies({
  strict: applicationMode === 'testing',
  onError: report => testLog('PLUGIN_DEPENDENCY_MISSING', report)
})

// URL hash params override properties (read from publicConfig)
const allowSetFromUrl = serverState.publicConfig?.['state.allowSetFromUrl'] || []
const urlHashState = {}
const urlParams = new URLSearchParams(window.location.hash.slice(1));
for (const [key, value] of urlParams.entries()) {
  if (allowSetFromUrl.includes(key)) {
    // @ts-ignore
    urlHashState[key] = value
  }
}

if (Object.keys(urlHashState).length > 0) {
  logger.info("Setting state properties from URL hash: " + Object.keys(urlHashState).join(", "))
  Object.assign(state, urlHashState)
}

// Initialize application with final composed state (read from publicConfig)
const persistedStateVars = serverState.publicConfig?.['state.persistedVars'] || []
app.initializeState(state, {
  persistedStateVars,
  enableStatePreservation: true
})

// Configure state manager
stateManager.preserveState(true, [...persistedStateVars, 'sessionId'])

// Install plugins with the final composed state
await app.installPlugins(state)

// @test-start
// Expose necessary objects to global scope for E2E testing
// TODO expose all plugins as global objects
if (applicationMode == 'testing' || applicationMode == 'development' ) {
  // @ts-ignore
  window.app = app;
  // @ts-ignore
  window.client = client;
  // @ts-ignore
  window.services = services;
  // @ts-ignore
  window.testLog = testLog;
  // @ts-ignore
  window.sse = pluginManager.getDependency('sse');
    // @ts-ignore
  window.progress = pluginManager.getDependency('progress');
  // @ts-ignore
  window.jobs = pluginManager.getDependency('jobs');
}
// @test-end

// Now notify plugins with the final initial state
await app.updateState({})  

// invoke the "start" endpoint
await app.start()

