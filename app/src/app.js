/**
 * PDF-TEI-Editor
 * 
 * A viewer/editor web app to compare the PDF source and automated TEI extraction/annotation
 * 
 * @author Christian Boulanger (@cboulanger), Max Planck Institute for Legal History and Legal Theory
 * @license CC0 1.0 Universal
 */

/**
 * @import { ApplicationState } from './state.js'
 * @import { StartupPhase } from './modules/application.js'
 */

// plugins
import plugins from './generated/plugins.js'
import { logLevel } from './modules/log-level.js'
import initialState from './state.js'

// core application orchestration classes
import PluginManager from './modules/plugin-manager.js'
import StateManager from './modules/state-manager.js'
import Application from './modules/application.js'
import { configureTestLog, testLog, setAppReady } from './modules/test-log.js'
import ep from './extension-points.js'

// frontend extension system
import { loadExtensionsFromServer } from './modules/frontend-extension-registry.js'
import { FrontendExtensionPlugin } from './modules/frontend-extension-plugin.js'
import { registerModules } from './generated/module-registry.js'
import { seededShuffle } from './modules/seeded-shuffle.js'
import { configureSplash, hideSplash } from './modules/splash.js'
import { initI18n, getCachedLocale } from './modules/i18n.js'
// Translations of the Shoelace components' own strings, selected by <html lang>
import './generated/component-translations.js'

//
// Application bootstrapping
//

// Create mutable copy of initial state
/** @type {ApplicationState} */
let state = { ...initialState }

// Create plugin manager and state manager singletons
const pluginManager = new PluginManager();
const stateManager = new StateManager();

// The plugins that this file uses by name. They cannot be removed; every other plugin is reached
// through dependency declarations (rule 7 of docs/development/plugin-isolation.md). The build
// reads this literal (scripts/build/lib/plugin-deps.js).
const coreDeps = ['logger', 'client', 'config', 'services']

// Create application instance
const app = new Application(pluginManager, stateManager, { coreDeps })

// Register plugins. Test aid (#1113): `#shufflePlugins=<seed>` in the URL registers them in a
// shuffled order, to check that nothing depends on the order of the registry
// (tests/e2e/tests/plugin-order.spec.js). The dependency order is kept.
const shuffleSeed = new URLSearchParams(window.location.hash.slice(1)).get('shufflePlugins')
if (shuffleSeed) console.warn(`Registering the plugins in a shuffled order (seed "${shuffleSeed}")`)
app.registerPlugins(shuffleSeed ? seededShuffle(plugins, shuffleSeed) : plugins)

// Resolve the core plugins after registration (coreDeps)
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
let serverState = await client.apiClient.configState()

// Pre-seed config from the public (pre-auth) config returned by /config/state.
// This allows config.get() to work before authentication for all non-sensitive keys.
if (serverState.publicConfig) {
  config.preload(serverState.publicConfig)
}

// Choose the locale and load its catalogs before the plugins create their UI: the locale last chosen
// by the user in this browser, the instance default, the browser languages, English (see i18n.js)
const locale = await initI18n({
  candidates: [getCachedLocale(), serverState.publicConfig?.['i18n.default_locale'], ...navigator.languages],
  loadServerCatalog: locale => client.apiClient.i18nCatalog(locale),
  loadServerLocales: () => client.apiClient.i18nLocales()
})
logger.info(`Locale: ${locale}`)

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

// The splash screen closes without delays in testing mode, so that E2E logins do not wait for it
if (applicationMode === 'testing') configureSplash({ minDuration: 0, fadeDuration: 0 })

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

// The startup lifecycle. The phases and their guarantees are documented in extension-points.js.
/** @type {StartupPhase[]} */
const startupPhases = [
  // own UI setup, no server data that needs a login
  { endpoint: ep.start, before: () => testLog('APP_START_INITIATED', { timestamp: new Date().toISOString() }) },
  // the login; its failure aborts the startup
  {
    endpoint: ep.authentication.loginGate,
    gate: true,
    after: user => {
      if (!user) return
      logger.info(`${user.fullname || user.username} has logged in.`)
      testLog('USER_AUTHENTICATED', { username: user.username, fullname: user.fullname })
    }
  },
  // state.user is set: loading data, restoring the documents
  { endpoint: ep.authenticated },
  // the restored documents are loaded
  { endpoint: ep.documentsLoaded, args: current => [{ restored: Boolean(current?.pdf || current?.xml) }] },
  // the startup is complete
  {
    endpoint: ep.ready,
    before: current => {
      logger.info('Application ready.')
      testLog('APP_START_COMPLETED', { pdf: current?.pdf, xml: current?.xml, diff: current?.diff })
    }
  },
]
await app.start(startupPhases)

// The splash screen closes before the login dialog opens; with a valid session, it closes here
await hideSplash()

// E2E tests wait for this after a login (tests/e2e/tests/helpers/login-helper.js)
setAppReady(true)

