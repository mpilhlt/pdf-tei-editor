#!/usr/bin/env node

/**
 * Unit tests for the task menus of the toolbar (AI tools, Tools, Reports, Admin) and their sections.
 * @testCovers app/src/plugins/tools.js
 */

import { describe, it, mock } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>');
global.window = dom.window;
global.document = dom.window.document;
global.HTMLElement = dom.window.HTMLElement;
global.Node = dom.window.Node;
global.MutationObserver = dom.window.MutationObserver;

// Stand-in for Shoelace's menu item, which the tools plugin asks to render again when a menu returns to its group
class MenuItemStub extends dom.window.HTMLElement {
  updates = 0;
  requestUpdate() { this.updates++; }
}
dom.window.customElements.define('sl-menu-item', MenuItemStub);

/** @type {Record<string, string>} */
const templates = {
  'tools-button': readFileSync(new URL('../../../app/src/templates/tools-button.html', import.meta.url), 'utf-8'),
  'admin-button': readFileSync(new URL('../../../app/src/templates/admin-button.html', import.meta.url), 'utf-8'),
};
const { createNavigableElement } = await import('../../../app/src/modules/navigable-element.js');

// The real ui-system loads templates over HTTP; build the button groups from the template files instead
mock.module('../../../app/src/modules/ui-system.js', {
  namedExports: {
    registerTemplate: async () => {},
    createSingleFromTemplate: (/** @type {string} */ name) => {
      const container = document.createElement('div');
      container.innerHTML = templates[name];
      return /** @type {HTMLElement} */ (container.querySelector('sl-button-group'));
    },
    createNavigableElement,
  },
});

const { default: ToolsPlugin } = await import('../../../app/src/plugins/tools.js');
const { default: ep } = await import('../../../app/src/extension-points.js');

/**
 * @param {string} text
 * @returns {HTMLElement}
 */
function item(text) {
  const el = document.createElement('sl-menu-item');
  el.textContent = text;
  return el;
}

/**
 * The visible children of a menu: section labels, items and `---` for dividers
 * @param {Element} menu
 * @returns {string[]}
 */
function sequence(menu) {
  return [...menu.children]
    .filter(el => /** @type {HTMLElement} */ (el).style.display !== 'none')
    .map(el => el.tagName === 'SL-DIVIDER' ? '---' : el.textContent);
}

/** @returns {ToolsPlugin} A tools plugin with its button groups created */
function createTools() {
  const tools = new ToolsPlugin(/** @type {any} */ ({}));
  tools[ep.toolbar.contentItems]();
  return tools;
}

/**
 * Names of the dropdowns in a button group, in order
 * @param {Element} group
 * @returns {string[]}
 */
function dropdowns(group) {
  return [...group.querySelectorAll('sl-dropdown')].map(el => el.getAttribute('name'));
}

describe('Toolbar task menus', () => {
  it('adds items to an existing section after its last item, and orders sections as in SECTIONS', () => {
    const tools = createTools();
    tools.addMenuItems([item('Correct')], 'annotation');
    tools.addMenuItems([item('Model')], 'inference');
    tools.addMenuItems([item('Test model'), item('Test results')], 'inference');
    tools.addMenuItems([item('Review')], 'annotation');
    assert.deepStrictEqual(sequence(tools.getMenu('ai')), [
      'Model', 'Model', 'Test model', 'Test results', '---',
      'Annotation', 'Correct', 'Review',
    ]);
  });

  it('puts each section into its menu, aliases included', () => {
    const tools = createTools();
    tools.addMenuItems([item('Find OCR errors')], 'ocr');
    tools.addMenuItems([item('Edit rules')], 'document-rules');
    tools.addMenuItems([item('Generate RelaxNG schema')], 'converter');
    tools.addMenuItems([item('Annotation history')], 'document');
    tools.addMenuItems([item('Show Logs')], 'admin');
    tools.addMenuItems([item('Garbage Collection')], 'admin-data');
    tools.addMenuItems([item('Manage Access')], 'admin-access');
    assert.deepStrictEqual(sequence(tools.getMenu('ai')), ['OCR', 'Find OCR errors']);
    assert.deepStrictEqual(sequence(tools.getMenu('tools')), ['Document rules', 'Edit rules', '---', 'Schema', 'Generate RelaxNG schema']);
    assert.deepStrictEqual(sequence(tools.getMenu('reports')), ['This document', 'Annotation history']);
    assert.deepStrictEqual(sequence(tools.getMenu('admin')), [
      'Users & access', 'Manage Access', '---', 'System', 'Show Logs', '---', 'Data', 'Garbage Collection',
    ]);
  });

  it('opens an unknown section at the end of the Tools menu, or of the menu given', () => {
    const tools = createTools();
    tools.addMenuItems([item('Export')], 'exporter');
    tools.addMenuItems([item('Sync')], 'sync');
    tools.addMenuItems([item('Stats')], 'usage-stats', { menu: 'reports', label: 'Usage' });
    assert.deepStrictEqual(sequence(tools.getMenu('tools')), ['Sync', 'Sync', '---', 'Exporter', 'Export']);
    assert.deepStrictEqual(sequence(tools.getMenu('reports')), ['Usage', 'Stats']);
  });

  it('shows only menus with visible items, in their order, and hides empty groups', () => {
    const tools = createTools();
    const [toolsGroup, adminGroup] = tools[ep.toolbar.contentItems]().map(c => c.element);
    assert.strictEqual(toolsGroup.style.display, 'none');
    const report = item('Progress');
    tools.addMenuItems([report], 'collection');
    tools.addMenuItems([item('Model')], 'inference');
    assert.deepStrictEqual(dropdowns(toolsGroup), ['aiDropdown', 'reportsDropdown']);
    assert.strictEqual(toolsGroup.style.display, 'inline-flex');
    assert.strictEqual(adminGroup.style.display, 'none');

    const rules = item('Edit rules');
    tools.addMenuItems([rules], 'document-rules');
    assert.deepStrictEqual(dropdowns(toolsGroup), ['aiDropdown', 'toolsDropdown', 'reportsDropdown']);
  });

  it('takes a menu out when all its items are hidden, and the section label too', async () => {
    const tools = createTools();
    const [toolsGroup] = tools[ep.toolbar.contentItems]().map(c => c.element);
    const report = item('Progress');
    tools.addMenuItems([report], 'collection');
    tools.addMenuItems([item('Model')], 'inference');
    report.style.display = 'none';
    await new Promise(resolve => setTimeout(resolve, 0)); // MutationObserver
    assert.deepStrictEqual(dropdowns(toolsGroup), ['aiDropdown']);
    assert.deepStrictEqual(sequence(tools.getMenu('reports')), []);
  });

  it('renders the items of a menu again when the menu returns to its group', async () => {
    const tools = createTools();
    const [toolsGroup] = tools[ep.toolbar.contentItems]().map(c => c.element);
    const report = /** @type {MenuItemStub} */ (item('Progress'));
    tools.addMenuItems([report], 'collection');
    report.style.display = 'none';
    await new Promise(resolve => setTimeout(resolve, 0)); // MutationObserver
    assert.deepStrictEqual(dropdowns(toolsGroup), []);
    const before = report.updates;
    report.style.display = '';
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.deepStrictEqual(dropdowns(toolsGroup), ['reportsDropdown']);
    assert.ok(report.updates > before);
  });

  it('removes items and their emptied sections', () => {
    const tools = createTools();
    const [toolsGroup] = tools[ep.toolbar.contentItems]().map(c => c.element);
    const a = item('A');
    const b = item('B');
    tools.addMenuItems([a], 'grobid');
    tools.addMenuItems([b], 'sync');
    tools.removeMenuItems([a]);
    assert.deepStrictEqual(sequence(tools.getMenu('tools')), ['Sync', 'B']);
    tools.removeMenuItems([b]);
    assert.deepStrictEqual([...tools.getMenu('tools').children], []);
    assert.strictEqual(toolsGroup.style.display, 'none');
  });
});

describe('Toolbar task menus: order within a section', () => {
  it('puts items with a higher order after the others, whenever they are added', () => {
    const tools = createTools();
    tools.addMenuItems([item('Show Logs')], 'admin-system', { order: 100 });
    tools.addMenuItems([item('Configuration Editor')], 'admin-system');
    tools.addMenuItems([item('Jobs')], 'admin-system');
    tools.addMenuItems([item('Inference endpoints')], 'admin-system', { order: 100 });
    assert.deepStrictEqual(sequence(tools.getMenu('admin')), [
      'System', 'Configuration Editor', 'Jobs', 'Show Logs', 'Inference endpoints',
    ]);
  });

  it('adds the contributions of ep.tools.menuItems in start(), independent of the order of the plugins', async () => {
    /** @param {Array<Array<{element: HTMLElement, section: string, order?: number}>>} results */
    const run = async results => {
      const tools = createTools();
      tools.getDependency = () => ({ debug() {} });
      Object.defineProperty(tools, 'context', { value: { invokePluginEndpoint: async () => results } });
      await tools.start();
      return [sequence(tools.getMenu('ai')), sequence(tools.getMenu('admin'))];
    };
    const contributions = () => [
      [{ element: item('Find OCR errors'), section: 'ocr', order: 10 }],
      [{ element: item('Correct OCR errors'), section: 'ocr', order: 20 }],
      [{ element: item('Default Model'), section: 'inference', order: 0 }],
      [{ element: item('Plugins'), section: 'admin-system', order: 20 }, { element: item('Config'), section: 'admin-system', order: 10 }],
      null,
    ];
    const expected = [
      ['Model', 'Default Model', '---', 'OCR', 'Find OCR errors', 'Correct OCR errors'],
      ['System', 'Config', 'Plugins'],
    ];
    assert.deepStrictEqual(await run(contributions()), expected);
    assert.deepStrictEqual(await run(contributions().reverse()), expected);
  });
});
