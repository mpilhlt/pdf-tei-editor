/**
 * Ordering of contributions to shared UI containers
 *
 * Plugins contribute elements to containers that other plugins own (the toolbar, menus, status
 * bars, the XML editor toolbar and context menu, help topics, ...). Every contribution has the
 * same shape:
 *
 * ```javascript
 * { element, section: 'account', order: 20 }
 * ```
 *
 * The container lists its sections in display order and sorts the contributions by section, then
 * by ascending `order` (left to right, top to bottom), then by the element's `name` attribute.
 * The result never depends on the order in which plugins are registered or started, so plugins
 * can be added or removed without changing where the other plugins' items appear.
 *
 * Containers may accept further fields, e.g. `priority` (overflow priority) in panels.
 */

/**
 * A contribution to a shared container
 * @typedef {Object} Contribution
 * @property {HTMLElement} element - The element to insert
 * @property {string} [section] - Section of the container; containers define a default
 * @property {number} [order] - Position within the section, ascending. Default: 0
 */

/**
 * The `name` attribute of a contribution's element, used to break ties.
 * @param {Contribution} contribution
 * @returns {string}
 */
function nameOf(contribution) {
  return contribution.element?.getAttribute?.('name') ?? '';
}

/**
 * Sort contributions by section, then `order`, then the element's `name` attribute. Sections not
 * listed in `sections` come after the listed ones, sorted by name. The input is not modified.
 * @template {Contribution} T
 * @param {T[]} contributions
 * @param {readonly string[]} [sections=[]] - Section names in display order
 * @param {string} [defaultSection] - Section of contributions without one; default: the first listed section
 * @returns {T[]}
 */
export function sortContributions(contributions, sections = [], defaultSection = sections[0] ?? '') {
  /** @param {T} c */
  const sectionOf = c => c.section ?? defaultSection;
  /** @param {string} section */
  const rank = section => {
    const index = sections.indexOf(section);
    return index === -1 ? sections.length : index;
  };
  return contributions
    .map((contribution, index) => ({ contribution, index }))
    .sort((a, b) => {
      const sa = sectionOf(a.contribution);
      const sb = sectionOf(b.contribution);
      return rank(sa) - rank(sb)
        || (rank(sa) === sections.length ? sa.localeCompare(sb) : 0)
        || (a.contribution.order ?? 0) - (b.contribution.order ?? 0)
        || nameOf(a.contribution).localeCompare(nameOf(b.contribution))
        || a.index - b.index;
    })
    .map(({ contribution }) => contribution);
}

/**
 * The element before which an element with the given `order` and `name` belongs among
 * `siblings`, which are in display order: the first sibling with a higher order, or with the same
 * order and a later name. Siblings without a `data-order` attribute count as order 0. Elements
 * without a name go after the siblings with the same order, in the order in which they are inserted.
 * @param {Element[]} siblings
 * @param {number} order
 * @param {string} [name='']
 * @returns {Element|null} `null` to append after the last sibling
 */
export function findInsertionPoint(siblings, order, name = '') {
  return siblings.find(sibling => {
    const siblingOrder = Number(/** @type {HTMLElement} */ (sibling).dataset?.order ?? 0) || 0;
    if (siblingOrder !== order) return siblingOrder > order;
    return name !== '' && (sibling.getAttribute('name') ?? '').localeCompare(name) > 0;
  }) ?? null;
}

/**
 * Insert an element into a container by ascending `order` (stored as `data-order`), then by its
 * `name` attribute, independent of the order of the calls. Children without `data-order` count as
 * order 0, so static children of a template come before contributions with a positive order.
 * @param {Element} container
 * @param {HTMLElement} element
 * @param {number} [order=0]
 */
export function insertByOrder(container, element, order = 0) {
  element.dataset.order = String(order);
  const siblings = [...container.children].filter(child => child !== element);
  container.insertBefore(element, findInsertionPoint(siblings, order, element.getAttribute('name') ?? ''));
}

/**
 * Group sorted contributions by section, keeping their order.
 * @template {Contribution} T
 * @param {T[]} sorted - Output of {@link sortContributions}
 * @param {string} [defaultSection='']
 * @returns {Array<{section: string, items: T[]}>}
 */
export function groupBySection(sorted, defaultSection = '') {
  /** @type {Array<{section: string, items: T[]}>} */
  const groups = [];
  for (const contribution of sorted) {
    const section = contribution.section ?? defaultSection;
    const last = groups.at(-1);
    if (last && last.section === section) last.items.push(contribution);
    else groups.push({ section, items: [contribution] });
  }
  return groups;
}

/**
 * Id of a task menu of the toolbar
 * @typedef {'ai'|'tools'|'reports'|'admin'} ToolsMenuId
 */

/**
 * A contribution to the task menus (`ep.tools.menuItems`), see app/src/plugins/tools/plugin.js
 * @typedef {object} ToolsMenuContribution
 * @property {HTMLElement} element - The menu item
 * @property {string} section - Section key, see `SECTIONS` in tools.js
 * @property {number} [order=0] - Position within the section, ascending; ties are broken by the item's `name`
 * @property {ToolsMenuId} [menu] - Menu of a section that tools.js does not list
 * @property {string} [label] - Label of a section that tools.js does not list
 */

/**
 * A help topic contributed through `ep.help.topics`, see app/src/plugins/help/plugin.js
 * @typedef {object} HelpTopicContribution
 * @property {string} label - Topic display name
 * @property {string} icon - Shoelace icon name
 * @property {() => void} callback - Handler when the topic is selected
 * @property {number} [order=0] - Position in the menu, ascending
 */

/** @type {Set<string>} */
const warned = new Set();

/**
 * Warn once per container and field that a contribution uses a deprecated field.
 * @param {string} container - Extension point or container name
 * @param {string} field - The deprecated field
 * @param {string} replacement - What to use instead
 * @param {Contribution} [contribution] - For the element name in the message
 */
export function warnDeprecatedField(container, field, replacement, contribution) {
  const key = `${container}:${field}:${contribution ? nameOf(contribution) : ''}`;
  if (warned.has(key)) return;
  warned.add(key);
  const name = contribution && nameOf(contribution) ? ` (element "${nameOf(contribution)}")` : '';
  console.warn(`${container}: the "${field}" field of contributions is deprecated${name}, use ${replacement}`);
}
