# PDF-TEI Editor

A comprehensive viewer/editor web application for comparing PDF sources with TEI extraction and annotation results, specifically designed for creating gold standard datasets of TEI documents from legal and humanities literature. With plugins that define the metadata fields and the schema of a document type, it is also used to transcribe and annotate archival documents such as handwritten letters.

> [!IMPORTANT]
> **Version 1.0 is in beta.** [1.0.0-beta.1](https://github.com/mpilhlt/pdf-tei-editor/releases/tag/v1.0.0-beta.1) is the newest version and the one we recommend trying. The 0.x releases before it, including the one GitHub marks as "Latest" and the Docker tags `latest` and `demo`, are alpha versions. To run the beta with demo data:
>
> ```bash
> docker run -p 8000:8000 cboulanger/pdf-tei-editor:1.0.0-beta.1-demo
> ```
>
> Then visit <http://localhost:8000> and log in as `admin` / `admin`. Please report problems as [GitHub issues](https://github.com/mpilhlt/pdf-tei-editor/issues).

<table>
  <tr>
    <td width="50%"><img src="docs/images/interface-overview.png" alt="PDF viewer and XML editor side by side, with the reference list of an article annotated in TEI"></td>
    <td width="50%"><img src="docs/images/archival-edition-visual-mode.png" alt="The photograph of a handwritten letter next to its TEI transcription in visual mode, with colored badges such as DATELINE, PLACENAME, SALUTE and PERSNAME"></td>
  </tr>
  <tr>
    <td><em>Reference annotation in a scholarly article</em></td>
    <td><em>Transcription of a handwritten letter in visual mode (archival edition plugin)</em></td>
  </tr>
</table>

## Key Features

- **Dual-pane interface** with synchronized PDF viewer and XML editor
- **AI-powered extraction and validation** supporting multiple extraction engines (GROBID or LLM-based extraction workflows) as well as LLM-based annotation reviews
- **Visual annotation mode** — hide raw XML and annotate text with colored badges using a point-and-click interface
- **Scanned documents** — text recognition (OCR) makes scanned PDFs without a text layer searchable and editable, and the recognized text can be corrected and reviewed in the editor
- **Search-in-PDF navigation** — automatically locates and highlights the PDF region corresponding to the cursor position in the XML editor
- **Archival documents** — plugins add document types with their own metadata fields and schema; the [archival edition plugin](https://github.com/mpilhlt/pte-plugins/tree/main/plugins/archival-edition) creates a facsimile PDF from photographs of a document and its description, and a TEI transcription that is annotated and validated against the plugin's schema
- **Version management** with branching, merging, and comparison tools
- **Schema validation** with automatic TEI compliance checking
- **Access control** with role-based permissions and collection management
- **Collection organization** for managing document sets
- **Revision tracking** with detailed change documentation
- **Review and comments** - reviewers mark XML units as OK or not OK and discuss them in comment threads, also in documents they cannot edit; review requests, replies and mentions arrive as in-app messages that open the document at the right place
- **AI-assisted refinement of annotation rules and schemas** — try out changes to the annotation guidelines, to the condensed rules the LLM reviewer works with and to the validation schema as personal overrides on real documents, have a language model carry guideline changes over into the machine rules, and propose the result upstream as a patch or pull request once it has proven itself (see [Adjusting the rules the model uses](docs/user-manual/unit-review.md#adjusting-the-rules-the-model-uses))
- **Available in any language** — English and German are included, and the interface, its plugins and the user manual can be translated into any other language; the [translations plugin](https://github.com/mpilhlt/pte-plugins/tree/main/plugins/translations) lets translators draft a new language with the help of a language model, review it and publish it
- **Rich selection of plugins** — [ready-made plugins](https://mpilhlt.github.io/pte-plugins/) add extraction tools, language model providers, document types, analysis tools and more, and can be installed from within the application
- **Modular architecture** - easily add new features and behavior with frontend and backend plugins
- **Mature and agent-ready** - extensive developer documentation and test coverage, so humans and agents can contribute new code easily and safely

## Target Use Cases

- Creating gold standard datasets for reference extraction research
- Manual validation and correction of AI-extracted bibliographic data
- Collaborative annotation of legal and humanities literature
- Training data preparation for machine learning models
- Quality assurance for large-scale digitization projects
- Transcription and edition of archival documents such as letters and records

## 🚀 Quick Start

### Try with Docker (Fastest)

The fastest way to try PDF-TEI Editor using our deployment script:

```bash
# Clone the repository
git clone https://github.com/mpilhlt/pdf-tei-editor.git
cd pdf-tei-editor

# Deploy demo container (builds and starts automatically)
npm run deploy env-templates/deploy.demo.localhost.env
```

Then visit: **<http://localhost:8080>**

- Login: `admin` / `admin` or `demo` / `demo`

**Or use Docker directly:**

```bash
docker run -p 8000:8000 -e APP_ADMIN_PASSWORD=admin123 cboulanger/pdf-tei-editor:latest
```

Visit: **<http://localhost:8000>** - Login: `admin` / `admin123`

**📖 For detailed setup:** See the [Docker Deployment Guide](docs/user-manual/docker-deployment.md)

### Development Setup

```bash
# Clone the repository
git clone https://github.com/mpilhlt/pdf-tei-editor.git
cd pdf-tei-editor

# Configure environment
cp env-templates/development.env .env

# Install dependencies
npm install

# Start development server
npm run start:dev
```

Visit: **<http://localhost:8000>**

**📖 For complete setup instructions:** See the [Installation Guide](docs/development/installation.md)

## Documentation

The documentation has a separate entry point for each audience. The user manual is also available inside the application (help button in the lower right corner, **User Manual**), including the pages contributed by the installed plugins.

### For users

The **[User Manual](docs/index.md)** explains how to work with the editor:

- [Getting Started](docs/user-manual/getting-started.md) - First login and basic workflow
- [Interface Overview](docs/user-manual/interface-overview.md) - The parts of the interface
- [Extraction](docs/user-manual/extraction-workflow.md), [Editing](docs/user-manual/editing-workflow.md) and [Review](docs/user-manual/review-workflow.md) workflows
- [Plugins](docs/user-manual/plugins.md) - Functions added by plugins

### For server administrators

The **[Admin Guide](docs/user-manual/admin-guide.md)** covers installing, configuring and running an instance:

- [Docker Deployment](docs/user-manual/docker-deployment.md) - Production deployment with nginx and SSL ([testdrive](docs/user-manual/testdrive-docker.md) for a quick local trial)
- [Environment Variables](docs/user-manual/environment-variables.md) - All variables of the server, the container and the command line tools
- [User Management](docs/user-manual/user-management.md) and [Document Access Control](docs/user-manual/access-control.md)
- [Plugin Manager](docs/user-manual/plugin-manager.md) - Installing and upgrading plugins
- [Import/Export and Backup](docs/user-manual/import-export-admin.md) and the [CLI](docs/user-manual/cli.md)

### For developers

The **[Developer Documentation](docs/development/index.md)** describes the code base:

- [Installation](docs/development/installation.md) - Development environment setup
- [Architecture Overview](docs/development/architecture.md) - System design and structure
- [Plugin System](docs/development/plugin-system.md) - Writing frontend and backend plugins
- [Testing Guide](docs/development/testing.md) - Running and writing tests
- [Contributing](docs/development/contributing.md) - Branches, commits and pull requests

### For code assistants

- [Code Assistant Documentation](docs/code-assistant/README.md) - Concise technical guides

## Technology Stack

- **Backend:** FastAPI (Python 3.13+), SQLite, lxml
- **Frontend:** ES6 modules, CodeMirror 6, PDF.js, Shoelace
- **Testing:** Playwright (E2E), pytest (backend), Node.js test runner (API)

## License

See the project repository for license information.

## Contributing

Developers interested in contributing should:

1. Read the [Developer Documentation](docs/development/index.md)
2. Follow [Coding Standards](docs/code-assistant/coding-standards.md)
3. Write tests following the [Testing Guide](docs/development/testing.md)
4. Submit pull requests with proper documentation

## About

This repository is part of the ["Legal Theory Knowledge Graph" project](https://www.lhlt.mpg.de/2514927/03-boulanger-legal-theory-graph) at the Max Planck Institute of Legal History and Legal Theory.

Related repositories:

- [llamore](https://github.com/mpilhlt/llamore)
- [bibliographic-tei](https://github.com/mpilhlt/bibliographic-tei)

---

**Questions or issues?** Check the [documentation](docs/index.md) or [open an issue](https://github.com/mpilhlt/pdf-tei-editor/issues).
