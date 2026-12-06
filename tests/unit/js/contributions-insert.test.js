/**
 * Unit tests for inserting contributions into containers by order, independent of the call order
 * @testCovers app/src/modules/contributions.js
 * @testCovers app/src/modules/panels/status-bar.js
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>');
global.window = dom.window;
global.document = dom.window.document;
global.HTMLElement = dom.window.HTMLElement;
global.customElements = dom.window.customElements;
global.getComputedStyle = dom.window.getComputedStyle;
global.requestAnimationFrame = callback => setTimeout(callback, 0);

const { insertByOrder } = await import('../../../app/src/modules/contributions.js');
const { StatusBar } = await import('../../../app/src/modules/panels/status-bar.js');

/**
 * @param {string} id
 * @param {string} [name]
 * @returns {HTMLElement}
 */
function widget(id, name) {
  const el = document.createElement('span');
  el.id = id;
  if (name) el.setAttribute('name', name);
  return el;
}

/**
 * Ids of the children of an element, optionally only those in a slot
 * @param {Element} parent
 * @param {string} [slot]
 * @returns {string[]}
 */
const ids = (parent, slot) => [...parent.children].filter(el => !slot || el.getAttribute('slot') === slot).map(el => el.id);

describe('insertByOrder', () => {
  it('keeps static children first and sorts contributions by order, whatever the call order', () => {
    for (const calls of [['a', 'b'], ['b', 'a']]) {
      const group = document.createElement('div');
      group.append(widget('static'));
      const orders = { a: 10, b: 20 };
      for (const id of calls) insertByOrder(group, widget(id), orders[id]);
      assert.deepStrictEqual(ids(group), ['static', 'a', 'b'], calls.join());
    }
  });

  it('sorts equal orders by name, and keeps unnamed ones in call order', () => {
    const group = document.createElement('div');
    insertByOrder(group, widget('z', 'zeta'), 5);
    insertByOrder(group, widget('a', 'alpha'), 5);
    insertByOrder(group, widget('u1'), 5);
    insertByOrder(group, widget('u2'), 5);
    assert.deepStrictEqual(ids(group), ['a', 'z', 'u1', 'u2']);
  });
});

describe('StatusBar order', () => {
  it('sorts the widgets of a slot by order, independent of the call order', () => {
    for (const reverse of [false, true]) {
      const bar = /** @type {StatusBar} */ (document.createElement('status-bar'));
      document.body.append(bar);
      bar.add(widget('core-left'), 'left', 1);
      bar.add(widget('core-right'), 'right', 1);
      const contributed = [
        () => bar.add(widget('info'), 'left', 1, 10),
        () => bar.add(widget('switch'), 'left', 3, 30),
        () => bar.add(widget('dropdown'), 'left', 2, 20),
        () => bar.add(widget('meter'), 'right', 4, 10),
      ];
      for (const add of reverse ? contributed.reverse() : contributed) add();
      assert.deepStrictEqual(ids(bar, 'left'), ['core-left', 'info', 'dropdown', 'switch']);
      assert.deepStrictEqual(ids(bar, 'right'), ['core-right', 'meter']);
      bar.remove();
    }
  });
});
