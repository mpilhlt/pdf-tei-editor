#!/usr/bin/env node

/**
 * Tests for the nginx site configuration written by `scripts/deploy/container.js deploy`.
 * Validates the configuration with `nginx -t` when nginx is installed.
 *
 * @testCovers scripts/deploy/nginx-config.js
 */

import { test, describe } from 'node:test'
import assert from 'node:assert'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildNginxConfig, zonePrefix, NGINX_LIMITS } from '../../../scripts/deploy/nginx-config.js'

/** @returns {string|null} Path of the nginx binary, or null if nginx is not installed */
function findNginx() {
  for (const candidate of ['/usr/sbin/nginx', '/usr/local/sbin/nginx', '/usr/bin/nginx']) {
    if (fs.existsSync(candidate)) return candidate
  }
  return null
}

describe('nginx site configuration', () => {
  const config = buildNginxConfig({ fqdn: 'editor.example.org', port: 8010, ssl: true })
  const plain = buildNginxConfig({ fqdn: 'editor.example.org', port: 8010, ssl: false })

  test('zones are prefixed per site', () => {
    assert.strictEqual(zonePrefix('editor.example-1.org'), 'pte_editor_example_1_org')
    assert.match(config, /limit_req_zone \$binary_remote_addr zone=pte_editor_example_org_api:10m rate=50r\/s;/)
    assert.match(config, /limit_req_zone \$binary_remote_addr zone=pte_editor_example_org_login:10m/)
    assert.match(config, /limit_conn pte_editor_example_org_conn 100;/)
  })

  test('login routes have their own strict limit', () => {
    assert.match(config, /location ~ \^\/api\/v1\/auth\/\(login\|token-login\)\$ \{\n\s+limit_req zone=pte_editor_example_org_login burst=10 nodelay;/)
    assert.match(config, new RegExp(`location /api/ \\{\\n\\s+limit_req zone=pte_editor_example_org_api burst=${NGINX_LIMITS.apiBurst} nodelay;`))
  })

  test('every location with own headers repeats the security headers', () => {
    const blocks = config.split(/\n    location /).slice(1)
    for (const block of blocks.filter(b => b.includes('add_header'))) {
      assert.ok(block.includes('X-Content-Type-Options'), block)
      assert.ok(block.includes('X-Frame-Options "SAMEORIGIN"'), block)
      assert.ok(block.includes('Strict-Transport-Security'), block)
    }
    assert.match(config, /server_tokens off;/)
  })

  test('HSTS only with SSL', () => {
    assert.ok(config.includes('Strict-Transport-Security'))
    assert.ok(!plain.includes('Strict-Transport-Security'))
  })

  test('event streams are not buffered', () => {
    const api = config.split('location /api/ {')[1].split('\n    }')[0]
    assert.match(api, /proxy_buffering off;/)
    assert.match(api, /proxy_pass http:\/\/127\.0\.0\.1:8010;/)
  })

  const nginx = findNginx()
  test('nginx accepts the configuration', { skip: nginx ? false : 'nginx is not installed' }, () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nginx-config-test-'))
    try {
      for (const [name, content] of [['ssl.conf', config], ['plain.conf', plain]]) {
        const site = path.join(dir, name)
        // nginx -t binds the listen ports, and port 80 needs root
        fs.writeFileSync(site, content.replace('listen 80;', 'listen 127.0.0.1:18080;'))
        const main = path.join(dir, `main-${name}`)
        fs.writeFileSync(main, [
          `pid ${dir}/nginx.pid;`,
          `error_log ${dir}/error.log;`,
          'events {}',
          'http {',
          `  client_body_temp_path ${dir}/body; proxy_temp_path ${dir}/proxy;`,
          `  fastcgi_temp_path ${dir}/fastcgi; uwsgi_temp_path ${dir}/uwsgi; scgi_temp_path ${dir}/scgi;`,
          `  access_log off;`,
          `  include ${site};`,
          '}'
        ].join('\n'))
        execFileSync(/** @type {string} */ (nginx), ['-t', '-q', '-p', dir, '-e', `${dir}/error.log`, '-c', main], { stdio: 'pipe' })
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
