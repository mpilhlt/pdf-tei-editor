/**
 * The port allocator of the test runners: a port that a server holds on either loopback address
 * (`localhost` is `::1` on macOS) is not available.
 *
 * @testCovers tests/lib/port-allocator.js
 */

/**
 * @import { AddressInfo, Server } from 'node:net'
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import { createServer } from 'node:net';
import { findAvailablePort } from '../../lib/port-allocator.js';

/**
 * Listen on a free port of one address.
 * @param {string} host
 * @returns {Promise<Server | null>} null if the address does not exist
 */
function listen(host) {
  return new Promise((resolve) => {
    const server = createServer();
    server.once('error', () => resolve(null));
    server.listen(0, host, () => resolve(server));
  });
}

describe('findAvailablePort', () => {
  for (const host of ['127.0.0.1', '::1']) {
    it(`skips a port held on ${host}`, async (t) => {
      const server = await listen(host);
      if (!server) return t.skip(`${host} is not available`);
      try {
        const port = /** @type {AddressInfo} */ (server.address()).port;
        const found = await findAvailablePort(port, port + 20);
        assert.notStrictEqual(found, port);
      } finally {
        await new Promise(resolve => server.close(resolve));
      }
    });
  }
});
