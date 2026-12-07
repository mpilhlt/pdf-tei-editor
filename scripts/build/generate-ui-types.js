#!/usr/bin/env node
/**
 * Generates JSDoc typedef files from HTML templates.
 *
 * For each template, generates <name>.types.js next to it with @typedef declarations
 * that mirror the createNavigableElement() hierarchy produced at runtime by ui-system.js.
 * The templates are app/src/templates/*.html and the templates in plugin folders,
 * app/src/plugins/<name>/*.html.
 *
 * Usage: node scripts/build/generate-ui-types.js [--check] [--root <dir>]
 *
 * --check       writes nothing and fails if a type file is missing, outdated or stale
 * --root <dir>  the project root to work on (default: this repository), for tests
 */

import { readFileSync, writeFileSync, readdirSync, existsSync, unlinkSync } from 'fs'
import { join, dirname, basename, relative, resolve } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const rootArg = process.argv.indexOf('--root')
const PROJECT_ROOT = rootArg !== -1 ? resolve(process.argv[rootArg + 1]) : join(__dirname, '..', '..')
const TEMPLATES_DIR = join(PROJECT_ROOT, 'app', 'src', 'templates')
const PLUGINS_DIR = join(PROJECT_ROOT, 'app', 'src', 'plugins')

/** @type {Record<string, string>} Shoelace/HTML tag → JSDoc type name */
const TAG_TYPE_MAP = {
  'sl-button': 'SlButton',
  'sl-button-group': 'SlButtonGroup',
  'sl-select': 'SlSelect',
  'sl-option': 'SlOption',
  'sl-menu': 'SlMenu',
  'sl-menu-item': 'SlMenuItem',
  'sl-dropdown': 'SlDropdown',
  'sl-input': 'SlInput',
  'sl-checkbox': 'SlCheckbox',
  'sl-dialog': 'SlDialog',
  'sl-drawer': 'SlDrawer',
  'sl-icon': 'SlIcon',
  'sl-icon-button': 'SlIconButton',
  'sl-tooltip': 'SlTooltip',
  'sl-switch': 'SlSwitch',
  'sl-divider': 'SlDivider',
  'sl-progress-bar': 'SlProgressBar',
  'sl-textarea': 'SlTextarea',
  'sl-tree': 'SlTree',
  'sl-tree-item': 'SlTreeItem',
  'sl-split-panel': 'SlSplitPanel',
  'sl-tab-group': 'SlTabGroup',
  'sl-tab': 'SlTab',
  'sl-tab-panel': 'SlTabPanel',
  'div': 'HTMLDivElement',
  'span': 'HTMLSpanElement',
  'button': 'HTMLButtonElement',
  'input': 'HTMLInputElement',
  'select': 'HTMLSelectElement',
}

/** HTML void elements that cannot have closing tags */
const VOID_ELEMENTS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
])

/**
 * Tags whose `name` attribute carries element-specific semantics (e.g. icon
 * identifier, or Shoelace's own tab/tab-panel pairing) rather than a
 * navigation label. Must match `skipNameAttrTags` in navigable-element.js.
 */
const SKIP_NAME_ATTR_TAGS = new Set(['sl-icon', 'sl-icon-button', 'sl-tab-panel'])

/**
 * Convert kebab-case to camelCase.
 * @param {string} s
 * @returns {string}
 */
function kebabToCamel(s) {
  return s.replace(/-([a-z])/g, (_, c) => c.toUpperCase())
}

/**
 * Return the JSDoc type expression for a tag name.
 * Shoelace types are referenced via import() of app/src/ui.js.
 * @param {string} tag
 * @param {string} uiModule - Path of app/src/ui.js relative to the type file, e.g. '../ui.js'
 * @returns {string}
 */
function typeExpr(tag, uiModule) {
  const t = TAG_TYPE_MAP[tag]
  if (!t) return 'HTMLElement'
  return t.startsWith('Sl') ? `import('${uiModule}').${t}` : t
}

/**
 * @typedef {{ tag: string, name: string|null, children: TreeNode[] }} TreeNode
 */

/**
 * Parse an HTML string into a lightweight tree of nodes.
 * Only element nodes are represented; text content is ignored.
 * @param {string} html
 * @returns {TreeNode} Virtual root (tag='', name=null)
 */
function parseTree(html) {
  /** @type {TreeNode} */
  const root = { tag: '', name: null, children: [] }
  /** @type {TreeNode[]} */
  const stack = [root]

  // Match open/close/self-closing tags; skip HTML comments and DOCTYPE declarations.
  const re = /<!--[\s\S]*?-->|<![^>]*>|<(\/?)([a-zA-Z][a-zA-Z0-9-]*)([^>]*)>/g
  for (const m of html.matchAll(re)) {
    if (!m[2]) continue // comment or doctype — skip
    const isClose = Boolean(m[1])
    const tag = m[2].toLowerCase()
    const attrs = m[3] || ''
    const isSelfClose = /\/$/.test(attrs.trimEnd()) || VOID_ELEMENTS.has(tag)

    if (isClose) {
      // Pop the stack to the matching open tag
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].tag === tag) { stack.length = i; break }
      }
      continue
    }

    // Extract name/data-name attribute.
    // Skip `name` for elements that use it for icon identity (e.g. sl-icon).
    const nameMatch =
      (!SKIP_NAME_ATTR_TAGS.has(tag) && /\bname="([^"]*)"/.exec(attrs)) ||
      /\bdata-name="([^"]*)"/.exec(attrs)
    /** @type {TreeNode} */
    const node = { tag, name: nameMatch ? nameMatch[1] : null, children: [] }
    stack[stack.length - 1].children.push(node)
    if (!isSelfClose) stack.push(node)
  }

  return root
}

/**
 * Find the direct named descendants of a node.
 * Mirrors findNamedDescendants() in ui-system.js:
 *   - Stops at named nodes (does not recurse into them)
 *   - Recurses through unnamed nodes
 * @param {TreeNode} node
 * @returns {TreeNode[]}
 */
function namedDescendants(node) {
  /** @type {TreeNode[]} */
  const result = []
  for (const child of node.children) {
    if (child.name) result.push(child)
    else result.push(...namedDescendants(child))
  }
  return result
}

/**
 * Recursively collect typedef definitions for a node and all its named descendants.
 * @param {TreeNode} node
 * @param {string} typedefName - Name to use for this node's typedef
 * @param {Map<string, {propName:string, tag:string, hasChildren:boolean}[]>} typedefs
 */
function collectTypedefs(node, typedefName, typedefs) {
  const children = namedDescendants(node)
  if (children.length > 0) {
    typedefs.set(typedefName, children.map(c => ({
      propName: /** @type {string} */ (c.name),
      tag: c.tag,
      hasChildren: namedDescendants(c).length > 0,
    })))
  }
  for (const child of children) {
    collectTypedefs(
      child,
      kebabToCamel(/** @type {string} */ (child.name)) + 'Part',
      typedefs,
    )
  }
}

/**
 * Generate .types.js content for a single template file.
 * @param {string} templateName - Template base name (no .html extension)
 * @param {string} html - Template HTML content
 * @param {string} [uiModule] - Path of app/src/ui.js relative to the type file
 * @returns {string|null} File content, or null if the template has no named elements
 */
function generateTypes(templateName, html, uiModule = '../ui.js') {
  const tree = parseTree(html)
  const topElements = tree.children.filter(n => n.tag)

  if (topElements.length === 0) return null

  const typedefs = new Map()

  if (topElements.length === 1 && topElements[0].name) {
    // Single named root element: typedef is named after the element, not the template.
    // (Avoids collisions when the template filename mirrors the root element's name.)
    const root = topElements[0]
    collectTypedefs(root, kebabToCamel(root.name) + 'Part', typedefs)
  } else {
    // Multiple elements, or single unnamed root: generate a container typedef
    // named after the template. namedDescendants(tree) recurses through unnamed
    // wrappers to find all top-level named elements.
    collectTypedefs(tree, kebabToCamel(templateName) + 'Part', typedefs)
  }

  if (typedefs.size === 0) return null

  const lines = [
    `// AUTO-GENERATED from ${templateName}.html — do not edit`,
    `// Regenerate with: npm run build:ui-types`,
    ``,
  ]

  for (const [name, props] of typedefs) {
    lines.push(`/**`)
    lines.push(` * @typedef {object} ${name}`)
    for (const p of props) {
      const ref = typeExpr(p.tag, uiModule)
      const type = p.hasChildren
        ? `{${ref} & ${kebabToCamel(p.propName)}Part}`
        : `{${ref}}`
      lines.push(` * @property ${type} ${p.propName}`)
    }
    lines.push(` */`)
    lines.push(``)
  }

  lines.push(`export {}`)
  lines.push(``)

  return lines.join('\n')
}

// ─── Main ────────────────────────────────────────────────────────────────────

/**
 * The .html files directly in a directory.
 * @param {string} dir
 * @returns {string[]} Absolute paths
 */
function htmlFilesIn(dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true })
    .filter(e => e.isFile() && e.name.endsWith('.html'))
    .map(e => join(dir, e.name))
}

/**
 * The templates: app/src/templates/*.html and app/src/plugins/<name>/*.html. The tests
 * folders of plugins are one level deeper and therefore not included.
 * @returns {string[]} Absolute paths, sorted
 */
function findTemplates() {
  const pluginDirs = existsSync(PLUGINS_DIR)
    ? readdirSync(PLUGINS_DIR, { withFileTypes: true })
      .filter(e => e.isDirectory() && !e.name.startsWith('.'))
      .map(e => join(PLUGINS_DIR, e.name))
    : []
  return [TEMPLATES_DIR, ...pluginDirs].flatMap(htmlFilesIn).sort()
}

const check = process.argv.includes('--check')
const rel = (/** @type {string} */ f) => relative(PROJECT_ROOT, f).replace(/\\/g, '/')

let generated = 0
let skipped = 0
let removed = 0
/** @type {string[]} */
const outdated = []

for (const file of findTemplates()) {
  const name = basename(file, '.html')
  const html = readFileSync(file, 'utf8')
  const uiModule = relative(dirname(file), join(PROJECT_ROOT, 'app', 'src', 'ui.js')).replace(/\\/g, '/')
  const content = generateTypes(name, html, uiModule)
  const outPath = join(dirname(file), `${name}.types.js`)

  if (!content) {
    // Delete stale output file if the template no longer produces any types
    if (existsSync(outPath)) {
      if (check) {
        outdated.push(`${rel(outPath)} (stale: the template has no named elements)`)
      } else {
        unlinkSync(outPath)
        console.log(`  ✗ ${rel(outPath)} (removed — template has no named elements)`)
      }
      removed++
    }
    skipped++
    continue
  }

  if (check) {
    if (!existsSync(outPath)) outdated.push(`${rel(outPath)} (missing)`)
    else if (readFileSync(outPath, 'utf8') !== content) outdated.push(`${rel(outPath)} (outdated)`)
  } else {
    writeFileSync(outPath, content, 'utf8')
    console.log(`  ✓ ${rel(outPath)}`)
  }
  generated++
}

if (check) {
  if (outdated.length > 0) {
    console.error(`${outdated.length} UI type file(s) do not match their templates. Run \`npm run build:ui-types\`:`)
    for (const line of outdated) console.error(`  ${line}`)
    process.exit(1)
  }
  console.log(`${generated} UI type files are up to date.`)
} else {
  console.log(`\n${generated} type files generated, ${skipped} templates skipped, ${removed} stale files removed.`)
}
