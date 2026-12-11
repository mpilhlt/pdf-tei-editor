# Providing Help to Users

This document describes the help system in the PDF-TEI Editor, which consists of two plugins: the help plugin for displaying contextual help topics, and the info plugin for showing user documentation.

## Help Plugin

The help plugin (`app/src/plugins/help/plugin.js`) provides an interactive help widget that displays contextual help topics in a vertical menu.

### Features

- **Contextual Help Icon**: A question-mark icon appears at the bottom-right of the window when help topics are registered
- **Topic Menu**: Clicking the icon shows registered help topics stacked vertically above the icon
- **Plugin Integration**: Other plugins contribute help topics that appear in the menu
- **Smart Visibility**: The help icon is hidden while a page-level drawer is open (CSS in `help-widget.html`)

### Contributing Help Topics

Topics that exist from the start are contributed through the `help.topics` extension point. `HelpPlugin.start()` collects them once, after all plugins are installed. The contributing plugin needs no dependency on `help`, so it keeps working when the help plugin is removed:

```javascript
import ep from '../../extension-points.js'
/** @import { HelpTopicContribution } from '../../modules/contributions.js' */

class MyPlugin extends Plugin {
  static extensionPoints = [ep.help.topics];

  /**
   * Extension point handler for `ep.help.topics`.
   * Called once by HelpPlugin.start() to collect this plugin's help topics.
   * Delegates to {@link MyPlugin#getHelpTopics}.
   * @returns {HelpTopicContribution[]}
   */
  [ep.help.topics]() { return this.getHelpTopics() }

  getHelpTopics() {
    return [{ label: 'Topic Name', icon: 'question-circle', order: 30, callback: () => this.showHelp() }]
  }
}
```

Topics are sorted by ascending `order` (default 0), then label. In-repo orders: 10 user manual (`info`), 20 annotation guide (`annotation-guide`).

### Runtime Topic API

Topics that come and go at runtime use the methods of the help plugin. Declare `help` in `optionalDeps` and guard the calls with `this.hasDependency('help')`:

**`registerTopic(label, icon, callback, { order })`**

Registers a help topic that appears in the help menu.

- **Parameters**:
  - `label` (string): Display name shown in the menu
  - `icon` (string): Shoelace icon name (e.g., 'book', 'gear', 'question-circle')
  - `callback` (function): Handler executed when the topic is clicked
  - `order` (number, optional): Position in the menu, ascending (default 0)
- **Returns**: `string` - Topic ID for later removal

**`unregisterTopic(topicId)`**

Removes a previously registered help topic.

- **Parameters**:
  - `topicId` (string): ID returned from `registerTopic()`

## Info Plugin

The info plugin (`app/src/plugins/info/plugin.js`) displays the user manual from markdown files in the `docs` directory in a drawer. It provides a menu item in the toolbar, an "About" button in the login dialog and a "User Manual" help topic. The pages are rendered by `app/src/modules/manual-viewer.js`, which is shared with the standalone manual window (`app/src/manual.js`, URL `/manual/<page>#<heading>`).

### Features

- **Markdown Documentation**: Renders markdown files from the `docs` directory as HTML
- **Navigation**: Back/forward/home buttons for browsing documentation
- **GitHub Integration**: Edit button links to GitHub for documentation contributions
- **Version Display**: Shows application version in the drawer
- **Link Handling**:
  - Local documentation links load in the drawer
  - External links open in new browser tabs
  - Images load from local or remote sources based on connectivity
- **Offline Support**: Falls back to local documentation when offline
- **Caching**: Optional browser caching for documentation (can be disabled for development)
- **Search**: Full-text search in the drawer header (`app/src/modules/manual-search-box.js`)
- **Table of contents**: Drop-up in the footer; each heading has a button that copies the manual window URL of its section
- **Plugin pages**: Pages contributed by plugins, listed in slots of the manual pages (`<!-- plugin-docs: <slot> -->`, see `app/src/modules/manual-slots.js`)

### Accessing the User Manual

Users can access the documentation in three ways:

1. **Help Menu**: Click the help icon (?) and select "User Manual"
2. **Toolbar Menu**: Select "User Manual" from the toolbar menu
3. **Login Dialog**: Click "About" button in the login dialog

### Documentation Structure

Documentation files are stored in the `docs` directory at the repository root:

```text
docs/
  index.md           # Main documentation index
  user-manual/       # User-facing documentation
  development/       # Developer documentation
  images/            # Image assets
```

### Documentation Loading

The info plugin supports two documentation sources:

1. **Local Files**: Loaded from `/docs/`, served from the `docs` directory (development)
2. **GitHub**: Loaded from GitHub repository (production)

The source is controlled by the `docs.from-github` configuration setting. When using GitHub docs, the plugin:

- Constructs URLs using the application version tag (e.g., `v0.1.0`)
- Checks online connectivity before attempting remote fetch
- Falls back to local files if offline
- Caches responses for faster subsequent loads

### Markdown Rendering

The manual viewer uses [markdown-it](https://github.com/markdown-it/markdown-it), through `createMarkdownRenderer()` in `app/src/modules/markdown-utils.js` (with `linkify` and `typographer`; pages contributed by plugins are rendered without raw HTML).

After rendering, the viewer processes the HTML to:

- Replace local documentation links with JavaScript calls to `load()`
- Prefix image paths with correct base URL (local or remote)
- Add `target="_blank"` to external links
- Remove markdown comment tags that mask Shoelace components

### Navigation History

The info plugin maintains a navigation history (back and forward stacks) for the back/forward buttons.

Navigation behavior:

- **Back**: Returns to previous page in history
- **Forward**: Moves forward after using back
- **Home**: Loads `index.md` (clears forward history)
- **Link Click**: Adds to history, clears forward history

### GitHub Edit Integration

The "Edit on GitHub" button opens the current page in GitHub's web editor on the `devel` branch:

```javascript
const githubUrl = `${this.#githubEditBasePath}/${this.#currentPage}`;
// Example: https://github.com/mpilhlt/pdf-tei-editor/edit/devel/docs/index.md
```

The URL must name a branch: GitHub's editor returns 404 for a tag such as `v0.79.0`. The displayed docs still come from the release tag (`#remoteDocsBasePath`), so the edited page can be newer than the one shown.

This allows users to contribute documentation improvements directly through GitHub's web interface.

### Help Topic Registration

The info plugin contributes its topic through the `help.topics` extension point:

```javascript
getHelpTopics() {
  return [{ label: 'User Manual', icon: 'book', order: 10, callback: () => this.open() }]
}
```

This creates a "User Manual" topic with a book icon that opens the info drawer when clicked.

### API Reference

**`open(page)`**

Opens the info drawer at the given page (path relative to `docs/`, optionally with `#anchor`), otherwise at the page shown last (the index page the first time).

**`openUrl(url)`**, **`linkTo(anchor)`**, **`openInWindow()`**

Open a manual URL in the drawer, link to a section, and show the current section in the manual window.

**`load(mdPath, addToHistory = true)`**

Loads and renders a markdown file from the docs directory.

- **Parameters**:
  - `mdPath` (string): Path to markdown file relative to `docs/` directory
  - `addToHistory` (boolean): Whether to add to navigation history

**`goBack()`**

Navigates to the previous page in history.

**`goForward()`**

Navigates forward after using back button.

**`goHome()`**

Loads the index page (`index.md`).

**`close()`**

Closes the info drawer.

**`setEnableCache(value)`**

Enables or disables browser caching for documentation.

- **Parameters**:
  - `value` (boolean): `true` to enable caching, `false` to disable

During development, you can disable caching to always fetch fresh content:

```javascript
window.appInfo.setEnableCache(false);
```

### Plugin Dependencies

The info plugin declares `deps: ['authentication', 'client', 'toolbar', 'logger', 'config', 'dialog']`: `authentication` for the "About" button in the login dialog, `toolbar` for the menu item, `config` for `docs.from-github`. It does not depend on `help`.
