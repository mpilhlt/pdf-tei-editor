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
 * Third-party stylesheets are declared in the page as `<link rel="stylesheet" data-vendor="<file>">`
 * without `href`, so that they keep their place in the cascade; this script sets their URL.
 */

const entry = document.currentScript?.dataset.entry || 'app'
const root = entry === 'app' ? './' : '/'

// check whether we are supposed to run the source or the built version
const loadFromSource = new URLSearchParams(window.location.search).has('dev')

/**
 * Third-party files: path below app/dist/vendor/ → path below node_modules/.
 * Must match VENDOR_FILES in scripts/build/copy-vendor.js.
 * @type {Record<string, string>}
 */
const vendorFiles = {
  'light.css': '@shoelace-style/shoelace/dist/themes/light.css',
  'highlight-light.css': 'highlight.js/styles/github.css',
  'github-markdown.css': 'github-markdown-css/github-markdown.css',
  'pdfjs/': 'pdfjs-dist/'
}

/**
 * The URL of a third-party file
 * @param {string} file - Key of `vendorFiles`, optionally followed by a path below it (e.g. `pdfjs/web/pdf_viewer.css`)
 * @returns {string}
 */
function vendorUrl(file) {
  const key = Object.keys(vendorFiles).find(k => file === k || (k.endsWith('/') && file.startsWith(k)))
  if (!key) throw new Error(`Unknown vendor file: ${file}`)
  return loadFromSource
    ? `/node_modules/${vendorFiles[key]}${file.slice(key.length)}`
    : `${root}vendor/${file}`
}

// the URLs are built from the keys of vendorFiles only, not from text in the page
for (const file of Object.keys(vendorFiles)) {
  for (const link of document.querySelectorAll(`link[data-vendor="${file}"]`)) {
    link.setAttribute('href', vendorUrl(file))
  }
}

// highlight.js bundle (window.hljs), used for code blocks in rendered markdown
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

window.addEventListener('DOMContentLoaded', async () => {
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

  // add shoelace css
  const shoelaceCss = document.createElement('link');
  shoelaceCss.rel = 'stylesheet';
  shoelaceCss.href = vendorUrl('light.css');
  document.head.appendChild(shoelaceCss);

  if (entry !== 'app') {
    await highlightLoaded
    const script = document.createElement('script');
    script.type = 'module';
    script.src = loadFromSource ? `/src/${entry}.js` : `/${entry}.js`;
    document.body.appendChild(script);
    return
  }

  // add PDF.js viewer css
  const pdfjsCss = document.createElement('link');
  pdfjsCss.rel = 'stylesheet';
  pdfjsCss.href = vendorUrl('pdfjs/web/pdf_viewer.css');
  document.head.appendChild(pdfjsCss);

  // load the main script as an esm module, after highlight.js
  await highlightLoaded
  const mainScript = document.createElement('script');
  mainScript.type = 'module';
  mainScript.src = loadFromSource ? '/src/app.js' : 'app.js';
  document.body.appendChild(mainScript);
})



