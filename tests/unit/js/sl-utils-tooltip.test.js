/**
 * Unit tests for disableTooltipWhileOpen() in sl-utils.js
 *
 * @testCovers app/src/modules/sl-utils.js
 */

import { describe, it, mock } from 'node:test'
import assert from 'node:assert'
import { JSDOM } from 'jsdom'

const dom = new JSDOM('<!DOCTYPE html>')
globalThis.document = dom.window.document

mock.module('@shoelace-style/shoelace/dist/components/alert/alert.js', { defaultExport: class {} })

const { disableTooltipWhileOpen } = await import('../../../app/src/modules/sl-utils.js')

/**
 * A tooltip around a dropdown with a menu item, as plain elements
 * @returns {{tooltip: any, dropdown: HTMLElement, item: HTMLElement}}
 */
function setup() {
  const tooltip = /** @type {any} */ (document.createElement('div'))
  tooltip.disabled = false
  tooltip.hideCalls = 0
  tooltip.hide = () => { tooltip.hideCalls++ }
  const dropdown = document.createElement('div')
  const item = document.createElement('div')
  dropdown.append(item)
  tooltip.append(dropdown)
  disableTooltipWhileOpen(/** @type {any} */ (dropdown), tooltip)
  return { tooltip, dropdown, item }
}

/**
 * @param {HTMLElement} target
 * @param {string} type
 */
function fire(target, type) {
  target.dispatchEvent(new dom.window.Event(type, { bubbles: true }))
}

describe('disableTooltipWhileOpen', () => {
  it('disables and hides the tooltip while the menu is open', () => {
    const { tooltip, dropdown } = setup()
    fire(dropdown, 'sl-show')
    assert.strictEqual(tooltip.disabled, true)
    assert.strictEqual(tooltip.hideCalls, 1)
    fire(dropdown, 'sl-after-hide')
    assert.strictEqual(tooltip.disabled, false)
  })

  it('ignores events bubbling up from inside the menu', () => {
    const { tooltip, dropdown, item } = setup()
    fire(item, 'sl-show')
    assert.strictEqual(tooltip.disabled, false)
    fire(dropdown, 'sl-show')
    fire(item, 'sl-after-hide')
    assert.strictEqual(tooltip.disabled, true)
  })
})
