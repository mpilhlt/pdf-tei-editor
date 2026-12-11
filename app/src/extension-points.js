/**
 * The extension points that plugins can implement.
 *
 * Extension points are named hooks that the plugin system uses to call plugin methods
 * in dependency order. Each value is the string path used when invoking via PluginManager.invoke().
 */
const extensionPoints = {
  /**
   * Install the plugin. Called once during application startup.
   * Function signature: (state: ApplicationState) => void
   */
  install: "install",

  /**
   * Startup lifecycle. `app.js` passes the phases to `Application.start()`, which runs them one
   * after the other: `start`, `authenticated`, `documentsLoaded` and `ready`. Each phase is
   * invoked on all plugins in dependency order, sequentially: a handler that throws is logged and
   * skipped, and the phase goes on with the next plugin. Between `start` and `authenticated`, the
   * login gate (`authentication.loginGate`) is awaited; only its failure aborts the startup.
   * No plugin needs to run last: a step that depends on another plugin's step goes into a later
   * phase, or declares a dependency on that plugin.
   */

  /**
   * First phase, after all plugins are installed.
   * Guarantees: DOM and templates are ready. No server data that needs a login; the user may not
   * be logged in yet. Typical handlers: own UI setup, collecting contributions of other plugins.
   * Function signature: () => void|Promise<void>
   */
  start: "start",

  /**
   * Second phase, after the login gate has resolved.
   * Guarantees: `state.user` is set. Typical handlers: `config` loads the configuration,
   * `filedata` loads the file list, `services` restores the documents from the state or the URL hash.
   * Function signature: () => void|Promise<void>
   */
  authenticated: "authenticated",

  /**
   * Third phase, after `authenticated`.
   * Guarantees: the documents restored in `authenticated` are loaded. Typical handlers: merge view,
   * validation timing, background sync, heartbeat.
   * Function signature: ({ restored }: { restored: boolean }) => void|Promise<void>, where
   * `restored` tells whether a document is open
   */
  documentsLoaded: "documentsLoaded",

  /**
   * Last phase: the startup is complete and the application is ready for user interaction.
   * Allows plugins to defer non-critical initialization that would otherwise delay the initial
   * page load. After this phase, the core calls `setAppReady()`.
   * Function signature: () => void|Promise<void>
   */
  ready: "ready",

  /**
   * The login gate, awaited by the core between the `start` and `authenticated` phases. Exactly
   * one plugin implements it (`authentication`). It resolves once a user is logged in, showing a
   * login dialog if needed, and sets `state.user`. If it rejects, the startup is aborted.
   * Function signature: () => Promise<UserData>
   */
  authentication: {
    loginGate: "authentication.loginGate"
  },

  /**
   * Invoked when the application is shutting down (beforeunload).
   * Function signature: () => void
   */
  shutdown: "shutdown",

  /**
   * Logging extension points
   */
  log: {
    /** Function signature: ({level: Number}) => void */
    setLogLevel: "log.setLogLevel",

    /** Function signature: ({message: string}) => void */
    debug: "log.debug",

    /** Function signature: ({message: string}) => void */
    info: "log.info",

    /** Function signature: ({message: string}) => void */
    warn: "log.warn",

    /** Function signature: ({message: string}) => void */
    critical: "log.critical"
  },
  state: {
    /**
     * Allows all plugins to react to application state changes (legacy).
     * Function signature: (state: ApplicationState) => void
     * @deprecated Use "onStateUpdate" instead
     */
    update: "state.update",

    /**
     * Internal state update for Plugin class instances (silent, no side effects).
     * Function signature: (state: ApplicationState) => void
     */
    updateInternal: "updateInternalState",

    /**
     * State change notification. Receives only the changed keys.
     * Function signature: (changedKeys: string[], state: ApplicationState) => void
     */
    onStateUpdate: "onStateUpdate",
  },
  validation: {
    /**
     * Triggers validation.
     * Function signature: ({type:string, text:string}) => Diagnostic[]
     */
    validate: "validation.validate",
    /**
     * Configures validation behaviour.
     * Function signature: ({mode:string=auto}) => void. Supported modes: "auto", "manual".
     */
    configure: "validation.configure",
    /**
     * Informs plugins that a validation is in progress and they must wait before certain actions.
     * Function signature: (promise: Promise<Diagnostic[]>) => void
     */
    inProgress: "validation.inProgress",

    /**
     * Invoked with the diagnostics of the completed validation.
     * Function signature: (diagnostics: Diagnostic[]) => Promise<void>
     */
    result: "validation.result"
  },
  filedata: {
    /** (options:{refresh:Boolean}) => Promise<ApplicationState> */
    reload: "filedata.reload",
    saveXml: "filedata.saveXml",
    /** (loading: boolean) => void — signal that file data is being loaded */
    loading: "filedata.loading"
  },
  export_formats: {
    /**
     * Get additional export formats from plugins.
     * Function signature: () => Array<{id: string, label: string, url: string}>
     */
    formats: "export_formats"
  },
  sync: {
    /**
     * Trigger file synchronization. Returns SyncResult or {skipped:true} if no sync plugin is active.
     * Function signature: (state: ApplicationState) => Promise<SyncResult>
     */
    syncFiles: "sync.syncFiles"
  },
  backendPlugins: {
    /** Execute a backend plugin by ID. Function signature: (pluginId, endpointName, params) => void */
    execute: 'backend-plugins.execute'
  },
  help: {
    /**
     * Contribute topics to the help menu (the radial menu of the help icon).
     * Called once by HelpPlugin.start(), after all plugins are installed.
     * Function signature: () => Array<{label: string, icon: string, callback: () => void, order?: number}>
     * Topics are sorted by ascending `order` (default 0), then label. Topics that come and go at
     * runtime use HelpPlugin#registerTopic/unregisterTopic. In-repo orders: 10 user manual (info),
     * 20 annotation guide.
     */
    topics: "help.topics",
  },
  tools: {
    /**
     * Contribute items to the task menus of the toolbar (AI tools, Tools, Reports, Admin).
     * Called once by ToolsPlugin.start(), after all plugins are installed and possibly before the
     * contributor's own start(), so the handler returns elements created in install() or creates
     * them itself. Entries that change at runtime use ToolsPlugin#addMenuItems/removeMenuItems.
     * Function signature: () => Array<{element: HTMLElement, section: string, order?: number, menu?: 'ai'|'tools'|'reports'|'admin', label?: string}>
     * The section key decides the menu (see SECTIONS in app/src/plugins/tools/plugin.js); items are
     * sorted by ascending `order`, then `name`. In-repo orders: inference 0 default model;
     * ocr 10 find errors, 20 correct without review; document-rules 10 edit, 20 refresh;
     * text-layer 10 text corrections; admin-access 10 access & projects; admin-system 10
     * configuration, 20 plugins, 30 jobs; admin-data 10 garbage collection; endpoints of backend
     * plugins 100 (added at runtime with ToolsPlugin#addMenuItems).
     */
    menuItems: "tools.menuItems",
  },
  toolbar: {
    /**
     * Contribute static items to the main toolbar.
     * Called by ToolbarPlugin.start() on all plugins that declare this extension point.
     * Function signature: () => Array<{element: HTMLElement, section?: 'left'|'center'|'right', order?: number, priority?: number}>
     * Sorted by section (default 'center'), then ascending `order`, then element name
     * (app/src/modules/contributions.js). `priority` only decides what is hidden first on overflow.
     * In-repo orders: left 90 file drawer, 90.5 dashboard, 91 search; center 86-89 file selects,
     * 90 compare-with, 92 document actions, 93 extraction; right 0 tools, 1 admin.
     * Deprecated: `position` (use `section`) and `priority` as order; such contributions are sorted
     * as before, with order `100 - priority` in the left and center sections.
     */
    contentItems: "toolbar.contentItems",
    /**
     * Contribute static items to the main toolbar dropdown menu.
     * Called by ToolbarPlugin.start() on all plugins that declare this extension point.
     * Function signature: () => Array<{element: HTMLElement, section?: 'user'|'account'|'session', order?: number}>
     * Sorted by section, then ascending `order`, then element name (app/src/modules/contributions.js),
     * with a divider between sections. In-repo orders: user 0 name, 10 messages, 20 bookmarks;
     * account 0 profile, 10 API keys, 20 access tokens, 30 inference usage; session 0 logout.
     * Deprecated: `after` (the `name` of an item to insert the element after); such items, and
     * items without a section, are placed after the others.
     */
    menuItems: "toolbar.menuItems",
  },
  xmlEditor: {
    /**
     * Contribute items to the XML editor right-click context menu.
     * Called by XmlEditorPlugin.start() on all plugins that declare this extension point.
     * Function signature: () => Array<{element: HTMLElement, section?: 'top'|'rows'|'bottom', order?: number, onBeforeShow?: (ctx: {readOnly: boolean, pos: number}) => void}>
     * Sections: `top` above the editor's own items, `rows` above the "History" row (see
     * XmlEditorContextMenu.prependRow), `bottom` (default) after the editor's own items. Within a
     * section, items are sorted by ascending `order`, then element name, independent of the plugin
     * order. Deprecated: `prepend: true` (= `section: 'top'`), `row: true` (= `section: 'rows'`).
     * In-repo orders: top 10 bookmark, 20 add comment, 21 its divider; rows 10 unit review.
     */
    contextMenuItems: "xmlEditor.contextMenuItems",
  },
  mergeView: {
    /**
     * Shows the merge view, which compares the open document with another version of it.
     * Implemented by MergeViewPlugin; without it, nothing happens. Throws if the version cannot be
     * loaded when invoked with `throws: true`.
     * Function signature: (diff: string) => Promise<void> — `diff` is the stable id of the version to compare with
     */
    show: "mergeView.show",
    /**
     * Hides the merge view, if it is shown, and keeps the open document unchanged.
     * Implemented by MergeViewPlugin; without it, nothing happens.
     * Function signature: () => Promise<void>
     */
    hide: "mergeView.hide"
  },
  pdfViewer: {
    /**
     * Contribute widgets to the statusbar (footer) of the PDF viewer.
     * Called by PdfViewerPlugin.start() on all plugins that declare this extension point.
     * Function signature: () => Array<{element: HTMLElement, section?: 'left'|'center'|'right', order?: number, priority?: number}>
     * Within a section, widgets are sorted by ascending `order` (default 0), independent of the
     * plugin order; `priority` (default 0) decides which widgets stay visible when space is short.
     * `position` is a deprecated alias of `section`. In-repo orders: left 10 "Locate in PDF" (editor-sync).
     */
    statusbarItems: "pdfViewer.statusbarItems",
    /**
     * Invoked by PdfViewerPlugin when the current page of the PDF viewer has changed and
     * stayed the same for a short while (a scroll over several pages counts as one change).
     * `userInitiated` is true if the user navigated (scrolling, clicking in the pages or
     * thumbnails, page buttons), false if the viewer did (loading a document, showing a
     * search result). Handled by EditorSyncPlugin to scroll the XML editor to the page, or to
     * make the page's `<pb/>` the current node if the node navigation steps through `<pb/>`.
     * Function signature: (page: number, info: {userInitiated: boolean}) => Promise<void>|void
     */
    pageChanged: "pdfViewer.pageChanged"
  },
  pdfSearch: {
    /**
     * Locates the PDF region a node of the XML document was extracted from and highlights
     * it in the PDF viewer. Invoked by ServicesPlugin.searchNodeContentsInPdf(); handled by
     * EditorSyncPlugin, which also does the lookup itself when the XML selection changes
     * while the "Locate in PDF" toggle button is on.
     * Function signature: (node: Element) => Promise<void>
     */
    searchNode: "pdfSearch.searchNode",
    /**
     * Fallback for the synchronization of the XML selection with the PDF ("Locate in PDF"
     * toggle button), invoked by EditorSyncPlugin when the text of the selected node was not found in
     * the PDF (e.g. because the PDF has no text layer) or when the node has no text at
     * all (e.g. an empty `<pb/>` selected via the navigation). Handlers return `{page}`
     * (1-based PDF page) to scroll the PDF to that page, or null/undefined if they do not
     * apply to the document. The first handler returning a page wins.
     * Function signature: (node: Element, info: {xml: string|null, pageCount: number}) => Promise<{page: number}|null>|{page: number}|null
     */
    fallback: "pdfSearch.fallback"
  },
  rbac: {
    /**
     * Invoked by RbacManagerPlugin after an admin renamed the username of a user.
     * Function signature: (oldId: string, newId: string) => Promise<void>|void
     */
    userRenamed: "rbac.userRenamed",
    /**
     * Invoked by RbacManagerPlugin after the full name of a user changed.
     * Function signature: (username: string, fullname: string) => Promise<void>|void
     */
    userRelabeled: "rbac.userRelabeled",
    /**
     * Invoked by RbacManagerPlugin after an admin renamed the id of a project.
     * Function signature: (oldId: string, newId: string) => Promise<void>|void
     */
    projectRenamed: "rbac.projectRenamed",
    /**
     * Invoked by RbacManagerPlugin after the name of a project changed.
     * Function signature: (projectId: string, name: string) => Promise<void>|void
     */
    projectRelabeled: "rbac.projectRelabeled",
    /**
     * Invoked by RbacManagerPlugin after an admin renamed the id of a collection.
     * Function signature: (oldId: string, newId: string) => Promise<void>|void
     */
    collectionRenamed: "rbac.collectionRenamed",
    /**
     * Invoked by RbacManagerPlugin after the name of a collection changed.
     * Function signature: (collectionId: string, name: string) => Promise<void>|void
     */
    collectionRelabeled: "rbac.collectionRelabeled"
  },
  jobs: {
    /**
     * Collected by JobsPlugin after login (also after a reload) to resume interrupted client jobs:
     * those of this browser tab without asking, others after the user confirmed. Jobs of a type
     * without a contribution are cancelled.
     * Function signature: () => JobResumeContribution | JobResumeContribution[], where a contribution
     * is `{ type: string, resume: (job: Job) => Promise<void> }` (see app/src/plugins/jobs/plugin.js)
     */
    resume: "jobs.resume"
  },
  title: {
    /**
     * Merges the given slot values into the browser tab title (see `state.titleTemplate`)
     * and re-renders `document.title`. Slot names not present in the current template are
     * ignored. Handled by PageTitlePlugin.
     * Function signature: (slots: Record<string, string>) => void
     */
    updateSlots: "title.updateSlots"
  }
}

export default extensionPoints
