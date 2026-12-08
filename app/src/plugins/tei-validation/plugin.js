/**
 * @import { Diagnostic } from '@codemirror/lint'
 * @import { ApplicationState } from '../../state.js'
 * @import { ValidationError } from '../client/plugin.js'
 * @import { PluginContext } from '../../modules/plugin-context.js'
 */

import { EditorView } from '@codemirror/view';
import { linter, lintGutter, setDiagnostics } from "@codemirror/lint";
import Plugin from '../../modules/plugin-base.js';
import { addDismissListener, clearDiagnosticsOnChange, collectDiagnostics, diagnosticTooltips } from '../../modules/lint-utils.js';
import ep from '../../extension-points.js';

class TeiValidationPlugin extends Plugin {
  /** @param {PluginContext} context */
  constructor(context) {
    super(context, {
      name: 'tei-validation',
      deps: ['xmleditor', 'client', 'logger']
    });
  }

  // Cached dependencies
  #logger;
  #client;
  #xmlEditor;

  // Private state
  #validatedVersion = null;
  #isDisabled = false;
  #validationInProgress = false;
  /** @type {Promise<Diagnostic[]>|null} */
  #validationPromise = null;
  /** @type {Diagnostic[]} */
  #lastDiagnostics = [];
  #modeCache;

  /** @param {ApplicationState} state */
  async install(state) {
    await super.install(state);
    this.#logger = this.getDependency('logger');
    this.#client = this.getDependency('client');
    this.#xmlEditor = this.getDependency('xmleditor');
    this.#logger.debug(`Installing plugin "${this.name}"`);
    this.#xmlEditor.addLinter([
      linter(this.#lintSource.bind(this), { delay: 2000, needsRefresh: () => false }),
      lintGutter(),
      diagnosticTooltips(),
      clearDiagnosticsOnChange()
    ]);
    // keep the remembered diagnostics in line with the edited document: positions are mapped and
    // diagnostics in changed ranges are removed by clearDiagnosticsOnChange(). Only our own are
    // remembered: an explicit `source` marks a diagnostic owned by another plugin, which re-applies it itself
    this.#xmlEditor.addUpdateListener(update => {
      if (update.docChanged) this.#lastDiagnostics = collectDiagnostics(update.state).filter(d => !d.source);
    });
    // forget dismissed diagnostics, so the lint source does not return them again until the next validation
    addDismissListener(dismissed => {
      this.#lastDiagnostics = this.#lastDiagnostics.filter(d => !dismissed.some(x =>
        !x.source && x.from === d.from && x.to === d.to && x.message === d.message));
    });
  }

  /**
   * @param {(keyof ApplicationState)[]} changedKeys
   * @param {ApplicationState} state
   */
  onStateUpdate(changedKeys, state) {
    if (!changedKeys.some(k => ['offline', 'editorReadOnly', 'xml'].includes(k))) return;
    if (state.offline || state.editorReadOnly || !state.xml) {
      this.configure({ mode: 'off' });
    } else {
      this.configure({ mode: 'auto' });
    }
  }

  /**
   * Startup phase `start`: validation is off until the documents restored at startup are loaded.
   */
  start() {
    this.configure({ mode: 'off' });
  }

  /**
   * Startup phase `documentsLoaded`: validates the restored document and measures how long it
   * takes. If it took longer than 3 seconds (slow server), validation is turned off, otherwise it
   * runs automatically. Not done when the startup shows a merge view (`state.diff` differs from
   * `state.xml`). Not awaited, so it does not delay the `ready` phase.
   */
  documentsLoaded() {
    const state = this.state;
    if (state?.diff && state.diff !== state.xml) return;
    const startTime = Date.now();
    this.#logger.info('Validating XML...');
    this.validate().then(() => {
      const seconds = Math.round((Date.now() - startTime) / 1000);
      this.#logger.info(`Validation took ${seconds} seconds${seconds > 3 ? ', disabling it.' : '.'}`);
      this.configure({ mode: seconds > 3 ? 'off' : 'auto' });
    }).catch(error => this.#logger.warn('Validation at startup failed: ' + String(error)));
  }

  static extensionPoints = [ep.validation.validate, ep.validation.configure, ep.validation.inProgress];

  /**
   * Extension point handler for `ep.validation.configure`.
   * Called by plugins that switch validation off and on without depending on this plugin, e.g. the
   * merge-view plugin while the merge view is shown.
   * Delegates to {@link TeiValidationPlugin#configure}.
   * @param {{ mode: string }} options
   * @returns {void}
   */
  [ep.validation.configure](options) { return this.configure(options) }

  /**
   * Extension point handler for `ep.validation.validate`.
   * Called by the plugin system to trigger XML validation.
   * Delegates to {@link TeiValidationPlugin#validate}.
   * @returns {Promise<import('@codemirror/lint').Diagnostic[]>}
   */
  [ep.validation.validate](...args) { return this.validate(...args) }

  /**
   * Extension point handler for `ep.validation.inProgress`.
   * Called when a validation cycle begins, passing the in-flight promise so this
   * plugin can defer conflicting operations until validation completes.
   * Delegates to {@link TeiValidationPlugin#inProgress}.
   * @param {Promise<import('@codemirror/lint').Diagnostic[]>} promise
   */
  [ep.validation.inProgress](...args) { return this.inProgress(...args) }

  //
  // Public API
  //

  /**
   * Configures the validation mode.
   * @param {{ mode: string }} param0
   */
  configure({ mode = 'auto' }) {
    switch (mode) {
      case 'auto':
        this.#isDisabled = false;
        this.#logger.info('Validation is enabled');
        break;
      case 'off':
        this.#isDisabled = true;
        this.#logger.info('Validation is disabled');
        break;
      default:
        throw new Error('Invalid mode parameter');
    }
    this.#modeCache = mode;
  }

  /**
   * Triggers a validation and returns diagnostics.
   * @returns {Promise<Diagnostic[]>}
   */
  async validate() {
    if (this.#isValidating()) {
      this.#logger.debug('Validation is ongoing, waiting for it to finish');
      return await this.#anyCurrentValidation();
    }
    this.#clearDiagnostics();
    const prevDisabled = this.#isDisabled;
    this.#isDisabled = false;
    const diagnostics = await new Promise(resolve => {
      this.#logger.debug('Waiting for validation to start...');
      const check = () => {
        if (this.#isValidating()) {
          this.#anyCurrentValidation().then(resolve);
        } else {
          setTimeout(check, 100);
        }
      };
      check();
    });
    this.#isDisabled = prevDisabled;
    return diagnostics;
  }

  /**
   * Invoked when a validation starts; disables re-entrant validation.
   * @param {Promise<Diagnostic[]>} promise
   */
  async inProgress(promise) {
    this.#isDisabled = true;
    await promise;
    this.#isDisabled = false;
  }

  /** @returns {boolean} */
  isDisabled() { return this.#isDisabled; }

  /** @returns {boolean} */
  isValidDocument() { return this.#lastDiagnostics.length === 0; }

  getApi() { return this; }

  //
  // Private methods
  //

  /**
   * Lint source function passed to CodeMirror's linter extension.
   * @param {EditorView} view
   * @returns {Promise<Diagnostic[]>}
   */
  async #lintSource(view) {
    const doc = view.state.doc;
    const xml = doc.toString();

    if (xml === '') {
      this.#logger.debug('Nothing to validate.');
      return [];
    }
    if (this.#isDisabled) {
      this.#logger.debug('Ignoring validation request: Validation is disabled');
      return this.#lastDiagnostics;
    }
    if (this.#validationInProgress) {
      this.#logger.debug('Ignoring validation request: Validation is ongoing.');
      return this.#lastDiagnostics;
    }

    this.#validationInProgress = true;
    this.#validationPromise = new Promise(async (resolve) => {
      /** @type {ValidationError[]} */
      let validationErrors;
      while (true) {
        this.#validatedVersion = this.#xmlEditor.getDocumentVersion();
        this.#logger.debug(`Requesting validation for document version ${this.#validatedVersion}...`);
        this.context.invokePluginEndpoint(ep.validation.inProgress, [this.#validationPromise]);
        try {
          validationErrors = (await this.#client.apiClient.validate({ xml_string: xml })).errors || [];
        } catch (error) {
          this.#logger.warn(`Validation request failed: ${error.message}`);
          return resolve([]);
        }
        console.log(`Received validation results for document version ${this.#validatedVersion}: ${validationErrors.length} errors.`);
        if (this.#validatedVersion !== this.#xmlEditor.getDocumentVersion()) {
          this.#logger.debug('Document has changed, restarting validation...');
        } else {
          const diagnostics = validationErrors.map(error => {
            if (error.line === undefined || error.column === undefined) {
              throw new Error('Invalid response from remote validation:' + JSON.stringify(error));
            }
            const lineNum = Math.max(1, Math.min(error.line, doc.lines));
            let from, to;
            try {
              const line = doc.line(lineNum);
              from = line.from;
              to = line.to;
              const columnOffset = Math.max(0, Math.min(error.column, line.length));
              from = Math.max(0, Math.min(from + columnOffset, doc.length - 1));
              to = Math.min(Math.max(from + 1, to), doc.length);
              if (from >= to || from >= doc.length) {
                from = Math.max(0, Math.min(line.from, doc.length - 1));
                to = Math.min(from + 1, doc.length);
              }
            } catch (e) {
              console.warn(`Invalid line/column in validation error:`, error, e);
              from = 0;
              to = Math.min(1, doc.length);
            }
            return { from, to, severity: 'error', message: error.message || String(error), column: error.column };
          }).filter(Boolean);
          // @ts-ignore
          return resolve(diagnostics);
        }
      }
    });

    let diagnostics;
    try {
      diagnostics = await this.#validationPromise;
    } catch (error) {
      if (this.#client.lastHttpStatus && this.#client.lastHttpStatus >= 400) {
        this.#logger.warn('Disabling validation because of server error ' + this.#client.lastHttpStatus);
        this.configure({ mode: 'off' });
      }
      return this.#lastDiagnostics;
    } finally {
      this.#validationInProgress = false;
      this.#validationPromise = null;
    }

    this.#lastDiagnostics = diagnostics;
    this.context.invokePluginEndpoint(ep.validation.result, [diagnostics]);
    return diagnostics;
  }

  #clearDiagnostics() {
    this.#lastDiagnostics = [];
    this.#xmlEditor.getView().dispatch(setDiagnostics(this.#xmlEditor.getView().state, []));
  }

  #isValidating() { return this.#validationInProgress; }

  /** @returns {Promise<Diagnostic[]>} */
  #anyCurrentValidation() {
    return this.#validationInProgress && this.#validationPromise
      ? this.#validationPromise
      : Promise.resolve([]);
  }
}

export default TeiValidationPlugin;


/** @deprecated Use TeiValidationPlugin class directly */
export const plugin = TeiValidationPlugin;
