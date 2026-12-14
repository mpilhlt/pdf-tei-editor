# v1 documentation items (#239, #594, #264)

Documentation items of the v1 plan (#308).

## #239 Environment variables

New manual page `docs/user-manual/environment-variables.md`, linked from the Admin Guide, `docs/index.md`, the README, `docker-deployment.md` and the env templates. The list was taken from the code, not only from the env templates: `Settings` in `fastapi_app/config.py`, `os.environ` reads in `fastapi_app/` and `bin/`, `docker/entrypoint.sh`, the build arguments of the `Dockerfile`, and the environment variables of the pte-plugins plugins (index table with links to each plugin README).

Corrections found on the way:

- `docker-deployment.md` gave `app,api,plugins` as default of `LOG_CATEGORIES`; the default is empty (all categories).
- `env-templates/development.env` listed `E2E_CONTAINER_PORT`, which nothing reads; removed.

## #594 README documentation section

The README's "Documentation" section has one entry point per audience: users (`docs/index.md`), server administrators (Admin Guide), developers (`docs/development/index.md`), code assistants. The Admin Guide, which was a flat list of seven links, is grouped into installing and deploying, users and access, configuration and plugins, and running the instance, and now links the Docker, environment variable, access control, RBAC, CLI and batch pages.

## #264 Documentation updates for v1

The issue's only item, "persisting UI states in the session storage": `docs/code-assistant/ui-storage.md` has a "Session storage" section (application state across reloads via `state.persistedVars`, and the `SessionStorage` class for per-document values), `docs/development/state-management.md` was brought in line with it. The description of `state.persistedVars` in `config/config.json` said localStorage; the StateManager uses sessionStorage.

Further pass over the docs:

- Broken relative links in `cli.md` and `validation.md` fixed.
- "Copies for printing" in `interface-overview.md` had been inserted in the middle of the "PDF information" section; moved after it.
- Screenshots that predated later UI changes (Admin menu and task menus, upload split button, user menu entries, XML editor toolbar and statusbar) were taken again: `interface-overview.png`, `interface-overview-toolbar.png`, `editing-workflow-headerbar-toolbar.png`, `editing-workflow-statusbar.png`, `extraction-workflow-extraction-buttons.png`, `messages-user-menu.png`, `bookmarks-user-menu.png`. The login dialog screenshot is unchanged by the native form (#1180) and was kept.

## Order of the XML editor statusbar and headerbar

The screenshots showed the node navigation as `× focus › (n/m) ‹ [unit]`, the cursor position before the indentation and the document status before the version label. Since the order-independent contributions of #1118, `status-bar.add()` sorts widgets of equal `order` by their `name` attribute; the navigation widgets, the right-hand statusbar widgets and the left-hand headerbar widgets were all added with one order, so they came out alphabetically. Each of them now gets its own order, in the intended sequence: `‹ [review unit] › (n/m) [focus] [×]`, indentation before cursor position, prefix, label, status. An E2E test in `xpath-navigation.spec.js` checks the three sequences. The screenshots showing these bars were retaken, also `archival-edition-visual-mode.png` (README) and the archival plugin's `transcription-page.png` (pte-plugins).
