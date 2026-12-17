/**
 * Inference Settings Plugin
 *
 * Generic core plugin exposing the "LLM model to use" that any
 * LLM-consuming plugin can read via getDefaultModel() and fall back to
 * unless it has its own explicit per-call override.
 *
 * Two levels: the installation-wide default, which only admins can set,
 * after confirming (it is stored in the server config, GET/PUT /api/v1/llm/default-model), and a
 * per-session choice any user can make - e.g. when the default is busy -
 * kept in sessionStorage and taking precedence over the default. The server
 * only lists the models the current user may use (for non-admins: free
 * models and the configured default), so every listed model is selectable.
 * Adds an AI tools menu entry ("inference" section, labelled "Model") listing every available provider's models,
 * fetched from GET /api/v1/llm/providers, with a warning icon when a
 * model's live status isn't "available", an eye icon for models that accept images ("vision" capability), and, for admins only, a button that
 * copies the model's full "<provider id>/<model id>" for use in scripts. A star button on every
 * model adds it to or removes it from the user's favorites, which are listed in a "Favorites" group
 * above the provider groups and stored per user on the server (user preference
 * `inference-settings.favorites`, see "Favorites" below). The entry's own label reads
 * "Default Model" until a selection is made, then "<provider>/<model>";
 * selecting a model also toasts a confirmation naming it.
 *
 * Favorites: the group repeats the favorite models' entries (same data attributes, so the selected
 * model is checked in both places) in provider order, followed by favorites the last fetch does not
 * list (provider error, missing key, model removed or not offered to this user). Those are shown
 * greyed out with the label stored when they were added and cannot be selected; they are never
 * removed automatically, only by their star (a removed favorite keeps its entry until the submenu
 * is next opened). The outline star of a non-favorite only shows while
 * its row is hovered (inference-settings.css). A star click toggles the favorite without selecting the model.
 *
 * See docs/history/2026-09/2026-09-24-llm-annotation-review-design.md
 * (Part F) for the design rationale.
 *
 * Refresh on next submenu open: sl-menu-item exposes no public "submenu
 * opened" event, so the submenu is instead refreshed on the parent item's
 * `mouseenter` - close enough to "about to open" to self-correct a stale
 * busy-status or a since-removed provider/model without a dedicated poll.
 *
 * Requests are only made while a session exists (state.sessionId); without
 * one - before login or after logout - _refresh() resets the plugin instead.
 *
 * Startup-blocking and auth timing: start() runs in the first startup phase
 * (`ep.start`, see extension-points.js), before the core awaits the login
 * gate. That means (a) start() must not await its network fetch, or it would stall every app
 * load behind GET /api/v1/llm/providers (which can take up to a real
 * provider's timeout, e.g. ~30s for KISSKI, if unreachable), and (b) the
 * very first _refresh() call happens pre-authentication and typically
 * 401s, which is caught and logged as a warning, leaving _providers empty.
 * onSessionIdChange() - auto-discovered by plugin-base.js's on<Key>Change
 * convention from the `sessionId` state property (state.js) - is what
 * actually (re)populates _providers once a valid session exists.
 */

import { Plugin } from '../../modules/plugin-base.js';
import ep from '../../extension-points.js';
import { notify } from '../../modules/sl-utils.js';
import { userIsAdmin } from '../../modules/acl-utils.js';
import { t } from '../../modules/i18n.js';

const SESSION_MODEL_KEY = 'inference-settings.sessionModel';
const FAVORITES_PREFERENCE_KEY = 'inference-settings.favorites';

/**
 * @import { PluginContext } from '../../modules/plugin-context.js'
 * @import { ToolsMenuContribution } from '../../modules/contributions.js'
 * @import { ProviderResponse, ModelResponse } from '../../modules/api-client-v1.js'
 */

/**
 * A favorite model as stored in the user preference `inference-settings.favorites`. `label` is the
 * "<provider>/<model>" label when it was added, shown while the model is not listed.
 * @typedef {{provider_id: string, model_id: string, label: string}} FavoriteModel
 */

/**
 * A model from the last fetch, as offered by getModels() for a model picker.
 * @typedef {{providerId: string, modelId: string, label: string}} ModelChoice
 */

export class InferenceSettingsPlugin extends Plugin {
  /** @param {PluginContext} context */
  constructor(context) {
    super(context, { name: 'inference-settings', deps: ['client', 'api-keys', 'dialog'] });
  }

  static extensionPoints = [ep.tools.menuItems];

  /**
   * Extension point handler for `ep.tools.menuItems`.
   * Called by ToolsPlugin.start(), after all plugins are installed, to collect the "Default Model" entry of the AI tools menu (Model section).
   * Delegates to {@link InferenceSettingsPlugin#getToolsMenuItems}.
   * @returns {ToolsMenuContribution[]}
   */
  [ep.tools.menuItems]() {
    return this.getToolsMenuItems();
  }

  /**
   * The entries of this plugin in the task menus of the toolbar: the "Default Model" entry of the AI tools menu (Model section).
   * @returns {ToolsMenuContribution[]}
   */
  getToolsMenuItems() {
    return [{ element: this.#createMenuItem(), section: 'inference', order: 0 }];
  }

  get #client() { return this.getDependency('client') }
  get #apiKeys() { return this.getDependency('api-keys') }
  get #dialog() { return this.getDependency('dialog') }

  /**
   * Last successful GET /api/v1/llm/providers result. Empty until the
   * first fetch completes (or forever, if every fetch has failed).
   * @type {Array<ProviderResponse>}
   */
  _providers = [];

  /**
   * The submenu (`sl-menu[slot="submenu"]`) listing providers/models,
   * created once in start() and repopulated by _refresh(). Null until
   * start() has run.
   * @type {HTMLElement|null}
   */
  _submenu = null;

  /**
   * The parent "Default Model" `sl-menu-item`, created once in start().
   * Hidden (via inline `display: none`) whenever a successful fetch
   * reports zero providers, so an installation with no configured LLM
   * providers doesn't show an empty entry. Null until start() has run.
   * @type {HTMLElement|null}
   */
  _menuItem = null;

  /**
   * The text node holding the parent item's own label (created once in
   * start(), before the submenu is appended as a sibling child). Kept
   * separate from the submenu so updating the label via `nodeValue` never
   * touches - or is clobbered by resetting - `_menuItem.textContent`, which
   * would wipe the submenu since it's also a child of `_menuItem`. Null
   * until start() has run.
   * @type {Text|null}
   */
  _labelNode = null;

  /**
   * The in-flight _refresh() promise, or null if no fetch is currently
   * running. Prevents overlapping fetches (e.g. rapid re-hovering) from
   * racing each other.
   * @type {Promise<void>|null}
   */
  _refreshPromise = null;

  /**
   * Set when _refresh() is called while a fetch is already in flight (so
   * that call joined the existing promise instead of starting its own).
   * Once the in-flight fetch settles, a single trailing refresh is fired
   * to make sure the most recent caller's intent (e.g. onSessionIdChange()
   * wanting a freshly-authenticated fetch, called while a stale pre-auth
   * fetch was still pending) isn't silently dropped.
   * @type {boolean}
   */
  _refreshQueued = false;

  /**
   * The installation-wide default set by an admin (from the last fetch),
   * or null if none is set.
   * @type {{providerId: string, modelId: string}|null}
   */
  _configuredDefault = null;

  /**
   * Signature of the data the submenu was last built from (providers,
   * configured default, admin status, favorites); the submenu is only rebuilt when it
   * changes.
   * @type {string}
   */
  _menuSignature = '';

  /**
   * The current user's favorite models (user preference `inference-settings.favorites`), in the
   * order they were added. Empty before the first successful fetch and after logout.
   * @type {Array<FavoriteModel>}
   */
  _favorites = [];

  /**
   * Listeners notified after `_providers` was (re)set.
   * @type {Set<(hasProviders: boolean) => void>}
   */
  _providerListeners = new Set();

  /** @returns {boolean} True if at least one inference provider is configured. */
  hasProviders() {
    return this._providers.length > 0;
  }

  /**
   * Register a listener called with `hasProviders()` whenever the provider
   * list has been refreshed or reset.
   * @param {(hasProviders: boolean) => void} listener
   */
  onProvidersChange(listener) {
    this._providerListeners.add(listener);
  }

  _notifyProvidersChange() {
    this._providerListeners.forEach(fn => fn(this.hasProviders()));
  }

  /** @returns {boolean} True if the current user has the admin role. */
  _isAdmin() {
    return userIsAdmin(this.state?.user ?? null);
  }

  /**
   * The model chosen for this browser session, or null.
   * @returns {{providerId: string, modelId: string}|null}
   */
  _getSessionModel() {
    try {
      const raw = sessionStorage.getItem(SESSION_MODEL_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  /**
   * @param {{providerId: string, modelId: string}|null} value
   */
  _storeSessionModel(value) {
    try {
      if (value) sessionStorage.setItem(SESSION_MODEL_KEY, JSON.stringify(value));
      else sessionStorage.removeItem(SESSION_MODEL_KEY);
    } catch {
      // sessionStorage unavailable: the choice then only lasts until reload
    }
  }

  /**
   * @param {{providerId: string, modelId: string}|null} pair
   * @returns {{providerId: string, modelId: string}|null} pair if it exists in the last fetch, else null
   */
  _validated(pair) {
    if (!pair) return null;
    const provider = this._providers.find(p => p.id === pair.providerId);
    return provider?.models.some(m => m.id === pair.modelId) ? pair : null;
  }

  /**
   * The model to use: this session's choice if there is one, else the
   * admin-configured default, else null. A stored value that no longer
   * matches an available provider/model in the last successful fetch
   * (_providers) is ignored; this can legitimately return null until the
   * first successful _refresh() completes - start() does not await its own
   * fetch (see module doc-comment).
   * @returns {{providerId: string, modelId: string}|null}
   */
  getDefaultModel() {
    return this._validated(this._getSessionModel()) ?? this._validated(this._configuredDefault);
  }

  /**
   * Human-readable "<provider>/<model>" name for a provider/model pair, using
   * the labels from the last fetch. Falls back to the raw ids for a pair that
   * is not (or not yet) in `_providers`.
   * @param {string} providerId
   * @param {string} modelId
   * @returns {string}
   */
  getModelLabel(providerId, modelId) {
    const provider = this._providers.find(p => p.id === providerId);
    const model = provider?.models.find(m => m.id === modelId);
    return `${provider?.label ?? providerId}/${model?.label ?? modelId}`;
  }

  /**
   * The providers of the last fetch with their models (capabilities, `key_source`), for model
   * pickers that filter by capability. Empty until the first successful fetch.
   * @returns {Array<ProviderResponse>}
   */
  getProviders() {
    return this._providers;
  }

  /**
   * Every model from the last fetch, flattened in provider order, for a
   * model picker. Empty until the first successful fetch.
   * @returns {Array<ModelChoice>}
   */
  getModels() {
    return this._providers.flatMap(provider => provider.models.map(model => ({
      providerId: provider.id,
      modelId: model.id,
      label: this.getModelLabel(provider.id, model.id),
    })));
  }

  /**
   * The current user's favorite models, in the order they were added.
   * @returns {Array<ModelChoice>}
   */
  getFavorites() {
    return this._favorites.map(f => ({ providerId: f.provider_id, modelId: f.model_id, label: f.label }));
  }

  /**
   * @param {string} providerId
   * @param {string} modelId
   * @returns {boolean} True if the model is one of the current user's favorites.
   */
  isFavorite(providerId, modelId) {
    return this._favorites.some(f => f.provider_id === providerId && f.model_id === modelId);
  }

  /**
   * Add a model to the current user's favorites, or remove it, and store the list on the server;
   * if storing fails, the previous list is restored. The open submenu is updated in place (see
   * _syncFavoriteInSubmenu()).
   * @param {string} providerId
   * @param {string} modelId
   * @returns {Promise<void>}
   */
  async toggleFavorite(providerId, modelId) {
    const previous = this._favorites;
    this._favorites = this.isFavorite(providerId, modelId)
      ? previous.filter(f => !(f.provider_id === providerId && f.model_id === modelId))
      : [...previous, { provider_id: providerId, model_id: modelId, label: this.getModelLabel(providerId, modelId) }];
    this._syncFavoriteInSubmenu(providerId, modelId);
    try {
      await this.#client.apiClient.userPreferencesSet(FAVORITES_PREFERENCE_KEY, { value: this._favorites });
    } catch (error) {
      this._favorites = previous;
      this._syncFavoriteInSubmenu(providerId, modelId);
      notify(t('inference-settings:save_favorites_failed', { error: error instanceof Error ? error.message : error }), 'danger', 'exclamation-octagon');
    }
  }

  /**
   * Show a changed favorite in the submenu without removing any entry: Shoelace closes an open
   * submenu when the entry under the pointer is removed, so the submenu is not rebuilt. All star
   * buttons of the model are updated. An added favorite gets its entry in the Favorites group (the
   * group is created if needed). A removed favorite keeps its entry, with an outline star, until
   * the submenu is rebuilt the next time it opens (the cleared signature forces that).
   * @param {string} providerId
   * @param {string} modelId
   */
  _syncFavoriteInSubmenu(providerId, modelId) {
    if (!this._submenu) return;
    const favorite = this.isFavorite(providerId, modelId);
    const key = `${providerId}/${modelId}`;
    this._submenu.querySelectorAll('.inference-favorite-toggle').forEach(button => {
      if (/** @type {HTMLElement} */ (button).dataset.favoriteToggle === key) {
        this._setFavoriteButtonState(/** @type {HTMLElement & {name: string, label: string}} */ (button), favorite);
      }
    });
    if (!favorite) {
      this._menuSignature = '';
      return;
    }
    const rows = [...this._submenu.children].filter(el =>
      el.classList.contains('inference-favorite') || el.classList.contains('inference-favorite-unavailable'));
    if (rows.some(el => /** @type {HTMLElement} */ (el).querySelector('.inference-favorite-toggle')?.dataset.favoriteToggle === key)) {
      this._menuSignature = this._signature(this._providers);
      return;
    }
    let divider = this._submenu.querySelector(':scope > .inference-favorites-divider');
    if (!divider) {
      divider = this._buildFavoritesDivider();
      this._submenu.prepend(this._buildFavoritesLabel(), divider);
    }
    const provider = this._providers.find(p => p.id === providerId);
    const model = provider?.models.find(m => m.id === modelId);
    if (!provider || !model) {
      const stored = this._favorites.find(f => f.provider_id === providerId && f.model_id === modelId);
      if (stored) divider.before(this._buildUnavailableFavoriteItem(stored));
    } else {
      // Keep provider order: insert before the entry of the next listed favorite that has one
      const order = this._providers.flatMap(p => p.models.map(m => `${p.id}/${m.id}`));
      const position = order.indexOf(key);
      const next = rows.find(el => {
        const { providerId: p, modelId: m } = /** @type {HTMLElement} */ (el).dataset;
        return el.classList.contains('inference-favorite-unavailable') || order.indexOf(`${p}/${m}`) > position;
      });
      (next ?? divider).before(this._buildModelItem(provider, model, this.getDefaultModel(), true));
    }
    this._menuSignature = this._signature(this._providers);
  }

  /** @returns {HTMLElement} The "Favorites" group label. */
  _buildFavoritesLabel() {
    const label = document.createElement('small');
    label.className = 'inference-favorites-label';
    label.textContent = t('inference-settings:favorites');
    return label;
  }

  /** @returns {HTMLElement} The divider below the Favorites group. */
  _buildFavoritesDivider() {
    const divider = document.createElement('sl-divider');
    divider.className = 'inference-favorites-divider';
    return divider;
  }

  /**
   * Signature of the data the submenu is built from.
   * @param {Array<ProviderResponse>} providers
   * @returns {string}
   */
  _signature(providers) {
    return JSON.stringify([providers, this._configuredDefault, this._isAdmin(), this._favorites]);
  }

  /**
   * Choose the model for this browser session (any user).
   * @param {string} providerId
   * @param {string} modelId
   */
  setSessionModel(providerId, modelId) {
    this._storeSessionModel({ providerId, modelId });
    this._afterSelectionChange();
  }

  /**
   * Set the installation-wide default (admin only; the server enforces it).
   * Clears the caller's own session choice so the new default takes effect.
   * @param {string} providerId
   * @param {string} modelId
   * @returns {Promise<void>}
   */
  async setDefaultModel(providerId, modelId) {
    await this.#client.apiClient.llmUpdateDefaultModel({ provider_id: providerId, model_id: modelId });
    this._configuredDefault = { providerId, modelId };
    this._storeSessionModel(null);
    this._afterSelectionChange();
  }

  /** Refresh the label and checked state after the effective model changed. */
  _afterSelectionChange() {
    this._updateMenuItemLabel();
    if (!this._submenu) return;
    const current = this.getDefaultModel();
    this._submenu.querySelectorAll('sl-menu-item').forEach(el => {
      /** @type {HTMLElement & {checked: boolean}} */ (el).checked =
        !!current && el.dataset.providerId === current.providerId && el.dataset.modelId === current.modelId;
    });
  }

  /**
   * Sync the parent item's own label (its `_labelNode`, not its
   * `textContent` - see that field's doc-comment) to the currently stored
   * default: "Default Model" when nothing is selected, or the currently
   * matching provider/model no longer resolves against the last fetched
   * `_providers` (e.g. it was removed server-side); "<provider>/<model>"
   * otherwise.
   */
  _updateMenuItemLabel() {
    if (!this._labelNode) return;
    const current = this.getDefaultModel();
    if (!current) {
      this._labelNode.nodeValue = t('inference-settings:default_model');
      return;
    }
    const provider = this._providers.find(p => p.id === current.providerId);
    const model = provider?.models.find(m => m.id === current.modelId);
    this._labelNode.nodeValue = provider && model ? `${provider.label}/${model.label}` : t('inference-settings:default_model');
  }

  /**
   * Rebuild the submenu's contents from a provider list: one `<small>`
   * label + one `sl-menu-item[type=checkbox]` per model, checked to match
   * the currently stored default.
   * @param {Array<ProviderResponse>} providers
   */
  _populateSubmenu(providers) {
    this._submenu.innerHTML = '';
    const current = this.getDefaultModel();
    this._appendFavorites(providers, current);
    for (const provider of providers) {
      if (provider.models.length === 0 && !provider.key_required && !provider.error) continue;
      const label = document.createElement('small');
      label.textContent = provider.label;
      this._submenu.appendChild(label);
      if (provider.key_required && provider.secret_service) {
        const item = document.createElement('sl-menu-item');
        item.textContent = t('inference-settings:add_key');
        item.dataset.secretService = provider.secret_service;
        this._submenu.appendChild(item);
      } else if (provider.error) {
        this._submenu.appendChild(this._buildErrorItem(provider));
      }
      for (const model of provider.models) {
        this._submenu.appendChild(this._buildModelItem(provider, model, current));
      }
    }
  }

  /**
   * Append the "Favorites" group: the favorites listed in `providers`, in provider order, then
   * those not listed, greyed out. Nothing when the user has no favorites.
   * @param {Array<ProviderResponse>} providers
   * @param {{providerId: string, modelId: string}|null} current
   */
  _appendFavorites(providers, current) {
    if (this._favorites.length === 0) return;
    this._submenu.appendChild(this._buildFavoritesLabel());
    /** @type {Set<FavoriteModel>} */
    const listed = new Set();
    for (const provider of providers) {
      for (const model of provider.models) {
        const favorite = this._favorites.find(f => f.provider_id === provider.id && f.model_id === model.id);
        if (!favorite) continue;
        listed.add(favorite);
        this._submenu.appendChild(this._buildModelItem(provider, model, current, true));
      }
    }
    for (const favorite of this._favorites) {
      if (!listed.has(favorite)) this._submenu.appendChild(this._buildUnavailableFavoriteItem(favorite));
    }
    this._submenu.appendChild(this._buildFavoritesDivider());
  }

  /**
   * Build the greyed-out entry of a favorite the last fetch does not list. It cannot be selected
   * (no data-provider-id/data-model-id, so _onSelect ignores it); its star removes it.
   * @param {FavoriteModel} favorite
   * @returns {HTMLElement}
   */
  _buildUnavailableFavoriteItem(favorite) {
    const item = document.createElement('sl-menu-item');
    item.classList.add('inference-favorite-unavailable');
    item.setAttribute('aria-disabled', 'true');
    item.title = t('inference-settings:unavailable_favorite');
    item.textContent = favorite.label;
    item.appendChild(this._buildFavoriteButton(favorite.provider_id, favorite.model_id));
    return item;
  }

  /**
   * Build the star button that adds a model to the favorites or removes it. Its click is stopped
   * from reaching the menu, so it does not select the model.
   * @param {string} providerId
   * @param {string} modelId
   * @returns {HTMLElement}
   */
  _buildFavoriteButton(providerId, modelId) {
    const button = /** @type {HTMLElement & {name: string, label: string, slot: string}} */
      (document.createElement('sl-icon-button'));
    button.slot = 'suffix';
    button.classList.add('inference-favorite-toggle');
    this._setFavoriteButtonState(button, this.isFavorite(providerId, modelId));
    button.dataset.favoriteToggle = `${providerId}/${modelId}`;
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      event.preventDefault();
      this.toggleFavorite(providerId, modelId);
    });
    return button;
  }

  /**
   * Show a star button as filled ("Remove from favorites") or outlined ("Add to favorites").
   * @param {HTMLElement & {name: string, label: string}} button
   * @param {boolean} favorite
   */
  _setFavoriteButtonState(button, favorite) {
    // <sl-icon name="star"></sl-icon> <sl-icon name="star-fill"></sl-icon>
    button.name = favorite ? 'star-fill' : 'star';
    button.label = favorite ? t('inference-settings:remove_favorite') : t('inference-settings:add_favorite');
    button.title = button.label;
    button.classList.toggle('is-favorite', favorite);
  }

  /**
   * Build the entry for a provider whose models could not be listed: shows
   * the error and, if the provider uses the user's own key, opens the key
   * dialog when selected (a wrong or undecryptable key is the usual cause).
   * @param {ProviderResponse} provider
   * @returns {HTMLElement}
   */
  _buildErrorItem(provider) {
    const item = /** @type {HTMLElement & {disabled: boolean}} */ (document.createElement('sl-menu-item'));
    item.textContent = provider.secret_service ? t('inference-settings:models_unavailable_key') : t('inference-settings:models_unavailable');
    item.title = provider.error ?? '';
    if (provider.secret_service) {
      item.dataset.secretService = provider.secret_service;
    } else {
      item.disabled = true;
    }
    const icon = /** @type {HTMLElement & {name: string, slot: string}} */ (document.createElement('sl-icon'));
    icon.name = 'exclamation-triangle';
    icon.slot = 'suffix';
    item.appendChild(icon);
    return item;
  }

  /**
   * Build one model's `sl-menu-item[type=checkbox]`. When the model's
   * status isn't "available", attaches a warning tooltip+icon as a
   * `suffix`-slotted child, and an eye icon for models with the "vision"
   * capability - purely informational, never disables the
   * item. `status` is null for providers that don't expose live load
   * data: no icon in that case, silence rather than a false "available"
   * signal.
   * In the Favorites group (`inFavorites`), the provider label follows the model label.
   * @param {ProviderResponse} provider
   * @param {ModelResponse} model
   * @param {{providerId: string, modelId: string}|null} current
   * @param {boolean} [inFavorites]
   * @returns {HTMLElement}
   */
  _buildModelItem(provider, model, current, inFavorites = false) {
    const item = /** @type {HTMLElement & {type: string, checked: boolean}} */
      (document.createElement('sl-menu-item'));
    item.type = 'checkbox';
    item.textContent = model.label;
    if (inFavorites) {
      item.classList.add('inference-favorite');
      const providerLabel = document.createElement('span');
      providerLabel.className = 'inference-favorite-provider';
      providerLabel.textContent = provider.label;
      item.appendChild(providerLabel);
    }
    item.dataset.providerId = provider.id;
    item.dataset.modelId = model.id;
    item.checked = !!current && current.providerId === provider.id && current.modelId === model.id;

    if (model.status && model.status.availability !== 'available') {
      const tooltip = /** @type {HTMLElement & {content: string, slot: string}} */ (document.createElement('sl-tooltip'));
      tooltip.slot = 'suffix';
      const availability = model.status.availability.replaceAll('_', ' ');
      tooltip.content = model.status.detail
        ? t('inference-settings:status_detail', { availability, detail: model.status.detail })
        : t('inference-settings:status', { availability });
      const icon = /** @type {HTMLElement & {name: string}} */ (document.createElement('sl-icon'));
      icon.name = 'exclamation-triangle';
      tooltip.appendChild(icon);
      item.appendChild(tooltip);
    }
    if (model.capabilities?.includes('vision')) {
      const tooltip = /** @type {HTMLElement & {content: string, slot: string}} */ (document.createElement('sl-tooltip'));
      tooltip.slot = 'suffix';
      tooltip.content = t('inference-settings:vision');
      tooltip.innerHTML = '<sl-icon name="eye" data-test-id="inference-model-vision"></sl-icon>';
      item.appendChild(tooltip);
    }
    item.appendChild(this._buildFavoriteButton(provider.id, model.id));
    if (this._isAdmin()) {
      item.appendChild(this._buildCopyButton(`${provider.id}/${model.id}`));
    }
    return item;
  }

  /**
   * Build the admin-only button that copies a model's full
   * "<provider id>/<model id>" - the form scripts such as the auto-annotation
   * probe (`--model`) accept - to the clipboard. Its click is stopped from
   * reaching the menu, so copying does not select the model.
   * @param {string} fullId
   * @returns {HTMLElement}
   */
  _buildCopyButton(fullId) {
    const button = /** @type {HTMLElement & {name: string, label: string, slot: string}} */
      (document.createElement('sl-icon-button'));
    button.name = 'clipboard';
    button.label = t('inference-settings:copy_label', { id: fullId });
    button.title = t('inference-settings:copy_tooltip', { id: fullId });
    button.slot = 'suffix';
    button.classList.add('inference-copy-model-id');
    button.dataset.copyModelId = fullId;
    button.style.fontSize = 'var(--sl-font-size-small)';
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      event.preventDefault();
      this._copyModelId(fullId);
    });
    return button;
  }

  /**
   * @param {string} fullId
   * @returns {Promise<void>}
   */
  async _copyModelId(fullId) {
    try {
      await navigator.clipboard.writeText(fullId);
      notify(t('inference-settings:copied', { id: fullId }), 'success', 'clipboard-check');
    } catch (error) {
      notify(t('inference-settings:copy_failed', { error: error instanceof Error ? error.message : error }), 'danger', 'exclamation-octagon');
    }
  }

  /**
   * Handle `sl-select` on the submenu: admins set the clicked item's
   * provider/model as the installation-wide default, other users choose it
   * for their session; a toast confirms either. A
   * bare item with no data-provider-id/data-model-id (e.g. a future
   * non-model entry) is ignored rather than persisting an incomplete
   * selection or toasting a bogus confirmation.
   * @param {CustomEvent} event
   * @returns {Promise<void>}
   */
  async _onSelect(event) {
    const item = /** @type {HTMLElement} */ (event.detail.item);
    const { providerId, modelId, secretService } = item.dataset;
    if (secretService) {
      const provider = this._providers.find(p => p.secret_service === secretService);
      const message = provider?.error
        ? `${provider.label}: ${provider.error}`
        : t('inference-settings:needs_key', { provider: provider?.label ?? secretService });
      const saved = await this.#apiKeys.show(message, secretService);
      if (saved) await this._refresh();
      return;
    }
    if (!providerId || !modelId) return;
    const provider = this._providers.find(p => p.id === providerId);
    const model = provider?.models.find(m => m.id === modelId);
    const name = provider && model ? `${provider.label}/${model.label}` : `${providerId}/${modelId}`;
    if (!this._isAdmin()) {
      this.setSessionModel(providerId, modelId);
      notify(t('inference-settings:session_model', { name }));
      return;
    }
    if (!await this.#dialog.confirm(t('inference-settings:confirm_default', { name }), t('inference-settings:default_model'))) {
      this._afterSelectionChange();
      return;
    }
    try {
      await this.setDefaultModel(providerId, modelId);
      notify(t('inference-settings:default_set', { name }));
    } catch (error) {
      notify(t('inference-settings:default_failed', { error: error instanceof Error ? error.message : error }), 'danger', 'exclamation-octagon');
    }
  }

  /**
   * Build the "Default Model" item of the AI tools menu (contributed through
   * `ep.tools.menuItems`) and kick off the first provider fetch (not awaited - see module
   * doc-comment on startup-blocking).
   */
  async start() {
    this.#createMenuItem();
    this._refresh();
  }

  /**
   * Build the "Default Model" item and its submenu, once. Called by start() and by the
   * `ep.tools.menuItems` handler, whichever comes first.
   * @returns {HTMLElement}
   */
  #createMenuItem() {
    if (this._menuItem) return this._menuItem;
    const parentItem = document.createElement('sl-menu-item');
    const labelNode = document.createTextNode(t('inference-settings:default_model'));
    parentItem.appendChild(labelNode);
    this._menuItem = parentItem;
    this._labelNode = labelNode;

    const submenu = document.createElement('sl-menu');
    submenu.slot = 'submenu';
    parentItem.appendChild(submenu);
    this._submenu = submenu;

    submenu.addEventListener('sl-select', (event) => this._onSelect(/** @type {CustomEvent} */(event)));
    // No public "submenu opened" event exists on sl-menu-item - see the
    // "Refresh on next submenu open" note in this file's module doc-comment.
    parentItem.addEventListener('mouseenter', () => this._refresh());
    return parentItem;
  }

  /**
   * Re-fetch when the session becomes valid (login) or changes (different
   * user) - the plugin's own start() runs before authentication completes
   * (see module doc-comment), so the very first _refresh() call during
   * start() typically 401s and is silently swallowed; this is what
   * actually populates _providers once the user is authenticated. Not
   * awaited - onStateUpdate.<key> handlers run sequentially under
   * application.js's state-update lock, so awaiting a slow network fetch
   * here would block login/logout the same way start() awaiting it used
   * to block every page load. _refresh() already catches its own errors
   * and never throws.
   */
  onSessionIdChange() {
    this._refresh();
  }

  /** Rebuild the submenu when the user (and thus admin status) changes. */
  onUserChange() {
    this._refresh();
  }

  /**
   * Fetch the current provider/model list and rebuild the submenu. On
   * failure, leaves the previous _providers/submenu state untouched
   * (stale data is more useful than an empty menu) and logs a warning -
   * mirrors backend-plugins.js's discoverPlugins() error handling.
   * Deduplicates concurrent calls: if a fetch is already in flight, this
   * joins that same promise instead of starting a second one - but marks
   * _refreshQueued so that, once the in-flight fetch settles, one trailing
   * refresh is fired automatically. Without this, a call that arrives
   * while a stale fetch is still pending (e.g. onSessionIdChange() firing
   * while start()'s pre-auth request hasn't 401'd yet) would otherwise
   * just observe that stale result instead of getting a fresh one.
   * @returns {Promise<void>}
   */
  async _refresh() {
    if (!this.state?.sessionId) {
      this._resetUnauthenticated();
      return;
    }
    if (this._refreshPromise) {
      this._refreshQueued = true;
      return this._refreshPromise;
    }
    this._refreshPromise = this.#doRefresh();
    try {
      await this._refreshPromise;
    } finally {
      this._refreshPromise = null;
      if (this._refreshQueued) {
        this._refreshQueued = false;
        this._refresh();
      }
    }
  }

  /**
   * No session (before login, after logout): make no request, drop the
   * previous user's data and hide the menu entry.
   * @returns {void}
   */
  _resetUnauthenticated() {
    this._providers = [];
    this._configuredDefault = null;
    this._favorites = [];
    this._menuSignature = '';
    this._storeSessionModel(null);
    if (this._menuItem) this._menuItem.style.display = 'none';
    if (this._submenu) this._submenu.innerHTML = '';
    this._updateMenuItemLabel();
    this._notifyProvidersChange();
  }

  /**
   * Does the actual fetch/rebuild work for _refresh(). Split out so
   * _refresh() can wrap it with the in-flight-promise guard.
   * @returns {Promise<void>}
   */
  async #doRefresh() {
    /** @type {Array<ProviderResponse>} */
    let providers;
    try {
      providers = await this.#client.apiClient.llmProviders();
    } catch (error) {
      console.warn('inference-settings: could not load LLM providers:', error);
      return;
    }
    try {
      const configured = await this.#client.apiClient.llmListDefaultModel();
      this._configuredDefault = configured ? { providerId: configured.provider_id, modelId: configured.model_id } : null;
    } catch (error) {
      console.warn('inference-settings: could not load the default model:', error);
    }
    try {
      const preference = await this.#client.apiClient.userPreferencesGet(FAVORITES_PREFERENCE_KEY);
      this._favorites = Array.isArray(preference?.value) ? preference.value : [];
    } catch (error) {
      console.warn('inference-settings: could not load the favorite models:', error);
    }
    const signature = this._signature(providers);
    const changed = signature !== this._menuSignature;
    this._menuSignature = signature;
    this._providers = providers;
    if (this._menuItem) {
      this._menuItem.style.display = providers.length === 0 ? 'none' : '';
    }
    this._updateMenuItemLabel();
    if (this._submenu && changed) {
      this._populateSubmenu(providers);
    }
    this._notifyProvidersChange();
  }
}

export default InferenceSettingsPlugin;
