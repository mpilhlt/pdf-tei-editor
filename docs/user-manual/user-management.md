# User Management

This guide covers authentication, user account management, and access control for the PDF-TEI Editor.

## Authentication System

User, group, and collection data is managed via the ["Manage Access & Projects" tool](./rbac-manager.md), or via [`npm run manage-remote`](./cli-manage-remote.md) (using the http API).

The login dialog sends the password to the server, so serve the editor over HTTPS. The server stores only a salted scrypt hash of each password in `data/db/users.json`. Scripts should log in with a [personal access token](./access-tokens.md) instead of a password.

A `passwd_hash` that is not a scrypt hash in the format of `fastapi_app/lib/utils/password_hash.py` (for example a bare SHA-256 digest) never matches, so the user cannot log in until an admin sets a new password. Clients that send `passwd_hash` to `/api/v1/auth/login` instead of `password` are refused with HTTP 400.

## User Profile

Every user can change their full name, email address and password in **user menu > User Profile**. Leave the password fields empty to keep the current password.

![The User Profile dialog with the fields Full Name, Email, New Password and Repeat New Password and the buttons Cancel and Save](../images/user-management-profile.png)

*The User Profile dialog.*

## User Roles

The application currently supports four user roles:

### User Role

- Standard user access
- Can view documents

### Annotator Role

- Can edit documents
- Can create their own version of a document
- Can delete their own documents
- Can save document revisions and set annotator-level document statusa

### Reviewer Role

- Can edit and delete documents
- Can set reviewr-level document status
- Can make a document the Gold Standard

### Admin Role  

- Full administrative access
- Can manage all users and roles
- Can access system configuration
- Can perform all user operations

## Docker Environment Variables

When using Docker deployment, you can configure user accounts via environment variables:

### Admin User Configuration

```bash
# Set admin password via environment variable
docker run -p 8000:8000 -e APP_ADMIN_PASSWORD=mysecurepassword cboulanger/pdf-tei-editor:latest
```

### Demo User Configuration

The demo user `demo` has the roles user, annotator and reviewer and is a member of the default project, so it can try the annotation and review workflow on the demo data.

```bash
# Create both admin and demo users
docker run -p 8000:8000 \
  -e APP_ADMIN_PASSWORD=admin123 \
  -e APP_DEMO_PASSWORD=demo123 \
  cboulanger/pdf-tei-editor:latest
```