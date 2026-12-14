/**
 * Splash screen on the first load of the application in a browser session.
 *
 * The markup and its inline style are in app/public/index.html (`#splash`), so that it shows at the
 * first paint. app/public/bootstrap.js hides it before the first paint when the session has seen it
 * (`sessionStorage` key {@link SPLASH_SEEN_KEY}), fills in the version and shows startup errors on it.
 * This module removes it when the application is ready for the user: before the login dialog opens
 * (authentication plugin) or at the end of the startup when the session is still valid (app.js).
 *
 * See docs/history/2026-12/2026-12-12-splash-screen.md.
 */

/** `sessionStorage` key set when the splash screen closes; the same literal is in bootstrap.js */
export const SPLASH_SEEN_KEY = 'pdf-tei-editor.splashShown'

const options = {
  /** Minimum time in milliseconds from the navigation start until the splash screen closes */
  minDuration: 5000,
  /** Duration of the fade-out in milliseconds; the CSS transition in index.html has the same length */
  fadeDuration: 200
}

/** @type {Promise<void>|null} */
let hiding = null

/**
 * Changes how the splash screen closes, e.g. without delays in testing mode.
 * @param {{minDuration?: number, fadeDuration?: number}} settings
 */
export function configureSplash(settings) {
  Object.assign(options, settings)
}

/**
 * Whether the splash screen is on the page and not hidden by bootstrap.js.
 * @returns {boolean}
 */
export function isSplashVisible() {
  return Boolean(document.getElementById('splash')) && !document.documentElement.classList.contains('no-splash')
}

/**
 * Closes the splash screen: waits for the rest of the minimum duration, fades it out, removes it
 * from the page and records in `sessionStorage` that this browser session has seen it. Returns at once
 * if there is no splash screen; repeated calls return the same promise.
 * @returns {Promise<void>}
 */
export function hideSplash() {
  if (hiding) return hiding
  hiding = (async () => {
    const splash = document.getElementById('splash')
    if (!splash) return
    try {
      sessionStorage.setItem(SPLASH_SEEN_KEY, '1')
    } catch {
      // storage not available: the splash shows on every load
    }
    if (!isSplashVisible()) {
      splash.remove()
      return
    }
    const remaining = options.minDuration - performance.now()
    if (remaining > 0) await new Promise(resolve => setTimeout(resolve, remaining))
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (options.fadeDuration > 0 && !reducedMotion) {
      splash.classList.add('splash-hiding')
      await new Promise(resolve => setTimeout(resolve, options.fadeDuration))
    }
    splash.remove()
  })()
  return hiding
}
