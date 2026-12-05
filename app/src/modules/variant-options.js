/**
 * Options of the "Model Variant" selectbox: the variants of the loaded files, grouped by the
 * extractor that declares them, with the label, description and icon the extractor gives each
 * variant (`variantInfo` of the extractor list). The description is shown in the Shoelace tooltip
 * of an information icon at the right of the option. The config keys `variant-filter.include` and
 * `variant-filter.exclude` limit the variants shown.
 */

/**
 * @import { ExtractorInfo, VariantInfo } from './api-client-v1.js'
 */
import { SlOption, SlIcon, SlDivider, SlTooltip } from '../ui.js'

/**
 * @typedef {object} VariantOption
 * @property {string} id - The variant id, the value of the option
 * @property {string} label - The label shown in the menu: the declared label, else the id
 * @property {string|null} description - Longer description shown as tooltip, if declared
 * @property {string|null} icon - Shoelace icon name, if declared
 */

/**
 * @typedef {object} VariantGroup
 * @property {string|null} name - The extractor name, `null` for variants that no extractor declares
 * @property {VariantOption[]} variants - The variants of the group, sorted by label
 */

/**
 * Config key with the patterns of the variants to show in the variant selectboxes: if non-empty,
 * only variants whose id matches at least one pattern are shown.
 */
export const VARIANT_FILTER_INCLUDE_KEY = 'variant-filter.include'

/**
 * Config key with the patterns of the variants to hide from the variant selectboxes, even if
 * they match an include pattern.
 */
export const VARIANT_FILTER_EXCLUDE_KEY = 'variant-filter.exclude'

/**
 * Parses a comma-separated list of double-quoted regular expressions, the syntax of the
 * `llm.model-filter.*` config keys. A non-empty value without double quotes is one single
 * pattern. Invalid patterns are skipped and reported through `onError`.
 * @param {unknown} raw - The config value
 * @param {(pattern: string, error: unknown) => void} [onError] - Called for each invalid pattern
 * @returns {RegExp[]}
 */
export function parseVariantPatterns(raw, onError) {
  const value = typeof raw === 'string' ? raw.trim() : ''
  const quoted = [...value.matchAll(/"([^"]*)"/g)].map(match => match[1])
  const sources = quoted.length ? quoted : (value ? [value] : [])
  /** @type {RegExp[]} */
  const patterns = []
  for (const source of sources) {
    try {
      patterns.push(new RegExp(source))
    } catch (error) {
      onError?.(source, error)
    }
  }
  return patterns
}

/**
 * Filters variant ids by include and exclude patterns, matched as substring search against the
 * id. A variant is kept if it matches no exclude pattern and, if there are include patterns, at
 * least one include pattern. Without patterns all variants are kept.
 * @param {Iterable<string>} variantIds
 * @param {RegExp[]} include
 * @param {RegExp[]} exclude
 * @returns {string[]}
 */
export function filterVariants(variantIds, include, exclude) {
  return [...variantIds].filter(id =>
    !exclude.some(pattern => pattern.test(id)) &&
    (!include.length || include.some(pattern => pattern.test(id))))
}

/**
 * Reads the variant filter patterns from the config.
 * @param {{get: (key: string, defaultValue?: any) => Promise<any>}} config - The config plugin
 * @param {(pattern: string, error: unknown) => void} [onError] - Called for each invalid pattern
 * @returns {Promise<{include: RegExp[], exclude: RegExp[]}>}
 */
export async function getVariantFilter(config, onError) {
  const [include, exclude] = await Promise.all([
    config.get(VARIANT_FILTER_INCLUDE_KEY, ''),
    config.get(VARIANT_FILTER_EXCLUDE_KEY, '')
  ])
  return { include: parseVariantPatterns(include, onError), exclude: parseVariantPatterns(exclude, onError) }
}

/**
 * Groups variant ids by the extractor that declares them. Groups follow the order of the
 * extractor names, the variants within a group are sorted by label. Variants that no extractor
 * declares (e.g. from a plugin that is not installed) form a last group without name.
 * @param {Iterable<string>} variantIds - The variant ids to show
 * @param {ExtractorInfo[]} extractors - The extractor list
 * @returns {VariantGroup[]}
 */
export function groupVariants(variantIds, extractors) {
  /** @type {Map<string, {extractor: ExtractorInfo, info: VariantInfo|undefined}>} */
  const owners = new Map()
  for (const extractor of extractors) {
    for (const id of extractor.variants ?? []) {
      if (!owners.has(id)) owners.set(id, { extractor, info: extractor.variantInfo?.[id] })
    }
  }

  /** @type {Map<string, VariantGroup>} */
  const groups = new Map()
  /** @type {VariantGroup} */
  const other = { name: null, variants: [] }
  for (const id of new Set(variantIds)) {
    const owner = owners.get(id)
    /** @type {VariantOption} */
    const option = {
      id,
      label: owner?.info?.label || id,
      description: owner?.info?.description || null,
      icon: owner?.info?.icon || null
    }
    if (!owner) {
      other.variants.push(option)
      continue
    }
    const name = owner.extractor.name || owner.extractor.id
    if (!groups.has(name)) groups.set(name, { name, variants: [] })
    groups.get(name)?.variants.push(option)
  }

  const result = [...groups.values()].sort((a, b) => String(a.name).localeCompare(String(b.name)))
  if (other.variants.length) result.push(other)
  for (const group of result) group.variants.sort((a, b) => a.label.localeCompare(b.label))
  return result
}

/**
 * Creates the option for a variant: its icon as prefix, its label, and an information icon as
 * suffix whose tooltip shows the description and the variant id. Variants shown by their id
 * without description get no information icon.
 * @param {VariantOption} variant
 * @returns {HTMLElement}
 */
export function createVariantOption(variant) {
  const option = /** @type {HTMLElement & {value: string, size: string}} */ (new SlOption())
  option.value = variant.id
  option.size = 'small'
  if (variant.icon) {
    option.append(createIcon(variant.icon, 'prefix'))
  }
  option.append(document.createTextNode(variant.label))
  if (variant.description || variant.label !== variant.id) {
    option.append(createInfoTooltip(variant))
  }
  return option
}

/**
 * @param {string} name - Icon name
 * @param {string} [slot] - Slot of the icon in its parent
 * @returns {HTMLElement}
 */
function createIcon(name, slot) {
  const icon = /** @type {HTMLElement & {name: string}} */ (new SlIcon())
  if (slot) icon.slot = slot
  icon.name = name
  icon.setAttribute('name', name)
  return icon
}

/** Show/hide events of `sl-tooltip`, which bubble */
const TOOLTIP_EVENTS = ['sl-show', 'sl-after-show', 'sl-hide', 'sl-after-hide']

/**
 * Creates the information icon with the tooltip of a variant, for the suffix slot of its option.
 * The tooltip is hoisted, so that the listbox does not clip it, and opens to the right of the menu.
 * Clicking the icon does not select the option.
 * @param {VariantOption} variant
 * @returns {HTMLElement}
 */
function createInfoTooltip(variant) {
  const tooltip = /** @type {HTMLElement & {placement: string, hoist: boolean}} */ (new SlTooltip())
  tooltip.slot = 'suffix'
  tooltip.className = 'variant-info'
  tooltip.setAttribute('placement', 'right')
  tooltip.setAttribute('hoist', '')
  const content = document.createElement('div')
  content.slot = 'content'
  if (variant.description) {
    const description = document.createElement('div')
    description.textContent = variant.description
    content.append(description)
  }
  const id = document.createElement('code')
  id.className = 'variant-info-id'
  id.textContent = variant.id
  content.append(id)
  tooltip.append(content, createIcon('info-circle'))
  // The select chooses an option on mouseup: a click on the icon only shows the description
  tooltip.addEventListener('mouseup', event => event.stopPropagation())
  // The tooltip's show/hide events bubble to the select, whose listeners take them for the
  // listbox opening or closing (the toolbar would drop the listbox behind other toolbars)
  for (const type of TOOLTIP_EVENTS) {
    tooltip.addEventListener(type, event => event.stopPropagation())
  }
  return tooltip
}

/**
 * Appends the grouped variant options to a selectbox: a header per group, groups separated by
 * a divider. With a single group without name (no extractor declares any of the variants) no
 * header is added.
 * @param {HTMLElement} select - The selectbox
 * @param {VariantGroup[]} groups - The groups from {@link groupVariants}
 */
export function appendVariantOptions(select, groups) {
  const withHeaders = groups.some(group => group.name !== null)
  for (const group of groups) {
    if (withHeaders) {
      select.append(new SlDivider())
      const header = document.createElement('small')
      header.className = 'variant-group-header'
      header.textContent = group.name ?? 'Other'
      select.append(header)
    }
    for (const variant of group.variants) select.append(createVariantOption(variant))
  }
}
