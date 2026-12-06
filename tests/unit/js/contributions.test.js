/**
 * Unit tests for the ordering of contributions to shared UI containers
 * @testCovers app/src/modules/contributions.js
 */

import { describe, it, mock } from 'node:test';
import assert from 'node:assert';
import { groupBySection, sortContributions, warnDeprecatedField } from '../../../app/src/modules/contributions.js';

/**
 * A stand-in for an element with a name attribute
 * @param {string} name
 * @returns {HTMLElement}
 */
const el = name => /** @type {HTMLElement} */ (/** @type {unknown} */ ({ getAttribute: attr => (attr === 'name' ? name : null) }));

/**
 * @param {string} name
 * @param {string} [section]
 * @param {number} [order]
 */
const c = (name, section, order) => ({ element: el(name), section, order });

/** @param {Array<{element: HTMLElement}>} list */
const names = list => list.map(x => x.element.getAttribute('name')).join(' ');

describe('sortContributions', () => {
  it('sorts by listed section, then order, then name', () => {
    const sorted = sortContributions([
      c('logout', 'session', 0), c('tokens', 'account', 20), c('keys', 'account', 10),
      c('profile', 'account'), c('fullname', 'user', 0), c('b', 'user', 5), c('a', 'user', 5)
    ], ['user', 'account', 'session']);
    assert.strictEqual(names(sorted), 'fullname a b profile keys tokens logout');
  });

  it('puts contributions without a section into the default section', () => {
    assert.strictEqual(names(sortContributions([c('x', 'b'), c('y')], ['a', 'b'], 'b')), 'x y');
    assert.strictEqual(names(sortContributions([c('x', 'b'), c('y')], ['a', 'b'])), 'y x');
  });

  it('puts unknown sections after the listed ones, sorted by name', () => {
    const sorted = sortContributions([c('z', 'zeta'), c('k', 'known'), c('a', 'alpha')], ['known']);
    assert.strictEqual(names(sorted), 'k a z');
  });

  it('does not depend on the input order', () => {
    const items = [c('a', 's2', 1), c('b', 's1', 2), c('c', 's1', 1), c('d', 's2', 1), c('e', 'other', 0)];
    const expected = names(sortContributions(items, ['s1', 's2']));
    for (let i = 0; i < 20; i++) {
      const shuffled = [...items].sort(() => Math.random() - 0.5);
      assert.strictEqual(names(sortContributions(shuffled, ['s1', 's2'])), expected);
    }
  });

  it('does not modify its input', () => {
    const items = [c('b', 's', 2), c('a', 's', 1)];
    sortContributions(items, ['s']);
    assert.strictEqual(names(items), 'b a');
  });
});

describe('groupBySection', () => {
  it('groups consecutive contributions of a section', () => {
    const groups = groupBySection(sortContributions([c('a', 'x'), c('b', 'y'), c('c', 'x')], ['x', 'y']));
    assert.deepStrictEqual(groups.map(g => [g.section, names(g.items)]), [['x', 'a c'], ['y', 'b']]);
  });
});

describe('warnDeprecatedField', () => {
  it('warns once per container, field and element', () => {
    const warn = mock.method(console, 'warn', () => {});
    try {
      warnDeprecatedField('test.container', 'after', '"section"', c('item'));
      warnDeprecatedField('test.container', 'after', '"section"', c('item'));
      warnDeprecatedField('test.container', 'after', '"section"', c('other'));
      assert.strictEqual(warn.mock.callCount(), 2);
      assert.match(String(warn.mock.calls[0].arguments[0]), /test.container: the "after" field .* \(element "item"\), use "section"/);
    } finally {
      warn.mock.restore();
    }
  });
});
