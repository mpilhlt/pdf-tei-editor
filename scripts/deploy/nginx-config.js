/**
 * The nginx site configuration that `scripts/deploy/container.js deploy` writes for a deployment:
 * reverse proxy to the container, rate and connection limits, request size and timeouts,
 * security headers. TLS is added by certbot (`certbot --nginx --redirect`), which inserts the
 * `listen 443 ssl` block with its recommended protocols and ciphers and redirects HTTP to HTTPS.
 *
 * See docs/development/deployment.md#nginx-configuration.
 */

/**
 * Limits of the generated configuration. They are per client IP address, and users of one
 * institution often share an address, so they only stop floods and password guessing, not
 * normal use of several users.
 */
export const NGINX_LIMITS = {
  /** Sustained requests per second to `/api/` */
  apiRate: '50r/s',
  /** Requests to `/api/` above the rate that are served without delay before 429 */
  apiBurst: 200,
  /** Sustained login attempts per minute (`/api/v1/auth/login`, `/api/v1/auth/token-login`) */
  loginRate: '10r/m',
  /** Login attempts above the rate that are served without delay before 429 */
  loginBurst: 10,
  /** Concurrent connections, including open event streams */
  connections: 100,
  /** Largest request body (uploads, imports) */
  maxBodySize: '200M'
};

/**
 * Name prefix of the shared memory zones of a deployment. Zones live in the `http` context and
 * must be unique across all sites of the server.
 * @param {string} fqdn
 * @returns {string}
 */
export function zonePrefix(fqdn) {
  return `pte_${fqdn.replace(/[^A-Za-z0-9]/g, '_')}`;
}

/**
 * Response headers that every response gets. `add_header` in a location replaces the inherited
 * ones, so locations with own headers repeat these.
 * @param {boolean} ssl - Whether the site is served over HTTPS (adds HSTS)
 * @param {string} indent
 * @returns {string}
 */
function securityHeaders(ssl, indent) {
  const headers = [
    'add_header X-Content-Type-Options "nosniff" always;',
    // backend plugin pages are shown in same-origin iframes
    'add_header X-Frame-Options "SAMEORIGIN" always;',
    'add_header Referrer-Policy "strict-origin-when-cross-origin" always;',
    'add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=()" always;'
  ];
  // Browsers ignore HSTS on plain HTTP, so the header only takes effect once certbot has added HTTPS
  if (ssl) headers.push('add_header Strict-Transport-Security "max-age=31536000" always;');
  return headers.map(line => indent + line).join('\n');
}

/**
 * Proxy directives shared by all locations.
 * @param {number} port
 * @returns {string}
 */
function proxyDirectives(port) {
  return `        proxy_pass http://127.0.0.1:${port};
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-Host $host;`;
}

/**
 * Build the nginx site configuration of a deployment.
 * @param {{fqdn: string, port: number, ssl: boolean, appName?: string}} options
 *   `ssl`: whether certbot will add HTTPS to the site
 * @returns {string}
 */
export function buildNginxConfig({ fqdn, port, ssl, appName = 'PDF TEI Editor' }) {
  const zone = zonePrefix(fqdn);
  const limits = NGINX_LIMITS;
  return `# ${appName} configuration for ${fqdn}
# Written by scripts/deploy/container.js deploy; changes are overwritten on the next deploy.

# Per-IP limits (zones are global, hence the per-site prefix)
limit_req_zone $binary_remote_addr zone=${zone}_api:10m rate=${limits.apiRate};
limit_req_zone $binary_remote_addr zone=${zone}_login:10m rate=${limits.loginRate};
limit_conn_zone $binary_remote_addr zone=${zone}_conn:10m;

server {
    server_name ${fqdn};
    listen 80;

    server_tokens off;

${securityHeaders(ssl, '    ')}

    limit_conn ${zone}_conn ${limits.connections};
    limit_req_status 429;
    limit_conn_status 429;

    # Uploads and imports
    client_max_body_size ${limits.maxBodySize};
    client_body_timeout 120s;
    client_header_timeout 30s;

    # Long operations such as LLM extraction. OCR runs as a background job and does not depend on these timeouts.
    proxy_read_timeout 900s;
    proxy_connect_timeout 60s;
    proxy_send_timeout 900s;

    # Login: strict limit against password and token guessing
    location ~ ^/api/v1/auth/(login|token-login)$ {
        limit_req zone=${zone}_login burst=${limits.loginBurst} nodelay;
${proxyDirectives(port)}
        proxy_buffering off;
        proxy_cache off;
${securityHeaders(ssl, '        ')}
        add_header Cache-Control "no-cache, no-store, must-revalidate" always;
    }

    # API endpoints, including the event streams (/api/v1/sse/subscribe, /api/v1/jobs/events),
    # must not be cached or buffered by nginx (fixes #114)
    location /api/ {
        limit_req zone=${zone}_api burst=${limits.apiBurst} nodelay;
${proxyDirectives(port)}

        proxy_cache off;
        proxy_buffering off;
        proxy_no_cache 1;
        proxy_cache_bypass 1;

        # Ensure Cache-Control headers from backend are passed through
        proxy_pass_header Cache-Control;
        proxy_pass_header Pragma;
        proxy_pass_header Expires;

${securityHeaders(ssl, '        ')}
        add_header Cache-Control "no-cache, no-store, must-revalidate" always;
        add_header Pragma "no-cache" always;
        add_header Expires "0" always;
    }

    # Frontend and static files
    location / {
${proxyDirectives(port)}
        proxy_redirect off;
    }
}
`;
}
