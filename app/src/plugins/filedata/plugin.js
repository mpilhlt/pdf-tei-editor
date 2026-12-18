/**
 * File Data Management Plugin
 * 
 * Handles file data operations including loading file lists, saving XML files,
 * and managing file-related state updates.
 */

/**
 * @import { ToolsMenuContribution } from '../../modules/contributions.js'
 * @import { ApplicationState } from '../../state.js'
 * @import { StatusText } from '../../modules/panels/widgets/status-text.js'
 * @import { PluginContext } from '../../modules/plugin-context.js'
 * @import { DocumentItem } from '../../modules/file-data-utils.js'
 * @import { SlDialog } from '../../ui.js'
 * @import { gcResultDialogPart } from './gc-result-dialog.types.js'
 * @import { GarbageCollectResponse, GarbageCollectTaskResult } from '../../modules/api-client-v1.js'
 */

import { Plugin } from '../../modules/plugin-base.js'
import ep from '../../extension-points.js'
import { createIdLookupIndex } from '../../modules/file-data-utils.js'
import { PanelUtils } from '../../modules/panels/index.js'
import { registerTemplate, createSingleFromTemplate } from '../../modules/ui-system.js'
import { standOffContributions, userIsAdmin } from '../../modules/acl-utils.js'
import { notify } from '../../modules/sl-utils.js'
import { sortCollections, sortProjectCollections } from '../../modules/collection-utils.js'
import { t } from '../../modules/i18n.js'
import { formatNumber } from '../../modules/locale-format.js'
import { localizeLabeled } from '../../modules/registered-texts.js'

/** `detail.code` of the 409 response of `PUT /files/{stable_id}/standoff` when the editor's text is not the stored text */
const TEXT_CHANGED_CODE = 'document_text_changed';

/** Delay of the file data reload after a `fileDataChanged` event, so that a burst of events causes one reload */
const SSE_RELOAD_DEBOUNCE_MS = 1000;

// Register templates
await registerTemplate('gc-menu-item', new URL('./gc-menu-item.html', import.meta.url))
await registerTemplate('gc-result-dialog', new URL('./gc-result-dialog.html', import.meta.url))

/**
 * Formats a byte count for display.
 * @param {number} bytes
 * @returns {string}
 */
function formatBytes(bytes) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${formatNumber(bytes / 1024, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} KB`;
  return `${formatNumber(bytes / (1024 * 1024), { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MB`;
}

/**
 * Formats the details of a GC task result, e.g. "records purged: 3, files deleted: 2".
 * @param {GarbageCollectTaskResult} task
 * @returns {string}
 */
function formatTaskDetails(task) {
  if (task.skipped) return t('filedata:gc.skipped');
  return Object.entries(task.details || {})
    .filter(([, value]) => value)
    .map(([key, value]) => `${key.replace(/_/g, ' ')}: ${value}`)
    .join(', ');
}

/**
 * Thrown by {@link FiledataPlugin#saveXml} when the editor's XML is not well-formed.
 * Callers can use `error instanceof NoValidXmlError` to distinguish this from transport
 * or server-side errors and avoid presenting a generic "Save failed" message for what is
 * really a client-side validation problem.
 */
export class NoValidXmlError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'NoValidXmlError';
  }
}

/**
 * Thrown by {@link FiledataPlugin#saveXml} when `state.editorReadOnly` is true and the
 * caller did not request a new version. This is the last line of defense against saving
 * a read-only document (see issue #420): the editor itself and all mutating UI (e.g. the
 * visual annotation mode) must already refuse to modify the document while read-only, but
 * this check guards against any path that slips through.
 */
export class ReadOnlyDocumentError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'ReadOnlyDocumentError';
  }
}

/**
 * Thrown by {@link FiledataPlugin#saveXml} when the review marks and comments of a read-only document
 * cannot be saved because another user changed its text since the editor loaded it (the server
 * answers 409 `document_text_changed`). `xmleditor` reacts by loading the current text; it
 * identifies the error by its `name`, since plugins do not import each other.
 */
export class StaleDocumentError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'StaleDocumentError';
  }
}

/**
 * File data management plugin
 */
class FiledataPlugin extends Plugin {
  /**
   * @param {PluginContext} context
   */
  constructor(context) {
    super(context, {
      name: 'filedata',
      // config: its `authenticated` handler loads the full configuration before the file list
      // is loaded, so that the handlers of the file data change read the full configuration
      deps: ['logger', 'client', 'config', 'dialog', 'xmleditor', 'toolbar'], lazyDeps: ['sse']
    });

    /** @type {StatusText | null} */
    this.savingStatusWidget = null;

  }

  /** @type {Promise<ApplicationState> | null} The running reload, see {@link FiledataPlugin#reload} */
  #reloadRun = null;
  /** Whether a reload was requested while one was running */
  #reloadPending = false;
  /** Whether one of the reloads requested while one was running asked for a cache refresh */
  #reloadPendingRefresh = false;
  /** @type {ReturnType<typeof setTimeout> | null} Timer of the debounced reload after `fileDataChanged` events */
  #sseReloadTimer = null;

  // Cached dependencies
  #logger;
  #client;
  #dialog;
  #xmlEditor;
  /** @type {(SlDialog & gcResultDialogPart) | null} */
  #gcResultDialog = null;

  static extensionPoints = [
    ep.filedata.reload, ep.filedata.saveXml,
    ep.rbac.projectRenamed, ep.rbac.projectRelabeled, ep.rbac.collectionRenamed, ep.rbac.collectionRelabeled,
    ep.tools.menuItems
  ];

  /**
   * Startup phase `authenticated`: loads the file list, from the server cache (a refresh of the
   * cache happens only on an explicit user action or after a sync).
   * @returns {Promise<void>}
   */
  async authenticated() {
    await this.reload({ refresh: false });
  }

  /**
   * Startup phase `documentsLoaded`: synchronizes the files in the background through the plugin
   * handling `ep.sync.syncFiles`, if any, and refreshes the file list if the sync changed files.
   * Not done when the startup shows a merge view (`state.diff` differs from `state.xml`).
   * Not awaited, so it does not delay the `ready` phase.
   */
  documentsLoaded() {
    const state = this.state;
    if (!state || (state.diff && state.diff !== state.xml)) return;
    this.context.invokePluginEndpoint(ep.sync.syncFiles, state).then(async (summary) => {
      if (summary && !summary.skipped) {
        await this.reload({ refresh: true });
      }
    }).catch(error => this.#logger.warn('Background sync failed: ' + String(error)));
  }

  /**
   * Extension point handler for `ep.tools.menuItems`.
   * Called by ToolsPlugin.start(), after all plugins are installed, to collect the "Garbage Collection" entry of the Admin menu (Data section).
   * Delegates to {@link FiledataPlugin#getToolsMenuItems}.
   * @returns {ToolsMenuContribution[]}
   */
  [ep.tools.menuItems]() {
    return this.getToolsMenuItems();
  }

  /**
   * The entries of this plugin in the task menus of the toolbar: the "Garbage Collection" entry of the Admin menu (Data section).
   * @returns {ToolsMenuContribution[]}
   */
  getToolsMenuItems() {
    return [{ element: this._gcItem, section: 'admin-data', order: 10 }];
  }

  /**
   * Extension point handler for `ep.filedata.reload`.
   * Called to refresh the file list from the server.
   * Delegates to {@link FiledataPlugin#reload}.
   * @param {{refresh: boolean}} [options]
   * @returns {Promise<void>}
   */
  [ep.filedata.reload](...args) { return this.reload(...args) }

  /**
   * Extension point handler for `ep.filedata.saveXml`.
   * Called to persist the current XML document to the server.
   * Delegates to {@link FiledataPlugin#saveXml}.
   * @returns {Promise<void>}
   */
  [ep.filedata.saveXml](...args) { return this.saveXml(...args) }

  /**
   * Extension point handler for `ep.rbac.projectRenamed`.
   * Called by RbacManagerPlugin after an admin renamed a project id; the projects in the state are reloaded.
   * Delegates to {@link FiledataPlugin#reloadAfterRbacChange}.
   * @returns {Promise<void>}
   */
  [ep.rbac.projectRenamed]() { return this.reloadAfterRbacChange() }

  /**
   * Extension point handler for `ep.rbac.projectRelabeled`.
   * Called by RbacManagerPlugin after the name of a project changed; the projects in the state are reloaded.
   * Delegates to {@link FiledataPlugin#reloadAfterRbacChange}.
   * @returns {Promise<void>}
   */
  [ep.rbac.projectRelabeled]() { return this.reloadAfterRbacChange() }

  /**
   * Extension point handler for `ep.rbac.collectionRenamed`.
   * Called by RbacManagerPlugin after an admin renamed a collection id; the file data and collections are reloaded.
   * Delegates to {@link FiledataPlugin#reloadAfterRbacChange}.
   * @returns {Promise<void>}
   */
  [ep.rbac.collectionRenamed]() { return this.reloadAfterRbacChange() }

  /**
   * Extension point handler for `ep.rbac.collectionRelabeled`.
   * Called by RbacManagerPlugin after the name of a collection changed; the collections are reloaded.
   * Delegates to {@link FiledataPlugin#reloadAfterRbacChange}.
   * @returns {Promise<void>}
   */
  [ep.rbac.collectionRelabeled]() { return this.reloadAfterRbacChange() }

  /**
   * Reloads the file data, collections and projects after a project or collection was renamed or relabeled.
   * @returns {Promise<void>}
   */
  async reloadAfterRbacChange() {
    await this.reload({ refresh: true });
  }

  /**
   * @param {ApplicationState} state
   */
  async install(state) {
    await super.install(state);
    this.#logger = this.getDependency('logger');
    this.#client = this.getDependency('client');
    this.#dialog = this.getDependency('dialog');
    this.#xmlEditor = this.getDependency('xmleditor');
    this.#logger.debug(`Installing plugin "${this.name}"`);

    // Initialize empty ID lookup index to prevent errors during plugin initialization
    this.#logger.debug('Initializing empty ID lookup index during installation');
    createIdLookupIndex([]);

    // Create status widget for save operations
    this.savingStatusWidget = PanelUtils.createText({
      text: '',
      icon: 'floppy',
      variant: 'primary',
      name: 'savingStatus'
    });

    // Listen for SSE events about file data changes
    this.getDependency('sse').addEventListener('fileDataChanged', async (event) => {
      const data = JSON.parse(event.data);

      // Only reload for metadata changes, not lock status changes
      // Lock status is already updated through other mechanisms
      if (data.reason === 'lock_acquired') {
        return;
      }

      // Check if currently loaded document was deleted
      if (data.reason === 'files_deleted' && data.stable_ids) {
        const currentXml = this.state.xml;
        if (currentXml && data.stable_ids.includes(currentXml)) {
          this.#logger.warn(`Currently loaded document ${currentXml} was deleted by another user`);

          // Clear the editor
          this.#xmlEditor.clear();

          // Update state to clear document
          await this.context.updateState({
            xml: null,
            diff: null,
            editorReadOnly: false
          });

          // Notify user
          notify(
            t('filedata:deleted_by_other'),
            'warning',
            'trash'
          );
        }
      }

      // A save that changed neither label, status, lock nor PDF metadata leaves the file list as it is
      if (data.reason === 'file_saved' && data.metadata_changed === false) {
        return;
      }

      this.#logger.debug(`File data changed (reason: ${data.reason}), reloading file data`);

      // Reload file data when changes occur from other sessions, once per burst of events
      if (this.#sseReloadTimer) clearTimeout(this.#sseReloadTimer);
      this.#sseReloadTimer = setTimeout(() => {
        this.#sseReloadTimer = null;
        this.reload({ refresh: true });
      }, SSE_RELOAD_DEBOUNCE_MS);
    });

    const gcElement = createSingleFromTemplate('gc-menu-item');
    this._gcItem = gcElement;
    gcElement.querySelector('[name="gcMenuItem"]').addEventListener('click', () => {
      this.showGarbageCollectionDialog();
    });
    // Initially hidden until admin status is known
    this._gcItem.style.display = 'none';
  }

  /**
   * Shows a confirmation dialog and triggers garbage collection
   * @private
   */
  async showGarbageCollectionDialog() {
    const result = await this.#dialog.confirm(
      t('filedata:gc.confirm'),
      t('filedata:gc.confirm_title')
    );

    if (!result) {
      return;
    }

    try {
      this.#logger.info('Running garbage collection...');
      // Without `deleted_before`, the server purges the files whose trash retention has passed
      const response = await this.#client.apiClient.filesGarbageCollect({});

      const { totals } = response;
      this.#logger.info(`GC complete: ${totals.items_deleted} items deleted, ${formatBytes(totals.bytes_freed) || '0 B'} freed`);
      this.showGarbageCollectionResult(response);

      // Reload file data to update the UI
      await this.reload({ refresh: true });
    } catch (error) {
      this.#logger.error('Garbage collection failed: ' + String(error));
      notify(t('filedata:gc.failed', { error: String(error) }), 'danger', 'exclamation-octagon');
    }
  }

  /**
   * Shows the result of a garbage collection run, one row per task.
   * @param {GarbageCollectResponse} response
   */
  showGarbageCollectionResult(response) {
    if (!this.#gcResultDialog) {
      this.#gcResultDialog = /** @type {SlDialog & gcResultDialogPart} */ (
        this.createUi(createSingleFromTemplate('gc-result-dialog', document.body))
      );
      this.#gcResultDialog.closeBtn.addEventListener('click', () => this.#gcResultDialog?.hide());
    }
    const dialog = this.#gcResultDialog;
    const { tasks = [], totals } = response;
    const errorCount = tasks.reduce((sum, task) => sum + (task.errors?.length || 0), 0);
    let summary = response.dry_run
      ? t('filedata:gc.would_delete', { count: totals.items_deleted })
      : t('filedata:gc.deleted', { count: totals.items_deleted });
    if (totals.bytes_freed) summary = t('filedata:gc.freed', { summary, size: formatBytes(totals.bytes_freed) });
    if (errorCount) summary = t('filedata:gc.errors', { summary, count: errorCount });
    dialog.summary.textContent = summary + '.';

    dialog.taskTableBody.replaceChildren(...tasks.map(task => {
      const row = document.createElement('tr');
      row.dataset.taskId = task.id;
      row.style.borderBottom = '1px solid var(--sl-color-neutral-200)';
      const details = formatTaskDetails(task);
      const cells = [
        { text: localizeLabeled(task).label, align: 'left' },
        { text: task.skipped ? '–' : String(task.items_deleted), align: 'right' },
        { text: formatBytes(task.bytes_freed), align: 'right' },
        { text: details, align: 'left' }
      ];
      for (const { text, align } of cells) {
        const cell = document.createElement('td');
        cell.style.padding = '0.3rem 0.5rem';
        cell.style.textAlign = align;
        cell.textContent = text;
        row.appendChild(cell);
      }
      if (!task.items_deleted && !task.bytes_freed && !details && !task.errors?.length) {
        row.style.color = 'var(--sl-color-neutral-500)';
      }
      if (task.errors?.length) {
        const errors = document.createElement('div');
        errors.style.color = 'var(--sl-color-danger-600)';
        errors.textContent = task.errors.join('; ');
        row.lastElementChild?.appendChild(errors);
      }
      return row;
    }));
    dialog.show();
  }

  /**
   * @param {ApplicationState['user']} user
   */
  onUserChange(user) {
    if (this._gcItem) this._gcItem.style.display = userIsAdmin(user) ? '' : 'none';
  }

  /**
   * Reloads the file data from the server. Reloads do not overlap: a request while a reload
   * is running makes it run once more when it ends (with a cache refresh if any of the
   * requests asked for one), and the returned promise resolves after that run. A caller that
   * changed files on the server therefore never gets the file data from before its change.
   * @param {Object} options - Options for reloading
   * @param {boolean} [options.refresh] - Whether to force refresh of server cache
   * @returns {Promise<ApplicationState>} Updated state with new file data
   */
  reload(options = {}) {
    if (this.#reloadRun) {
      this.#reloadPending = true;
      this.#reloadPendingRefresh ||= !!options.refresh;
      return this.#reloadRun;
    }
    this.#reloadRun = (async () => {
      try {
        let refresh = !!options.refresh;
        let newState;
        do {
          this.#reloadPending = false;
          newState = await this.#loadFileData(refresh);
          refresh = this.#reloadPendingRefresh;
          this.#reloadPendingRefresh = false;
        } while (this.#reloadPending);
        return newState;
      } finally {
        this.#reloadRun = null;
      }
    })();
    return this.#reloadRun;
  }

  /**
   * Loads the file data, collections and projects from the server and stores them in the state.
   * Only called through {@link FiledataPlugin#reload}.
   * @param {boolean} refresh - Whether to force refresh of server cache
   * @returns {Promise<ApplicationState>} Updated state with new file data
   */
  async #loadFileData(refresh) {
    this.#logger.debug("Reloading file data" + (refresh ? " with cache refresh" : ""));
    // Get file list response - API returns {files: [...]} structure
    const response = await this.#client.apiClient.filesList({ refresh });
  
    /** @type {DocumentItem[]} */
    let data = response?.files || [];
    if (!data || data.length === 0) {
      data = []; // Ensure data is an empty array instead of null/undefined
    }

    // Create ID lookup index when fileData is loaded
    if (data && data.length > 0) {
      this.#logger.debug('Creating ID lookup index for file data');
      createIdLookupIndex(data);
    } else {
      // Initialize empty ID lookup index to prevent errors
      this.#logger.debug('Initializing empty ID lookup index');
      createIdLookupIndex([]);
    }

    // Load collections from server
    let collections = [];
    try {
      collections = await this.#client.apiClient.listCollections();
      this.#logger.debug(`Loaded ${collections.length} collections from server`);

      // Validate that all document collections exist in the collections list
      const collectionIds = new Set(collections.map(c => c.id));
      data.forEach((doc) => {
        if (doc.collections && doc.collections.length > 0) {
          const invalidCollections = doc.collections.filter(colId => !collectionIds.has(colId));
          if (invalidCollections.length > 0) {
            this.#logger.warn(
              `Document ${doc.doc_id} references non-existent collection(s): ${invalidCollections.join(', ')}`
            );
          }
        }
      });
    } catch (error) {
      this.#logger.error(`Failed to load collections: ${error}`);
      // Continue with empty collections list - file operations will still work
    }

    // Load projects from server
    let projects = [];
    try {
      projects = await this.#client.apiClient.listProjects();
      this.#logger.debug(`Loaded ${projects.length} projects from server`);
    } catch (error) {
      this.#logger.error(`Failed to load projects: ${error}`);
    }

    // Store fileData, collections, and projects in state and propagate them. Collections, also
    // those of each project, are in display order, so the menus need not sort them.
    collections = sortCollections(collections);
    const newState = await this.dispatchStateChange({
      fileData: data,
      collections,
      projects: sortProjectCollections(projects, collections)
    });
    return newState;
  }

  /**
   * Saves the current XML content to a file.
   *
   * If the editor contains malformed XML this method throws a {@link NoValidXmlError} so
   * callers can distinguish it from a transport or server error. Callers that auto-save
   * (e.g. XmlEditorPlugin.#saveIfDirty) should pre-check `xmlEditor.getXmlTree()` and keep
   * the user's content in a local draft instead of attempting the save.
   *
   * If `state.editorReadOnly` is true and `saveAsNewVersion` is not set, this method throws
   * a {@link ReadOnlyDocumentError} instead of overwriting the document (issue #420). Saving
   * as a new version is still allowed while read-only, since it creates a separate file
   * rather than modifying the read-only one. Users who may review or comment the read-only
   * document (see `standOffContributions()`) save their review marks and comments instead: the
   * server takes only those from the text.
   *
   * @param {string} fileHash The hash identifying the XML file on the server
   * @param {Boolean?} saveAsNewVersion Optional flag to save the file content as a new version
   * @returns {Promise<{file_id:string, status:string}>} An object with file_id (stable file identifier) and status
   * @throws {ReadOnlyDocumentError} when the document is read-only and a new version was not requested
   * @throws {NoValidXmlError} when the editor has no parseable XML tree
   * @throws {StaleDocumentError} when the text in the editor is not the stored text, so that review
   *   marks and comments cannot be saved (another user changed the text)
   * @throws {Error} on transport/server failures
   */
  async saveXml(fileHash, saveAsNewVersion = false) {
    this.#logger.info(`Saving XML${saveAsNewVersion ? " as new version" : ""}...`);
    let standOffOnly = false;
    if (this.state?.editorReadOnly && !saveAsNewVersion) {
      const contributions = standOffContributions(this.state.user, fileHash);
      if (this.state.connectionLost || !(contributions.reviews || contributions.comments)) {
        throw new ReadOnlyDocumentError(t('filedata:read_only'));
      }
      standOffOnly = true;
    }
    if (!this.#xmlEditor.getXmlTree()) {
      throw new NoValidXmlError(t('filedata:not_well_formed'));
    }
    try {
      // Show saving status in the headerbar (right-aligned).
      if (this.savingStatusWidget) {
        this.getDependency('xmleditor').addHeaderbarWidget(this.savingStatusWidget, 'right', 3, 10);
      }
      const xmlContent = this.#xmlEditor.getXML()
      if (standOffOnly) {
        try {
          const response = await this.#client.apiClient.filesSaveStandOff(fileHash, { xml_string: xmlContent });
          return { file_id: response.stable_id, status: response.status };
        } catch (error) {
          if (error?.statusCode === 409 && error.detail?.code === TEXT_CHANGED_CODE) throw new StaleDocumentError(error.message);
          throw error;
        }
      }
      const result = await this.#client.apiClient.filesSave({ xml_string: xmlContent, file_id: fileHash, new_version: saveAsNewVersion });
      // Problems of the revision history of a new version: the file is saved anyway (#207)
      for (const warning of result.warnings || []) {
        notify(warning, 'warning', 'exclamation-triangle', 10000);
      }
      return /** @type {{file_id: string, status: string}} */ (result);
    } finally {
      // clear status message after 1 second
      setTimeout(() => {
        if (this.savingStatusWidget) {
          this.getDependency('xmleditor').removeHeaderbarWidget(this.savingStatusWidget.id);
        }
      }, 1000);
    }
  }

}

export default FiledataPlugin;