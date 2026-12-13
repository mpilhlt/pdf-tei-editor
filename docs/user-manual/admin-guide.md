# Admin Guide

This guide is for the people who install, configure and run an instance of the PDF-TEI Editor.

## Installing and deploying

- [Testdrive with Docker](./testdrive-docker.md) - Try the editor in a local container
- [Docker Deployment](./docker-deployment.md) - Deploy a production instance with the deployment script, nginx and SSL
- [Installation](../development/installation.md) - Installation without Docker
- [Environment Variables](./environment-variables.md) - All variables read by the server, the container and the command line tools
- [Securing the Server](../development/securing-server.md) - Hardening nginx and the host against scanners and brute-force attacks

## Users and access

- [User Management](./user-management.md) - Creating users, roles and passwords
- [RBAC Manager](./rbac-manager.md) - Users, groups, projects and collections in the web interface
- [Document Access Control](./access-control.md) - Who may see and edit which documents
- [Personal Access Tokens](./access-tokens.md) - Tokens for scripts and command line tools

## Configuration and plugins

- [Config Editor](./app-config.md) - The settings of the installation and of projects
- [Plugin Manager](./plugin-manager.md) - Installing, upgrading and removing plugins
- [Plugins](./plugins.md) - What the installed plugins add

## Running the instance

- [Jobs](./jobs-admin.md) - Background jobs of all users
- [Import/Export — CLI, API, Backup](./import-export-admin.md) - Bulk import and export, backups
- [Batch Processing](./batch-processing.md) - Uploading and extracting many files with scripts
- [Command Line Interface](./cli.md) - Administration scripts on the server
- [Remote Management CLI](./cli-manage-remote.md) - Managing users, access control and configuration of a remote instance

## The Admin menu

Administrators reach the administration tools with the <sl-icon name="shield-lock"></sl-icon> **Admin** button of the toolbar, between the Tools group and the user menu. The menu has three sections:

- **Users & access**: Manage Access & Projects, Active Sessions
- **System**: Configuration Editor, Manage Plugins, Jobs, Show Logs, and administration tools of plugins such as Inference endpoints
- **Data**: Backup & Restore, Garbage Collection, and plugin tools such as Update All Metadata

![The open Admin menu with the sections Users & access (Manage Access & Projects, Active Sessions), System (Configuration Editor, Manage Plugins, Jobs, Inference endpoints, Show Logs) and Data (Garbage Collection, Backfill Missing Metadata, Backup & Restore, Update All Metadata)](../images/admin-tools-menu.png)

*The Admin menu. Inference endpoints, Backfill Missing Metadata and Update All Metadata are added by plugins.*

## Configuring plugins

<!-- plugin-docs: admin hide-heading -->
