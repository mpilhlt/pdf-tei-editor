/**
 * Authentication plugin using the new class-based architecture
 */

/**
 * @import { ApplicationState } from '../../state.js'
 * @import { SlDialog } from '../../ui.js'
 * @import { PluginContext } from '../../modules/plugin-context.js'
 * @import { loginDialogPart } from './login-dialog.types.js'
 */

import { registerTemplate, createSingleFromTemplate } from '../../modules/ui-system.js';
import Plugin from '../../modules/plugin-base.js';
import ep from '../../extension-points.js';

import { SessionActivityTracker } from '../../modules/session-activity-tracker.js';
import { setAppReady } from '../../modules/test-log.js';
import { hideSplash } from '../../modules/splash.js';
import { t, translateServerMessage } from '../../modules/i18n.js';

/**
 * @import { UserData, AuthenticationData } from '../../modules/user-data.js'
 */

// Register templates. The module-relative URL form is the one for templates in plugin folders;
// the app-loading E2E test checks it in development and production mode
await registerTemplate('login-dialog', new URL('./login-dialog.html', import.meta.url));

//
// Authentication Plugin Class
//

class AuthenticationPlugin extends Plugin {
  /**
   * @param {PluginContext} context
   */
  constructor(context) {
    super(context, {
      name: 'authentication',
      deps: ['client', 'config', 'filedata', 'sse', 'logger']
    });
    /** @type {SessionActivityTracker|null} */
    this.activityTracker = null;
  }

  static extensionPoints = [ep.rbac.userRenamed, ep.rbac.userRelabeled, ep.authentication.loginGate];

  /**
   * Extension point handler for `ep.authentication.loginGate`.
   * Awaited by `Application.start()` between the `start` and `authenticated` phases.
   * Delegates to {@link AuthenticationPlugin#ensureAuthenticated}.
   * @returns {Promise<UserData>}
   */
  [ep.authentication.loginGate]() { return this.ensureAuthenticated() }

  /**
   * Extension point handler for `ep.rbac.userRenamed`.
   * Called by RbacManagerPlugin after an admin renamed a username; refreshes the user data
   * if the logged-in user was renamed (the session moves to the new username on the server).
   * Delegates to {@link AuthenticationPlugin#refreshUserIf}.
   * @param {string} oldId
   * @param {string} _newId
   * @returns {Promise<void>}
   */
  [ep.rbac.userRenamed](oldId, _newId) { return this.refreshUserIf(oldId) }

  /**
   * Extension point handler for `ep.rbac.userRelabeled`.
   * Called by RbacManagerPlugin after the full name of a user changed; refreshes the user data
   * if it is the logged-in user.
   * Delegates to {@link AuthenticationPlugin#refreshUserIf}.
   * @param {string} username
   * @param {string} _fullname
   * @returns {Promise<void>}
   */
  [ep.rbac.userRelabeled](username, _fullname) { return this.refreshUserIf(username) }

  /**
   * Reloads the data of the logged-in user from the server if it has the given username.
   * @param {string} username - Username before the change
   * @returns {Promise<void>}
   */
  async refreshUserIf(username) {
    if (this.state.user?.username !== username) return;
    const authData = await this.#client.apiClient.authStatus();
    await this.dispatchStateChange({ user: authData });
  }

  get #logger() { return this.getDependency('logger') }
  get #client() { return this.getDependency('client') }
  get #config() { return this.getDependency('config') }

  /** @type {SlDialog & loginDialogPart} */
  #ui = null

  /**
   * The login form around the native username and password inputs
   * @type {HTMLFormElement|null}
   */
  #loginForm = null

  /**
   * Plugin installation - creates UI and sets up event handlers
   * @param {ApplicationState} initialState
   */
  async install(initialState) {
    await super.install(initialState);
    this.#logger.debug(`Installing plugin "${this.name}"`);

    // Create UI elements
    this.#ui = this.createUi(createSingleFromTemplate('login-dialog', document.body))

    this.#loginForm = /** @type {HTMLFormElement} */ (this.#ui.querySelector('form.login-form'))

    // Prevent dialog from closing
    this.#ui.addEventListener('sl-request-close', (event) => event.preventDefault());

    // The fields are native inputs in a <form> so that password managers find them. Enter in a
    // field submits the form; in the username field it moves to an empty password field first.
    this.#ui.username.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !this.#ui.password.value) {
        event.preventDefault();
        this.#ui.password.focus();
      }
    });

    // The visible button is the <sl-button> in the dialog footer, outside the form
    this.#ui.submit.addEventListener('click', () => this.#loginForm?.requestSubmit());
  }

  async start() {
    // Initialize session activity tracker
    await this._initializeActivityTracker();

    this.getDependency('sse').addEventListener('forceLogout', async (event) => {
      let message = t('authentication:session_ended');
      try {
        const data = JSON.parse(event.data);
        // a message written by an admin, or a message code (fastapi_app/lib/i18n/messages.py)
        if (typeof data.code === 'string') message = translateServerMessage(data);
        else if (data.message) message = data.message;
      } catch (_e) { /* ignore */ }
      // shown in the login dialog that logout() opens; cleared on the next login attempt
      this.#ui.message.textContent = message;
      await this.logout();
    });
  }

  /**
   * React to state changes
   */
  async onStateUpdate() {
    // No UI updates needed - user menu is handled by user-account plugin
  }

  /**
   * Save session to URL hash on shutdown
   */
  async shutdown() {
    // Stop activity tracker
    if (this.activityTracker) {
      this.activityTracker.stop();
      this.activityTracker = null;
    }

    // release lock - this really should be in xmleditor plugin but the shutdown endpoint will be called only after this
    if (this.state?.xml) {
      try {
        await this.#client.apiClient.filesReleaseLock({ file_id: this.state?.xml })
      } catch (_e) {
        // Ignore network errors during page unload
      }
    }
  }

  //
  // Public API methods
  //

  /**
   * Checks if the user is authenticated. If not, shows a login dialog
   * and returns a promise that resolves only after a successful login.
   * @returns {Promise<UserData>} the authentication status data
   */
  async ensureAuthenticated() {
    /** @type {AuthenticationData} */
    let authData;
    try {
      authData = await this.#client.apiClient.authStatus();
    } catch (error) {
      // Not authenticated, proceed to show login dialog
       authData = await this.showLoginDialog();
    }

    // Only update sessionId if userData contains one (from login), not from status check
    const stateUpdate = { user: authData };
    if (authData.sessionId) {
      // @ts-ignore
      stateUpdate.sessionId = authData.sessionId;
    }

    await this.scheduleStateChange(stateUpdate);

    // Reload file data after authentication to get user-specific files
    try {
      await this.getDependency('filedata').reload({ refresh: true });
      this.#logger.debug('File data reloaded after authentication');
    } catch (error) {
      this.#logger.error('Failed to reload file data after authentication: ' + String(error));
    }

    return authData;
  }

  /**
   * Returns the current user or null if none has been authenticated
   * @returns {UserData|null}
   */
  getUser() {
    return this.state?.user || null;
  }

  /**
   * Shows the login dialog and updates state if login was successful,
   * otherwise shows it again in a loop until correct authentication data is supplied
   * @returns {Promise<AuthenticationData>}
   */
  async showLoginDialog() {
    let authData
    while (true) {
      try {
        authData = await this._showLoginDialog();
        await this.dispatchStateChange({
          sessionId: authData.sessionId,
          user: authData
        });
        break;
      } catch (error) {
        this.#logger.error("Error logging in: " + String(error));
      }
    }
    return authData
  }

  /**
   * Hides the login dialog without logging out
   */
  hideLoginDialog() {
    this.#ui.hide()
  }

  /**
   * Appends an element to the login dialog
   * @param {HTMLElement} element
   */
  appendToLoginDialog(element) {
    this.#ui.insertAdjacentElement('beforeend', element)
  }

  /**
   * Logs the user out
   */
  async logout() {
    setAppReady(false);
    try {
      await this.#client.apiClient.authLogout();
      this.#logger.info('User logged out successfully');
      await this.scheduleStateChange({
        user: null,
        sessionId: null,
        xml: null,
        pdf: null,
        diff: null,
        xpath: null
      });
      // re-login
      await this.showLoginDialog();

      // Reload file data after re-login to get new user's files
      try {
        await this.getDependency('filedata').reload({ refresh: true });
        this.#logger.debug('File data reloaded after logout/re-login');
      } catch (error) {
        this.#logger.error('Failed to reload file data after re-login: ' + String(error));
      }
      setAppReady(true);
    } catch (error) {
      this.#logger.critical('Logout failed:' + error);
    }
  }

  //
  // Private methods
  //

  /**
   * Creates and displays the login dialog for one login attenpt
   * @returns {Promise<AuthenticationData>} A promise that resolves on successful login with 
   * the user data or rejects in case the credentials are wrong
   */
  async _showLoginDialog() {
    // Load and display login message if configured
    const loginMessage = await this.#config.get("application.login-message")
    if (loginMessage) {
      this.#ui.loginMessage.innerHTML = loginMessage;
      this.#ui.loginMessage.style.display = 'block';
    } else {
      this.#ui.loginMessage.innerHTML = '';
      this.#ui.loginMessage.style.display = 'none';
    }

    // the login dialog opens only after the splash screen of the first load has closed
    await hideSplash();

    return new Promise((resolve, reject) => {
      this.#loginForm?.addEventListener('submit', async (event) => {
        event.preventDefault();
        const username = this.#ui.username.value;
        const password = this.#ui.password.value;
        this.#ui.message.textContent = '';
        try {
          const authData = await this.#client.apiClient.authLogin({ username, password });
          this.#logger.info(`Login successful for user: ${authData.username}`);
          this.#ui.hide();
          this.#ui.username.value = "";
          resolve(authData);
        } catch (error) {
          this.#ui.message.textContent = t('authentication:wrong_credentials');
          this.#logger.info('Login failed: ' + String(error))
          reject(error);
        } finally {
          this.#ui.password.value = "";
        }
      }, {once: true});
      this.#ui.show();
    });
  }

  /**
   * Initialize or reinitialize the session activity tracker
   * @private
   */
  async _initializeActivityTracker() {
    // Get session timeout from config
    const sessionTimeout = await this.#config.get('session.timeout');

    // Stop existing tracker if any
    if (this.activityTracker) {
      this.activityTracker.stop();
    }

    // Create new tracker
    this.activityTracker = new SessionActivityTracker({
      sessionTimeout,
      onLogout: async () => {
        this.#logger.info('Session expired due to inactivity. Logging out automatically.');
        await this.logout();
      },
      logger: this.#logger
    });

    this.#logger.debug(`Session activity tracker initialized with ${sessionTimeout}s timeout`);
  }
}

//
// Exports
//

// Export the Plugin class - app.js will create singleton and export API
export default AuthenticationPlugin;