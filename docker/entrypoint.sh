#!/bin/bash
set -e

echo "Starting PDF TEI Editor application..."

# Set default port if not provided
PORT=${PORT:-8000}

# Change to app directory
cd /app

# Initialize database directory if it doesn't exist
if [ ! -d "/app/data/db" ]; then
    echo "Initializing database directory..."
    mkdir -p /app/data/db
fi

# Copy default config files if they don't exist
for config_file in /app/config/*.json; do
    if [ -f "$config_file" ]; then
        filename=$(basename "$config_file")
        if [ ! -f "/app/data/db/$filename" ]; then
            echo "Copying default $filename..."
            cp "$config_file" "/app/data/db/$filename"
        fi
    fi
done


# Set login message if APP_LOGIN_MESSAGE is provided
if [ -n "$APP_LOGIN_MESSAGE" ]; then
    echo "Setting login message from environment variable..."
    # Use Python to properly escape the message for JSON
    ESCAPED_MESSAGE=$(.venv/bin/python -c "import json, os; print(json.dumps(os.environ.get('APP_LOGIN_MESSAGE', '')))")
    .venv/bin/python bin/manage.py config set application.login-message "$ESCAPED_MESSAGE" 2>/dev/null || echo "Warning: Failed to set login message"
fi


# Create or update the admin user if APP_ADMIN_PASSWORD is set. Without it, no user is created (docker/entrypoint-demo.sh sets default accounts)
if [ -n "$APP_ADMIN_PASSWORD" ]; then
    echo "Setting up admin user from environment variable..."
    # Create user if it doesn't exist (ignore failure if already exists)
    .venv/bin/python bin/manage.py \
            --db-path /app/data/db \
            user add admin \
            --password "$APP_ADMIN_PASSWORD" \
            --fullname "Administrator" \
            --roles "admin" \
            --email "admin@localhost" 2>/dev/null || true
    # Always update the password to ensure the env var takes effect even if the user already existed
    if .venv/bin/python bin/manage.py \
            --db-path /app/data/db \
            user update-password admin "$APP_ADMIN_PASSWORD";
    then
        echo "Admin user configured successfully"
    else
        echo "Warning: Failed to configure admin user"
    fi
fi

# Create or update demo user if APP_DEMO_PASSWORD is set
if [ -n "$APP_DEMO_PASSWORD" ]; then
    echo "Setting up demo user from environment variable..."
    # Create user if it doesn't exist (ignore failure if already exists)
    .venv/bin/python bin/manage.py \
            --db-path /app/data/db \
            user add demo \
            --password "$APP_DEMO_PASSWORD" \
            --fullname "Demo User" \
            --roles "user,annotator,reviewer" \
            --email "demo@localhost" 2>/dev/null || true
    # Always update the password to ensure the env var takes effect even if the user already existed
    if .venv/bin/python bin/manage.py \
            --db-path /app/data/db \
            user update-password demo "$APP_DEMO_PASSWORD";
    then
        echo "Demo user configured successfully"
    else
        echo "Warning: Failed to configure demo user"
    fi
fi

# Import data from IMPORT_DATA_PATH (a directory below /app) if set
if [ -n "$IMPORT_DATA_PATH" ] && [ -f /app/docker/import-demo-data.sh ]; then
    echo "Importing data from $IMPORT_DATA_PATH..."
    /app/docker/import-demo-data.sh
fi

# Start the PDF TEI Editor application bound to all interfaces for Docker
exec .venv/bin/python bin/start-prod 0.0.0.0 $PORT