# Testdrive PDF TEI Editor with Docker

The fastest way to try PDF TEI Editor is using the pre-built Docker container.

## Quick Start

Pull and run the latest version:

```bash
docker run -p 8000:8000 cboulanger/pdf-tei-editor:demo
```

Then visit: **<http://localhost:8000>**

Default credentials:

- Admin: `admin` / `admin`
- Demo user: `demo` / `demo`, with the roles annotator and reviewer

The container includes all first-party plugins and demo data and is ready to use immediately:

- the article `10.5771__2699-1284-2024-3-149` with GROBID extractions of its segmentation, reference segmentation and references;
- the handwritten letter `schlote-letter-1906` from the [archival edition tutorial](https://github.com/mpilhlt/pte-plugins/blob/main/plugins/archival-edition/src/pte_plugin_archival_edition/docs/archival-edition.md), transcribed by a vision model.

The demo user can annotate these documents, mark their parts as reviewed and make a version the gold standard. New extractions need an extraction backend (such as a GROBID server) or an API key of an LLM provider.

The demo image is meant to run on your own machine. Administrators can install further plugins from GitHub releases in the plugin manager (**Available** tab, see [Installing plugins](plugin-manager.md#installing-plugins)); start the container with `-e PTE_PLUGIN_INSTALL=0` to turn this off.

## Custom Passwords

For production use or public instances, set custom passwords:

```bash
docker run -p 8000:8000 \
  -e APP_ADMIN_PASSWORD=your_secure_password \
  -e APP_DEMO_PASSWORD=demo_password \
  cboulanger/pdf-tei-editor:demo
```

## What's Next?

For production deployment, persistent data, AI services configuration, and more advanced usage, see the [Docker Deployment Guide](docker-deployment.md).
