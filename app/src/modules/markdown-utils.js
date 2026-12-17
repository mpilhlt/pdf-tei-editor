/**
 * Utilities for rendering and processing markdown content
 */

/**
 * @import MarkdownIt from 'markdown-it'
 * @import Token from 'markdown-it/lib/token.mjs'
 */
import markdownit from 'markdown-it'
import markdownItContainer from 'markdown-it-container'
import { t } from './i18n.js'

// highlight.js is loaded separately via highlight.js bundle
// Access it from window.hljs (set by the highlight.js bundle of app/src/highlight-bundle.js, loaded by app/public/bootstrap.js)
const hljs = typeof window !== 'undefined' ? window.hljs : null

/**
 * Admonition type configuration
 * Maps both container types (:::info) and GFM alert types ([!NOTE]) to styling
 */
const admonitionConfig = {
  info: { icon: 'info-circle', colorVar: 'accent', gfmType: 'NOTE' },
  tip: { icon: 'lightbulb', colorVar: 'accent', gfmType: 'TIP' },
  warning: { icon: 'exclamation-triangle', colorVar: 'attention', gfmType: 'WARNING' },
  important: { icon: 'exclamation-circle', colorVar: 'danger', gfmType: 'IMPORTANT' },
  caution: { icon: 'exclamation-octagon', colorVar: 'danger', gfmType: 'CAUTION' },
  success: { icon: 'check-circle', colorVar: 'success', gfmType: null },
  danger: { icon: 'x-octagon', colorVar: 'danger', gfmType: null },
  note: { icon: 'info-circle', colorVar: 'accent', gfmType: 'NOTE' }
}

/**
 * Renders opening tag for an admonition block
 * @param {string} type - The admonition type (info, warning, etc.)
 * @returns {string} Opening HTML
 */
function renderAdmonitionOpen(type) {
  const config = admonitionConfig[type] || admonitionConfig.info
  return `<div class="admonition admonition-${type}" style="
    border-left: 4px solid var(--borderColor-${config.colorVar}-emphasis);
    background-color: var(--bgColor-muted);
    padding: 1rem;
    margin: 1rem 0;
    border-radius: 4px;
    display: flex;
    gap: 0.75rem;
  ">
    <div style="flex-shrink: 0; color: var(--fgColor-${config.colorVar}); font-size: 1.25rem; line-height: 1.5;">
      <sl-icon name="${config.icon}"></sl-icon>
    </div>
    <div class="admonition-content" style="flex: 1;">
`
}

/**
 * Renders closing tag for an admonition block
 * @returns {string} Closing HTML
 */
function renderAdmonitionClose() {
  return '</div></div>\n'
}

/** GitHub alert marker at the start of the first paragraph of a blockquote, e.g. "[!NOTE]" */
const GITHUB_ALERT_MARKER = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*/i

/**
 * Finds blockquotes that start with a GitHub alert marker (`> [!NOTE]`), removes the marker (and the line break
 * after it, if it is on a line of its own) and stores the admonition type in `meta.alertType` of the blockquote's
 * opening and closing tokens. Runs as a core rule after inline parsing, so the marker is removed from the inline
 * children that are rendered.
 * @param {Token[]} tokens
 */
function markGithubAlerts(tokens) {
  /** @type {Token[]} */
  const open = []
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (token.type === 'blockquote_open') {
      open.push(token)
      const inline = tokens[i + 2]
      if (tokens[i + 1]?.type !== 'paragraph_open' || inline?.type !== 'inline') continue
      const match = inline.content.match(GITHUB_ALERT_MARKER)
      const first = inline.children?.[0]
      if (!match || !first || first.type !== 'text' || !GITHUB_ALERT_MARKER.test(first.content)) continue
      const gfmType = match[1].toUpperCase()
      token.meta = { ...token.meta, alertType: Object.keys(admonitionConfig).find(key => admonitionConfig[key].gfmType === gfmType) || 'info' }
      inline.content = inline.content.replace(GITHUB_ALERT_MARKER, '').replace(/^\n/, '')
      first.content = first.content.replace(GITHUB_ALERT_MARKER, '')
      const children = /** @type {Token[]} */ (inline.children)
      if (!first.content) {
        children.shift()
        if (children[0]?.type === 'softbreak' || children[0]?.type === 'hardbreak') children.shift()
      }
    } else if (token.type === 'blockquote_close') {
      const opening = open.pop()
      if (opening?.meta?.alertType) token.meta = { ...token.meta, alertType: opening.meta.alertType }
    }
  }
}

/**
 * Creates a configured markdown-it instance with admonitions, TOC support, and syntax highlighting
 * @param {{html?: boolean}} [config] - `html`: whether raw HTML in the Markdown is passed through (default: true);
 *   use false for Markdown from untrusted sources such as plugin manual pages, where raw HTML is shown as text
 * @returns {MarkdownIt} Configured markdown renderer
 */
export function createMarkdownRenderer({ html = true } = {}) {
  const options = {
    html,
    linkify: true,
    typographer: true,
    highlight: (str, lang) => {
      if (hljs && lang && hljs.getLanguage(lang)) {
        try {
          return '<pre class="hljs"><code>' +
                 hljs.highlight(str, { language: lang }).value +
                 '</code></pre>'
        } catch (error) {
          console.warn(`Failed to highlight ${lang}:`, error)
        }
      }
      // Fallback to plain code block without highlighting
      return '<pre class="hljs"><code>' + markdownit().utils.escapeHtml(str) + '</code></pre>'
    }
  }
  const md = markdownit(options)

  // Add support for container-style admonitions (:::info, :::warning, etc.)
  Object.keys(admonitionConfig).forEach(type => {
    md.use(markdownItContainer, type, {
      render: (tokens, idx) => {
        if (tokens[idx].nesting === 1) {
          // Opening tag
          return renderAdmonitionOpen(type)
        } else {
          // Closing tag
          return renderAdmonitionClose()
        }
      }
    })
  })

  // Add support for GitHub-style alerts (> [!NOTE]): the marker is removed, the type shows in the styling
  md.core.ruler.push('github_alerts', state => markGithubAlerts(state.tokens))

  const defaultBlockquoteRender = md.renderer.rules.blockquote_open || function(tokens, idx, options, _env, self) {
    return self.renderToken(tokens, idx, options)
  }
  md.renderer.rules.blockquote_open = (tokens, idx, options, _env, self) => {
    const type = tokens[idx].meta?.alertType
    return type ? renderAdmonitionOpen(type) : defaultBlockquoteRender(tokens, idx, options, _env, self)
  }

  const defaultBlockquoteCloseRender = md.renderer.rules.blockquote_close || function(tokens, idx, options, _env, self) {
    return self.renderToken(tokens, idx, options)
  }
  md.renderer.rules.blockquote_close = (tokens, idx, options, _env, self) => {
    return tokens[idx].meta?.alertType ? renderAdmonitionClose() : defaultBlockquoteCloseRender(tokens, idx, options, _env, self)
  }

  // Add automatic heading IDs for TOC links
  const defaultHeadingRender = md.renderer.rules.heading_open || function(tokens, idx, options, _env, self) {
    return self.renderToken(tokens, idx, options)
  }

  md.renderer.rules.heading_open = (tokens, idx, options, _env, self) => {
    const token = tokens[idx]
    const contentToken = tokens[idx + 1]

    if (contentToken && contentToken.type === 'inline') {
      token.attrSet('id', headingAnchor(contentToken.content))
    }

    return defaultHeadingRender(tokens, idx, options, _env, self)
  }

  return md
}

/**
 * Generates the anchor id of a heading from its Markdown source text:
 * lowercase, strip characters that aren't word characters/spaces/hyphens,
 * collapse whitespace to hyphens. Used by createMarkdownRenderer() to
 * `id`-tag rendered headings.
 * @param {string} text - The heading's Markdown source text
 * @returns {string} The anchor id
 */
export function headingAnchor(text) {
  return text.toLowerCase().replace(/[^\w\s-]/g, '').replace(/\s+/g, '-')
}

/**
 * A heading of a Markdown document
 * @typedef {object} MarkdownHeading
 * @property {number} level - Heading level, 1-6
 * @property {string} text - Plain text of the heading, without inline markup
 * @property {string} anchor - The id createMarkdownRenderer() gives the rendered heading
 * @property {number} occurrence - 0-based index among the headings sharing the same anchor
 */

/**
 * Extracts the headings of a Markdown document in document order, using the
 * markdown-it parser so that ATX and setext headings are found and lines
 * starting with "#" inside code blocks are ignored.
 * @param {MarkdownIt} md - Markdown renderer instance (see createMarkdownRenderer)
 * @param {string} markdown - Markdown content to analyze
 * @returns {MarkdownHeading[]} The headings
 */
export function extractHeadings(md, markdown) {
  /** @type {MarkdownHeading[]} */
  const headings = []
  /** @type {Map<string, number>} */
  const anchorCounts = new Map()
  const tokens = md.parse(markdown, {})
  tokens.forEach((token, idx) => {
    if (token.type !== 'heading_open') return
    const inline = tokens[idx + 1]
    if (!inline || inline.type !== 'inline') return
    const text = (inline.children || [])
      .map(child => {
        if (child.type === 'text' || child.type === 'code_inline') return child.content
        if (child.type === 'softbreak' || child.type === 'hardbreak') return ' '
        return ''
      })
      .join('')
      .trim()
    const anchor = headingAnchor(inline.content)
    const occurrence = anchorCounts.get(anchor) || 0
    anchorCounts.set(anchor, occurrence + 1)
    headings.push({ level: Number(token.tag.slice(1)), text: text || inline.content, anchor, occurrence })
  })
  return headings
}

/**
 * Fetches markdown content from a URL
 * @param {string} url - URL to fetch markdown from
 * @param {boolean} enableCache - Whether to enable browser caching
 * @returns {Promise<string>} The markdown content
 * @throws {Error} If fetch fails
 */
export async function fetchMarkdown(url, enableCache = true) {
  const fetchOptions = enableCache ? {} : { cache: 'no-cache' }
  const response = await fetch(url, fetchOptions)
  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: ${response.statusText}`)
  }
  return await response.text()
}

/**
 * Processes rendered HTML to handle links and images
 * @param {string} html - Rendered HTML from markdown
 * @param {object} options - Processing options
 * @param {string} options.localLinkHandler - JavaScript function name to call for local links
 * @param {string} [options.imagePrefix] - Prefix to add to relative image paths
 * @param {boolean} [options.openExternalInNewTab=true] - Whether to open external links in new tabs
 * @returns {string} Processed HTML
 */
export function processMarkdownHtml(html, options) {
  const {
    localLinkHandler,
    imagePrefix,
    openExternalInNewTab = true
  } = options

  let processed = html

  // Replace local links with JavaScript handler calls
  if (localLinkHandler) {
    processed = processed.replaceAll(
      /(<a\s+.*?)href=(["'])((?!https?:\/\/|\/\/|#).*?)\2(.*?>)/g,
      `$1href="#" onclick="${localLinkHandler}('$3'); return false"$4`
    )
  }

  // Add prefix to relative image paths
  if (imagePrefix) {
    processed = processed.replaceAll(
      /src="(\.\/)?images\//g,
      `src="${imagePrefix}/images/`
    )
  }

  // Open external links in new tabs
  if (openExternalInNewTab) {
    processed = processed.replaceAll(
      /(href="http)/g,
      `target="_blank" $1`
    )
  }

  // Remove comment tags that mask Shoelace components
  processed = processed.replaceAll(/<!--|-->/gs, '')

  return processed
}

/**
 * Resolves the relative `src` attributes of rendered HTML against the path of the markdown
 * file, so that images referenced relative to the file (e.g. `../images/x.png`) load
 * wherever the HTML is shown. Absolute, protocol-relative, root-relative and `data:` URLs are kept.
 * @param {string} html - Rendered HTML from markdown
 * @param {string} basePath - Path of the markdown file: an absolute URL, or a path relative to the
 *   page that shows the HTML (e.g. `../../docs/user-manual/bookmarks.md`)
 * @returns {string} HTML with the `src` paths resolved; the parts taken from `basePath` are escaped
 */
export function resolveRelativeSources(html, basePath) {
  return html.replaceAll(/(\ssrc=)(["'])(.*?)\2/g, (match, attr, quote, src) => {
    if (!src || /^([a-z][a-z0-9+.-]*:|\/|#)/i.test(src)) return match
    return `${attr}${quote}${joinRelativePath(escapeAttribute(basePath), src)}${quote}`
  })
}

/**
 * Escapes text for use in an HTML attribute value.
 * @param {string} text
 * @returns {string} The escaped text
 */
function escapeAttribute(text) {
  return text.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
}

/**
 * Resolves a relative path against the path of a file, without a base URL: `.` and `..`
 * segments are resolved, and `..` segments that go above the start of `filePath` are kept.
 * @param {string} filePath - Path or URL of the file the path is relative to
 * @param {string} relativePath - Relative path
 * @returns {string} The resolved path
 */
function joinRelativePath(filePath, relativePath) {
  const segments = filePath.split('/').slice(0, -1)
  // keep the empty segments of "scheme://host" and of a leading "/"
  const minLength = /^[a-z][a-z0-9+.-]*:\/\//i.test(filePath) ? 3 : 0
  for (const segment of relativePath.split('/')) {
    if (segment === '.') continue
    if (segment === '..' && segments.length > minLength && segments.at(-1) !== '..') {
      if (segments.length === 1 && segments[0] === '') continue
      segments.pop()
    } else {
      segments.push(segment)
    }
  }
  return segments.join('/')
}

/**
 * Generates a table of contents from markdown headings
 * @param {string} markdown - Markdown content to analyze
 * @returns {string} HTML list of linked headings
 */
export function generateTOC(markdown) {
  const headings = []
  const lines = markdown.split('\n')

  lines.forEach(line => {
    const match = line.match(/^(#{1,6})\s+(.+)$/)
    if (match) {
      const level = match[1].length
      const text = match[2].trim()
      const anchor = headingAnchor(text)
      headings.push({ level, text, anchor })
    }
  })

  if (headings.length === 0) {
    return `<p><em>${t('common:markdown.no_headings')}</em></p>`
  }

  // Build nested list
  let html = '<nav class="toc" style="background-color: var(--bgColor-muted); padding: 1rem; border-radius: 4px; margin: 1rem 0;">\n'
  html += `<div style="font-weight: 600; margin-bottom: 0.5rem;">${t('common:markdown.toc')}</div>\n`
  html += '<ul style="list-style: none; padding-left: 0; margin: 0;">\n'

  headings.forEach(({ level, text, anchor }) => {
    const indent = (level - 1) * 1.5
    html += `<li style="margin-left: ${indent}rem; margin-top: 0.25rem;">
      <a href="#${anchor}" style="color: var(--fgColor-accent); text-decoration: none;">
        ${text}
      </a>
    </li>\n`
  })

  html += '</ul>\n</nav>'
  return html
}

/**
 * An ATX heading found by scanHeadings()
 * @typedef {object} ScannedHeading
 * @property {number} line - 1-based line number
 * @property {number} level - Heading level, 1-6
 * @property {string} anchor - Anchor id; repeated slugs get a "-1", "-2", ... suffix (as on GitHub and in the backend)
 */

/**
 * Scans the ATX-style headings ("# Title", "## Title", ...) of a Markdown
 * document using the same rules as the backend's `_scan_markdown_headings`
 * (annotation_rules_utils.py): lines inside fenced code blocks (``` or ~~~)
 * are skipped and repeated slugs are de-duplicated. Slugs use headingAnchor(),
 * the algorithm createMarkdownRenderer() uses to `id`-tag rendered headings.
 * @param {string} markdown
 * @returns {ScannedHeading[]}
 */
function scanHeadings(markdown) {
  /** @type {ScannedHeading[]} */
  const headings = []
  /** @type {Map<string, number>} */
  const seen = new Map()
  let inFence = false
  markdown.split(/\r?\n/).forEach((line, i) => {
    if (/^(`{3,}|~{3,})/.test(line.trim())) {
      inFence = !inFence
      return
    }
    if (inFence) return
    const match = /^(#{1,6})\s+(.+?)(?:\s+#+)?$/.exec(line)
    if (!match) return
    let anchor = headingAnchor(match[2].trim())
    if (seen.has(anchor)) {
      const count = /** @type {number} */ (seen.get(anchor)) + 1
      seen.set(anchor, count)
      anchor = `${anchor}-${count}`
    } else {
      seen.set(anchor, 0)
    }
    headings.push({ line: i + 1, level: match[1].length, anchor })
  })
  return headings
}

/**
 * Finds the 1-based line number of the first ATX-style Markdown heading
 * ("# Title", "## Title", ...) whose anchor id matches `anchor`, so a URL
 * fragment like "#data-correction" (e.g. an interpretation-ref "human" ref
 * pointing at a heading anchor - see docs/development/tei-header-
 * integrations.md) resolves to the same heading here as it does in the
 * rendered preview and in the backend. Headings inside fenced code blocks
 * are ignored; repeated headings are addressed as "title", "title-1", ...
 * @param {string} markdown
 * @param {string} anchor
 * @returns {number|null} 1-based line number, or null if no heading matches
 */
export function findHeadingLineForAnchor(markdown, anchor) {
  return scanHeadings(markdown).find(h => h.anchor === anchor)?.line ?? null
}

/**
 * Replaces the section whose heading anchor is `anchor` with `section`. The
 * section runs from its heading line to the line before the next heading of
 * the same or shallower level (or the end of the text) - the same boundary
 * rule as the backend's `markdown_section_range`.
 * @param {string} markdown - The whole document
 * @param {string} anchor - Heading anchor of the section to replace
 * @param {string} section - Replacement text, including its heading line
 * @returns {string} The spliced document, or `markdown` unchanged if the anchor is missing
 */
export function spliceMarkdownSection(markdown, anchor, section) {
  const headings = scanHeadings(markdown)
  const index = headings.findIndex(h => h.anchor === anchor)
  if (index === -1) return markdown
  const eol = markdown.includes('\r\n') ? '\r\n' : '\n'
  const lines = markdown.split(/\r?\n/)
  const start = headings[index].line
  const next = headings.slice(index + 1).find(h => h.level <= headings[index].level)
  const end = next ? next.line - 1 : lines.length
  const before = lines.slice(0, start - 1).map(l => `${l}${eol}`).join('')
  const after = lines.slice(end).join(eol)
  const text = section.trimEnd().replace(/\r?\n/g, eol)
  return `${before}${text}${eol}${after ? `${eol}${after}` : ''}`
}

/**
 * Whether the document has a heading with the given anchor, i.e. whether
 * spliceMarkdownSection() would find a section to replace.
 * @param {string} markdown
 * @param {string} anchor
 * @returns {boolean}
 */
export function hasMarkdownSection(markdown, anchor) {
  return findHeadingLineForAnchor(markdown, anchor) !== null
}

/**
 * Renders markdown to HTML with standard processing
 * @param {MarkdownIt} md - Markdown renderer instance
 * @param {string} markdown - Markdown content to render
 * @param {object} options - Processing options (see processMarkdownHtml)
 * @returns {string} Processed HTML
 */
export function renderMarkdown(md, markdown, options) {
  // Replace TOC placeholder with generated table of contents (case-insensitive)
  const TOC_REGEX = /^(\[TOC\]|\[toc])$/m
  let processedMarkdown = markdown
  if (TOC_REGEX.test(markdown)) {
    const toc = generateTOC(markdown)
    processedMarkdown = markdown.replace(TOC_REGEX, toc)
  }

  const html = md.render(processedMarkdown)
  return processMarkdownHtml(html, options)
}
