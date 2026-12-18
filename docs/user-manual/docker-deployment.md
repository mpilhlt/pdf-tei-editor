# Docker Deployment Guide

This guide covers deploying PDF TEI Editor using Docker containers with the simplified deployment script.

## Quick Start

The easiest way to deploy PDF TEI Editor is using deployment configuration files:

```bash
# Local demo (no persistence, localhost only)
npm run deploy env-templates/deploy.demo.localhost.env

# Production deployment with SSL and persistent data: copy the template, then edit the copy
cp env-templates/deploy.example.org.env .env.deploy.example.org
sudo npm run deploy .env.deploy.example.org
```

## Deployment Configuration Files

Deployment is configured using `.env` files that contain both deployment options (`DEPLOY_*`) and container environment variables. Templates are in `env-templates/`. Copy a template to a file named `.env.deploy.<host>` and edit the copy: such files are ignored by git, so passwords and keys in them are not committed.

### Demo Deployment (Local Testing)

Template: `env-templates/deploy.demo.localhost.env`

```bash
# Deployment Configuration
DEPLOY_FQDN=localhost          # Localhost = no nginx/SSL
DEPLOY_TYPE=demo               # Non-persistent storage
DEPLOY_PORT=8080               # Local port
DEPLOY_TAG=latest              # Image version
DEPLOY_YES=true                # Skip confirmation
DEPLOY_REBUILD=true            # Build image if needed

# Container Environment
LOG_LEVEL=INFO
```

Run with:

```bash
npm run deploy env-templates/deploy.demo.localhost.env
```

Access at: **<http://localhost:8080>**

- Login: `admin` / `admin` or `demo` / `demo` (default passwords)
- Data: Non-persistent (resets on container restart)
- No SSL/nginx required

### Production Deployment

Template: `env-templates/deploy.example.org.env`, copied to `.env.deploy.example.org`

```bash
# Deployment Configuration
DEPLOY_FQDN=editor.company.com          # Your domain
DEPLOY_TYPE=production                  # Persistent storage
DEPLOY_DATA_DIR=/opt/pdf-tei-editor/data  # Data directory
DEPLOY_PORT=8001                        # Host port, bound to 127.0.0.1 (nginx proxies to it)
DEPLOY_TAG=latest                       # Image version
DEPLOY_EMAIL=admin@company.com          # For SSL cert

# User Account Setup (REQUIRED FOR PRODUCTION)
APP_ADMIN_PASSWORD=secure-admin-password
APP_DEMO_PASSWORD=secure-demo-password

# Container Environment
LOG_LEVEL=WARNING
SECRETS_ENCRYPTION_KEY=your-fernet-key
```

Run with:

```bash
sudo npm run deploy .env.deploy.example.org
```

**What happens:**

1. Checks DNS resolution for the domain
2. Builds image if needed (with `--rebuild` option)
3. Starts container with persistent data directory
4. Configures nginx reverse proxy
5. Sets up SSL certificate with Let's Encrypt (requires sudo)

Access at: **<https://editor.company.com>**

## Configuration Variables

### Deployment Options (DEPLOY_*)

These variables control how the container is deployed:

| Variable | Description | Example |
| --- | --- | --- |
| `DEPLOY_FQDN` | Fully qualified domain name | `editor.company.com` or `localhost` |
| `DEPLOY_TYPE` | Deployment type | `production` or `demo` |
| `DEPLOY_DATA_DIR` | Persistent data directory (production only) | `/opt/pdf-tei-editor/data` |
| `DEPLOY_PORT` | Host port binding | `8001` (default for deploy) |
| `DEPLOY_BIND_ADDRESS` | Host address the port is published on. The default makes the port reachable only from the host itself (nginx); use `0.0.0.0` to accept connections from other hosts without nginx | `127.0.0.1` (default) |
| `DEPLOY_TAG` | Container image tag | `latest`, `v1.0.0` |
| `DEPLOY_EMAIL` | Email for SSL certificate | `admin@company.com` |
| `DEPLOY_YES` | Skip confirmation prompt | `true` or `false` |
| `DEPLOY_REBUILD` | Rebuild image before deploy | `true` or `false` |
| `DEPLOY_NO_CACHE` | Force rebuild all layers | `true` or `false` |

**Special values:**

- `DEPLOY_FQDN=localhost` or `127.0.0.1` → Automatically skips nginx/SSL (no sudo needed)
- No `DEPLOY_FQDN` → Automatically adds `--no-nginx --no-ssl`

### Container Environment Variables

These variables are passed to the running container:

#### Authentication (Production Required)

| Variable | Description | Default |
| --- | --- | --- |
| `APP_ADMIN_PASSWORD` | Admin user password. Without it, no admin user is created | none (`admin` in the `:demo` image) |
| `APP_DEMO_PASSWORD` | Demo user password | none (`demo` in the `:demo` image) |
| `APP_LOGIN_MESSAGE` | Custom HTML login message | none (security warning in the `:demo` image) |

**Default accounts:**

- Admin: `admin` / `APP_ADMIN_PASSWORD` (full access)
- Demo: `demo` / `APP_DEMO_PASSWORD` (user, annotator, reviewer)

#### API Keys and Plugins (Optional)

API keys of inference providers (Anthropic, Gemini, KISSKI, ...) are not set as environment variables. Each user enters their own keys in the web interface (user menu > API Keys); they are stored encrypted in `data/db/secrets.db` and can be managed with `bin/user-secrets.py` (see [CLI](cli.md#user-api-keys)).

| Variable | Description |
| --- | --- |
| `SECRETS_ENCRYPTION_KEY` | Fernet key encrypting the users' stored API keys and the masked settings in `config.json` (see [Encryption of secrets](#encryption-of-secrets)). Set it in production and keep it. Without it, the key is generated in `data/db/secrets.key`, next to the encrypted values, so every copy of the data directory (backups, the volume) can decrypt them |
| `PTE_PLUGIN_INSTALL` | Allow administrators to install plugins from GitHub releases (off by default) |
| `PTE_PLUGIN_SOURCES` | Plugin repositories that are always listed (default `mpilhlt/pte-plugins`) |
| `PTE_PLUGIN_TRUSTED_OWNERS` | GitHub owners whose plugins are trusted (default `mpilhlt`) |
| `PTE_PLUGIN_TRUSTED_ONLY` | Hide and refuse plugins of untrusted owners |
| `PTE_PLUGIN_INSTALL_DEPENDENCIES` | Install the missing Python packages of a plugin with it (from PyPI, or from the URL a plugin names, e.g. a Git repository) |
| `GITHUB_TOKEN` | Raises the GitHub API rate limit for plugin discovery and annotation guide lookups |

See [Plugins in the image](#plugins-in-the-image). `env-templates/production.env` documents the plugin system variables. The settings of individual plugins (such as `GROBID_SERVER_URL`) are described in each plugin's README.

#### Application Settings

| Variable | Description | Default |
| --- | --- | --- |
| `LOG_LEVEL` | Logging level | `INFO` |
| `LOG_CATEGORIES` | Comma-separated log categories; empty outputs all | empty |
| `DOCS_FROM_GITHUB` | Load docs from GitHub | `false` |
| `WEBDAV_ENABLED` | Enable WebDAV integration (`webdav-sync` plugin) | `false` |
| `WEBDAV_BASE_URL` | WebDAV server URL (`webdav-sync` plugin) | - |
| `SECRETS_ENCRYPTION_KEY` | Fernet key that encrypts the users' stored API keys (see [User API Keys](./cli.md#user-api-keys)) and the masked settings in `config.json` (see [Encryption of secrets](#encryption-of-secrets)); without it a key file is generated in `data/db` | - |
| `FASTAPI_PLUGIN_PATHS` | Directories with additional (external) plugins, separated by `:` (see [External Plugins](#external-plugins)) | - |
| `SHARED_DATA_DIR` | Host-wide directory for downloaded data shared by all instances, e.g. OCR models (see [Shared Data Directory](#shared-data-directory)) | `<DATA_ROOT>/shared` |
| `TESSERACT_BEST_LANGS` | Languages whose `tessdata_best` OCR models are downloaded at startup (see [OCR Languages](#ocr-languages)) | none |

See [Environment Variables](environment-variables.md) for the complete list.

### Plugins in the image

Most plugins are maintained in the [pte-plugins](https://github.com/mpilhlt/pte-plugins) repository and installed into the image as Python packages when it is built. The build argument `PTE_PLUGIN_EXTRAS` selects them by the names of the optional dependencies in `pyproject.toml`:

| Value | Plugins |
| --- | --- |
| `default` (default) | GROBID, LLamore, Google Gemini, Anthropic Claude, metadata extraction, annotation review, and the analytics plugins (edit history, annotation progress, collection overview, revision feed) |
| `analytics` | the analytics plugins only |
| a plugin name, e.g. `kisski` or `webdav-sync` | that plugin and the plugins it requires |
| `all` | all plugins of the repository |
| empty | none |

Several values are separated by commas:

```bash
docker build --build-arg PTE_PLUGIN_EXTRAS=default,kisski,webdav-sync -t pdf-tei-editor .
# or with the deployment script
PTE_PLUGIN_EXTRAS=default,kisski node scripts/deploy/container.js build
```

The plugin versions are pinned in `uv.lock`, so an image always contains the plugin versions of its release.

### OCR Languages

Text recognition (the core OCRmyPDF plugin) uses Tesseract. The build argument `TESSERACT_LANGS` lists the Tesseract language models to install, as suffixes of the Debian packages `tesseract-ocr-<lang>`. The default is `eng deu fra ita spa por nld lat grc ell rus pol ces`:

```bash
docker build --build-arg TESSERACT_LANGS="eng deu fra tur" -t pdf-tei-editor .
```

These packages contain the `tessdata_fast` models. The more accurate and slower `tessdata_best` models (about 10 MB per language), between which the OCR option "Recognition model" chooses, are not part of the image: the application downloads them at startup into the shared data directory (see below). The environment variable `TESSERACT_BEST_LANGS` lists their languages; by default none are downloaded. The image sets it to the value of the build argument of the same name (default empty). A non-empty value of the configuration key `ocr.tesseract.best_languages` overrides the variable. See the [OCRmyPDF plugin README](../../fastapi_app/plugins/ocrmypdf/README.md#environment-variables) for all variables of the plugin:

```bash
docker run -e TESSERACT_BEST_LANGS="eng deu" ...
```

### Shared Data Directory

Data that the application downloads itself, such as the `tessdata_best` models, is stored in the shared data directory. It does not depend on the instance, so all instances on a host can use one directory and the data is downloaded only once. Without a shared directory, it is stored in `shared/` of the data directory of each instance.

Mount a host directory and set `SHARED_DATA_DIR` to its mount point:

```bash
mkdir -p /opt/pdf-tei-editor-shared
docker run -v /opt/pdf-tei-editor-shared:/app/shared -e SHARED_DATA_DIR=/app/shared ...
```

`scripts/deploy/container.js` does both with `--shared-dir /opt/pdf-tei-editor-shared` (in an env file for `scripts/deploy/deploy.js`: `DEPLOY_SHARED_DIR=/opt/pdf-tei-editor-shared`). With Docker Compose:

```yaml
services:
  pdf-tei-editor:
    environment:
      SHARED_DATA_DIR: /app/shared
    volumes:
      - /opt/pdf-tei-editor-shared:/app/shared
```

The directory must be writable by the container. Without network access, place the model files in `tesseract/tessdata_best-4.1.0/` of the directory by hand (from <https://github.com/tesseract-ocr/tessdata_best/tree/4.1.0>).

The image also contains Ghostscript, which the plugin uses to replace a broken digital text layer while keeping the pages as vector graphics. Ghostscript is licensed under the AGPL and is only run as a separate program. Without Ghostscript, such PDFs are converted to images instead.

### External Plugins

Plugins maintained outside this repository are added by mounting their directory into the container and listing it in `FASTAPI_PLUGIN_PATHS`:

```bash
docker run ... \
  -v /opt/pte-plugins:/opt/pte-plugins:ro \
  -e FASTAPI_PLUGIN_PATHS=/opt/pte-plugins \
  cboulanger/pdf-tei-editor:latest
```

Every directory below `/opt/pte-plugins` (up to three levels deep) that contains a `plugin.py` and a `pte-plugin.json` manifest is loaded as one plugin and shows up as "external" in the Plugin Manager. External plugins can only use Python packages that are installed in the image.

### Runtime Plugin Install

Administrators can install and upgrade plugins from GitHub releases in the [Plugin Manager](plugin-manager.md#installing-plugins) if the operator enables it. A plugin runs with access to all documents, users and secrets of the instance, so this is off by default and controlled by environment variables, which an administrator account cannot change:

| Variable | Description | Default |
| --- | --- | --- |
| `PTE_PLUGIN_INSTALL` | `1` enables discovering and installing plugins at runtime | off |
| `PTE_PLUGIN_SOURCES` | Comma-separated `owner/repo` list of plugin repositories that are always listed | `mpilhlt/pte-plugins` |
| `PTE_PLUGIN_DISCOVER_TOPIC` | GitHub topic searched for further plugin repositories; empty disables the search | `pte-plugin` |
| `PTE_PLUGIN_TRUSTED_OWNERS` | Comma-separated GitHub owners whose plugins are trusted; installing other plugins requires typing the repository name | `mpilhlt` |
| `PTE_PLUGIN_TRUSTED_ONLY` | `1` hides and refuses plugins of other owners | off |
| `PTE_PLUGIN_INSTALL_DEPENDENCIES` | `1` also installs the Python packages a plugin needs and the image lacks, from PyPI (or from the URL a plugin names, e.g. a Git repository) into the plugin's directory | off |
| `GITHUB_TOKEN` | Optional token that raises the GitHub API rate limit (60 to 5000 requests per hour) for plugin discovery and annotation guide lookups; a fine-grained token without permissions suffices | - |

For example, a deployment that installs from a fork of the plugin repository sets `PTE_PLUGIN_SOURCES=myorg/pte-plugins` and `PTE_PLUGIN_TRUSTED_OWNERS=mpilhlt,myorg`.

- The container needs outbound HTTPS access to `api.github.com`, `raw.githubusercontent.com` and `github.com` release downloads.
- Installed plugins are unpacked into `data/plugins/site/`, which lies in the data volume: they survive recreating the container. A plugin installed at runtime takes precedence over the version built into the image. To return to the image's version, remove it in the Plugin Manager.
- Without `PTE_PLUGIN_INSTALL_DEPENDENCIES=1`, only plugins whose Python dependencies are installed in the image can be installed at runtime; others need `PTE_PLUGIN_EXTRAS`. With it, the missing packages are resolved with `uv` while every package of the image stays at its installed version, and installed into the plugin's directory in `data/plugins/site/` (they are deleted with the plugin). A plugin that needs another version of a package of the image is refused. The container then also needs access to `pypi.org` and `files.pythonhosted.org`.
- Upgrades and removals of plugins in use take effect when the server processes restart ("Apply plugin changes", which sends `SIGHUP` to the uvicorn supervisor started by `bin/start-prod`).
- All plugin changes are logged to `data/db/plugin-audit.jsonl`.

## Data Persistence

### Demo Deployments

- Use container-internal storage
- Data is **lost** when container is removed
- Ideal for testing and demonstrations

### Production Deployments

Data persists in the mounted `DEPLOY_DATA_DIR` directory:

```text
/opt/pdf-tei-editor/data/
├── files/          # PDF and XML files (content-addressable)
├── db/             # SQLite databases and JSON configs
│   ├── metadata.db
│   ├── users.json
│   └── roles.json
├── plugins/        # plugin data, and plugins installed in the Plugin Manager (site/)
└── versions/       # File version history
```

**Backup:**

```bash
# Stop container
npm run container:stop -- --name pdf-tei-editor-editor-company-com

# Backup data
tar -czf backup-$(date +%Y%m%d).tar.gz /opt/pdf-tei-editor/data

# Restart container
npm run deploy .env.deploy.example.org
```

## Security

### Production Checklist

- ✅ Set `APP_ADMIN_PASSWORD` and `APP_DEMO_PASSWORD`
- ✅ Use HTTPS with valid SSL certificate
- ✅ Set `LOG_LEVEL=WARNING` or `ERROR`
- ✅ Secure the data directory with proper file permissions
- ✅ Set and back up `SECRETS_ENCRYPTION_KEY` (it also encrypts the masked settings in `config.json`, see [Encryption of secrets](#encryption-of-secrets)); users enter API keys in the key store, not in environment variables
- ✅ Use firewall rules to limit access

### Encryption of secrets

Two kinds of secrets are stored encrypted (Fernet) with the same key:

- the API keys users enter themselves, in `data/db/secrets.db` (see [User API Keys](./cli.md#user-api-keys));
- masked settings in `data/db/config.json`: plugin settings that hold credentials, such as shared API keys, which the config editor shows as `****`. They are stored as `"fernet:<token>"` and decrypted only when the server needs the value.

**Setup.** Generate a key and pass it to the container as `SECRETS_ENCRYPTION_KEY`:

```bash
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

Without the variable, a key is generated on first use into `data/db/secrets.key` (mode 0600). This protects against a leaked `config.json` or database, but not against anyone who has the whole data directory or a backup of it, since the key lies next to the secrets. Keep the variable's value outside the data directory, e.g. in a password manager, and set it before the first secret is stored: switching from the key file to the variable later requires setting the variable to the content of `secrets.key`.

**Startup check.** The server checks at startup that every encrypted value in `config.json` can be decrypted with the configured key and refuses to start otherwise; the log names the affected keys. Masked values still stored as plain text are logged as a warning.

**Migration of existing instances.** After upgrading, new and changed masked values are encrypted when they are written, and plugins re-encrypt their own settings when they register them at startup. To encrypt the remaining plain-text values (e.g. of plugins that are no longer installed), run the migration with the same environment as the server:

```bash
uv run python bin/migrations/encrypt-masked-config-values.py --dry-run
uv run python bin/migrations/encrypt-masked-config-values.py
# in a container
docker exec <container> python bin/migrations/encrypt-masked-config-values.py
```

The script refuses a malformed `config.json` and a `config.json` with values encrypted with a different key. Earlier backups of `config.json` still contain the plain-text values.

**Losing the key.** Encrypted values cannot be recovered without the key. Users have to enter their API keys again, and an administrator has to delete the masked settings named in the startup error from `data/db/config.json` (or with `DELETE /api/v1/config/{key}` once the server runs) and set them again in the config editor or through their environment variables. To rotate the key, set it to the new value, delete the old encrypted settings in the same way and set them again.

### Password Generation

```bash
# Generate secure passwords
ADMIN_PASSWORD=$(openssl rand -base64 16)
DEMO_PASSWORD=$(openssl rand -base64 16)

# Add to deployment config
echo "APP_ADMIN_PASSWORD=$ADMIN_PASSWORD" >> .env.deploy.mysite
echo "APP_DEMO_PASSWORD=$DEMO_PASSWORD" >> .env.deploy.mysite
```

## Common Scenarios

### Local Testing

```bash
# Quick demo on localhost
npm run deploy env-templates/deploy.demo.localhost.env
```

### Production Server

```bash
# Create production config
cp env-templates/deploy.example.org.env .env.deploy.mycompany

# Edit configuration
nano .env.deploy.mycompany

# Deploy with SSL
sudo npm run deploy .env.deploy.mycompany
```

### Updates and Maintenance

```bash
# Update to new version
# Edit .env file: DEPLOY_TAG=v2.0.0
sudo npm run deploy .env.deploy.mycompany

# View logs
npm run container:logs -- --name pdf-tei-editor-editor-company-com --follow

# Stop container
npm run container:stop -- --name pdf-tei-editor-editor-company-com
```

## Troubleshooting

### Container Won't Start

```bash
# Check logs
npm run container:logs -- --name pdf-tei-editor-localhost

# Verify image exists
docker images | grep pdf-tei-editor
# or
podman images | grep pdf-tei-editor
```

### Port Already in Use

```bash
# Check what's using the port
lsof -i :8080

# Or use different port in config
# Edit .env file: DEPLOY_PORT=8081
```

### SSL Certificate Issues

```bash
# Check DNS resolution
nslookup editor.company.com

# Test nginx configuration
sudo nginx -t

# Renew certificate manually
sudo certbot renew
```

### Permission Issues

```bash
# Fix data directory ownership
sudo chown -R $(id -u):$(id -g) /opt/pdf-tei-editor/data

# Fix permissions
chmod -R 755 /opt/pdf-tei-editor/data
```

## Advanced: Direct Docker Commands

For users who prefer Docker/Podman directly without the deployment script:

### Basic Run

```bash
docker run -p 8000:8000 \
  -e APP_ADMIN_PASSWORD=secure_password \
  cboulanger/pdf-tei-editor:latest
```

### With Persistent Data

```bash
docker run -p 8000:8000 \
  -v /opt/pdf-tei-editor/data:/app/data \
  -e APP_ADMIN_PASSWORD=secure_password \
  -e SECRETS_ENCRYPTION_KEY=your_fernet_key \
  cboulanger/pdf-tei-editor:latest
```

### Docker Compose

Create `docker-compose.yml`:

```yaml
version: '3.8'
services:
  pdf-tei-editor:
    image: cboulanger/pdf-tei-editor:latest
    ports:
      - "8000:8000"
    environment:
      - APP_ADMIN_PASSWORD=secure_admin_password
      - APP_DEMO_PASSWORD=demo_password
      - SECRETS_ENCRYPTION_KEY=your_fernet_key
    volumes:
      - pdf_data:/app/data

volumes:
  pdf_data:
```

Run with: `docker-compose up -d`

**For more details on the deployment script implementation:** See the [Developer Deployment Guide](../development/deployment.md)
