/**
 * Dropdown widget for the status bar
 * Compact dropdown menu with customizable options using Shoelace components. The `tooltip` attribute
 * is rendered as an `sl-tooltip` on the trigger, which is disabled while the menu is open.
 */

/**
 * An entry of the dropdown menu. `text` is HTML. An entry with `divider` is a separator line; an entry
 * with `action` is a command (e.g. "Edit...") that does not change the selection: clicking it dispatches
 * a `widget-action` event with `detail.action`.
 * @typedef {object} StatusDropdownItem
 * @property {string} [value] - Value of a selectable entry
 * @property {string} [text] - Label (HTML)
 * @property {boolean} [disabled]
 * @property {boolean} [selected]
 * @property {boolean} [divider] - A separator line
 * @property {string} [action] - Name of the command
 * @property {string} [icon] - Icon of a command
 */

/**
 * Escapes a string for an HTML attribute value in double quotes
 * @param {string} value
 * @returns {string}
 */
function escapeAttribute(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

class StatusDropdown extends HTMLElement {
  static get observedAttributes() {
    return ['text', 'selected', 'placeholder', 'disabled', 'variant', 'tooltip'];
  }

  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this.items = [];
    this._ready = false;  // Only handle events after fully initialized
    this.render();
  }

  async connectedCallback() {
    // Ensure Shoelace components are defined before rendering
    await Promise.all([
      customElements.whenDefined('sl-dropdown'),
      customElements.whenDefined('sl-menu'),
      customElements.whenDefined('sl-menu-item')
    ]);

    this.parseItems();
    this.render();
    this.setupEventListeners();

    // Mark as ready after a delay to avoid initial Shoelace events
    setTimeout(() => {
      this._ready = true;
    }, 100);
  }

  /**
   * Re-renders on a changed attribute. Setting an attribute to its current value (e.g. `selected`
   * on every state update) does not re-render, since that would close an open menu.
   * @param {string} _name
   * @param {string|null} oldValue
   * @param {string|null} newValue
   */
  attributeChangedCallback(_name, oldValue, newValue) {
    if (oldValue === newValue) return;
    this.render();
  }

  parseItems() {
    // Parse items from child option elements
    const optionElements = this.querySelectorAll('option');
    if (optionElements.length > 0) {
      this.items = Array.from(optionElements).map(option => ({
        value: option.value || option.textContent,
        text: option.textContent,
        disabled: option.hasAttribute('disabled'),
        selected: option.hasAttribute('selected')
      }));
    }
  }

  setupEventListeners() {
    // Use click event on menu items instead of sl-select to avoid Shoelace timing issues
    this.shadowRoot.addEventListener('click', (e) => {
      if (!this._ready) return;

      const menuItem = e.target.closest('sl-menu-item');
      if (!menuItem || menuItem.disabled) return;
      const action = menuItem.dataset.action;
      if (action) {
        menuItem.closest('sl-dropdown')?.hide();
        this.dispatchEvent(new CustomEvent('widget-action', {
          bubbles: true,
          detail: { action, widget: this }
        }));
        return;
      }
      this.selectItem(menuItem.value);
    });
    // The tooltip would cover the open menu and catch its clicks: disable it while the menu is open
    // (the tooltip's own sl-show/sl-hide events bubble too, hence the target check)
    for (const type of ['sl-show', 'sl-hide']) {
      this.shadowRoot.addEventListener(type, (e) => {
        if (!(e.target instanceof HTMLElement) || e.target.tagName !== 'SL-DROPDOWN') return;
        const tooltip = this.shadowRoot.querySelector('sl-tooltip');
        if (!tooltip) return;
        if (type === 'sl-show' || !this.tooltip) {
          tooltip.setAttribute('disabled', '');
        } else {
          tooltip.removeAttribute('disabled');
        }
      });
    }
  }

  disconnectedCallback() {
    // Cleanup handled automatically
  }

  render() {
    const text = this.getAttribute('text') || '';
    const selected = this.getAttribute('selected') || '';
    const placeholder = this.getAttribute('placeholder') || 'Select...';
    const disabled = this.hasAttribute('disabled');
    const tooltip = this.getAttribute('tooltip') || '';

    const selectedItem = this.items.find(item => !item.action && !item.divider && item.value === selected);
    const displayText = selectedItem ? selectedItem.text : (text || placeholder);

    // Create menu items HTML
    // Item texts are HTML, values are escaped so that they can hold quotes (e.g. XPath predicates)
    const menuItems = this.items.map(item => {
      if (item.divider) return '<sl-divider></sl-divider>';
      if (item.action) {
        return `
      <sl-menu-item data-action="${escapeAttribute(item.action)}" ${item.disabled ? 'disabled' : ''}>
        ${item.icon ? `<sl-icon slot="prefix" name="${escapeAttribute(item.icon)}"></sl-icon>` : ''}${item.text}
      </sl-menu-item>`;
      }
      return `
      <sl-menu-item value="${escapeAttribute(item.value)}" ${item.disabled ? 'disabled' : ''}>
        ${item.text}
      </sl-menu-item>`;
    }).join('');

    this.shadowRoot.innerHTML = `
      <style>
        :host {
          display: inline-flex;
          font-size: var(--sl-font-size-x-small);
        }

        sl-dropdown::part(trigger) {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          padding: 2px 6px;
          cursor: pointer;
          user-select: none;
          border-radius: 3px;
          transition: background-color 0.1s ease;
          outline: none;
          background-color: transparent;
          color: var(--sl-color-neutral-600);
          border: none;
          min-height: 18px;
          box-sizing: border-box;
          font-size: var(--sl-font-size-x-small);
        }

        sl-dropdown::part(trigger):hover {
          background-color: var(--sl-color-neutral-100);
        }

        :host([disabled]) sl-dropdown::part(trigger) {
          cursor: not-allowed;
          opacity: 0.5;
          pointer-events: none;
        }

        .trigger,
        .trigger-content {
          display: inline-flex;
          align-items: center;
          gap: 4px;
        }

        .text {
          white-space: nowrap;
          max-width: 100px;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .icon {
          font-size: 8px;
          transition: transform 0.1s ease;
          user-select: none;
          line-height: 1;
        }

        sl-dropdown[open] .icon {
          transform: rotate(180deg);
        }

        sl-dropdown::part(panel) {
          font-size: var(--sl-font-size-x-small);
          min-width: 120px;
          z-index: 9999;
        }

        sl-menu::part(base) {
          font-size: var(--sl-font-size-x-small);
          padding: 4px 0;
        }

        sl-menu-item::part(base) {
          font-size: var(--sl-font-size-x-small);
          padding: 4px 12px;
          min-height: auto;
        }

        sl-menu-item::part(prefix) {
          font-size: var(--sl-font-size-x-small);
        }

        sl-divider {
          --spacing: 2px;
        }

        sl-menu-item::part(label) {
          font-size: var(--sl-font-size-x-small);
          line-height: 1.2;
        }
      </style>
      
      <sl-dropdown ${disabled ? 'disabled' : ''} hoist distance="4" skidding="0">
        <div slot="trigger" class="trigger">
          <sl-tooltip content="${escapeAttribute(tooltip)}" trigger="hover" hoist ${tooltip ? '' : 'disabled'}>
            <span class="trigger-content">
              <span class="text">${displayText}</span>
              <span class="icon">▼</span>
            </span>
          </sl-tooltip>
        </div>
        <sl-menu>
          ${menuItems}
        </sl-menu>
      </sl-dropdown>
    `;
  }

  selectItem(value) {
    const item = this.items.find(i => !i.action && !i.divider && i.value === value);
    if (!item || item.disabled) return;

    this.selected = value;

    this.dispatchEvent(new CustomEvent('widget-change', {
      bubbles: true,
      detail: {
        value: value,
        text: item.text,
        widget: this
      }
    }));
  }

  get text() {
    return this.getAttribute('text') || '';
  }

  set text(value) {
    if (value) {
      this.setAttribute('text', value);
    } else {
      this.removeAttribute('text');
    }
  }

  get selected() {
    return this.getAttribute('selected') || '';
  }

  set selected(value) {
    if (value) {
      this.setAttribute('selected', value);
    } else {
      this.removeAttribute('selected');
    }
  }

  get tooltip() {
    return this.getAttribute('tooltip') || '';
  }

  set tooltip(value) {
    if (value) {
      this.setAttribute('tooltip', value);
    } else {
      this.removeAttribute('tooltip');
    }
  }

  get placeholder() {
    return this.getAttribute('placeholder') || 'Select...';
  }

  set placeholder(value) {
    this.setAttribute('placeholder', value);
  }

  get disabled() {
    return this.hasAttribute('disabled');
  }

  set disabled(value) {
    if (value) {
      this.setAttribute('disabled', '');
    } else {
      this.removeAttribute('disabled');
    }
  }

  /**
   * Set dropdown items programmatically
   * @param {StatusDropdownItem[]} items
   */
  setItems(items) {
    this.items = items || [];
    this.render();
  }

  /**
   * Add a new item to the dropdown
   * @param {Object} item - {value, text, disabled?, selected?}
   */
  addItem(item) {
    this.items.push(item);
    this.render();
  }

  /**
   * Remove an item from the dropdown
   * @param {string} value - Value of the item to remove
   */
  removeItem(value) {
    this.items = this.items.filter(item => item.value !== value);
    this.render();
  }

  /**
   * Clear all items
   */
  clearItems() {
    this.items = [];
    this.render();
  }
}

customElements.define('status-dropdown', StatusDropdown);

export { StatusDropdown };