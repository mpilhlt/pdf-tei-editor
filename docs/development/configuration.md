# Configuration Management

The PDF-TEI-Editor uses JSON configuration files to manage application settings. Configuration can be managed via the command-line interface.

For programmatic use, see [Configuration Processing Architecture](#configuration-processing-architecture).

## Configuration Files

- **`data/db/config.json`** - Runtime configuration (user-specific, gitignored)
- **`config/config.json`** - Default configuration (version-controlled)

## Configuration Processing Architecture

### Backend Processing

Configuration values are processed through a high-level API that abstracts storage details.

#### `fastapi_app/lib/utils/config_utils.py`

Provides a `Config` class and module-level configuration instance:

**High-Level API (recommended)**:

```python
from fastapi_app.lib.utils.config_utils import get_config

# Get config instance (lazy initialization)
config = get_config()

# Get configuration values
value = config.get('session.timeout', default=3600)

# Set configuration values (with validation)
success, message = config.set('session.timeout', 7200)

# Delete configuration keys
success, message = config.delete('old.key')

# Load complete configuration
config_data = config.load()
```

The `get_config()` function returns a module-level config instance preconfigured with settings.db_dir, so you don't need to pass directory paths.

**Alternative - Custom Config Instance**:

For testing or custom db_dir:

```python
from fastapi_app.lib.utils.config_utils import Config
from pathlib import Path

custom_config = Config(Path('/custom/db/dir'))
value = custom_config.get('key')
```

**Configuration Features**:

- **Type validation**: If `<key>.type` exists, validates value matches required JSON type
- **Values constraints**: If `<key>.values` exists, validates value is in allowed values
- **Value formats**: If `<key>.format` exists, validates the value against that format (`validate_config_format()` in `config_utils.py`, mirrored by `validateConfigFormat()` in `app/src/modules/config-value-editor.js`). The only format is `regex-list`: regular expressions separated by commas, such as `flash, ^gpt-4`; a pattern that contains a comma is enclosed in double quotes (`"a{1,3}"`), an empty value has no pattern. Unbalanced quotes, empty items and quotes that do not enclose a whole pattern are rejected. Parsers use `split_pattern_list()` (frontend: `splitPatternList()` in `app/src/modules/pattern-list.js`). The server compiles the patterns with Python's `re`, the config editor with JavaScript's `RegExp`. Set the format with `value_format=` in `Config.set()`, `set_config_value()` and `get_plugin_config()`, or as a `<key>.format` entry in `config/config.json`
- **Metadata keys**: `.type`, `.values`, `.description`, `.masked` and `.format` (`METADATA_SUFFIXES`, frontend: `CONFIG_METADATA_KEY_RE`) describe another key and are not shown as settings
- **Auto-typing**: New keys automatically get a `.type` constraint based on value's JSON type
- **Thread-safe**: Uses cross-platform file locking (fcntl on Unix, msvcrt on Windows)
- **Dot notation**: Supports keys like `session.timeout` and `session.cookie.name`

#### Using Configuration in Backend Routes

Configuration is accessed via `get_config()`:

```python
from fastapi import APIRouter
from fastapi_app.lib.utils.config_utils import get_config

router = APIRouter()

@router.get("/my-endpoint")
async def my_endpoint():
    # Get config instance
    config = get_config()

    # Get configuration values
    timeout = config.get('session.timeout', default=3600)
    mode = config.get('application.mode', default='production')

    return {
        "timeout": timeout,
        "mode": mode
    }
```

**For Settings Properties**:

Access environment variables and static settings via the Settings object:

```python
from fastapi_app.config import get_settings

settings = get_settings()
host = settings.HOST
port = settings.PORT
data_root = settings.data_root  # Path property
db_dir = settings.db_dir        # Path property
```

**Settings Properties**:

- Environment variables: `HOST`, `PORT`, `DATA_ROOT`, `LOG_LEVEL`, `LOG_DIR`, etc.
- Path properties: `data_root`, `db_dir`, `upload_dir`, `config_dir`, `schema_cache_dir`, `log_dir`, `project_root_dir`, `app_root_dir`, `plugins_code_dir`, `plugins_data_dir`
- Dynamic properties: `session_timeout` (checks environment, then config.json, then default)
- The Settings class is cached via `@lru_cache`, so `get_settings()` returns the same instance

**Setting Config Values**:

```python
from fastapi_app.lib.utils.config_utils import get_config
from fastapi import HTTPException

@router.post("/custom-config")
async def set_custom(key: str, value: str):
    # Get config instance
    config = get_config()

    # Write custom config value (validates constraints)
    success, message = config.set(key, value)

    if not success:
        raise HTTPException(status_code=400, detail=message)

    return {"result": message}
```

#### `fastapi_app/routers/config.py`

REST API endpoints for configuration access:

- **`GET /api/v1/config/list`**: Returns complete configuration object (masked values hidden); with `?project=<id>`, merged with the project's overrides
- **`GET /api/v1/config/get/{key}`**: Returns specific configuration value by key
- **`GET /api/v1/config/metadata/{key}`**: Returns the metadata entries of a key
- **`GET /api/v1/config/state`**: Returns internet connectivity and the non-sensitive config values (`publicConfig`)
- **`POST /api/v1/config/set`**: Sets a configuration value (requires the admin role)
  - Request body: `{"key": "config.key", "value": <json_value>}`
  - Validates user authentication via session
  - Calls `set_config_value()` which performs validation
  - Logs the configuration change with username
- **`DELETE /api/v1/config/{key}`**: Deletes a plugin setting together with its `.type`, `.values`, `.description` and `.format` entries (requires the admin role)
  - Only keys starting with `plugin.` can be deleted (400 otherwise); metadata keys cannot be deleted separately
  - The `.masked` flag is kept, so a secret registered again later stays hidden
  - The plugin registers the key again with its default (or environment variable) at the next server start, through `get_plugin_config()`

#### Masked values

Keys with `{key}.masked = True` hold credentials. The API never returns their values (`****`, or `""` when unset) and `GET /api/v1/config/state` omits them. `set_config_value()` stores a non-empty masked value encrypted as `"fernet:<token>"` (a Fernet token of the JSON-encoded value), with the key of the user secret store (`SECRETS_ENCRYPTION_KEY` or `data/db/secrets.key`, see `fastapi_app/lib/secrets/encryption.py`). Setting the `.masked` flag encrypts an existing value; setting it to anything but `true` decrypts it again. Re-setting an unchanged value keeps its token.

- `get_config_value()` / `Config.get()` decrypt; `load_full_config()` / `Config.load()` return the tokens, since their callers discard masked values. With `apply_masks=True`, nothing is decrypted.
- `check_config_secrets(db_dir)` decrypts every encrypted value; the server calls it at startup and does not start if one fails (`ConfigSecretError`).
- `bin/migrations/encrypt-masked-config-values.py` encrypts masked values stored as plain text.
- Project config overrides (`projects.json`) are not encrypted, so masked keys cannot be overridden per project.

#### Project config overrides

`POST /api/v1/projects/{id}/config` checks an override with `validate_project_config_override()` (`project_utils.py`): the key must be a non-masked value key of the global config, and the value must have the key's type (`.type`, or the type of the global value), be one of its `.values` and match its `.format`. The RBAC manager runs the same checks with `validateConfigOverride()` before saving.

### Frontend Integration

#### `app/src/plugins/config/plugin.js`

The config plugin provides client-side access to configuration:

- **API Methods**:
  - `get(key, defaultValue, updateFirst=false)`: Retrieves a configuration value. If `updateFirst` is true, fetches fresh data from server before returning.
  - `set(key, value)`: Sets a configuration value on the server. Validates the key exists before attempting to set.
  - `load()`: Fetches configuration data from server and updates local cache.
  - `toMap()`: Returns configuration as a Map object.

- **Usage Pattern**:

  ```javascript
  const config = this.getDependency('config');

  // Get a value (uses cached data)
  const mode = await config.get('application.mode');

  // Get with fresh data from server
  const interval = await config.get('heartbeat.interval', 30, true);

  // Set a value (updates server)
  await config.set('application.mode', 'production');

  // Reload configuration cache
  await config.load();
  ```

- **Internal State**:
  - Maintains a local `_configMap` object cached from server
  - Automatically loads config on first `get()` call if not already loaded
  - Uses `apiClient.configList({ project })` to fetch from `/api/v1/config/list`
  - Uses `apiClient.configSet({ key, value })` to update via `/api/v1/config/set`

### Configuration Flow

1. **Initial Load**:
   - Frontend calls `config.get()` for the first time
   - Plugin fetches complete config via `GET /api/v1/config/list`
   - Backend calls `config.load()` to read `data/db/config.json`
   - Data is cached in `_configMap`

2. **Reading Values**:
   - Frontend calls `config.get(key)` using cached data
   - Or `config.get(key, default, true)` to force server refresh
   - Backend uses `config.get(key, default)` for server-side reads

3. **Writing Values**:
   - Frontend calls `config.set(key, value)`
   - Validates key exists in cached config (throws error if not)
   - Sends `POST /api/v1/config/set` with JSON body
   - Backend validates authentication and session
   - Backend calls `config.set(key, value)` which:
     - Acquires file lock on `config.json`
     - Loads current config
     - Validates value constraints and type
     - Writes updated config
     - Releases file lock

4. **CLI Usage**:
   - CLI uses `bin/manage-remote.js` via the HTTP API (`npm run manage-remote -- config get/set`)
   - Requires the server to be running and valid credentials
