/**
 * Server-Sent Events (SSE) connection management
 * @import { PluginContext } from '../../modules/plugin-context.js'
 */

import { Plugin } from '../../modules/plugin-base.js'
import { notify } from '../../modules/sl-utils.js'
import { translateServerMessage } from '../../modules/i18n.js'

const MAX_RECONNECT_ATTEMPTS = 10
const RECONNECT_INTERVAL = 2000
const MAX_RECONNECT_DELAY = 30000

class SsePlugin extends Plugin {
  /** @type {EventSource|null} */
  #eventSource = null

  /** @type {string|null} */
  #cachedSessionId = null

  /** @type {Record<string, ((event: MessageEvent) => void)[]>} */
  #registeredListeners = {}
  /** @type {Array<(connected: boolean) => void>} */
  #connectionListeners = []

  /** @type {ReturnType<typeof setTimeout>|null} */
  #reconnectTimeout = null

  #reconnectAttempts = 0

  /** Track if app startup is complete */
  #appStarted = false

  /** Set during page unload to suppress reconnection */
  #isUnloading = false

  /** Set while a stream token is requested, so that only one connection is opened */
  #connecting = false

  /** Incremented by every connection attempt and cleanup; a stale attempt drops its token */
  #connectGeneration = 0

  /** @param {PluginContext} context */
  constructor(context) {
    super(context, { name: 'sse', deps: ['logger', 'client'], lazyDeps: ['config'] })
  }

  async install(state) {
    await super.install(state)
    window.addEventListener('beforeunload', () => {
      this.#isUnloading = true
      this.#cleanupConnection()
    }, { once: true })
  }

  async onStateUpdate(changedKeys) {
    if (!changedKeys.includes('user') && !changedKeys.includes('sessionId')) return

    const { user, sessionId } = this.state

    if ((this.#eventSource || this.#connecting || this.#reconnectTimeout) && (sessionId !== this.#cachedSessionId || !user)) {
      this.getDependency('logger').debug('Closing SSE connection due to session change or logout.')
      this.#cleanupConnection()
    }

    if (user && sessionId && !this.#eventSource && this.#appStarted) {
      this.#establishConnection(sessionId)
    }
  }

  async ready() {
    const sseEnabled = await this.getDependency('config').get('sse.enabled')
    this.#appStarted = true
    if (sseEnabled === false) {
      this.getDependency('logger').debug('SSE is disabled.')
      return
    }
    if (!this.#eventSource && this.state.sessionId) {
      this.getDependency('logger').debug('App ready, SSE is connecting...')
      this.#establishConnection(this.state.sessionId)
    }
  }

  async shutdown() {
    this.#isUnloading = true
    this.#cleanupConnection()
  }

  // ── Private helpers ──────────────────────────────────────────────────────

  /**
   * Open the event stream of a session. The URL carries a single-use stream token, so every
   * connection, including a reconnect, fetches a new one.
   * @param {string} sessionId
   */
  async #establishConnection(sessionId) {
    if (this.#connecting) return
    this.#connecting = true
    const generation = ++this.#connectGeneration
    this.#cachedSessionId = sessionId
    const logger = this.getDependency('logger')

    /** @type {string} */
    let url
    try {
      url = await this.getDependency('client').getEventStreamUrl()
    } catch (error) {
      if (generation !== this.#connectGeneration) return
      this.#connecting = false
      if (this.#isUnloading) return
      logger.warn(`Could not get an event stream token: ${error}`)
      this.#scheduleReconnect()
      return
    }
    // logout, session change or unload while the token was requested
    if (generation !== this.#connectGeneration) return
    this.#connecting = false
    if (this.#isUnloading || this.#eventSource) return

    this.#eventSource = new EventSource(url)

    this.#eventSource.onopen = () => {
      this.#notifyConnection(true)
      this.#reconnectAttempts = 0
      if (this.#reconnectTimeout) {
        clearTimeout(this.#reconnectTimeout)
        this.#reconnectTimeout = null
      }
    }

    // Re-add all registered listeners to the new EventSource
    for (const [type, listeners] of Object.entries(this.#registeredListeners)) {
      for (const listener of listeners) {
        this.#eventSource.addEventListener(type, listener)
      }
    }

    this.#eventSource.onerror = (_event) => {
      if (this.#isUnloading) return
      this.#notifyConnection(false)

      const readyState = this.#eventSource ? this.#eventSource.readyState : 'unknown'
      const errorMsg = `EventSource failed (readyState: ${readyState})`

      if (readyState === EventSource.CONNECTING) {
        logger.warn(`${errorMsg} - Connection attempt failed`)
      } else if (readyState === EventSource.CLOSED) {
        logger.warn(`${errorMsg} - Connection was closed`)
      } else {
        logger.error(`${errorMsg} - Unexpected error`)
      }

      // The browser would reconnect with the same, already used token: reconnect with a new one
      if (this.#eventSource) {
        this.#eventSource.close()
        this.#eventSource = null
      }
      this.#scheduleReconnect()
    }

    this.#eventSource.addEventListener('updateStatus', (evt) => {
      this.getDependency('logger').log('SSE Status Update:' + evt.data)
    })

    this.#eventSource.addEventListener('notification', (evt) => {
      try {
        const { message, code, params, variant, icon } = JSON.parse(evt.data)
        // a message with a code is shown in the user's language (fastapi_app/lib/sse/sse_utils.py)
        const text = typeof code === 'string' ? translateServerMessage({ code, params, message }) : message
        notify(text, variant === 'error' ? 'danger' : variant, icon)
      } catch (e) {
        this.getDependency('logger').warn(`Failed to parse notification event: ${e}`)
      }
    })
  }

  /** Reconnect after a delay that grows with each failed attempt, up to {@link MAX_RECONNECT_ATTEMPTS}. */
  #scheduleReconnect() {
    const logger = this.getDependency('logger')
    if (this.#reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
      const delay = Math.min(RECONNECT_INTERVAL * Math.pow(2, this.#reconnectAttempts), MAX_RECONNECT_DELAY)
      this.#reconnectAttempts++
      logger.log(`Attempting to reconnect in ${delay}ms (attempt ${this.#reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS})`)
      this.#reconnectTimeout = setTimeout(() => {
        this.#reconnectTimeout = null
        if (this.#cachedSessionId) this.#establishConnection(this.#cachedSessionId)
      }, delay)
    } else {
      logger.error(`Max reconnection attempts (${MAX_RECONNECT_ATTEMPTS}) exceeded. SSE connection abandoned.`)
      this.#cachedSessionId = null
      this.#reconnectAttempts = 0
    }
  }

  /** @param {boolean} connected */
  #notifyConnection(connected) {
    for (const listener of this.#connectionListeners) {
      try {
        listener(connected)
      } catch (e) {
        this.getDependency('logger').warn(`SSE connection listener failed: ${e}`)
      }
    }
  }

  #cleanupConnection() {
    // a pending #establishConnection() drops its token
    this.#connectGeneration++
    this.#connecting = false
    if (this.#reconnectTimeout) {
      clearTimeout(this.#reconnectTimeout)
      this.#reconnectTimeout = null
    }
    if (this.#eventSource) {
      this.#eventSource.close()
      this.#eventSource = null
    }
    this.#cachedSessionId = null
    this.#reconnectAttempts = 0
    this.getDependency('logger').debug('SSE connection cleaned up')
  }

  // ── Public API ───────────────────────────────────────────────────────────

  /**
   * @param {string} type
   * @param {(event: MessageEvent) => void} listener
   */
  addEventListener(type, listener) {
    if (!this.#registeredListeners[type]) this.#registeredListeners[type] = []
    this.#registeredListeners[type].push(listener)
    if (this.#eventSource) this.#eventSource.addEventListener(type, listener)
  }

  /**
   * @param {string} type
   * @param {(event: MessageEvent) => void} listener
   */
  removeEventListener(type, listener) {
    if (this.#registeredListeners[type]) {
      this.#registeredListeners[type] = this.#registeredListeners[type].filter(l => l !== listener)
      if (this.#registeredListeners[type].length === 0) delete this.#registeredListeners[type]
    }
    if (this.#eventSource) this.#eventSource.removeEventListener(type, listener)
  }

  /**
   * Registers a callback for the connection being opened (true) or lost (false), including
   * every reconnection attempt. A connection is lost, for example, when the server replaces
   * its worker processes.
   * @param {(connected: boolean) => void} listener
   */
  onConnectionChange(listener) {
    this.#connectionListeners.push(listener)
  }

  get readyState() {
    return this.#eventSource ? this.#eventSource.readyState : EventSource.CLOSED
  }

  get url() {
    return this.#eventSource ? this.#eventSource.url : null
  }

  get reconnectAttempts() {
    return this.#reconnectAttempts
  }

  reconnect() {
    if (this.#cachedSessionId) {
      this.getDependency('logger').info('Manual reconnection requested')
      this.#cleanupConnection()
      this.#establishConnection(this.#cachedSessionId)
    } else {
      this.getDependency('logger').warn('Cannot reconnect: no cached session ID')
    }
  }
}

export default SsePlugin
