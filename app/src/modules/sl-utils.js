/**
 * @registerModule
 */

import SlAlert from '@shoelace-style/shoelace/dist/components/alert/alert.js'
import { escapeHtml } from './browser-utils.js';

/**
 * @import { SlDropdown, SlTooltip } from '../ui.js'
 */

/*  <sl-icon name="info-circle"> */

export function notify(message, variant = 'primary', icon = 'info-circle', duration = 3000) {
    const alert = Object.assign(new SlAlert, {
      variant,
      closable: true,
      duration: duration,
      innerHTML: `
        <sl-icon name="${icon}" slot="icon"></sl-icon>
        ${escapeHtml(message)}
      `
    });
    document.body.append(alert);
    return alert.toast();
  }
  
/**
 * Keeps a tooltip around a dropdown from covering the open menu. The menu is inside the tooltip, so
 * the tooltip would show again while the pointer is over the menu and catch the clicks on its first
 * entries. The tooltip is disabled while the menu is open (the tooltip's own and the menu items'
 * sl-show/sl-hide events bubble too, hence the target check).
 * @param {SlDropdown} dropdown
 * @param {SlTooltip} tooltip - The tooltip around the dropdown
 */
export function disableTooltipWhileOpen(dropdown, tooltip) {
  dropdown.addEventListener('sl-show', event => {
    if (event.target !== dropdown) return
    tooltip.disabled = true
    tooltip.hide()
  })
  dropdown.addEventListener('sl-after-hide', event => {
    if (event.target === dropdown) tooltip.disabled = false
  })
}
