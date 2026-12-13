# Hardened nginx configuration for deployments (issue #1140)

Part of the security group of the v1 release plan (#308). Covers #304.

## Problem

The site configuration that `scripts/deploy/container.js deploy` wrote only set the request size, proxy timeouts and the `/api/` no-cache block. It had no rate or connection limits, no security headers, and a `/sse/` location for a path the app no longer uses (the event streams are under `/api/v1/`).

## Solution

- The configuration is built by `buildNginxConfig()` in `scripts/deploy/nginx-config.js`, separate from the CLI, so a unit test can check it and validate it with `nginx -t`.
- Per-IP limits in zones named after the FQDN: `/api/` 50 r/s with a burst of 200, login routes 10 r/min with a burst of 10, 100 concurrent connections; excess requests get 429. The values are generous because users of one institution often share an IP address.
- Security headers on every response (`nosniff`, `X-Frame-Options: SAMEORIGIN` because backend plugin pages run in same-origin iframes, `Referrer-Policy`, `Permissions-Policy`), repeated in locations with own `add_header` lines; HSTS when SSL is set up; `server_tokens off`.
- Body and header timeouts; connect timeout 60 s.
- TLS stays with certbot, now called with `--redirect` so HTTP is redirected to HTTPS.
- The unused `/sse/` location is removed; `/api/` already passes event streams unbuffered.

## Not included

- Load balancing over several app instances (one container, SQLite).
- A Content-Security-Policy: it needs an inventory of inline scripts, styles and external sources of the app and its plugins first.
- gzip: compressing responses that contain secrets next to request-controlled content invites BREACH-style attacks; left off.
