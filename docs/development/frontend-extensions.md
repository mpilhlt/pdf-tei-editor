# Frontend Extensions

Backend plugins can register JavaScript "frontend extensions" that integrate with the application's PluginManager as full class-based plugins. Extensions participate in the standard plugin lifecycle, can declare dependencies, use `on<Key>Change` handlers, and expose custom endpoints.

## Architecture Overview

### Registration Flow

1. Backend plugins register JavaScript extension files during initialization
2. `app.js` exposes `window.FrontendExtensionPlugin` and loads the extension bundle from `/api/v1/plugins/extensions.js`
3. Each extension IIFE calls `window.registerFrontendExtension(ClassName, pluginId)`
4. `loadExtensionsFromServer` instantiates each class via `Class.createInstance(context)` and registers it with PluginManager
5. Standard plugin lifecycle methods are invoked on extensions alongside other plugins, including the startup phases `start`, `authenticated`, `documentsLoaded` and `ready` (see [Plugin System](plugin-system-frontend.md#startup-lifecycle)). `start()` runs before the login: requests that need a login, and code that needs the restored document, go into `authenticated()` or `documentsLoaded()`

### Key Components

| Component | Location | Purpose |
| --- | --- | --- |
| `FrontendExtensionRegistry` | `fastapi_app/lib/plugins/frontend_extension_registry.py` | Backend registry for extension files |
| `frontend-extension-registry.js` | `app/src/modules/` | Frontend registry, global registration fn, extension loader |
| `frontend-extension-plugin.js` | `app/src/modules/` | `FrontendExtensionPlugin` base class |
| `module-registry.js` | `app/src/generated/` | Pre-registers utility modules as plugins (generated) |

## Extension File Format

Extensions are ES module files with a single default-exported class that extends `FrontendExtensionPlugin`. The backend transforms these to self-registering IIFEs at serve time.

```javascript
// fastapi_app/plugins/my_plugin/extensions/my-extension.js

/**
 * @import { PluginContext } from '../../../../app/src/modules/plugin-context.js'
 */

export default class MyExtension extends FrontendExtensionPlugin {
  constructor(/** @type {PluginContext} */ context) {
    // every plugin or module reached through getDependency() is declared (deps, lazyDeps or optionalDeps)
    super(context, { name: 'my-extension', deps: ['dialog', 'ui'] });
  }

  /**
   * Called during plugin installation.
   * @param {Object} state - Initial application state
   */
  async install(state) {
    await super.install(state);

    const button = document.createElement('sl-button');
    button.textContent = 'My Action';
    button.addEventListener('click', () => {
      this.getDependency('dialog').info('Hello from extension!');
    });
    this.getDependency('ui').toolbar.add(button, 0, -1);
  }

  /**
   * Startup phase `start`: called after all plugins are installed, before the login.
   */
  async start() {
    // Initialization that depends on other plugins being installed
  }

  /**
   * Startup phase `authenticated`: the user is logged in (`state.user` is set).
   */
  async authenticated() {
    // Requests that need a login
  }

  /**
   * Per-key state handler — called only when state.xml changes.
   */
  async onXmlChange(newXml, prevXml) {
    // React to document change
  }

  /**
   * Custom endpoint: the path in `static extensionPoints` maps to the computed method of the same name
   */
  static extensionPoints = ['my-extension.doAction'];

  /**
   * Extension point handler for `my-extension.doAction`.
   * Invoked via `invokePluginEndpoint('my-extension.doAction', [args])`.
   * Delegates to {@link MyExtension#doAction}.
   * @param {object} args
   * @returns {Promise<{result: string}>}
   */
  ['my-extension.doAction'](...args) { return this.doAction(...args) }

  async doAction(args) {
    return { result: 'data' };
  }
}
```

### Naming Convention

The class name can be anything; the plugin name is set in the `super()` call. The name must be unique across all plugins.

## `FrontendExtensionPlugin` API

Extensions inherit all `Plugin` methods plus two authenticated HTTP helpers and access to the backend plugin's [HTML templates](#html-templates-and-stylesheets):

| Method | Description |
| --- | --- |
| `this.callPluginApi(url, method, params)` | Call a backend plugin route with session auth. Returns parsed JSON. |
| `this.fetchText(url)` | Fetch text from a URL with session auth. Returns string. |
| `this.createFromTemplate(name, parentNode?, params?)` | Create the nodes of one of the plugin's templates. Returns `ChildNode[]`. |
| `this.createSingleFromTemplate(name, parentNode?, params?)` | Create the first element of one of the plugin's templates. |
| `this.getTemplateHtml(name)` | Raw HTML of one of the plugin's templates. |
| `this.templateId(name)` | Full registry id `<pluginId>:<name>`, for use with `ui-system` directly. |
| `this.backendPluginId` | Id of the backend plugin that delivered the extension. |

All other application APIs are accessed via `this.getDependency(name)`:

### Utility Modules (via `getDependency`)

These modules are pre-registered by `module-registry.js` and are always available. Like plugins, they must be listed in the extension's `deps`:

| Name | Module | Common exports |
| --- | --- | --- |
| `'ui'` | `app/src/ui.js` | The UI element tree (`ui.toolbar`, `ui.pdfViewer`, etc.) |
| `'sl-utils'` | `app/src/modules/sl-utils.js` | `notify(msg, variant, icon)` and other Shoelace utilities |
| `'tei-utils'` | `app/src/modules/tei-utils.js` | `getEditorialDeclGuides(xmlDoc)`, `addRespStmt()`, `addRevisionChange()` and other TEI helpers |
| `'xml-utils'` | `app/src/modules/xml-utils.js` | `encodeXmlEntities(xml, opts)`, `escapeXml()`, `unescapeXml()`, `prettyPrintNode()`, `prettyPrintXmlDom()`: generic XML helpers, named like their counterparts in `fastapi_app/lib/utils/xml_utils.py` |
| `'ui-system'` | `app/src/modules/ui-system.js` | `createFromTemplate`, `createSingleFromTemplate`, `addTemplateHtml`, `registerTemplate`, `updateUi` |
| `'acl-utils'` | `app/src/modules/acl-utils.js` | `userHasRole(user, role)`, `userIsAdmin(user)` and other role checks |
| `'session-storage'` | `app/src/modules/session-storage.js` | `SessionStorage` |
| `'llm-findings'` | `app/src/modules/llm-findings.js` | `FindingsDisplay`, `FindingsCache`: LLM review findings as editor diagnostics |
| `'lint-utils'` | `app/src/modules/lint-utils.js` | `applyMergedDiagnostics`, `inlineCode` (see [Contributing editor diagnostics](#contributing-editor-diagnostics)) |
| `'xsl-applicability'` | `app/src/modules/xsl-applicability.js` | `stylesheetAppliesTo(rule, xmlDoc)`, `variantMatches(variants, variant)` |

Since plugin API 1.19, the generic XML helpers (`encodeXmlEntities`, `escapeXml`, `unescapeXml`, `prettyPrintNode`) are in `xml-utils` only; `tei-utils` has the TEI-specific ones.

To expose an additional module, add a `@registerModule` tag to its file header and run `npm run generate`, which regenerates `app/src/generated/module-registry.js` (not under version control; `npm install` and `npm run start:dev` also generate it).

### Plugin APIs (via `getDependency`)

| Name | Common API |
| --- | --- |
| `'dialog'` | `info`, `error`, `success`, `confirm`, `prompt` |
| `'services'` | `load(files)` |
| `'file-selection'` | `reload(options)` |
| `'sse'` | `addEventListener(type, fn)`, `removeEventListener(type, fn)` |
| `'client'` | `.apiClient` — typed API client for all `/api/v1/` endpoints |
| `'config'` | `get(key, default)` |
| `'xsl-viewer'` | `register(options)` |
| `'tools'` | `addMenuItems(items, section, {order})` / `removeMenuItems(items)`: add and remove entries of the toolbar's task menus at runtime. For entries that exist from the start, implement the `tools.menuItems` extension point instead (`static extensionPoints = ['tools.menuItems']` and `['tools.menuItems']() { return [{ element, section: 'annotation', order: 10 }] }`), which does not need `tools` as a dependency. The section key decides the menu (`SECTIONS` in `app/src/plugins/tools/plugin.js`, e.g. `inference`, `annotation`, `grobid`, `document`, `admin-system`) |
| `'xmleditor'` | `getXmlTree()`, `getView()`, `addUpdateListener(fn)`, `showMergeView(xml)`, etc. |
| `'unit-review'` | `getVariant()`, `getUnitPath()`, `findUnitElements(xmlDoc, unitPath)`, `getUnits()`, `setMarks(reviewer, marks)` |

To compare the open document with another stored version, invoke the `mergeView.show` extension point instead of calling a plugin, so that the extension keeps working when the merge-view plugin is deactivated: `await this.context.invokePluginEndpoint('mergeView.show', [stableId], { throws: true })`, and `'mergeView.hide'` to end the comparison. To show a merge view with generated XML (e.g. a proposed change), call `getDependency('xmleditor').showMergeView(xml)`.

### Standard Plugin API (inherited)

| Member | Description |
| --- | --- |
| `this.state` | Current `ApplicationState` (read-only) |
| `this.dispatchStateChange(changes)` | Dispatch state changes |
| `this.scheduleStateChange(changes)` | Dispatch state changes after the current notification cycle |
| `this.getDependency(name)` | Get another plugin's public API |
| `this.hasDependency(name)` | Whether a plugin is present; guards uses of `optionalDeps` |
| `this.uiStorage` | UI preferences (see [UI Storage](../code-assistant/ui-storage.md)) |
| `on<Key>Change(newVal, prevVal)` | Per-key state handler (auto-discovered) |
| `static extensionPoints = [...]` | Declare custom extension points |

## Examples

**Call a backend plugin API:**

```javascript
const data = await this.callPluginApi('/api/plugins/my-plugin/info', 'GET');
const result = await this.callPluginApi('/api/plugins/my-plugin/process', 'POST', { id: this.state.xml });
```

**Show notifications:**

```javascript
this.getDependency('sl-utils').notify('File saved', 'success', 'check-circle');
this.getDependency('sl-utils').notify('Warning', 'warning', 'exclamation-triangle');
```

**Show a dialog:**

```javascript
const confirmed = await this.getDependency('dialog').confirm('Are you sure?');
```

**Access the UI tree:**

```javascript
const ui = this.getDependency('ui');
ui.toolbar.add(myButton, 0, -1);
ui.pdfViewer.statusbar.add(widget, 'right', 3);
```

**Register an XSL stylesheet:**

```javascript
this.getDependency('xsl-viewer').register({
  label: 'Reference list',
  xmlns: 'http://www.tei-c.org/ns/1.0',
  xslDoc,
  appliesTo: 'boolean(//tei:biblStruct)'
});
```

The toolbar menu lists only the stylesheets that apply to the open document, and the button is disabled when none does. A stylesheet applies when the document's root element is in `xmlns` and its optional `appliesTo` test passes. `appliesTo` is either an XPath expression, evaluated against the document with the prefixes `tei` and `xml` bound and converted to a boolean, or a function `(xmlDoc) => boolean` for tests XPath cannot express. Without `appliesTo`, the stylesheet is offered for every document in the namespace. Prefer a test on the elements the stylesheet transforms over a test on the document's variant, so that it works for every document type containing them.

**React to state with per-key handler:**

```javascript
async onXpathChange(newXpath) {
  this._button.disabled = !newXpath;
}
```

**Expose a custom endpoint:**

```javascript
static extensionPoints = ['my-extension.process'];

['my-extension.process'](...args) { return this.process(...args) }

async process(args) {
  // invoked via invokePluginEndpoint('my-extension.process', [args])
}
```

## Registering Extensions from Backend Plugins

In the plugin's `initialize()` method:

```python
from fastapi_app.lib.plugins.frontend_extension_registry import FrontendExtensionRegistry
from pathlib import Path

async def initialize(self, context: PluginContext) -> None:
    registry = FrontendExtensionRegistry.get_instance()
    extension_file = Path(__file__).parent / "extensions" / "my-extension.js"
    if extension_file.exists():
        registry.register_extension(extension_file, self.metadata["id"])
```

`__init__()` runs before `is_available()` is checked — plugins that are unavailable are discarded after `__init__()` returns, so any registrations made there are wasted. `initialize()` is only called for plugins that passed availability checks.

### Directory Structure

```text
fastapi_app/plugins/my_plugin/
├── __init__.py
├── plugin.py
├── extensions/
│   └── my-extension.js
└── templates/           # optional, see HTML Templates and Stylesheets
    └── my-dialog.html
```

## HTML Templates and Stylesheets

A backend plugin can ship HTML templates and stylesheets in a `templates/` directory next to `extensions/`. The reference implementation is the test fixture plugin [tests/fixtures/plugins/reference_plugin](../../tests/fixtures/plugins/reference_plugin/README.md).

```text
my_plugin/
├── plugin.py
├── extensions/
│   └── my-extension.js
└── templates/
    ├── dialog.html           # template "dialog"
    ├── toolbar-button.html   # template "toolbar-button"
    └── my-plugin.css         # stylesheet
```

- The server finds the directory from each registered extension file (`<extension>.parent.parent / "templates"`); `plugin.py` does not change. Only `*.html` and `*.css` files directly in the directory are used.
- The template name is the file stem. Its registry id is `<pluginId>:<name>`, so templates of different plugins and of the app cannot collide.
- `GET /api/v1/plugins/extensions.js` inlines the templates (`window.registerFrontendExtensionTemplates(pluginId, {...})`) and the stylesheets (`window.registerFrontendExtensionStyles(pluginId, css)`, one `<style data-plugin="...">` per plugin) ahead of the plugin's first extension. They are read on every request, so dev and production behave the same and edits take effect on reload, and they are registered before any extension's `install()`.
- The stylesheets are wrapped in the cascade layer `extensions`, after the app's layers, so they override app CSS regardless of specificity, but not unlayered CSS such as CodeMirror's injected `.cm-` theme (more specific selectors do not help there; only `!important` does). See [Stylesheets](plugin-isolation.md#stylesheets).
- Pip-packaged plugins must include `templates/*.html` and `templates/*.css` as package data, like `extensions/*.js`.

Using them from the extension:

```javascript
async install(state) {
  await super.install(state);
  // Appended to a parent: updateUi() runs, named elements are reachable through `ui`
  this.createSingleFromTemplate('dialog', document.body, { title: 'My Plugin' });
  const ui = this.getDependency('ui');
  ui.myPluginDialog.closeBtn.addEventListener('click', () => ui.myPluginDialog.hide());

  // Created without a parent and inserted by the extension: call updateUi() afterwards
  const button = this.createSingleFromTemplate('toolbar-button');
  ui.toolbar.add(button, 0, -1);
  this.getDependency('ui-system').updateUi();
}
```

Rules:

- **Names**: all named elements share the global `ui` tree, and a second element with the same name replaces the first. Top-level `name` attributes must start with the plugin id in camelCase (`my-plugin` → `myPluginDialog`); the server logs a warning otherwise. Access through `ui` is untyped.
- **No inline code**: templates containing `<script`, an `on*=` attribute or a `javascript:` URL are rejected, since they would execute when inserted. Attach event handlers in the extension.
- **Stylesheets**: rejected if they contain `@import`, `expression(`, `javascript:` or a `url()` with an external scheme (`data:`, relative and `/api/` URLs are allowed). Selectors are not scoped; select by the plugin's own names or classes.
- **Parameters**: `${param}` placeholders are replaced from the `params` argument, as for app templates.
- **Icons**: the production build ships the complete Shoelace icon set, so any icon name can be used, also in plugins installed at runtime. A name that is not in the set is a 404, which fails the E2E console-error check.
- Templates and stylesheets are delivered to every client while the plugin is active, like extension code, so they must not contain anything sensitive.
- A rejected or unreadable file is left out with a server log warning and a `// Skipped ...` comment in the bundle; the extension then fails with a "not registered" error naming the template id.

## Code Conventions

Extension files are checked against these conventions before serving:

- No direct network access (`fetch` outside `/api/`, `XMLHttpRequest`, `WebSocket`): use `this.callPluginApi()` or `this.fetchText()`
- No dynamic code execution (`eval`, `Function` constructor)
- No dynamic imports (`import()`): reach modules through `getDependency()`
- No direct storage access (`localStorage`, `sessionStorage`, `indexedDB`, cookies): use `this.uiStorage` or the `session-storage` module; the names are allowed as keys of object literals, such as the `sessionStorage` option of `FindingsDisplay`
- No window manipulation (`window.open`, `location.href`): open links through an `<a target="_blank" rel="noopener">`

The check is a lint, not a security boundary: an extension runs with the user's session in the editor's origin, and the plugin's Python code runs on the server, so installing a plugin is the trust decision. An extension that breaks a convention is served anyway, with a warning in the server log and in the browser console naming the patterns found. The pte-plugins tests (`tests/test_packages.py`) run the same check over every plugin, so that a release cannot break the conventions. Templates and stylesheets have their own checks, see [HTML Templates and Stylesheets](#html-templates-and-stylesheets).

## IIFE Transformation

The backend transforms ES module extension files to self-registering IIFEs. The transformation:

1. Strips block/line comments and `import` statements
2. Detects `export default class <Name> extends FrontendExtensionPlugin`
3. Strips `export default`, replaces `extends FrontendExtensionPlugin` → `extends window.FrontendExtensionPlugin`
4. Wraps in IIFE and appends `window.registerFrontendExtension(ClassName, "plugin_id")`

Example output:

```javascript
// Frontend extension from plugin: my_plugin (my-extension.js)
(function() {
class MyExtension extends window.FrontendExtensionPlugin {
  constructor(context) {
    super(context, { name: 'my-extension', deps: ['dialog'] });
  }
  async install(state) { ... }
}
window.registerFrontendExtension(MyExtension, "my_plugin");
})();
```

## Testing Extensions

**API test** (checks bundle transformation):
```javascript
test('Extension bundle contains class-based IIFE', async () => {
  const response = await fetch(`${API_BASE}/api/v1/plugins/extensions.js`);
  const content = await response.text();
  assert.ok(content.includes('extends window.FrontendExtensionPlugin'));
  assert.ok(content.includes('window.registerFrontendExtension(MyExtension'));
});
```

**E2E test** (checks runtime behaviour):
```javascript
test('Extension button exists in toolbar', async ({ page }) => {
  await page.goto('/');
  await performLogin(page);
  await page.waitForTimeout(1000); // Wait for extensions to load

  const button = page.locator('[data-test-id="my-button"]');
  await expect(button).toBeVisible();
});

test('Extension custom endpoint is invocable', async ({ page }) => {
  await page.evaluate(async () => {
    await window.app.invokePluginEndpoint('my-extension.doAction', ['arg']);
  });
});
```

## Contributing editor diagnostics

CodeMirror keeps one global diagnostic set, and `setDiagnostics` replaces it wholesale. An extension that adds its own diagnostics must therefore merge them into the current set instead of dispatching them directly. Extensions are IIFEs and cannot import `@codemirror/lint`, so use the `lint-utils` module via `this.getDependency('lint-utils')`:

| Function | Purpose |
| --- | --- |
| `collectDiagnostics(state)` | Diagnostics currently stored in the editor state |
| `mergeDiagnostics(state, source, own)` | Current diagnostics with those of `source` replaced by `own` |
| `applyMergedDiagnostics(view, source, own, options)` | Merge and dispatch in one step, skipped if the merge leaves the diagnostics unchanged; `options.openPanel` (default `false`) expands the diagnostics drawer |
| `replacesDiagnostics(update)` | True if a view update replaced the diagnostic set |
| `addDismissListener(listener)` | Called with the diagnostics the user dismissed in the diagnostics drawer; returns a function removing the listener |
| `addFixListener(listener)` | Called with the diagnostics whose fix (`replacement`) the user applies in the diagnostics drawer, before the fixes are dispatched; returns a function removing the listener |
| `registerSyncSource(source, {target})` | Marks the diagnostics of `source` as drift between the TEI text and data derived from the PDF (`target`, e.g. "GROBID training data"); returns a function removing the registration. See [Sync diagnostics](#sync-diagnostics) |

Tag your diagnostics with a `source` (passed to the functions above). Other sources, such as `tei-validation`, replace the whole set when they run, so re-apply your diagnostics from an `xmleditor.addUpdateListener` handler when `replacesDiagnostics(update)` is true and you are not the one dispatching. An edit also replaces the set: it removes the diagnostics whose range it touches, in the same transaction, so your handler can restore those that still apply. Defer the re-apply with `setTimeout`, because dispatching inside an update listener is illegal. `applyMergedDiagnostics()` does not dispatch a merge that changes nothing, so sources re-applying after every replacement do not replace the set in turn forever; if you dispatch the merged set yourself, do the same, or re-apply only while your diagnostics are missing:

```js
xmleditor.addUpdateListener(update => {
  if (lintUtils.replacesDiagnostics(update) && !this._rendering && this._items.length) {
    setTimeout(() => this._render(false), 0);
  }
});

_render(openPanel = false) {
  const view = this.getDependency('xmleditor').getView();
  this._rendering = true;
  try {
    this.getDependency('lint-utils').applyMergedDiagnostics(view, 'my-plugin', this._diagnostics(), { openPanel });
  } finally {
    this._rendering = false;
  }
}
```

Diagnostics are listed in the diagnostics drawer on the left, over the PDF viewer, not in CodeMirror's lint panel. The drawer expands while the focus is in the XML editor and retracts while it is in the PDF viewer. `options.openPanel: true` expands it regardless of the focus; pass it only when displaying results the user just asked for, never for the re-apply from the update listener.

The drawer shows each diagnostic's `actions` as buttons. A diagnostic may also carry a `replacement` string, the text that replaces its range when the user checks it and clicks **Apply** in the drawer footer; without one, Apply leaves the diagnostic in place. **Dismiss** removes the checked diagnostics; register a dismiss listener to forget your own, so that the next re-apply does not bring them back:

```js
this.getDependency('lint-utils').addDismissListener(dismissed => {
  const own = dismissed.filter(d => d.source === 'my-plugin');
  // drop the items behind `own` from this._items
});
```

See `pte-plugins/plugins/annotation-review/src/pte_plugin_annotation_review/extensions/annotation-review.js` for a complete example.

### Quoting text in messages

Mark text that a message quotes, such as document text or expected tokens, as inline code with backticks, as in Markdown: `` Sync: expected `fähige"`, found `fähige“` ``. The diagnostics drawer and the editor's hover tooltips show it as a boxed monospace span, so that quotes, dashes and spaces of the text can be told apart from the message. Text containing backticks is fenced with a longer backtick run (CommonMark code spans, see `app/src/modules/message-format.js`); `this.getDependency('lint-utils').inlineCode(text)` returns the markup for any non-empty text. URLs outside code spans become links.

### Sync diagnostics

A source registered with `registerSyncSource()` reports where the TEI text differs from data derived from the PDF, such as its text layer or an extractor's training data. When an edit adds error or warning diagnostics of a sync source that carry a `page` (0-based PDF page), the sync prompt (`app/src/plugins/sync-prompt/plugin.js`) asks reviewers whether to write the text corrections of these pages into the PDF; diagnostics without a `page` are only listed. The prompt also asks once per document version and browser session if a document already has such diagnostics when it is loaded, before the first edit. Give the diagnostics a `replacement` that restores the original text where it is known, so that users can undo unintended changes. The diagnostics drawer lists sync diagnostics in their own section "Differences from the PDF", with "Revert to PDF text" instead of "Apply fix", never checks them automatically and leaves them out of "Select all", so that applying other fixes never reverts intended corrections (the section has its own checkbox that checks all of them and unchecks the other diagnostics, to revert all changes with "Apply"); in read-only documents it lists them without fixes and without the section's button; the sync prompt provides the section's "Write to PDF" button (`DiagnosticsDrawerPlugin#setSyncAction()`). Dismissed diagnostics must stay dismissed across lint runs: filter them in the lint source itself, keyed by message and covered text rather than position. "Show changes" in the prompt lists only the diagnostics of the sync sources in the diagnostics drawer (`DiagnosticsDrawerPlugin#showSources()`). See `pte-plugins/plugins/grobid/src/pte_plugin_grobid/extensions/grobid-sync.js`.

## Migration from Function-Based Extensions

Old function-based extension format (removed):

| Old (sandbox pattern) | New (class pattern) |
| --- | --- |
| `export const name = "x"` | `super(context, { name: 'x', deps: [...] })` |
| `export async function install(state, sandbox)` | `async install(state) { await super.install(state); ... }` |
| `export async function start(sandbox)` | `async start() { ... }` |
| `export function onStateUpdate(changedKeys, state, sandbox)` | `async on<Key>Change(newVal, prevVal)` methods |
| `let _moduleVar` | `this._instanceVar` |
| `sandbox.updateState(x)` | `this.dispatchStateChange(x)` |
| `sandbox.getState()` | `this.state` |
| `sandbox.callPluginApi(...)` | `this.callPluginApi(...)` |
| `sandbox.fetchText(...)` | `this.fetchText(...)` |
| `sandbox.getDependency('x')` | `this.getDependency('x')` |
| `sandbox.ui` | `this.getDependency('ui')` |
| `sandbox.notify(...)` | `this.getDependency('sl-utils').notify(...)` |
| `sandbox.teiUtils` | `this.getDependency('tei-utils')` |
| `sandbox.services.load(f)` | `this.getDependency('services').load(f)` |
| `sandbox.services.reloadFiles(o)` | `this.getDependency('file-selection').reload(o)` |
| `sandbox.sse.addEventListener(...)` | `this.getDependency('sse').addEventListener(...)` |
| `sandbox.api.X()` | `this.getDependency('client').apiClient.X()` |
| `sandbox.config.get(...)` | `this.getDependency('config').get(...)` |
| `sandbox.registerXslStylesheet(opts)` | `this.getDependency('xsl-viewer').register(opts)` |
| `export function X(args, sandbox)` | `static extensionPoints = ['name.X']` + computed method `['name.X'](...args)` delegating to a class method |
