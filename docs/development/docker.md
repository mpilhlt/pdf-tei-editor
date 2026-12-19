# Docker Development Guide

Building, testing and running the container images of PDF TEI Editor. For deployment on a server, see the [Deployment Guide](deployment.md) and the user-facing [Docker Deployment Guide](../user-manual/docker-deployment.md). All scripts detect Podman or Docker and use whichever is installed.

## Overview

The multi-stage [Dockerfile](../../Dockerfile) has these stages:

| Stage | Purpose |
| --- | --- |
| `base` | `python:3.13-slim` (build argument `PYTHON_VERSION`), Node.js 26 from NodeSource (`NODE_VERSION`), uv, system packages (libmagic, poppler-utils, ghostscript, tesseract with the languages in `TESSERACT_LANGS`) |
| `deps-manifest` | Copies of `package.json`/`package-lock.json` with `"version"` neutralized, so that semantic-release version bumps do not invalidate the dependency layers; the Playwright version for the browser layer of `ci` |
| `builder` | Installs the dependencies (`uv sync --frozen` with the plugin extras in `PTE_PLUGIN_EXTRAS`, default `default`; `npm install --ignore-scripts`), runs the build into `app/dist/`, prunes dev dependencies and removes build-time files |
| `production` | The runtime image: `.venv`, `app/public`, `app/dist`, `fastapi_app`, `config` (with `application.mode` set to `production`), `docs`, `bin`, `schema` and the import script. No default accounts, no data. Entry point `docker/entrypoint.sh` |
| `demo-venv` | The Python environment with all plugin extras (`uv sync --frozen --all-extras`), only used by `demo` |
| `demo` | `production` with the Python environment of the `demo-venv` stage (all plugins, whatever `PTE_PLUGIN_EXTRAS` says), plus `docker/demo-data` and the entry point `docker/entrypoint-demo.sh`. Published as `:demo` for test drives |
| `ci` | Test runner: Playwright browsers, all dependencies including dev and all plugin extras, the whole source tree, the build without the `layout` step. Entry point `docker/entrypoint-ci.sh`. `REMOVE_PLUGINS` (e.g. `--all`) deletes removable frontend plugins before the build, see [Plugin Isolation](plugin-isolation.md#verifying-isolation) |

## Building Images

### NPM Commands

```bash
# Build image locally (tag defaults to one generated from git)
npm run container:build -- --tag v1.0.0

# Build without cache (force rebuild all layers)
npm run container:build:no-cache -- --tag v1.0.0

# Build and push to Docker Hub
npm run container:push -- --tag v1.0.0

# Push existing image (skip build)
npm run container:push -- --tag v1.0.0 --no-build

# Start/stop containers
npm run container:start
npm run container:start -- --tag v1.0.0 --port 8080
npm run container:stop
npm run container:stop -- --name pdf-tei-editor-v1.0.0
npm run container:logs -- --follow
```

These call [scripts/deploy/container.js](../../scripts/deploy/container.js). Run `node scripts/deploy/container.js <command> --help` for all options.

### Manual Build

```bash
# Production image
docker build -t pdf-tei-editor:latest --target production .

# Production image without plugins from pte-plugins
docker build -t pdf-tei-editor:core --target production --build-arg PTE_PLUGIN_EXTRAS= .

# CI image
docker build -t pdf-tei-editor:ci --target ci .
```

## Runtime Variables

See the [Docker Deployment Guide](../user-manual/docker-deployment.md#configuration-variables) for the user-facing variables (`APP_ADMIN_PASSWORD`, `APP_DEMO_PASSWORD`, `APP_LOGIN_MESSAGE`, API keys, ...).

Development-specific variables:

| Variable | Description | Default |
| --- | --- | --- |
| `DATA_ROOT` | Parent directory of `files/` and `db/` | `data` |
| `IMPORT_DATA_PATH` | Directory below `/app` that the entrypoint imports on startup | Not set (`docker/demo-data` in the `demo` image) |
| `PORT` | Port of the server in the container | `8000` |
| `FASTAPI_APPLICATION_MODE` | Application mode; takes precedence over `application.mode` in `config.json` | `production` in the image config |
| `TEST_IN_PROGRESS` | Set in the `ci` image; enables test mode features | Not set |

## Entrypoint Scripts

### Production Entrypoint (`docker/entrypoint.sh`)

1. Creates `/app/data/db` and copies the default config files from `/app/config/` that do not exist there yet
2. Sets the login message from `APP_LOGIN_MESSAGE`, if set
3. Creates the user `admin` (role `admin`) if `APP_ADMIN_PASSWORD` is set, and the user `demo` (roles `user`, `annotator`, `reviewer`) if `APP_DEMO_PASSWORD` is set, and sets their passwords. Without these variables no user is created. `bin/manage.py user add` adds new users to the project named by `rbac.default-project` (`default`, which grants access to the `_inbox` and `default` collections)
4. Imports the files in `IMPORT_DATA_PATH` (`docker/import-demo-data.sh`), if set
5. Starts the production server: `bin/start-prod 0.0.0.0 $PORT` (uvicorn with 4 workers)

### Demo Entrypoint (`docker/entrypoint-demo.sh`)

Used by the `demo` stage. Defaults `APP_ADMIN_PASSWORD` to `admin`, `APP_DEMO_PASSWORD` to `demo`, `IMPORT_DATA_PATH` to `docker/demo-data` and `PTE_PLUGIN_INSTALL` and `PTE_PLUGIN_INSTALL_DEPENDENCIES` to `1` (the demo is meant to run on the user's own machine), sets the demo warning as login message if neither password is set (and `APP_LOGIN_MESSAGE` is not), then runs `docker/entrypoint.sh`. `npm run container:build` and `container:start` build the `demo` stage when `PTE_BUILD_TARGET=demo` is set (`scripts/dev/ui-screenshot.js` does); `container.js deploy --rebuild` builds the stage named by `--type` (`DEPLOY_TYPE`), and `deploy` refuses an image of the other stage, recognized by its entrypoint. Only a `production` build is also tagged `latest`. The `demo` stage always installs all plugins, so that the demo documents open with the plugins of their variants; `PTE_PLUGIN_EXTRAS` only applies to the `production` stage.

The demo data in `docker/demo-data/default/` lets test drive users see documents without an extraction backend or API key: the article `10.5771__2699-1284-2024-3-149` with the GROBID extractions of the variants `grobid.training.segmentation`, `grobid.training.references.referenceSegmenter` and `grobid.training.references`, and the letter `schlote-letter-1906` of the archival edition tutorial with its transcription (variant `archival-edition`). The production image has no demo data.

### CI Entrypoint (`docker/entrypoint-ci.sh`)

Runs `node tests/smart-test-runner.js` with the arguments of `docker run`. Without file arguments, it adds `--all`. CI jobs override the entrypoint to run other commands in the image (see [CI/CD Pipeline](ci-cd-pipeline.md)).

## Data Import

`docker/import-demo-data.sh` imports the PDF and XML files below `/app/$IMPORT_DATA_PATH` with `bin/import_files.py --recursive-collections`:

- Top-level subdirectories become collection names
- Organizational directories (`pdf`, `tei`, `versions`, `version`) are skipped
- Files in the root of the import directory have no collection
- Files are stored in `data/files` (content-addressable), metadata in `data/db/metadata.db`

To import your own documents, mount them and set `IMPORT_DATA_PATH`:

```bash
docker run -p 8000:8000 \
  -v $(pwd)/my-documents:/app/custom-data:ro \
  -e IMPORT_DATA_PATH=custom-data \
  pdf-tei-editor:latest
```

## Testing

```bash
# Build the ci image and run the tests for changed files in it
npm run test:container

# All tests, rebuilding all layers
npm run test:container -- --no-cache --all

# Tests for specific files
npm run test:container -- app/src/plugins/authentication/plugin.js
```

[scripts/deploy/test-container.js](../../scripts/deploy/test-container.js) builds the `ci` image and runs it; the output streams to the terminal and the exit code is that of the tests. See the [testing guide](../code-assistant/testing-guide.md#container-testing).

`npm run test:e2e:container-infra` runs `tests/e2e/tests/docker-infrastructure.spec.js` against a container that is already running on port 8000.

To take a screenshot of the UI in a container built from the current checkout (demo data, `admin`/`admin`), use `node scripts/dev/ui-screenshot.js --out <file>.png` (`--help` for options).

## Release Images

Releases (version bump, changelog, GitHub Release, Docker image build and push) are automated by `semantic-release` on merge to `main`; the `docker-image.yml` workflow builds the `production` target and pushes `cboulanger/pdf-tei-editor:<version>` and `:latest`. See [CI/CD Pipeline](ci-cd-pipeline.md) and [semantic-release setup](semantic-release-setup.md).

`npm run container:push` pushes an image by hand. It needs `DOCKER_HUB_USERNAME` and `DOCKER_HUB_TOKEN` in `.env`.

## File Structure

### Build Context

```text
.
├── Dockerfile                  # Multi-stage build definition
├── .dockerignore
├── docker/
│   ├── entrypoint.sh           # Production entrypoint
│   ├── entrypoint-demo.sh      # Demo entrypoint (default accounts and demo data)
│   ├── entrypoint-ci.sh        # CI test runner entrypoint
│   ├── import-demo-data.sh     # Data import script
│   ├── podman-healthwatch.*    # systemd units for container health checks with Podman
│   └── demo-data/              # Demo PDF/XML files (demo image only)
└── scripts/deploy/
    ├── container.js            # build, push, start, stop, restart, logs, deploy
    ├── deploy.js               # Deployment from an env file (npm run deploy)
    └── test-container.js       # npm run test:container
```

### Runtime Directories

Inside the production container:

```text
/app/
├── .venv/                 # Python virtual environment
├── app/public/            # Committed static frontend files
├── app/dist/              # Built frontend assets
├── fastapi_app/           # Backend
├── bin/                   # Management scripts
├── schema/                # Schemas
├── config/                # Default configuration, copied to data/db/ on first start
├── docs/                  # Documentation (user manual)
├── data/                  # Data storage (mount a volume here)
│   ├── files/             # Content-addressable file storage
│   └── db/                # Application databases and JSON config (metadata.db, users.json, ...)
└── docker/
    ├── demo-data/         # Demo files for import
    └── import-demo-data.sh
```

`DATA_ROOT` controls the parent data directory; files are stored in `DATA_ROOT/files`, databases in `DATA_ROOT/db`.

## Troubleshooting

### Build Failures

```bash
# Clean build (no cache)
docker build --no-cache -t pdf-tei-editor:latest --target production .

# Check build logs
docker build -t pdf-tei-editor:latest --target production . 2>&1 | tee build.log
```

### Runtime Issues

```bash
# Access container shell
docker exec -it <container_id> /bin/bash

# Check logs
docker logs -f <container_id>
```

**Demo data not importing:**

```bash
docker exec -it <container_id> env | grep IMPORT
docker exec -it <container_id> ls -la /app/docker/demo-data
```

**Database issues:**

```bash
docker exec -it <container_id> ls -la /app/data/db/
docker exec -it <container_id> ls -la /app/data/files/
```

### Security

- The application runs as `root` in the container
- Secrets are passed as environment variables, not baked into the image
- Scan images with e.g. `trivy image pdf-tei-editor:latest` or `docker scout cves pdf-tei-editor:latest`
