/**
 * Script for bootstrapping the application, or another entry point given by the `data-entry` attribute of the
 * script tag (e.g. `<script src="/bootstrap.js" data-entry="manual">` for the manual window, app/public/manual.html, and
 * `data-entry="guide"` for the annotation guide window, app/public/guide.html).
 * Pages other than the application are served below other paths, so their resources are loaded from absolute URLs.
 *
 * In development mode (`?dev`), the sources are loaded from /src/ (app/src/), the generated files from
 * /src/generated/ (`npm run generate`) and third-party files from /node_modules/. In production mode, the
 * build output and the third-party files copied by the `vendor` build step are loaded from app/dist/,
 * which the server serves over app/public/ at /.
 *
 * The page declares the app stylesheet as `<link rel="stylesheet" data-stylesheet="app">` without `href`,
 * so that it keeps its place before the page's own stylesheets; this script sets its URL: the layered
 * stylesheet entry /src/generated/styles.css in development mode (`npm run generate`, scripts/build/generate-css.js),
 * the bundle app.css in production mode. Both import the third-party CSS into the `vendor` layer.
 */

const entry = document.currentScript?.dataset.entry || 'app'
const root = entry === 'app' ? './' : '/'

// check whether we are supposed to run the source or the built version
const loadFromSource = new URLSearchParams(window.location.search).has('dev')

for (const link of document.querySelectorAll('link[data-stylesheet="app"]')) {
  link.setAttribute('href', loadFromSource ? '/src/generated/styles.css' : `${root}app.css`)
}

const highlightLoaded = new Promise(resolve => {
  const script = document.createElement('script')
  script.src = loadFromSource ? '/src/generated/highlight.js' : `${root}highlight.js`
  script.onload = script.onerror = () => resolve(undefined)
  document.head.appendChild(script)
})

/**
 * Make the addresses of an import map absolute, resolving them against the URL of the import map file,
 * so that the map works on pages below any path.
 * @param {{imports?: Record<string, string>, scopes?: Record<string, Record<string, string>>}} importMap
 * @param {string} base - URL of the import map file
 */
function absoluteImportMap(importMap, base) {
  /** @param {Record<string, string>} specifiers */
  const resolve = specifiers => Object.fromEntries(
    Object.entries(specifiers).map(([key, address]) => [key, new URL(address, base).href]))
  return {
    imports: resolve(importMap.imports || {}),
    scopes: Object.fromEntries(
      Object.entries(importMap.scopes || {}).map(([scope, specifiers]) => [new URL(scope, base).href, resolve(specifiers)]))
  }
}

// point the favicon at the dev (amber) or production (blue) variant;
// runs synchronously so the correct icon shows before first paint
const faviconBase = loadFromSource ? 'favicon-dev' : 'favicon'
let svgIcon = document.querySelector('link[rel="icon"][type="image/svg+xml"]')
if (!svgIcon) {
  svgIcon = document.createElement('link')
  svgIcon.rel = 'icon'
  svgIcon.type = 'image/svg+xml'
  document.head.appendChild(svgIcon)
}
svgIcon.href = `${root}${faviconBase}.svg`

let icoIcon = document.querySelector('link[rel="icon"][sizes="any"]')
if (!icoIcon) {
  icoIcon = document.createElement('link')
  icoIcon.rel = 'icon'
  icoIcon.sizes = 'any'
  document.head.appendChild(icoIcon)
}
icoIcon.href = `${root}${faviconBase}.ico`

// Splash screen (app/src/modules/splash.js): only on the first load of the application in a browser
// session. Hidden before the first paint on reloads; the key is the module's SPLASH_SEEN_KEY.
let splashSeen = entry !== 'app'
try {
  splashSeen ||= sessionStorage.getItem('pdf-tei-editor.splashShown') !== null
} catch {
  // storage not available: show the splash screen
}
if (splashSeen) document.documentElement.classList.add('no-splash')

/**
 * Shows a startup error or notice on the splash screen, with a button to reload the page.
 * Does nothing once the splash screen is gone.
 * @param {string} message
 * @param {boolean} [failed=true] - the startup failed: the progress bar is removed
 */
function showSplashMessage(message, failed = true) {
  const splash = document.getElementById('splash')
  if (!splash) return
  if (failed) {
    splash.querySelector('.splash-progress')?.remove()
    splash.setAttribute('aria-busy', 'false')
  }
  const text = splash.querySelector('.splash-message')
  const button = /** @type {HTMLButtonElement|null} */ (splash.querySelector('.splash-reload'))
  if (text) text.textContent = message
  if (button) {
    button.hidden = false
    button.onclick = () => window.location.reload()
  }
}

/**
 * Sets up the splash screen: the logo of the mode, the version from version.js (written by the
 * `version` build step), startup errors and a watchdog for a startup that takes very long.
 */
function setupSplash() {
  const splash = document.getElementById('splash')
  if (!splash) return
  if (splashSeen) {
    splash.remove()
    return
  }
  const logo = /** @type {HTMLImageElement|null} */ (splash.querySelector('.splash-logo'))
  if (logo) logo.src = `${root}${faviconBase}.svg`
  const versionLine = splash.querySelector('.splash-version')
  fetch(`${root}version.js`)
    .then(response => response.ok ? response.text() : '')
    .then(text => text.match(/export\s+const\s+version\s*=\s*['"]([^'"]+)['"]/)?.[1])
    .catch(() => undefined)
    .then(version => {
      if (!versionLine) return
      if (version) versionLine.textContent = `Version ${version}`
      else if (loadFromSource) versionLine.textContent = 'Development version'
    })
  // uncaught errors while the application starts, e.g. a module that does not load or a failed request
  // at the top level of app.js; the splash screen stays and offers a reload
  window.addEventListener('error', event => {
    showSplashMessage(`An error occurred while the application was starting: ${event.message || 'unknown error'}`)
  })
  setTimeout(() => showSplashMessage('The application is taking longer than usual to start.', false), 60000)
}

window.addEventListener('DOMContentLoaded', async () => {
  setupSplash()

  if (loadFromSource) {
    // add importmap
    const importMapUrl = new URL('/src/generated/importmap.json', window.location.href).href
    const response = await fetch(importMapUrl)
    const importMap = absoluteImportMap(await response.json(), importMapUrl)
    const script = document.createElement('script');
    script.type = 'importmap';
    script.textContent = JSON.stringify(importMap, null, 2);
    document.head.appendChild(script);

    // inject a shoelace bootstrap script
    const shoelaceScript = document.createElement('script');
    shoelaceScript.type = 'module';
    shoelaceScript.textContent = `
        import { setBasePath } from '/node_modules/@shoelace-style/shoelace/dist/utilities/base-path.js';
        setBasePath('/node_modules/@shoelace-style/shoelace/dist/');
      `
    document.body.appendChild(shoelaceScript);
  }

  if (entry !== 'app') {
    await highlightLoaded
    const script = document.createElement('script');
    script.type = 'module';
    script.src = loadFromSource ? `/src/${entry}.js` : `/${entry}.js`;
    document.body.appendChild(script);
    return
  }

  // load the main script as an esm module, after highlight.js
  await highlightLoaded
  const mainScript = document.createElement('script');
  mainScript.type = 'module';
  mainScript.src = loadFromSource ? '/src/app.js' : 'app.js';
  mainScript.onerror = () => showSplashMessage('The application could not be loaded.');
  document.body.appendChild(mainScript);
})



