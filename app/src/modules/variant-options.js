/**
 * Options of the "Model Variant" selectbox: the variants of the loaded files, grouped by the
 * extractor that declares them, with the label, description and icon the extractor gives each
 * variant (`variantInfo` of the extractor list).
 */

/**
 * @import { ExtractorInfo, VariantInfo } from './api-client-v1.js'
 */
import { SlOption, SlIcon, SlDivider } from '../ui.js'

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
 * Creates the option for a variant: its label, its description as tooltip (the variant id is
 * appended so that it stays findable) and its icon as prefix.
 * @param {VariantOption} variant
 * @returns {HTMLElement}
 */
export function createVariantOption(variant) {
  const option = /** @type {HTMLElement & {value: string, size: string}} */ (new SlOption())
  option.value = variant.id
  option.size = 'small'
  if (variant.icon) {
    const icon = /** @type {HTMLElement & {name: string}} */ (new SlIcon())
    icon.slot = 'prefix'
    icon.name = variant.icon
    icon.setAttribute('name', variant.icon)
    option.append(icon)
  }
  option.append(document.createTextNode(variant.label))
  const title = [variant.description, variant.label !== variant.id ? variant.id : null].filter(Boolean).join('\n\n')
  if (title) option.title = title
  return option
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
