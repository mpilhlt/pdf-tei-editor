# Deployment Guide (Developer Documentation)

This guide covers deployment implementation details for developers working on the PDF TEI Editor deployment infrastructure.

**For common deployment scenarios:** See the [User Manual: Docker Deployment Guide](../user-manual/docker-deployment.md)

## Quick Reference

The deployment system consists of three layers:

1. **User-facing wrapper** (`scripts/deploy/deploy.js`) - Environment file-based deployment
2. **Container management** (`scripts/deploy/container.js deploy`) - Low-level container operations
3. **Container runtime** - Docker/Podman commands

Instances can also run from a git checkout as a systemd service, see [Git Checkout Deployment (systemd)](#git-checkout-deployment-systemd).

## Deployment Wrapper Script

### Overview

`scripts/deploy/deploy.js` provides a simplified deployment interface using `.env` files:

```bash
# .env.deploy.example.org is a copy of env-templates/deploy.example.org.env
npm run deploy .env.deploy.example.org
# Executes: node scripts/deploy/deploy.js .env.deploy.example.org
```

### Implementation

The script:

1. Parses environment file using `dotenv`
2. Splits variables into deployment options (`DEPLOY_*`) and container environment variables
3. Converts `DEPLOY_*` variables to command-line options (name lowercased, `_` to `-`):
   - `DEPLOY_FQDN=example.org` → `--fqdn example.org`
   - `DEPLOY_DATA_DIR=/path` → `--data-dir /path`
   - `DEPLOY_SHARED_DIR=/path` → `--shared-dir /path`
   - `DEPLOY_PULL=(1|true|on)` → `--pull`
   - `DEPLOY_REBUILD=(1|true|on)` → `--rebuild`
   - `DEPLOY_<X>=(''|0|false|off)` → (omitted)
4. Adds `--no-nginx --no-ssl` when `DEPLOY_FQDN` is missing or is `localhost` or `127.0.0.1`
5. Passes all non-`DEPLOY_*` variables to container via `--env VAR_NAME`
6. Executes `scripts/deploy/container.js deploy` with constructed arguments

**Source:** [scripts/deploy/deploy.js](../../scripts/deploy/deploy.js)

### Example Environment File

```bash
# Deployment options
DEPLOY_FQDN=editor.company.com
DEPLOY_TYPE=production
DEPLOY_DATA_DIR=/opt/pdf-tei-editor/data
DEPLOY_TAG=latest

# Container environment (passed via --env)
APP_ADMIN_PASSWORD=secure-password
GEMINI_API_KEY=your-key
LOG_LEVEL=WARNING
```

Translates to:

```bash
node scripts/deploy/container.js deploy \
  --fqdn editor.company.com \
  --type production \
  --data-dir /opt/pdf-tei-editor/data \
  --tag latest \
  --env APP_ADMIN_PASSWORD \
  --env GEMINI_API_KEY \
  --env LOG_LEVEL
```

## Container Management Script

### Deploy Command

`scripts/deploy/container.js deploy` handles the complete deployment workflow:

```bash
node scripts/deploy/container.js deploy \
  --fqdn editor.company.com \
  --type production \
  --data-dir /opt/pdf-tei-editor/data \
  --env GEMINI_API_KEY \
  --env LOG_LEVEL=WARNING
```

### Implementation Details

The deploy command in [scripts/deploy/container.js](../../scripts/deploy/container.js):

1. **Platform check** - Ensures Linux for nginx/SSL features
2. **FQDN validation** - Requires `--fqdn` parameter
3. **Permission check** - Requires sudo if nginx or SSL enabled
4. **Dependency check** - Verifies nginx/certbot availability
5. **Image verification** - Checks if image exists (or rebuilds with `--rebuild`)
6. **Container cleanup** - Stops and removes existing container
7. **Container start** - Calls `startContainer()` with configuration
8. **Nginx setup** - Configures reverse proxy (if not `--no-nginx`)
9. **SSL setup** - Requests Let's Encrypt certificate (if not `--no-ssl`)
10. **DNS verification** - Validates domain resolution before SSL

### Key Functions

**`startContainer(config)`** in [scripts/deploy/container.js](../../scripts/deploy/container.js)

Creates and starts a container with specified configuration:

```javascript
await startContainer({
  name: 'pdf-tei-editor-editor-company-com',
  imageName: 'pdf-tei-editor:latest',
  port: 8001,
  detach: true,
  restart: 'unless-stopped',
  env: ['GEMINI_API_KEY', 'LOG_LEVEL'],
  volumes: [{ host: '/opt/pdf-tei-editor/data', container: '/app/data' }],
  additionalEnvVars: [{ key: 'DATA_ROOT', value: '/app/data' }]
});
```

Emitted command:

```bash
podman run -d \
  --name pdf-tei-editor-editor-company-com \
  -p 127.0.0.1:8001:8000 \
  -e PORT=8000 \
  -e DATA_ROOT=/app/data \
  -e GEMINI_API_KEY \
  -e LOG_LEVEL \
  --restart unless-stopped \
  -v /opt/pdf-tei-editor/data:/app/data \
  pdf-tei-editor:latest
```

**`setupNginx(fqdn, port, ssl)`** in [scripts/deploy/container.js](../../scripts/deploy/container.js)

Generates the nginx configuration with `buildNginxConfig()` from [scripts/deploy/nginx-config.js](../../scripts/deploy/nginx-config.js) (see [Nginx Configuration](#nginx-configuration)) and writes it to `/etc/nginx/sites-available/pdf-tei-editor-{fqdn}` and symlinks to `sites-enabled`.

**`setupSSL(fqdn, email)`** in [scripts/deploy/container.js](../../scripts/deploy/container.js)

Requests SSL certificate:

```bash
certbot --nginx \
  -d editor.company.com \
  --non-interactive \
  --agree-tos \
  --redirect \
  --email admin@company.com
```

Includes DNS resolution check before attempting certificate request.

### Deploy Command Options

| Option | Type | Description |
| --- | --- | --- |
| `--fqdn <fqdn>` | Required | Fully qualified domain name |
| `--name <name>` | Optional | Accepted, but currently ignored: the container is always named `pdf-tei-editor-{fqdn}` (see [Container Naming](#container-naming)) |
| `--tag <tag>` | Optional | Image tag (default: `latest`) |
| `--port <port>` | Optional | Host port (default: `8001`) |
| `--bind-address <address>` | Optional | Host address the port is published on (default: `127.0.0.1`, see [Port Binding](#port-binding)) |
| `--type <type>` | Optional | `production` or `demo` (default: `production`) |
| `--data-dir <dir>` | Optional | Persistent data directory (production only) |
| `--shared-dir <dir>` | Optional | Host-wide shared data directory (downloaded models), mounted at `/app/shared` with `SHARED_DATA_DIR` set; shared by all instances on the host |
| `--env <var>` | Multiple | Environment variables (`FOO` or `FOO=bar`) |
| `--no-nginx` | Flag | Skip nginx configuration |
| `--no-ssl` | Flag | Skip SSL certificate setup |
| `--email <email>` | Optional | Email for SSL certificate (default: `admin@<fqdn>`) |
| `--rebuild` | Flag | Rebuild image before deploying |
| `--pull` | Flag | Pull the image from the registry before deploying |
| `--no-cache` | Flag | Force rebuild all layers (use with `--rebuild`) |
| `--yes` | Flag | Skip confirmation prompt |

## Low-Level Container Commands

For reference, the actual Docker/Podman commands emitted by the deployment system:

### Build Image

```bash
# Executed by: npm run container:build -- --tag v1.0.0
podman build \
  --target production \
  -t pdf-tei-editor:v1.0.0 \
  -t pdf-tei-editor:latest \
  .
```

### Start Container (Basic)

```bash
# Executed by: npm run container:start -- --port 8080
podman run -d \
  --name pdf-tei-editor-latest \
  -p 127.0.0.1:8080:8000 \
  -e PORT=8000 \
  --restart unless-stopped \
  pdf-tei-editor:latest
```

### Start Container (Production)

```bash
# Executed by: npm run container:start -- --data-dir /opt/data --env GEMINI_API_KEY
podman run -d \
  --name pdf-tei-editor-latest \
  -p 127.0.0.1:8000:8000 \
  -e PORT=8000 \
  -e DATA_ROOT=/app/data \
  -e GEMINI_API_KEY=${GEMINI_API_KEY} \
  -v /opt/data:/app/data \
  --restart unless-stopped \
  pdf-tei-editor:latest
```

### Deploy Container (Full Stack)

```bash
# Executed by: sudo npm run deploy .env.deploy.example.org

# 1. Build image (if --rebuild)
podman build --target production -t pdf-tei-editor:latest .

# 2. Stop existing container
podman stop pdf-tei-editor-editor-company-com
podman rm pdf-tei-editor-editor-company-com

# 3. Start new container
podman run -d \
  --name pdf-tei-editor-editor-company-com \
  -p 127.0.0.1:8001:8000 \
  -e PORT=8000 \
  -e DATA_ROOT=/app/data \
  -e APP_ADMIN_PASSWORD=${APP_ADMIN_PASSWORD} \
  -e GEMINI_API_KEY=${GEMINI_API_KEY} \
  -e LOG_LEVEL=${LOG_LEVEL} \
  --restart unless-stopped \
  -v /opt/pdf-tei-editor/data:/app/data \
  pdf-tei-editor:latest

# 4. Configure nginx (writes /etc/nginx/sites-available/pdf-tei-editor-editor-company-com)
nginx -t
systemctl reload nginx

# 5. Setup SSL
certbot --nginx \
  -d editor.company.com \
  --non-interactive \
  --agree-tos \
  --redirect \
  --email admin@company.com
```

### Manage Containers

```bash
# List containers
podman ps -a --filter "name=pdf-tei-editor"

# View logs
podman logs -f pdf-tei-editor-editor-company-com

# Stop container
podman stop pdf-tei-editor-editor-company-com

# Remove container
podman rm pdf-tei-editor-editor-company-com

# Inspect container
podman inspect pdf-tei-editor-editor-company-com
```

## Git Checkout Deployment (systemd)

Instead of a container, an instance can run directly from a git checkout as a systemd service. `bin/start-dev` runs `npm run generate` on every start to write the files in `app/src/generated/` (plugin and module registries, importmap, highlight.js bundle, stylesheet), which are not under version control. A systemd unit does not load nvm or the user's shell profile, so node and npm must be on the `PATH` set in the unit. If npm is missing, `bin/start-dev` falls back to the files generated earlier by `npm run build` and prints a warning; if these files do not exist either, it exits with an error.

### Install the Service

Run as the user that owns the checkout (not with `sudo`), with the node version to use active:

```bash
nvm use 26                                          # if node is installed with nvm
scripts/deploy/install-systemd-service.sh --dry-run # show the unit file
scripts/deploy/install-systemd-service.sh           # write /etc/systemd/system/pdf-tei-editor.service
sudo systemctl restart pdf-tei-editor
```

The script writes the directories of the current `node`, `npm` and `uv` into the unit's `PATH`. Re-run it after switching to another node version, otherwise the unit points to a node directory that no longer exists. Options: `--name` for the service name, `--start start-prod` to run the production server instead of `start-dev`. A drop-in in `/etc/systemd/system/pdf-tei-editor.service.d/` that sets `Environment=PATH=...` overrides the `PATH` in the unit; remove it when switching to the generated unit.

### Update the Instance

```bash
scripts/deploy/update-instance.sh
```

The script switches on maintenance mode (via `npm run manage-remote`, which needs an `API_TOKEN` of an admin user in `.env`), runs `git pull --ff-only`, `uv sync` and `npm install` (whose `postinstall` hook runs `npm run build`), restarts the service and waits for `/health` to respond. It then reloads the frontend of logged-in users and switches maintenance mode off. If the server does not come back within the timeout (`--timeout`, default 120 seconds), it prints the last lines of the service log and exits with an error; maintenance mode then stays on until `npm run manage-remote -- maintenance off` is run. Local changes in the checkout are stashed before pulling.

## Development Workflow

### Local Testing

```bash
# 1. Build and test locally
npm run container:build -- --tag dev-test

# 2. Test without deployment infrastructure
npm run container:start -- \
  --tag dev-test \
  --port 8080 \
  --no-detach  # Run in foreground for debugging

# 3. Test with deployment wrapper
npm run deploy env-templates/deploy.demo.localhost.env
```

### Production Release

Release images are built and pushed to Docker Hub by the release workflow (see [CI/CD Pipeline](ci-cd-pipeline.md)). To deploy a release:

```bash
# Edit .env.deploy.production: DEPLOY_TAG=1.2.0, DEPLOY_PULL=true
sudo npm run deploy .env.deploy.production
```

## Implementation Notes

### Environment Variable Processing

**In `scripts/deploy/container.js`:**

The `processEnvParameters()` function handles two formats:

- `--env FOO` → Transfers `FOO` from host environment to container
- `--env FOO=bar` → Sets `FOO=bar` in container

The `startContainer()` function processes three environment variable sources:

1. Built-in: `PORT=8000` (always set)
2. Additional: `DATA_ROOT=/app/data` (when data directory mounted)
3. User-specified: From `--env` parameters

### Port Binding

`start`, `restart` and `deploy` publish the application port on the host's loopback address only: `-p 127.0.0.1:<port>:8000` (built by `buildPortMapping()` in [scripts/deploy/port-mapping.js](../../scripts/deploy/port-mapping.js)). In a deployment, the host's nginx (`proxy_pass http://127.0.0.1:<port>`) is the only client of the container, so the port is not reachable from other hosts even if the firewall lets the traffic through. The `address:hostPort:containerPort` form works with podman 3.x (CNI portmap), podman 4 and later (netavark) and docker.

To publish on another address, pass `--bind-address <address>` (`DEPLOY_BIND_ADDRESS` in a deployment environment file), e.g. `0.0.0.0` for all interfaces when a deployment without nginx is used from other hosts. IPv6 addresses are written without brackets (`--bind-address ::1`).

The binding is fixed when the container is created. `restart` without `--rebuild` stops and starts the existing container and keeps its old binding; to change the binding of an existing deployment, run the deployment again (`deploy` recreates the container).

### Container Naming

Container names follow the pattern: `pdf-tei-editor-{sanitized-fqdn}`

Examples:

- `editor.company.com` → `pdf-tei-editor-editor-company-com`
- `localhost` → `pdf-tei-editor-localhost`
- `demo.example.org` → `pdf-tei-editor-demo-example-org`

### Data Directory Structure

When `--data-dir` is specified, the directory is mounted as `/app/data` and contains:

```text
/app/data/
├── files/          # Content-addressable file storage (SHA-256 hashes)
│   ├── ab/
│   │   └── cd12...  # PDF/XML files
│   └── ...
├── db/             # Application databases
│   ├── metadata.db # Main SQLite database
│   ├── users.json
│   ├── roles.json
│   └── config.json
└── ...             # Other data directories, e.g. shared/ (SHARED_DATA_DIR default)
```

The environment variable `DATA_ROOT=/app/data` is automatically set when a data directory is mounted.

### Nginx Configuration

`buildNginxConfig()` in [scripts/deploy/nginx-config.js](../../scripts/deploy/nginx-config.js) generates the site configuration. `tests/unit/js/nginx-config.test.js` checks it and validates it with `nginx -t` where nginx is installed.

| Part | Setting |
| --- | --- |
| `/api/` | Proxied without caching or buffering, so the event streams (`/api/v1/sse/subscribe`, `/api/v1/jobs/events`) pass through unchanged. See [nginx-cache-control.md](./nginx-cache-control.md) |
| `/` | Proxied frontend and static files |
| Rate limit `/api/` | 50 requests/s per IP, burst of 200 served without delay, then 429 |
| Rate limit login | `/api/v1/auth/login` and `/api/v1/auth/token-login`: 10 requests/min per IP, burst of 10, then 429 (password and token guessing) |
| Connection limit | 100 concurrent connections per IP, including open event streams |
| Request size and timeouts | 200 MB bodies, 120 s body and 30 s header timeout; 900 s proxy read/send timeouts for long operations, 60 s connect timeout |
| Security headers | `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN` (backend plugin pages run in same-origin iframes), `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` without camera, microphone, geolocation and payment; `Strict-Transport-Security` (one year) when SSL is set up. Each location that sets own headers repeats them, since nginx drops inherited `add_header` lines there |
| Server header | `server_tokens off` hides the nginx version |
| Proxy headers | `Host`, `X-Real-IP`, `X-Forwarded-For`, `X-Forwarded-Proto`, `X-Forwarded-Host` |

The limits are per client IP address. Users of one institution often share an address, so the values only stop floods and password guessing. Change them in `NGINX_LIMITS` in `scripts/deploy/nginx-config.js`; edits to the generated file are overwritten by the next deploy. The `limit_req_zone`/`limit_conn_zone` directives are written at the top of the site file, which nginx includes in the `http` context (Debian/Ubuntu `sites-enabled` layout); their names carry the FQDN, so several deployments on one server do not collide.

TLS comes from certbot (`certbot --nginx --redirect`): it adds the `listen 443 ssl` block with `/etc/letsencrypt/options-ssl-nginx.conf` (TLS 1.2 and 1.3 with its recommended ciphers) and redirects HTTP to HTTPS. With `--no-ssl`, the site is served over plain HTTP without HSTS; put it behind a TLS-terminating proxy in that case.

One container serves one instance with SQLite databases, so the configuration has a single upstream and no load balancing across several app instances.

### SSL Certificate Management

Let's Encrypt certificates:

- Automatically renewed by certbot
- Stored in `/etc/letsencrypt/live/{fqdn}/`
- Nginx automatically reloads on renewal
- DNS must resolve before certificate request

## Troubleshooting

### Build Failures

```bash
# Check Dockerfile syntax
docker build --target production -t test .

# Build with no cache
npm run container:build -- --no-cache

# Check for missing dependencies
npm run container:build -- --tag test 2>&1 | grep -i error
```

### Deployment Failures

```bash
# Check nginx configuration
sudo nginx -t

# Verify DNS resolution
nslookup editor.company.com

# Check certbot logs
sudo cat /var/log/letsencrypt/letsencrypt.log

# Test container startup manually
podman run --rm -it -p 8080:8000 pdf-tei-editor:latest
```

### Container Cannot Reach External HTTPS Endpoints

**Symptoms:** The container can establish TCP connections to external hosts on port 443, but TLS handshakes time out. Small requests (DNS, health checks with tiny responses) may succeed while larger transfers (TLS certificate exchange, API calls with substantial responses) hang until timeout. The non-containerized application on the same host has no such issues.

**Cause:** Cloud providers route VM traffic through overlay networks (VXLAN, GRE, or proprietary encapsulation) that consume 50–100 bytes of each Ethernet frame for tunnel headers. The physical NIC's effective MTU is therefore reduced (commonly to 1450). The container runtime's virtual bridge defaults to MTU 1500, so the container advertises TCP MSS=1460. External servers send TCP segments up to 1460 bytes; these become 1500-byte IP packets that the cloud network cannot carry, and they are silently dropped. Small SYN/ACK packets fit through, explaining why the TCP connection appears to succeed.

**Diagnosis:**

```bash
# Compare host NIC MTU against container interface MTU
ip link show | awk '/mtu/ {print $2, $4, $5}'
# If ens3 (or similar) shows mtu 1450 but cni-podman0 / the container shows mtu 1500, this is the cause.

# Confirm by checking the container's eth0
PID=$(sudo podman inspect <container-name> --format '{{.State.Pid}}')
sudo nsenter -t $PID -n ip link show eth0
```

**Immediate fix (survives until container is recreated):**

```bash
PID=$(sudo podman inspect <container-name> --format '{{.State.Pid}}')
sudo nsenter -t $PID -n ip link set eth0 mtu 1440
```

Use 1440 rather than matching the host NIC exactly (1450) to leave margin for IP/TCP header overhead on the overlay network.

**Permanent fix — patch the CNI bridge config:**

```bash
sudo python3 -c "
import json, glob

for path in glob.glob('/etc/cni/net.d/*.conflist'):
    with open(path) as f:
        cfg = json.load(f)
    changed = False
    for plugin in cfg.get('plugins', []):
        if plugin.get('type') == 'bridge':
            plugin['mtu'] = 1440
            changed = True
    if changed:
        with open(path, 'w') as f:
            json.dump(cfg, f, indent=2)
        print(f'Patched {path}')
"
```

The MTU is applied to new containers automatically. Existing running containers need the `nsenter` fix applied manually (or can be restarted after patching).

**Verification:** use the GROBID diagnostics endpoint (if the GROBID plugin is installed) or run:

```bash
sudo podman exec <container-name> python3 -c "
import socket, ssl
ctx = ssl.create_default_context()
with socket.create_connection(('one.one.one.one', 443), timeout=15) as raw:
    with ctx.wrap_socket(raw, server_hostname='one.one.one.one') as tls:
        print('TLS OK:', tls.version())
"
```

### Permission Issues

```bash
# Fix data directory ownership
sudo chown -R $(id -u):$(id -g) /opt/pdf-tei-editor/data

# Check SELinux contexts (if applicable)
ls -lZ /opt/pdf-tei-editor/data

# Add SELinux context
sudo chcon -R -t container_file_t /opt/pdf-tei-editor/data
```

## Related Documentation

- **User Manual:** [Docker Deployment Guide](../user-manual/docker-deployment.md) - Common deployment scenarios
- **Developer:** [Testing Guide](./testing.md) - Container testing
- **Developer:** [CI/CD Pipeline](./ci-cd-pipeline.md) - Automated builds
- **Reference:** [Nginx Cache Control](./nginx-cache-control.md) - API caching implementation
