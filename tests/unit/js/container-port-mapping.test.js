#!/usr/bin/env node

/**
 * Tests for the port publication of the containers started by `scripts/deploy/container.js`.
 *
 * @testCovers scripts/deploy/port-mapping.js
 * @testCovers scripts/deploy/container.js
 */

import { test, describe } from 'node:test'
import assert from 'node:assert'
import { buildPortMapping, localUrl, DEFAULT_BIND_ADDRESS } from '../../../scripts/deploy/port-mapping.js'

describe('container port mapping', () => {
  test('binds to the loopback address by default', () => {
    assert.strictEqual(DEFAULT_BIND_ADDRESS, '127.0.0.1')
    assert.strictEqual(buildPortMapping(8050), '127.0.0.1:8050:8000')
    assert.strictEqual(buildPortMapping(8050, undefined), '127.0.0.1:8050:8000')
    assert.strictEqual(buildPortMapping(8050, ''), '127.0.0.1:8050:8000')
  })

  test('uses a given bind address', () => {
    assert.strictEqual(buildPortMapping(8001, '0.0.0.0'), '0.0.0.0:8001:8000')
    assert.strictEqual(buildPortMapping(8001, '10.0.0.5'), '10.0.0.5:8001:8000')
  })

  test('puts IPv6 addresses in brackets', () => {
    assert.strictEqual(buildPortMapping(8001, '::1'), '[::1]:8001:8000')
  })

  test('rejects invalid ports and addresses', () => {
    assert.throws(() => buildPortMapping(0))
    assert.throws(() => buildPortMapping(70000))
    assert.throws(() => buildPortMapping(Number.NaN))
    assert.throws(() => buildPortMapping(8001, 'localhost'))
    assert.throws(() => buildPortMapping(8001, '127.0.0.1 -v /:/host'))
  })

  test('local URL reaches the published port from the host', () => {
    assert.strictEqual(localUrl(8050), 'http://127.0.0.1:8050')
    assert.strictEqual(localUrl(8050, '0.0.0.0'), 'http://127.0.0.1:8050')
    assert.strictEqual(localUrl(8050, '::'), 'http://[::1]:8050')
    assert.strictEqual(localUrl(8050, '::1'), 'http://[::1]:8050')
    assert.strictEqual(localUrl(8050, '10.0.0.5'), 'http://10.0.0.5:8050')
  })
})
