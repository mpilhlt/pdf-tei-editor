# Plugin Isolation

A frontend plugin is *removable* when no other code depends on it. Removing a removable plugin means deleting its files and nothing else: the build succeeds, the remaining tests pass and the app works without the plugin. This page describes the rules that keep plugins removable and the check that enforces them (#1113).

Frontend plugins are depended on by three kinds of code: other frontend plugins, the frontend extensions of backend plugins (`fastapi_app/plugins/*/extensions/*.js`) and external plugins such as the pte-plugins repository. **Plugin names are a public API**: extensions and external plugins refer to plugins by name, in their dependency lists and in `getDependency()`. Renaming or removing a plugin that has dependents outside the repository is a breaking change.

## Dependency kinds

Every plugin and extension declares its dependencies in the configuration of its constructor:

```javascript
super(context, { name: 'my-plugin', deps: ['logger'], lazyDeps: ['filedata'], optionalDeps: ['tools'] })
```

| Kind | Install order | Plugin must exist | Blocks removal | Use |
| --- | --- | --- | --- | --- |
| `deps` | after the dependency | yes | yes | the plugin uses the dependency during `install` or `start` |
| `lazyDeps` | not affected | yes | yes | the plugin uses the dependency only later, e.g. in a handler; allows a dependency that `deps` would turn into a cycle |
| `optionalDeps` | after the dependency, if present | no | no | the plugin uses the dependency only when it is there, guarded by `hasDependency(name)` |

The lists must be literal arrays of strings, because the build reads them without running the code. Extensions may also list registered modules (`@registerModule`, e.g. `tei-utils`) in `deps`.

A plugin whose `deps` or `lazyDeps` names a missing plugin is not loaded. In the `testing` application mode this is an error, so a removal that switches off a dependent plugin fails the tests.

## The isolation contract

1. **No runtime import across plugins.** A plugin reaches another plugin through `getDependency()`, state or extension points (see [Plugin Communication](../code-assistant/plugin-communication.md)).
2. **Modules and core files never import plugins at runtime**, directly or through the plugin registry. Only the generated plugin list (`generated/plugins.js`) imports plugin files and `generated/plugin-registry.js` at runtime, for registration. A type-only `@import` of the registry for `getDependency()` typing is allowed.
3. **Type imports.** A JSDoc `@import` from another plugin, or from the `*.types.js` of a template that another plugin registers, needs a declared dependency on that plugin (any kind). Core files and modules import no types from plugins. Shared types live in modules, e.g. `UserData` in `modules/user-data.js` and the contribution types in `modules/contributions.js`.
4. **Tests** import no plugin statically. A test that needs another plugin's code imports it dynamically and declares it with `@requiresPlugins`. A plugin's own tests (`app/src/plugins/<name>/tests/`) may import it.
5. **Dependencies are declared.** Every `getDependency('x')` of a plugin or extension has a matching entry in `deps`, `lazyDeps` or `optionalDeps`. Every use of an `optionalDeps` entry is guarded by `hasDependency('x')` in the same function (or, for a getter that only returns the dependency, somewhere in the file).
6. **UI parts are plugin-local.** A plugin accesses only its own UI parts and the core containers of the global `ui` tree. Reaching into another plugin's parts, through `ui.<name>` or a DOM query for its named elements, needs a declared dependency on it.
7. **Core dependencies are declared.** `app.js` and `Application` name plugins only through `Application.coreDeps` (`logger`, `client`, `config`, `services`). These plugins are not removable. The block between `// @test-start` and `// @test-end` in `app.js`, which exposes plugins to E2E tests, is exempt.

## Plugin-local UI parts

The global `ui` tree (`app/src/ui.js`) types only the core containers: `toolbar`, the `pdfViewer` and `xmlEditor` panels with their headerbar, toolbar and statusbar, and `spinner`. They belong to plugins that cannot be removed.

Every other UI part is local to the plugin that creates it. The plugin types it from the `*.types.js` of its template and keeps a reference, e.g. the return value of `createSingleFromTemplate()` in a private field. A container's typedef lists only the container's own widgets, not the widgets that other plugins add to it. A plugin that has to give another plugin access to part of its UI exposes a method or an extension point, not its element tree.

Elements are still reachable at runtime under their `name` in the `ui` tree, which E2E tests use. Navigating into other plugins' parts from plugin code is deprecated.

## The boundary check

```bash
npm run check:boundaries                               # full report
node scripts/build/check-plugin-boundaries.js --quiet  # violations only, as in the build
node scripts/build/check-plugin-boundaries.js --plugin-tests ../pte-plugins/plugins
```

The check (`scripts/build/check-plugin-boundaries.js`) accepts both plugin layouts, `app/src/plugins/<name>.js` and `app/src/plugins/<name>/plugin.js`; every file in a plugin folder belongs to that plugin. It runs as the `boundaries` step of `npm run generate` and `npm run build`, after the `plugins` step, and therefore also in the Docker image build and in CI. It fails on violations of rules 1 to 5 and 7. Rule 6 is reported only: the check measures what is left. The full report also lists:

- the removable plugins,
- the dependents of every other plugin,
- the modules in `app/src/modules` that only one plugin imports (candidates to move into that plugin).

`--plugin-tests <dir>` adds the backend plugin extensions of an external plugin directory, e.g. a pte-plugins checkout, so that its dependencies count.

## plugin-deps.json

The `plugins` build step (`scripts/build/generate-plugins.js`) finds the plugins in both layouts (`scripts/build/lib/plugin-files.js`, which also excludes the `tests/` folders of plugins from every source scan of the build) and writes the plugin list `app/src/generated/plugins.js` and `app/src/generated/plugin-deps.json` (generated, not under version control). It contains the declarations of all plugins and extensions, `Application.coreDeps`, the registered modules, the dependents of each plugin and the removable plugins. The extensions include those of backend plugins installed as packages and of the plugins below `FASTAPI_PLUGIN_PATHS`, which `scripts/build/lib/backend-plugin-dirs.py` finds the way the server does; without a Python environment they are left out with a warning. The extraction is in `scripts/build/lib/plugin-deps.js`. The smart test runner reads the dependents to select the tests of plugins that depend on a changed plugin.

[Frontend Layout](frontend-layout.md) is generated from the same data by the `layout` build step: the directory tree, every plugin with its kind (core, required, removable) and dependents, and the build step that writes each generated file. Commit it when the build changes it; the `unit-api` CI job fails when it is out of date.

## Verifying isolation

The boundary check proves the rules statically. Three runs prove them end to end, by deleting plugins with `scripts/build/remove-plugins.js`:

```bash
node scripts/build/remove-plugins.js --list            # the removable plugins
node scripts/build/remove-plugins.js --all --dry-run   # what --all --yes would delete
```

Only run it with `--yes` in a scratch copy: it deletes the plugin folders. It refuses plugins that are not removable. In a copy of the checkout, `node scripts/build/remove-plugins.js --all --yes && npm run build && npm run test:unit:js && npm run test:e2e -- tests/e2e/tests/` reproduces the CI job locally.

| Run | Plugins deleted | Then |
| --- | --- | --- |
| `isolation` job of `pr-tests.yml`, every PR | all removable plugins at once (`REMOVE_PLUGINS=--all` build argument of the `ci` Docker stage) | build with the boundary check, JS unit tests, the E2E specs in `tests/e2e/tests` |
| `isolation-nightly.yml`, every night on `devel` | each removable plugin on its own | build with the boundary check, JS unit tests |

The CI image has all backend plugins installed, so the plugins that their extensions depend on are not removable there. Removing all removable plugins at once covers every single removal, because the remaining code may not depend on any of them; the nightly run catches cases where one plugin's presence hides a fault in another.

A core E2E spec that tests a removable plugin's feature declares it: `@requiresPlugins file-selection-drawer` skips the whole file when the plugin is missing. When only one test of a core spec needs the plugin, that test skips itself: `test.skip(!(await page.evaluate(() => window.app.hasDependency('user-account'))), ...)`. When a check only incidentally touches a removable plugin, guard it with `hasDependency()` instead of skipping the test.

Assets found by scanning the sources have the same problem as code: `scripts/build/compile-sl-icons.py` bundles only the icons named literally in the remaining files, so code that builds an icon name at runtime has to name every icon it can use as a literal.

## Plugin folders

Every frontend plugin is a folder, `app/src/plugins/<name>/`, with the entry point `plugin.js`, its templates (registered as `new URL('./x.html', import.meta.url)`) with their `*.types.js`, and its tests in `tests/`. The flat layout `app/src/plugins/<name>.js` is still accepted by the build.

A module that only one plugin uses and that makes no sense without it (it depends on the plugin's templates, state, UI parts or domain concepts, or implements part of its behaviour) lives in the plugin folder, e.g. `xml-annotation/xml-annotation-ops.js`. Code with a self-contained API stays in `app/src/modules/` even if one plugin uses it today: CodeMirror extensions (`codemirror/dialog-search.js`), widgets (`filtered-combobox.js`), transports and timers (`worker-ticker.js`), the API client, and modules that core code or core tests also import (`rbac/entity-schemas.js`). If in doubt, a module stays in `modules/`. The boundary check lists the modules that a single plugin imports, as candidates.

`scripts/dev/migrate-plugin-folders.js` moved the plugins, their templates and their tests, and then the private modules with their tests (#1113). It is idempotent: on a branch started before the move, rebase onto `devel` and run it again. It moves what is still in the old place and rewrites relative imports, `@import` tags, template registrations, `@testCovers` and documentation paths in new files:

```bash
node scripts/dev/migrate-plugin-folders.js --dry-run   # list moves and rewrites
node scripts/dev/migrate-plugin-folders.js             # move with git mv, then rewrite
```

## Stylesheets

CSS lives with the DOM it styles: a plugin's own CSS in `app/src/plugins/<name>/*.css`, CSS of UI shared by several plugins (layout, toolbar, statusbar, forms, dialogs, markdown) in `app/src/css/*.css`, resets and utilities in `app/src/css/base.css`. The `css` build step (`scripts/build/generate-css.js`) assembles them into cascade layers, so the cascade does not depend on file order or on which plugins exist:

```css
@layer base, vendor, components, plugins, extensions;
```

| Layer | Files |
| --- | --- |
| `base` | `app/src/css/base.css`: resets, typography, utilities |
| `vendor` | github-markdown, highlight.js, Shoelace theme, `app/public/css/pdfjs-viewer.css`, PDF.js viewer |
| `components` | the other `app/src/css/*.css` |
| `plugins` | `app/src/plugins/<name>/*.css` (not `tests/`) |
| `extensions` | `templates/*.css` of backend plugin extensions, wrapped by `fastapi_app/lib/plugins/extension_templates.py` |
| none | `*.override.css` in either place, after all layers |

Rules:

- A later layer wins over an earlier one regardless of specificity, and unlayered CSS wins over all layers. Third-party CSS overrides the base resets, but never the CSS of components, plugins or extensions.
- Within a layer, specificity decides, then file order (`css/` files and plugin folders sorted by name). Do not rely on file order: when a plugin styles elements that also carry another plugin's classes, make its selectors more specific (e.g. `unit-review.css` prefixes its context menu buttons with their row class).
- `app/public/css/pdfjs-viewer.css`, the app's adjustments of the PDF.js viewer CSS, is in the `vendor` layer just before `pdf_viewer.css`, so the two compete by specificity.
- `!important` reverses the layer order: an `!important` declaration in `base` beats one in `plugins`.
- The PDF.js viewer CSS sets `color-scheme: light dark` on `:root`; the manual and guide pages pin `color-scheme: light` in `app/public/css/manual.css`. Use it only to beat inline styles.
- CSS that is injected at runtime and is not in a layer (CodeMirror's `.cm-` theme) beats every layered rule. Overrides of it go into a `*.override.css` file.
- `@import` is not allowed in app stylesheets.

In development, `bootstrap.js` loads `app/src/generated/styles.css` (`@import`s of the sources, so edits show after a reload; run `npm run generate` after adding or removing a CSS file). In production it loads `app/dist/app.css`, the inlined pieces. Pages that need further unlayered CSS (`app/public/css/`) link it after the app stylesheet.
