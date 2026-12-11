# Developer Documentation

Welcome to the PDF-TEI Editor developer documentation. This directory contains comprehensive technical documentation for developers working on the codebase.

## Quick Start

New to the project? Start here:

1. **[Installation](installation.md)** - Set up your development environment
2. **[Branch Workflow](#branch-workflow)** - Understand the `devel` → `main` workflow
3. **[Architecture Overview](architecture.md)** - Understand the system design
4. **[Testing](testing.md)** - Run and write tests

## Core Documentation

### System Architecture

- **[Architecture Overview](architecture.md)** - Complete system architecture, technology stack, data flow
- **[Plugin System](plugin-system.md)** - Plugin architecture, PluginManager, endpoints, lifecycle
- **[State Management](state-management.md)** - Immutable state architecture, StateManager, update flows
- **[Database](database.md)** - SQLite schema, file metadata, storage architecture

### Backend (FastAPI)

- **[API Reference](api-reference.md)** - Complete REST API endpoint documentation
- **[Database](database.md)** - Database schema, repositories, Pydantic models
- **[Access Control](access-control.md)** - RBAC system, collection-based permissions
- **[Collections](collections.md)** - Collection management and document organization
- **[Backend Plugin System](plugin-system-backend.md)**, **[Service Registry](service-registry.md)**, **[Class Dependencies](class-dependencies.md)** - Plugins, services and dependency injection
- **[Migrations](migrations.md)** and **[Adding New Databases](adding-new-databases.md)** - Database schema changes
- **[SSE](sse.md)**, **[Server Progress](server-progress.md)**, **[LLM Provider Registry](llm-registry.md)** - Server-sent events, progress bars, LLM providers

### Frontend (JavaScript/ES Modules)

- **[Plugin System](plugin-system.md)** - Creating plugins, endpoint system, dependency management; details in [Frontend Plugin System](plugin-system-frontend.md), [Object-Based Plugin Pattern](plugin-system-object-based.md) and [Frontend Extensions](frontend-extensions.md)
- **[State Management](state-management.md)** - Immutable state patterns, reactive updates
- **[Cross-Component Behaviours](cross-component-behaviours.md)** - Rules that combine events, state and effects of several plugins
- **[Plugin Isolation](plugin-isolation.md)** - Dependency kinds, the isolation contract, plugin-local UI parts, the boundary check and the isolation CI runs
- **[Frontend Layout](frontend-layout.md)** - Generated: directory tree, plugins with kind and dependents, the build step of each generated file
- **[Architecture](architecture.md#frontend-architecture)** - UI components, templates, build system

### Development Operations

- **[Installation](installation.md)** - Development setup, prerequisites, troubleshooting
- **[Configuration](configuration.md)** - Configuration files, CLI commands, settings management
- **[Testing](testing.md)** - Testing infrastructure, API tests, E2E tests, debugging
- **[Deployment](deployment.md)** - Production deployment, Docker, configuration
- **[Validation](validation.md)** - XML/TEI schema validation, autocomplete system
- **[Development Server](dev-server.md)** - `npm run start:dev`, auto-reload, logs
- **[Docker](docker.md)** - Container images and development with containers
- **[CI/CD Pipeline](ci-cd-pipeline.md)** - GitHub Actions workflows, release process
- **[semantic-release Setup](semantic-release-setup.md)** - One-time repository setup for automated releases
- **[Securing the Server](securing-server.md)** and **[Nginx Cache Control](nginx-cache-control.md)** - Production hardening and reverse proxy configuration
- **[TEI Header Integrations](tei-header-integrations.md)** - Which teiHeader elements the app reads/writes, and where (fileDesc, encodingDesc, editorialDecl, revisionDesc)

## Documentation by Topic

### Getting Started

| Document | What You'll Learn |
| --- | --- |
| [Installation](installation.md) | How to set up your development environment |
| [Branch Workflow](contributing.md#branch-workflow) | How to work with `devel` and feature branches |
| [Architecture](architecture.md) | How the system is structured and organized |
| [Configuration](configuration.md) | How to configure the application |

### Building Features

| Document | What You'll Learn |
| --- | --- |
| [Plugin System](plugin-system.md) | How to create new frontend plugins |
| [API Reference](api-reference.md) | Available backend endpoints and how to use them |
| [Database](database.md) | How to work with file metadata and storage |
| [State Management](state-management.md) | How to manage application state correctly |
| [Cross-Component Behaviours](cross-component-behaviours.md) | How to implement rules that depend on the state of several plugins |
| [Plugin Isolation](plugin-isolation.md) | What keeps a plugin removable, and how the build and CI check it |
| [Frontend Layout](frontend-layout.md) | Which plugins are removable, and which build step writes which file |

### Security & Access

| Document | What You'll Learn |
| --- | --- |
| [Access Control](access-control.md) | How RBAC and collection permissions work |
| [Collections](collections.md) | How documents are organized and accessed |

### Quality & Deployment

| Document | What You'll Learn |
| --- | --- |
| [Testing](testing.md) | How to write and run tests |
| [Testing PDF Viewer Code](testing-pdf-viewer.md) | How to test PDF Viewer / text-matching code with Node, no browser |
| [Validation](validation.md) | How XML validation and autocomplete work |
| [TEI Header Integrations](tei-header-integrations.md) | Which teiHeader elements to read/write, and how to hook a validation plugin into editorialDecl |
| [Deployment](deployment.md) | How to deploy to production |

## Branch Workflow

The project uses a development → stable branch workflow:

- **`devel`** - Main development branch. All development work happens here.
- **`main`** - Stable release branch. Only updated from `devel` after releases.

### Key Rules

- Create feature branches from `devel`
- Target `devel` for all pull requests
- Never commit directly to `main`
- `main` only receives merges from `devel` after releases

See [Branch Workflow](contributing.md#branch-workflow) for detailed workflow and commands.

## Common Tasks

### Adding a New Feature

1. Create feature branch from `devel`: `git checkout -b feature/my-feature`
2. Read [Architecture Overview](architecture.md) to understand the system
3. For frontend: Review [Plugin Development Guide](../code-assistant/plugin-development.md)
4. For backend: Review [API Reference](api-reference.md) and [Database](database.md)
5. Write tests following [Testing Guide](testing.md)
6. Update documentation
7. Create PR targeting `devel`

### Debugging Issues

1. Check [Testing Guide](testing.md#debugging-tests) for debugging techniques
2. Review [State Management](state-management.md#debugging-state) for state-related issues
3. Check [Architecture](architecture.md) for system flow understanding
4. Use [API Reference](api-reference.md) to verify endpoint behavior

### Understanding Data Flow

1. Start with [Architecture Overview](architecture.md#data-flow)
2. Review [State Management](state-management.md#state-update-flow)
3. Check [Database](database.md#query-patterns) for data persistence
4. See [Frontend Plugin System](plugin-system-frontend.md#plugin-registration-and-loading) for plugin lifecycle

### Working with Permissions

1. Read [Access Control](access-control.md) for RBAC system
2. Review [Collections](collections.md) for collection management
3. Check [Database](database.md#metadata-inheritance) for metadata inheritance
4. See [Collections](collections.md#api-endpoints) for collection endpoints

### Creating a Release

1. Ensure `devel` is green and your changes are merged into it with Conventional
   Commit messages.
2. Open a PR `devel -> main`; check the `release-preview` comment.
3. Merge it **as a merge commit** (never squash). `semantic-release` publishes the
   version, changelog, GitHub Release and Docker image automatically.
4. Merge the automated `main -> devel` back-merge PR.
5. See [Contributing Guide](contributing.md#release-process) for details.

## Key Concepts

### Plugin Architecture

The application uses a plugin-based architecture where all functionality is implemented as plugins. See [Plugin System](plugin-system.md) for details.

**Key Points:**

- Plugins can be classes or objects
- Dependency resolution via topological sorting
- Endpoint system for extensibility
- Automatic state management for Plugin classes

### Immutable State

All state changes create new objects, never mutate existing state. See [State Management](state-management.md) for details.

**Key Points:**

- Use `dispatchStateChange()` or `updateState()` for changes
- Never update state in observer endpoints like `onStateUpdate`
- State history maintained via WeakMap
- Change detection for efficient reactive updates

### Document-Centric Storage

Files are organized around documents, with PDF files storing metadata and TEI files inheriting via `doc_id`. See [Database](database.md) for details.

**Key Points:**

- PDF files store `doc_collections` and `doc_metadata`
- TEI files inherit metadata from PDF via JOIN
- Content-addressable storage using SHA-256 hashes
- Soft deletes for sync tracking

### Collection-Based Access

Users access documents through collection membership. See [Access Control](access-control.md) for details.

**Key Points:**

- Users belong to groups
- Groups have access to collections
- Documents belong to collections
- Wildcard support for admin access

## Technology Stack

### Backend

- **Framework**: FastAPI 0.119+
- **Database**: SQLite 3.x with WAL mode
- **Python**: 3.13+ managed via `uv`
- **Validation**: lxml for XML/TEI schema validation

### Frontend

- **Module System**: ES6 modules with importmap
- **UI Components**: Shoelace web components
- **Editors**: CodeMirror 6 (XML), PDF.js (viewer)
- **Build**: Rollup for production bundling

### Development

- **Testing**: Playwright (E2E), `unittest` (Python unit tests), Node.js native test runner (JS unit and API tests)
- **Version Control**: Git with a Husky commit-msg hook (Conventional Commits)
- **Package Management**: npm (frontend), uv (backend)

## Related Documentation

### For Code Assistants

See [Code Assistant Documentation](../code-assistant/README.md) for concise technical guides optimized for AI assistants:

- [Architecture](../code-assistant/architecture.md) - Condensed system overview
- [Coding Standards](../code-assistant/coding-standards.md) - Code quality requirements
- [Plugin Development](../code-assistant/plugin-development.md) - Plugin creation patterns
- [Testing Guide](../code-assistant/testing-guide.md) - Test structure and patterns
- [Development Commands](../code-assistant/development-commands.md) - Command reference

## Contributing

See [Contributing Guide](contributing.md) for complete best practices on:

- Branch workflow (`devel` → `main`)
- Conventional commit message format
- Code quality requirements
- Pull request guidelines
- Testing requirements
- Release process
- Documentation updates

## Need Help?

- Check the relevant documentation section above
- Review [Architecture Overview](architecture.md) for system understanding
- See [Testing Guide](testing.md) for debugging techniques
- Check [API Reference](api-reference.md) for endpoint details

## Documentation Structure

```text
docs/
├── code-assistant/      # Concise guides for AI assistants
├── development/         # Comprehensive developer docs (you are here)
├── user-manual/         # End-user documentation
├── api/                 # Generated API documentation (npm run docs:generate)
├── history/             # Completed plans and historical documents
└── images/              # Images for all documentation
```
