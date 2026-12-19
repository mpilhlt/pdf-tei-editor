#!/bin/bash
# Entrypoint of the `demo` image: sets up the default demo accounts and demo data, then runs the production entrypoint
set -e

# Warn and set a login message only when neither password is customized
if [ -z "$APP_ADMIN_PASSWORD" ] && [ -z "$APP_DEMO_PASSWORD" ]; then
    echo "No custom passwords provided, setting up default demo accounts..."
    export APP_LOGIN_MESSAGE="${APP_LOGIN_MESSAGE:-<h2>⚠️ Demo Installation</h2><p>Default accounts: <code>admin/admin</code> and <code>demo/demo</code>. For testing purposes only. <a href='https://github.com/mpilhlt/pdf-tei-editor/blob/main/docs/user-manual/testdrive-docker.md' target='_blank'>Configure real passwords in production!</a></p>}"
fi

# Fall back to the default password for any account not explicitly configured
export APP_ADMIN_PASSWORD=${APP_ADMIN_PASSWORD:-admin}
export APP_DEMO_PASSWORD=${APP_DEMO_PASSWORD:-demo}

# The demo runs on the user's own machine: allow installing plugins from GitHub releases, with their Python packages
export PTE_PLUGIN_INSTALL=${PTE_PLUGIN_INSTALL:-1}
export PTE_PLUGIN_INSTALL_DEPENDENCIES=${PTE_PLUGIN_INSTALL_DEPENDENCIES:-1}

# Import the demo data unless another directory is given
export IMPORT_DATA_PATH=${IMPORT_DATA_PATH:-docker/demo-data}

exec /entrypoint.sh "$@"
