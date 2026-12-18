/**
 * User account management plugin - provides user menu with profile editing
 */

/**
 * @import { ApplicationState } from '../../state.js'
 * @import { PluginContext } from '../../modules/plugin-context.js'
 * @import { userProfileDialogPart } from './user-profile-dialog.types.js'
 * @import { userMenuItemsPart } from './user-menu-items.types.js'
 */

import { registerTemplate, createSingleFromTemplate, createFromTemplate } from '../../modules/ui-system.js';
import Plugin from '../../modules/plugin-base.js';
import ep from '../../extension-points.js';
import { notify } from '../../modules/sl-utils.js';
import { t } from '../../modules/i18n.js';

// Register templates
await registerTemplate('user-profile-dialog', new URL('./user-profile-dialog.html', import.meta.url));
await registerTemplate('user-menu-items', new URL('./user-menu-items.html', import.meta.url));

class UserAccountPlugin extends Plugin {
  /**
   * @param {PluginContext} context
   */
  constructor(context) {
    super(context, {
      name: 'user-account',
      deps: ['client', 'authentication', 'toolbar', 'logger']
    });
  }

  static extensionPoints = [ep.toolbar.menuItems];

  /**
   * Extension point handler for `ep.toolbar.menuItems`.
   * Called by ToolbarPlugin during start() to collect this plugin's toolbar menu contributions:
   * the user's name at the top of the "user" section, "User Profile" at the top of the "account"
   * section and "Logout" in the "session" section.
   * @returns {Array<{element: HTMLElement, section: string, order: number}>}
   */
  [ep.toolbar.menuItems]() {
    return [
      { element: this.#menuUi.userFullnameMenuItem, section: 'user', order: 0 },
      { element: this.#menuUi.profileMenuItem, section: 'account', order: 0 },
      { element: this.#menuUi.logoutMenuItem, section: 'session', order: 0 }
    ]
  }

  get #logger() { return this.getDependency('logger') }
  get #client()  { return this.getDependency('client') }

  /** @type {import('../../ui.js').SlDialog & userProfileDialogPart} */
  #dialogUi = null

  /** @type {HTMLElement & userMenuItemsPart} */
  #menuUi = null

  /**
   * @param {ApplicationState} initialState
   */
  async install(initialState) {
    await super.install(initialState);
    this.#logger.debug(`Installing plugin "${this.name}"`);

    const dialog = createSingleFromTemplate('user-profile-dialog', document.body);
    this.#dialogUi = this.createUi(dialog);

    this.#dialogUi.addEventListener('sl-request-close', (event) => {
      if (event.detail.source === 'overlay') {
        event.preventDefault();
      }
    });

    const container = document.createElement('div');
    createFromTemplate('user-menu-items', container);
    this.#menuUi = this.createUi(container);

    this.#menuUi.profileMenuItem.addEventListener('click', () => this.showProfileDialog());
    this.#menuUi.logoutMenuItem.addEventListener('click', () => this.logout());

    this._setupFormHandlers();
    this._updateUserFullname(initialState.user);
  }

  async start() {
    this.#logger.debug(`Starting plugin "${this.name}"`);
  }

  /**
   * @param {ApplicationState['user']} user
   */
  onUserChange(user) {
    this.getDependency('toolbar').setMenuButtonDisabled(user === null);
    this._updateUserFullname(user);
  }

  /**
   * @param {ApplicationState['user']} user
   */
  _updateUserFullname(user) {
    this.#menuUi.userFullnameMenuItem.textContent = user?.fullname || '';
  }

  async showProfileDialog() {
    const user = this.state?.user;
    if (!user) {
      this.#logger.error('No user logged in');
      return;
    }

    this.#dialogUi.profileForm.fullnameInput.value = user.fullname || '';
    this.#dialogUi.profileForm.emailInput.value = user.email || '';
    this.#dialogUi.profileForm.passwordInput.value = '';
    this.#dialogUi.profileForm.repeatPasswordInput.value = '';
    this.#dialogUi.profileForm.errorMessage.style.display = 'none';

    this.#dialogUi.show();
  }

  async logout() {
    await this.getDependency('authentication').logout();
  }

  _setupFormHandlers() {
    this.#dialogUi.cancelBtn.addEventListener('click', () => {
      this.#dialogUi.hide();
    });

    this.#dialogUi.saveBtn.addEventListener('click', async () => {
      await this._saveProfile();
    });

    this.#dialogUi.profileForm.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        this._saveProfile();
      }
    });
  }

  async _saveProfile() {
    const fullname = this.#dialogUi.profileForm.fullnameInput.value.trim();
    const email = this.#dialogUi.profileForm.emailInput.value.trim();
    const password = this.#dialogUi.profileForm.passwordInput.value;
    const repeatPassword = this.#dialogUi.profileForm.repeatPasswordInput.value;

    if (password || repeatPassword) {
      if (password !== repeatPassword) {
        this.#dialogUi.profileForm.errorMessage.textContent = t('user-account:profile.password_mismatch');
        this.#dialogUi.profileForm.errorMessage.style.display = 'block';
        return;
      }
      if (password.length < 6) {
        this.#dialogUi.profileForm.errorMessage.textContent = t('user-account:profile.password_too_short', { count: 6 });
        this.#dialogUi.profileForm.errorMessage.style.display = 'block';
        return;
      }
    }

    this.#dialogUi.profileForm.errorMessage.style.display = 'none';

    const updateData = { fullname, email };
    if (password) {
      updateData.password = password;
    }

    try {
      const updatedUser = await this.#client.apiClient.usersMeProfile(updateData);

      await this.dispatchStateChange({
        user: {
          username: updatedUser.username,
          fullname: updatedUser.fullname,
          email: updatedUser.email,
          roles: updatedUser.roles
        }
      });

      notify(t('user-account:profile.updated'), 'success', 'check-circle');
      this.#dialogUi.hide();
      this.#logger.info('User profile updated successfully');
    } catch (error) {
      this.#logger.error('Error updating profile: ' + String(error));
      this.#dialogUi.profileForm.errorMessage.textContent = t('user-account:profile.update_failed', { error: String(error) });
      this.#dialogUi.profileForm.errorMessage.style.display = 'block';
    }
  }
}

export default UserAccountPlugin;
