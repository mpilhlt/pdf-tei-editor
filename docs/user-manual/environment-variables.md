# Environment Variables

The server, the command line tools and the Docker container read the environment variables listed on this page. Most settings of a running installation live in the configuration (see [Config Editor](app-config.md)); environment variables cover what has to be known before the server starts, what an administrator account must not be able to change, and secrets.

## Where variables are set

| Installation | Where to set them |
| --- | --- |
| Local installation (`bin/start-dev`, `bin/start-prod`) | A file `.env` in the project root. Start from `env-templates/development.env` or `env-templates/production.env`, which list the variables with comments. The server also reads `.env.fastapi`, or the file named by `FASTAPI_ENV_FILE`. |
| Docker container | `--env`/`--env-file` options of `docker run`, or `environment:` in a compose file |
| Deployment script (`scripts/deploy/deploy.js`) | A file `.env.deploy.<host>` copied from `env-templates/deploy.example.org.env` or `env-templates/deploy.demo.localhost.env`. `DEPLOY_*` variables configure the deployment, all others are passed to the container (see [Docker Deployment](docker-deployment.md#deployment-configuration-files)). |

Variables that are already set in the environment of the process take precedence over the values in `.env`. Boolean variables accept `true`, `1` or `yes` (the plugin system variables also `on`); any other value, or an unset variable, means off.

Several variables only set the initial value of a configuration key: when the key does not exist yet in `data/db/config.json`, the server creates it from the variable; afterwards the value in the configuration applies, and changing the variable has no effect. These variables are marked "initial value of" below.

## Server

| Variable | Description | Default |
| --- | --- | --- |
| `HOST` | Address the server binds to. Use `0.0.0.0` to accept connections from other hosts. | `127.0.0.1` |
| `PORT` | Port the server listens on | `8000` |
| `SESSION_TIMEOUT` | Seconds of inactivity after which a login session ends. Takes precedence over the configuration key `session.timeout`. | `3600` |
| `FASTAPI_APPLICATION_MODE` | `development`, `production` or `testing`. Takes precedence over the configuration key `application.mode` and overwrites it at startup. | value of `application.mode` |
| `ACCESS_CONTROL_MODE` | Document access control mode: `role-based`, `owner-based` or `granular` (see [Access Control](access-control.md)). Takes precedence over the configuration key `access-control.mode`. | value of `access-control.mode` (`owner-based`) |
| `FASTAPI_ALLOW_ANONYMOUS_ACCESS` | Allows requests without login, with full permissions. Only for development and tests, never on a reachable server. | off |
| `DOCS_FROM_GITHUB` | Loads the user manual from the GitHub repository instead of the installed files, so that the manual can be updated without a new release. Overwrites the configuration key `docs.from-github` at startup. | off |
| `FASTAPI_ENV_FILE` | Additional settings file read by the server | `.env.fastapi` |

## Data and logs

| Variable | Description | Default |
| --- | --- | --- |
| `DATA_ROOT` | Data directory, containing `files/` (documents) and `db/` (databases, `config.json`) | `data` |
| `SHARED_DATA_DIR` | Host-wide directory for data the application downloads itself, such as the `tessdata_best` OCR models. Point all installations on a host to the same directory so that the data is downloaded once (see [Shared Data Directory](docker-deployment.md#shared-data-directory)). | `<DATA_ROOT>/shared` |
| `LOG_DIR` | Directory of the log files | `log` in the project root |
| `LOG_LEVEL` | `DEBUG`, `INFO`, `WARNING`, `ERROR` or `CRITICAL` | `INFO` |
| `LOG_CATEGORIES` | Comma-separated log categories to output; empty outputs all | empty |

## Secrets

API keys of inference providers (Anthropic, Gemini, KISSKI, ...) are not set as environment variables: each user enters their own keys in the web interface (user menu > API Keys, see [Choosing a Language Model](language-models.md)).

| Variable | Description | Default |
| --- | --- | --- |
| `SECRETS_ENCRYPTION_KEY` | Fernet key that encrypts the users' stored API keys and the masked values in `config.json`. Set it in production and keep it: losing it makes all stored keys unreadable. Without it, a key is generated in `data/db/secrets.key`, next to the encrypted values, so that every copy of the data directory (backups, sync mirrors, the Docker volume) can decrypt them. Generate one with `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`. | generated key file |

## Language models

| Variable | Description | Default |
| --- | --- | --- |
| `LLM_DEFAULT_PROVIDER`, `LLM_DEFAULT_MODEL` | Initial value of the installation's default model (provider id and model id), which administrators otherwise choose in the AI tools menu | empty |
| `LLM_MODEL_FILTER_INCLUDE` | Initial value of the model filter: comma-separated, double-quoted regular expressions matched against each model's `<Provider>/<Model>` label; only matching models are listed | empty: all models |
| `LLM_MODEL_FILTER_EXCLUDE` | Initial value of the models that are never listed, in the same format | empty |
| `LLM_FREE_MODELS` | Initial value of the models treated as free, which users without an own API key may use, in the same format | empty |
| `LLM_USAGE_RETENTION_DAYS` | Initial value of `llm.usage.retention-days`: days for which [inference usage](inference-usage.md) records are kept; `0` keeps all | `730` |

## Plugin system

Which plugins are installed is decided when the application is installed (`uv sync --extra ...`) or when the Docker image is built (build argument `PTE_PLUGIN_EXTRAS`, see [Plugins in the image](docker-deployment.md#plugins-in-the-image)). The following variables control external plugins and installing plugins at runtime (see [Plugin Manager](plugin-manager.md)). An administrator account cannot change them.

| Variable | Description | Default |
| --- | --- | --- |
| `FASTAPI_PLUGIN_PATHS` | Directories with additional plugins, separated by `:` (`;` on Windows) | empty |
| `PTE_PLUGIN_INSTALL` | Allows administrators to discover and install plugins from GitHub releases. Installed plugins have access to all data of the installation. | off |
| `PTE_PLUGIN_SOURCES` | Comma-separated `owner/repo` list of plugin repositories that are always listed | `mpilhlt/pte-plugins` |
| `PTE_PLUGIN_DISCOVER_TOPIC` | GitHub topic searched for further plugin repositories; empty disables the search | `pte-plugin` |
| `PTE_PLUGIN_TRUSTED_OWNERS` | Comma-separated GitHub owners whose plugins are trusted; installing a plugin of another owner requires typing its repository name | `mpilhlt` |
| `PTE_PLUGIN_TRUSTED_ONLY` | Hides and refuses plugins of untrusted owners | off |
| `PTE_PLUGIN_INSTALL_DEPENDENCIES` | Also installs the Python packages a plugin needs and the server lacks, into the plugin's directory in `data/plugins/site/` | off |
| `GITHUB_TOKEN` | GitHub token for plugin discovery and annotation guide lookups. Raises the GitHub API rate limit from 60 to 5000 requests per hour; a token without permissions suffices. | none |

## Docker container

The container's start script reads these variables in addition to the ones above (see [Docker Deployment](docker-deployment.md#container-environment-variables)):

| Variable | Description | Default |
| --- | --- | --- |
| `APP_ADMIN_PASSWORD` | Creates the user `admin` (role admin) with this password, or sets the password of the existing user, at every start | none (`admin` in the `demo` image) |
| `APP_DEMO_PASSWORD` | The same for the user `demo` (roles user, annotator, reviewer) | none (`demo` in the `demo` image) |
| `APP_LOGIN_MESSAGE` | HTML shown in the login dialog | none (a warning about the default passwords in the `demo` image, if neither password is set) |

The image `cboulanger/pdf-tei-editor:latest` creates no users unless `APP_ADMIN_PASSWORD` or `APP_DEMO_PASSWORD` is set. The image `cboulanger/pdf-tei-editor:demo` includes demo data and creates both users with the default passwords `admin` and `demo` if the variables are not set, which is only acceptable for a local test drive.

`TESSERACT_LANGS`, `TESSERACT_BEST_LANGS`, `PTE_PLUGIN_EXTRAS` and `REMOVE_PLUGINS` are build arguments of the image (`docker build --build-arg ...`); of these, `TESSERACT_BEST_LANGS` is also kept as an environment variable of the container and can be overridden when the container is started (see [OCR Languages](docker-deployment.md#ocr-languages)).

## Command line tools

| Variable | Used by | Description | Default |
| --- | --- | --- | --- |
| `API_TOKEN` | `bin/batch-extract.js`, `bin/manage-remote.js` and other clients of the HTTP API | Personal access token used to log in (see [Personal Access Tokens](access-tokens.md)) | none |
| `API_BASE_URL` | the same | URL of the server | `http://localhost:8000` |
| `PTE_SECRETS_USER` | `bin/user-secrets.py` | User whose API keys are managed, if `--user` is not given (see [CLI](cli.md#user-api-keys)) | none |

## Plugins

Plugins read further settings from environment variables. As a rule, such a variable sets the initial value of a `plugin.<plugin-id>.*` configuration key, which administrators can then change in the [Config Editor](app-config.md). Each plugin's README describes its variables:

| Plugin | Variables |
| --- | --- |
| [ocrmypdf](../../fastapi_app/plugins/ocrmypdf/README.md#environment-variables) (built in) | `TESSERACT_BEST_LANGS`, `TESSDATA_PREFIX` |
| [grobid](https://github.com/mpilhlt/pte-plugins/blob/main/plugins/grobid/README.md) | `GROBID_SERVER_URL`, `GROBID_SERVER_TIMEOUT`, `GROBID_EXTRACTION_TIMEOUT`, `GROBID_DISABLE_CACHE`, `GROBID_HF_SPACE`, `HF_TOKEN` |
| [anthropic-llm](https://github.com/mpilhlt/pte-plugins/blob/main/plugins/anthropic-llm/README.md) | `ANTHROPIC_API_KEY` (shared key), `ANTHROPIC_API_URL` |
| [google-llm](https://github.com/mpilhlt/pte-plugins/blob/main/plugins/google-llm/README.md) | `GEMINI_API_KEY` (shared key) |
| [kisski](https://github.com/mpilhlt/pte-plugins/blob/main/plugins/kisski/README.md) | `KISSKI_API_KEY` (shared key), `KISSKI_API_URL` |
| [mpcdf-llm](https://github.com/mpilhlt/pte-plugins/blob/main/plugins/mpcdf-llm/README.md) | `MPCDF_LLM_BASE_URL` |
| [inference-endpoints](https://github.com/mpilhlt/pte-plugins/blob/main/plugins/inference-endpoints/README.md) | `INFERENCE_ENDPOINTS_ALLOWED_HOSTS` |
| [archival-edition](https://github.com/mpilhlt/pte-plugins/blob/main/plugins/archival-edition/README.md) | `ARCHIVAL_EDITION_AUTHORITY` |
| [annotation-progress](https://github.com/mpilhlt/pte-plugins/blob/main/plugins/annotation-progress/README.md) | `PLUGIN_ANNOTATION_PROGRESS_DASHBOARD_THRESHOLD` |
| [revision-feed](https://github.com/mpilhlt/pte-plugins/blob/main/plugins/revision-feed/README.md) | `REVISION_FEED_INCLUDED_STATUSES` |
| [local-sync](https://github.com/mpilhlt/pte-plugins/blob/main/plugins/local-sync/README.md) | `PLUGIN_LOCAL_SYNC_ENABLED`, `PLUGIN_LOCAL_SYNC_REPO_PATH`, `PLUGIN_LOCAL_SYNC_BACKUP`, `PLUGIN_LOCAL_SYNC_REPO_INCLUDE`, `PLUGIN_LOCAL_SYNC_REPO_EXCLUDE` |
| [webdav-sync](https://github.com/mpilhlt/pte-plugins/blob/main/plugins/webdav-sync/README.md) | `WEBDAV_ENABLED`, `WEBDAV_BASE_URL`, `WEBDAV_USERNAME`, `WEBDAV_PASSWORD`, `WEBDAV_REMOTE_ROOT`, `WEBDAV_SYNC_INTERVAL`, `WEBDAV_TRANSFER_WORKERS` |

## Development and tests

These variables are only needed when working on the application itself; see the [Testing Guide](../development/testing.md) for the test runners.

| Variable | Description |
| --- | --- |
| `DISABLE_RELOAD` | `bin/start-dev` starts the server without automatic reloading on file changes |
| `ENABLE_RELOAD` | On Windows, where reloading is off by default, `bin/start-dev` turns it on |
| `CONFIG_DIR`, `PDF_TEI_EDITOR_CONFIG_DIR` | Directory with the default configuration files copied into `data/db` |
| `PDF_TEI_EDITOR_BASE_DIR`, `PDF_TEI_EDITOR_DB_DIR` | Base and database directory overrides used by tests |
| `USE_MOCK_EXTRACTORS` | Replaces the extractors with mock extractors |
| `TEST_IN_PROGRESS` | Set by the test runners while tests run |
| `E2E_HOST`, `E2E_PORT`, `E2E_BASE_URL`, `E2E_CONTAINER_URL`, `E2E_SKIP_WEBSERVER`, `E2E_DEBUG`, `E2E_DEBUG_ON_FAILURE` | Settings of the Playwright end-to-end tests |
| `DOCKER_HUB_USERNAME`, `DOCKER_HUB_TOKEN` | Credentials for pushing container images |

`PTE_WORKER_RECYCLE` and `PTE_DEV_RELOAD_TRIGGER` are set by `bin/start-prod` and `bin/start-dev` for their server processes; do not set them yourself.
