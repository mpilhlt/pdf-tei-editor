/**
 * Unit tests for the order of the help topics
 * @testCovers app/src/plugins/help.js
 */

import { describe, it, mock } from 'node:test';
import assert from 'node:assert';

mock.module('../../../app/src/modules/ui-system.js', {
  namedExports: { registerTemplate: async () => {}, createFromTemplate: () => [] },
});

const { default: HelpPlugin } = await import('../../../app/src/plugins/help.js');

/**
 * A help plugin whose `ep.help.topics` invocation returns the given results
 * @param {Array<Array<{label: string, icon: string, callback: () => void, order?: number}>|null>} results
 * @returns {HelpPlugin}
 */
function createHelp(results) {
  const help = new HelpPlugin(/** @type {any} */ ({ invokePluginEndpoint: async () => results }));
  help.updateIconVisibility = () => {};
  return help;
}

/**
 * @param {string} label
 * @param {number} [order]
 */
const topic = (label, order) => ({ label, icon: 'x', callback: () => {}, order });

describe('HelpPlugin topics', () => {
  it('sorts the contributed topics by order, independent of the plugin order', async () => {
    const results = [[topic('User Manual', 10)], [topic('Annotation Guide', 20)], null];
    for (const list of [results, [...results].reverse()]) {
      const help = createHelp(list);
      await help.start();
      assert.deepStrictEqual(help.topics.map(t => t.label), ['User Manual', 'Annotation Guide']);
    }
  });

  it('inserts topics registered at runtime by order, then label', async () => {
    const help = createHelp([[topic('Manual', 10)]]);
    await help.start();
    help.registerTopic('Zeta', 'x', () => {}, { order: 5 });
    help.registerTopic('Alpha', 'x', () => {}, { order: 5 });
    help.registerTopic('Last', 'x', () => {});
    assert.deepStrictEqual(help.topics.map(t => t.label), ['Last', 'Alpha', 'Zeta', 'Manual']);
  });
});
