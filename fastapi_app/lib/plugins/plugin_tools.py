"""
Utility functions for backend plugins 
"""

import logging
import re
from pathlib import Path
from typing import Any, NotRequired, TypedDict

from fastapi_app.config import get_settings


class PluginConfigSpec(TypedDict):
    """Shape of a single entry in a plugin's ``PLUGIN_CONFIG_SPECS`` list."""
    config_key: str
    env_var: str
    default: NotRequired[Any]
    value_type: NotRequired[str]
    allowed_values: NotRequired[list[Any] | None]
    description: NotRequired[str | None]
    masked: NotRequired[bool]

logger = logging.getLogger(__name__)

VENDOR_URLS: dict[str, str] = {
    "jquery": "/third-party/jquery/jquery.min.js",
    "datatables.js": "/third-party/datatables/jquery.dataTables.min.js",
    "datatables.css": "/third-party/datatables/jquery.dataTables.min.css",
}
"""URLs of the third-party libraries the server serves for plugin pages (jQuery 4.1, DataTables 3.1), so that pages work without access to public CDNs. The build copies them from node_modules (``scripts/build/copy-vendor.js``); the paths stay the same when the versions change."""


def get_plugin_config(
    config_key: str,
    env_var: str,
    default: Any = None,
    value_type: str = "string",
    allowed_values: list[Any] | None = None,
    description: str | None = None,
    masked: bool = False,
    value_format: str | None = None,
) -> Any:
    """
    Get plugin configuration value with env var fallback.

    Priority: non-empty config.json value > non-empty environment variable > default.
    An empty string counts as unset in both places.

    If the key does not exist, it is created with the resulting value. A key stored as an empty
    string stays empty, so that the environment variable keeps applying when it is set later;
    a non-empty stored value overrides the environment variable.

    Args:
        config_key: Dot-notation config key (e.g., "plugin.local-sync.enabled")
        env_var: Environment variable name
        default: Default value if neither source has value
        value_type: Type for validation ("string", "boolean", "number", "array")
        allowed_values: Optional list of allowed values stored as key.values metadata
        description: Optional human-readable description stored as key.description metadata
        masked: When True, stores {config_key}.masked = True so the value is hidden in
            the config editor and excluded from the public (pre-auth) config. Any plugin
            that reads credentials from environment variables MUST pass masked=True.
            A masked key without a value is stored as an empty string, so that
            administrators can set it in the config editor.
        value_format: Optional value format stored as key.format metadata and checked when the value
            is set, e.g. "regex-list" (see config_utils.validate_config_format())

    Returns:
        Configuration value

    Example:
        >>> enabled = get_plugin_config(
        ...     "plugin.local-sync.enabled",
        ...     "PLUGIN_LOCAL_SYNC_ENABLED",
        ...     default=False,
        ...     value_type="boolean",
        ...     description="Enable the local sync plugin",
        ... )
    """
    import os
    from fastapi_app.lib.utils.config_utils import get_config

    config = get_config()
    stored = config.get(config_key)
    value = None if stored == "" else stored

    if value is None:
        env_value = os.environ.get(env_var)
        if env_value:
            if value_type == "boolean":
                value = env_value.lower() in ("true", "1", "yes")
            elif value_type == "number":
                value = int(env_value) if env_value.isdigit() else float(env_value)
            elif value_type == "array":
                import json
                value = json.loads(env_value)
            else:
                value = env_value
        else:
            value = default

    # A stored value is kept as it is (an empty one, so that the environment variable keeps
    # applying); a missing key is created with the resulting value. Metadata (description,
    # allowed_values, masked) is always persisted, so re-registration on startup updates it.
    # Only pass masked=True (never False) to avoid overwriting an existing masked=True.
    to_store = value if stored is None else stored
    if to_store is None and masked:
        # Make the unset secret visible (as "not set") in the config editor
        to_store = ""
    if to_store is not None:
        config.set(config_key, to_store, allowed_values=allowed_values, description=description,
                   masked=True if masked else None, value_format=value_format)

    return value


def _extract_sandbox_methods() -> list[dict[str, str]]:
    """
    Extract public method signatures from PluginSandbox class.

    Reads backend-plugin-sandbox.js and parses JSDoc comments and method signatures
    to build a list of available public methods.

    Returns:
        List of dicts with 'name', 'params', and 'doc' keys

    Example return:
        [
            {
                'name': 'openDocument',
                'params': ['stableId'],
                'doc': 'Open a document by updating xml state and closing dialog'
            },
            ...
        ]
    """
    # Find the sandbox module file
    sandbox_file = get_settings().project_root_dir / 'app' / 'src' / 'modules' / 'backend-plugin-sandbox.js'

    if not sandbox_file.exists():
        # Fallback to empty list if file not found
        return []

    content = sandbox_file.read_text(encoding='utf-8')

    methods = []

    # Pattern to match JSDoc comment followed by method definition
    # Matches: /** ... */ async methodName(param1, param2) {
    pattern = r'/\*\*\s*(.*?)\s*\*/\s*(?:async\s+)?(\w+)\s*\((.*?)\)\s*\{'

    for match in re.finditer(pattern, content, re.DOTALL):
        jsdoc = match.group(1)
        method_name = match.group(2)
        params_str = match.group(3)

        # Skip constructor and private methods
        if method_name == 'constructor' or method_name.startswith('_'):
            continue

        # Extract parameter names (ignore types and defaults)
        params = []
        if params_str.strip():
            for param in params_str.split(','):
                param = param.strip()
                # Extract just the name (before = or :)
                param_name = re.split(r'[=:]', param)[0].strip()
                if param_name:
                    params.append(param_name)

        # Extract first line of JSDoc as description
        doc = ''
        for line in jsdoc.split('\n'):
            line = line.strip().lstrip('*').strip()
            # Skip @param, @returns, etc.
            if line and not line.startswith('@'):
                doc = line
                break

        methods.append({
            'name': method_name,
            'params': params,
            'doc': doc
        })

    return methods


I18N_CATALOG_PATH = "/api/v1/i18n/catalogs/"
"""Path of the catalogs of the server and the backend plugins per locale (``fastapi_app/routers/i18n.py``)."""

_I18N_SCRIPT = r"""
  // Translation of plugin pages (#1227, docs/code-assistant/i18n.md): window.pteI18n.
  // The page takes the locale of the application window that opened it (its <html lang>),
  // else the locale last chosen in this browser, else the browser language, and loads the
  // catalogs of the server and the backend plugins (namespaces `server`, `plugin.<id>`) for it,
  // its base language and English. When they are loaded, the elements marked with data-i18n and
  // data-i18n-attr are translated, as in the application, and `pteI18n.ready` resolves. Scripts
  // that translate texts with `pteI18n.t()` await `pteI18n.ready` first.
  (function() {
    const CATALOG_PATH = __I18N_CATALOG_PATH__;
    const FALLBACK = 'en';
    const PLACEHOLDER = /\{\{\s*(\w+)\s*\}\}/g;
    const nativeFetch = window.fetch.bind(window);
    /** @type {Array<Record<string, string>>} catalogs, in order of precedence */
    let catalogs = [];

    /** @returns {string} the requested locale */
    function requestedLocale() {
      try {
        const opener = window.parent !== window ? window.parent : window.opener;
        const lang = opener && opener.document.documentElement.lang;
        if (lang) return lang;
      } catch (e) {
        // not the same origin
      }
      try {
        const cached = window.localStorage.getItem('i18n.locale');
        if (cached) return cached;
      } catch (e) {
        // no storage
      }
      return (navigator.languages && navigator.languages[0]) || navigator.language || FALLBACK;
    }

    /**
     * @param {string} key
     * @returns {string|undefined}
     */
    function lookup(key) {
      for (const catalog of catalogs) {
        if (Object.prototype.hasOwnProperty.call(catalog, key)) return catalog[key];
      }
      return undefined;
    }

    /**
     * @param {string} key
     * @returns {boolean} whether a message exists for the key
     */
    function hasTranslation(key) {
      return lookup(key) !== undefined || lookup(key + '_other') !== undefined;
    }

    /**
     * The message of a key in the page's locale, with `{{name}}` placeholders replaced; a numeric
     * `count` selects the plural form `<key>_<category>`. The key itself if there is no message.
     * @param {string} key
     * @param {Record<string, any>} [params]
     * @returns {string}
     */
    function t(key, params = {}) {
      let message;
      if (typeof params.count === 'number') {
        let category = 'other';
        try {
          category = new Intl.PluralRules(api.locale).select(params.count);
        } catch (e) {
          // unknown locale
        }
        message = lookup(key + '_' + category);
        if (message === undefined) message = lookup(key + '_other');
      }
      if (message === undefined) message = lookup(key);
      if (message === undefined) return key;
      return message.replace(PLACEHOLDER, (all, name) => params[name] === undefined || params[name] === null ? all : String(params[name]));
    }

    /**
     * The text of a message from the server: a string as it is; a message with a code
     * (`{code, params, message}`, fastapi_app/lib/i18n/messages.py) in the page's locale, else its
     * English `message`.
     * @param {string|{code?: string, params?: Record<string, any>, message?: string}|null|undefined} detail
     * @returns {string}
     */
    function translateServerMessage(detail) {
      if (detail && typeof detail === 'object') {
        if (typeof detail.code === 'string') {
          const key = detail.code.indexOf(':') >= 0 ? detail.code : 'server:' + detail.code;
          if (hasTranslation(key)) return t(key, detail.params || {});
        }
        return detail.message || detail.code || '';
      }
      return detail === undefined || detail === null ? '' : String(detail);
    }

    /**
     * Replace the own text of an element and keep its child elements.
     * @param {Element} element
     * @param {string} text
     */
    function setOwnText(element, text) {
      const nodes = Array.from(element.childNodes).filter(node => node.nodeType === 3 && node.nodeValue.trim());
      if (nodes.length === 0) {
        element.append(text);
        return;
      }
      nodes[0].nodeValue = text;
      nodes.slice(1).forEach(node => node.remove());
    }

    /**
     * Translate the elements marked with the data-i18n and data-i18n-attr marks (with the
     * placeholder values of a data-i18n-params JSON object)
     * in an element and its descendants; marked text without a message stays as it is.
     * @param {Element|Document|DocumentFragment} root
     */
    function translateElement(root) {
      const elements = Array.from(root.querySelectorAll('[data-i18n], [data-i18n-attr]'));
      if (root instanceof Element && (root.hasAttribute('data-i18n') || root.hasAttribute('data-i18n-attr'))) elements.unshift(root);
      for (const element of elements) {
        let params = {};
        try { params = JSON.parse(element.getAttribute('data-i18n-params') || '{}') || {}; } catch (error) { params = {}; }
        const textKey = element.getAttribute('data-i18n');
        if (textKey && hasTranslation(textKey)) setOwnText(element, t(textKey, params));
        for (const part of (element.getAttribute('data-i18n-attr') || '').split(';')) {
          const index = part.indexOf('=');
          if (index < 1) continue;
          const name = part.slice(0, index).trim();
          const key = part.slice(index + 1).trim();
          if (name && key && hasTranslation(key)) element.setAttribute(name, t(key, params));
        }
      }
    }

    /**
     * @param {string} locale
     * @returns {Promise<Record<string, string>>}
     */
    async function loadCatalog(locale) {
      try {
        const response = await nativeFetch(CATALOG_PATH + encodeURIComponent(locale));
        return response.ok ? await response.json() : {};
      } catch (e) {
        console.warn('pteI18n: could not load the catalog of ' + locale, e);
        return {};
      }
    }

    /** @returns {Promise<string>} the locale of the page, once its catalogs are loaded and the page is translated */
    async function init() {
      const locale = requestedLocale();
      const chain = [locale, locale.split('-')[0], FALLBACK].filter((code, index, all) => code && all.indexOf(code) === index);
      catalogs = await Promise.all(chain.map(loadCatalog));
      const available = chain.find((code, index) => Object.keys(catalogs[index]).length > 0);
      api.locale = available || FALLBACK;
      if (document.readyState === 'loading') {
        await new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve, { once: true }));
      }
      document.documentElement.lang = api.locale;
      translateElement(document);
      return api.locale;
    }

    const api = { locale: FALLBACK, t, hasTranslation, translateElement, translateServerMessage, ready: null };
    window.pteI18n = api;
    api.ready = init();
  })();
""".replace("__I18N_CATALOG_PATH__", repr(I18N_CATALOG_PATH))


_DIALOG_SCRIPT = r"""
  // Modal dialogs for plugin pages: window.pteDialog.alert/confirm/prompt replace
  // the blocking native alert(), confirm() and prompt(). They are shown in the
  // plugin page itself (a native <dialog>), not in the application window, and
  // also work when the page was not opened from the application.
  (function() {
    const STYLE = `
      dialog.pte-dialog { border: 1px solid #ccc; border-radius: 6px; padding: 0; min-width: 320px; max-width: min(560px, 90vw);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; font-size: 14px;
        color: #222; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.2); }
      dialog.pte-dialog::backdrop { background: rgba(0, 0, 0, 0.35); }
      dialog.pte-dialog form { margin: 0; padding: 16px 20px; }
      dialog.pte-dialog h2 { margin: 0 0 10px; font-size: 16px; font-weight: 600; }
      dialog.pte-dialog .pte-dialog-message { margin: 0 0 14px; white-space: pre-line; overflow-wrap: anywhere; }
      dialog.pte-dialog input { box-sizing: border-box; width: 100%; margin: 0 0 14px; padding: 6px 8px; font: inherit;
        border: 1px solid #bbb; border-radius: 4px; }
      dialog.pte-dialog .pte-dialog-buttons { display: flex; justify-content: flex-end; gap: 8px; }
      dialog.pte-dialog button { padding: 6px 14px; font: inherit; border: 1px solid #bbb; border-radius: 4px; background: #f5f5f5; cursor: pointer; }
      dialog.pte-dialog button[value="ok"] { background: #0069c2; border-color: #0069c2; color: #fff; }
      dialog.pte-dialog button[value="ok"].pte-danger { background: #c62828; border-color: #c62828; }`;

    /**
     * A default text of the dialogs in the page's locale (window.pteI18n), English until the catalogs are loaded.
     * @param {string} name - Key below `server:plugin_page.dialog`
     * @param {string} english
     * @returns {string}
     */
    function text(name, english) {
      const key = 'server:plugin_page.dialog.' + name;
      return window.pteI18n && window.pteI18n.hasTranslation(key) ? window.pteI18n.t(key) : english;
    }

    /**
     * Shows a modal dialog and resolves with the input value ("ok" without input), or null when cancelled.
     * @param {{title: string, message: string, input?: string|null, okLabel?: string, cancel?: boolean, danger?: boolean}} options
     * @returns {Promise<string|null>}
     */
    function show({ title, message, input = null, okLabel = text('ok', 'OK'), cancel = true, danger = false }) {
      if (!document.getElementById('pte-dialog-style')) {
        const style = document.createElement('style');
        style.id = 'pte-dialog-style';
        style.textContent = STYLE;
        document.head.appendChild(style);
      }
      const dialog = document.createElement('dialog');
      dialog.className = 'pte-dialog';
      const form = document.createElement('form');
      form.method = 'dialog';
      const heading = document.createElement('h2');
      heading.textContent = title;
      const messageElement = document.createElement('p');
      messageElement.className = 'pte-dialog-message';
      messageElement.textContent = message;
      form.append(heading, messageElement);
      let field = null;
      if (input !== null) {
        field = document.createElement('input');
        field.type = 'text';
        field.value = input;
        form.append(field);
      }
      const buttons = document.createElement('div');
      buttons.className = 'pte-dialog-buttons';
      if (cancel) {
        const cancelButton = document.createElement('button');
        // not a submit button, so that Enter in the input submits with OK
        cancelButton.type = 'button';
        cancelButton.textContent = text('cancel', 'Cancel');
        cancelButton.addEventListener('click', () => dialog.close('cancel'));
        buttons.append(cancelButton);
      }
      const okButton = document.createElement('button');
      okButton.value = 'ok';
      okButton.textContent = okLabel;
      if (danger) okButton.classList.add('pte-danger');
      buttons.append(okButton);
      form.append(buttons);
      dialog.append(form);
      document.body.appendChild(dialog);
      return new Promise((resolve) => {
        dialog.addEventListener('close', () => {
          dialog.remove();
          if (dialog.returnValue !== 'ok') resolve(null);
          else resolve(field ? field.value : 'ok');
        }, { once: true });
        dialog.showModal();
        (field || okButton).focus();
        if (field) field.select();
      });
    }

    window.pteDialog = {
      /**
       * @param {string} message
       * @param {string} [title]
       * @returns {Promise<void>}
       */
      alert(message, title = text('information', 'Information')) {
        return show({ title, message, cancel: false }).then(() => undefined);
      },
      /**
       * @param {string} message
       * @param {string} [title]
       * @param {{okLabel?: string, danger?: boolean}} [options] - danger shows the OK button in red
       * @returns {Promise<boolean>}
       */
      confirm(message, title = text('confirm', 'Confirm'), { okLabel = text('ok', 'OK'), danger = false } = {}) {
        return show({ title, message, okLabel, danger }).then(result => result !== null);
      },
      /**
       * @param {string} message
       * @param {string} [title]
       * @param {string} [defaultValue]
       * @returns {Promise<string|null>} The entered text, or null when cancelled
       */
      prompt(message, title = text('input', 'Input'), defaultValue = '') {
        return show({ title, message, input: defaultValue });
      }
    };
  })();
"""


_SESSION_HEADER_SCRIPT = r"""
  // Session of the application tab that opened this page. Plugin pages open
  // without the session id in their URL and authenticate with a cookie that
  // belongs to the browser profile (see plugin_window_auth.py). Same-origin
  // fetch() and XMLHttpRequest calls to /api/ get the opening tab's session as
  // X-Session-ID header instead, so that they act for that tab even when
  // another tab has opened a plugin page with a different session since.
  // Navigations, links, downloads and EventSource still use the cookie.
  (function() {
    const SESSION_HEADER = 'X-Session-ID';
    const SESSION_TIMEOUT_MS = 3000;

    const sessionPromise = Promise.race([
      callSandboxMethod('getCurrentState').then(state => (state && state.sessionId) || null),
      new Promise(resolve => setTimeout(() => resolve(null), SESSION_TIMEOUT_MS))
    ]).catch(() => null);

    /** @param {string | URL} url */
    function isApiUrl(url) {
      try {
        const target = new URL(String(url), window.location.href);
        return target.origin === window.location.origin && target.pathname.startsWith('/api/');
      } catch {
        return false;
      }
    }

    const originalFetch = window.fetch;
    window.fetch = async function(input, init) {
      const url = input instanceof Request ? input.url : input;
      if (!isApiUrl(url)) {
        return originalFetch.call(this, input, init);
      }
      const headers = new Headers(input instanceof Request ? input.headers : undefined);
      new Headers(init && init.headers).forEach((value, name) => headers.set(name, value));
      if (!headers.has(SESSION_HEADER)) {
        const sessionId = await sessionPromise;
        if (sessionId) {
          headers.set(SESSION_HEADER, sessionId);
        }
      }
      return originalFetch.call(this, input, { ...init, headers });
    };

    const xhrOpen = XMLHttpRequest.prototype.open;
    const xhrSetRequestHeader = XMLHttpRequest.prototype.setRequestHeader;
    const xhrSend = XMLHttpRequest.prototype.send;

    XMLHttpRequest.prototype.open = function(method, url, ...rest) {
      this._pteApiRequest = isApiUrl(url);
      this._pteHasSession = false;
      return xhrOpen.call(this, method, url, ...rest);
    };

    XMLHttpRequest.prototype.setRequestHeader = function(name, value) {
      if (this._pteApiRequest && String(name).toLowerCase() === SESSION_HEADER.toLowerCase()) {
        this._pteHasSession = true;
      }
      return xhrSetRequestHeader.call(this, name, value);
    };

    XMLHttpRequest.prototype.send = function(body) {
      if (!this._pteApiRequest || this._pteHasSession) {
        return xhrSend.call(this, body);
      }
      sessionPromise.then(sessionId => {
        if (sessionId) {
          xhrSetRequestHeader.call(this, SESSION_HEADER, sessionId);
        }
        xhrSend.call(this, body);
      });
    };
  })();
"""


def generate_sandbox_client_script() -> str:
    """
    Generate JavaScript code that establishes connection with parent window
    and provides sandbox API access.

    Dynamically generates client methods based on PluginSandbox class definition.

    Returns:
        JavaScript code as string to be embedded in <script> tag

    Usage:
        In plugin route handler:

        from fastapi_app.lib.plugins.plugin_tools import generate_sandbox_client_script

        html = f'''
        <html>
        <head>
            <script>{generate_sandbox_client_script()}</script>
        </head>
        <body>
            <button onclick="sandbox.openDocumentAtLine('abc123', 42)">
                Open at line 42
            </button>
        </body>
        </html>
        '''
    """
    # In production, app/src is removed after the frontend build (see Dockerfile),
    # so the source file backing _extract_sandbox_methods() is no longer available.
    # Fall back to the script pre-generated from it at build time (see
    # scripts/build/generate-sandbox-client-script.py) instead of live extraction.
    sandbox_file = get_settings().project_root_dir / 'app' / 'src' / 'modules' / 'backend-plugin-sandbox.js'
    if not sandbox_file.exists():
        cached_script = get_settings().project_root_dir / 'app' / 'dist' / 'sandbox-client.js'
        if cached_script.exists():
            return cached_script.read_text(encoding='utf-8')

    # Extract available methods
    methods = _extract_sandbox_methods()
    if not methods:
        logger.warning("No sandbox methods extracted from PluginSandbox class. "
                       "Sandbox client will have no methods available.")

    # Generate method wrappers
    method_code = []
    for method in methods:
        params_str = ', '.join(method['params'])
        method_code.append(f"""
    /**
     * {method['doc']}
     * @param {{{', '.join(f'{p}' for p in method['params'])}}}
     */
    {method['name']}({params_str}) {{
      return callSandboxMethod('{method['name']}', {params_str});
    }}""")

    methods_js = ',\n'.join(method_code)

    return f"""
// Sandbox client for inter-window communication
// Auto-generated from PluginSandbox class definition
(function() {{
  'use strict';
{_I18N_SCRIPT}
{_DIALOG_SCRIPT}
  // Determine parent window (iframe uses parent, popup uses opener)
  const parentWindow = window.parent !== window ? window.parent : window.opener;

  if (!parentWindow) {{
    console.warn('SandboxClient: No parent window found. Page must be opened from within the application.');
    // Create stub sandbox so callers get a descriptive error instead of "undefined"
    const notAvailable = (method) => () => {{
      throw new Error('Sandbox not available: this page must be opened from within the application (no parent window).');
    }};
    window.sandbox = new Proxy({{}}, {{ get: (_, prop) => notAvailable(prop) }});
    return;
  }}

  let requestId = 0;
  const pendingRequests = new Map();

  // Listen for responses from parent
  window.addEventListener('message', (event) => {{
    if (!event.data || event.data.type !== 'SANDBOX_RESPONSE') {{
      return;
    }}

    const {{ requestId: respId, result, error }} = event.data;
    const pending = pendingRequests.get(respId);

    if (!pending) return;

    pendingRequests.delete(respId);

    if (error) {{
      pending.reject(new Error(error));
    }} else {{
      pending.resolve(result);
    }}
  }});

  /**
   * Call sandbox method in parent window
   * @param {{string}} method - Sandbox method name
   * @param {{...any}} args - Method arguments
   * @returns {{Promise<any>}} Method result
   */
  function callSandboxMethod(method, ...args) {{
    return new Promise((resolve, reject) => {{
      const reqId = requestId++;

      pendingRequests.set(reqId, {{ resolve, reject }});

      // Send command to parent (iframe or opener)
      parentWindow.postMessage({{
        type: 'SANDBOX_COMMAND',
        method,
        args,
        requestId: reqId
      }}, '*');

      // Timeout after 10 seconds
      setTimeout(() => {{
        if (pendingRequests.has(reqId)) {{
          pendingRequests.delete(reqId);
          reject(new Error(`Request timeout: ${{method}}`));
        }}
      }}, 10000);
    }});
  }}

  // Expose sandbox API with dynamically generated methods
  window.sandbox = {{{methods_js}
  }};

  // SSE event forwarding support
  (function() {{
    const sseCallbacks = {{}};

    // Listen for forwarded SSE events from parent
    window.addEventListener('message', (event) => {{
      if (!event.data || event.data.type !== 'SSE_EVENT') return;
      const {{ subscriptionId, data }} = event.data;
      const cbs = sseCallbacks[subscriptionId];
      if (cbs) {{
        cbs.forEach(cb => {{
          try {{ cb(JSON.parse(data)); }} catch {{ cb(data); }}
        }});
      }}
    }});

    // Override subscribeSSE to accept a callback parameter
    const origSubscribe = window.sandbox.subscribeSSE;
    if (origSubscribe) {{
      window.sandbox.subscribeSSE = async function(eventType, callback) {{
        const subId = await origSubscribe.call(window.sandbox, eventType);
        if (!sseCallbacks[subId]) sseCallbacks[subId] = [];
        sseCallbacks[subId].push(callback);
        return subId;
      }};
    }} else {{
      console.error('SandboxClient: subscribeSSE method not available. Sandbox methods may not have been generated correctly.');
    }}

    // Override unsubscribeSSE to clean up local callbacks
    const origUnsubscribe = window.sandbox.unsubscribeSSE;
    if (origUnsubscribe) {{
      window.sandbox.unsubscribeSSE = async function(subscriptionId) {{
        delete sseCallbacks[subscriptionId];
        return origUnsubscribe.call(window.sandbox, subscriptionId);
      }};
    }}
  }})();
{_SESSION_HEADER_SCRIPT}
  console.log('SandboxClient: Connected to parent window');
}})();
""".strip()


def wrap_html_with_sandbox_client(html_content: str) -> str:
    """
    Wrap HTML content with sandbox client script.

    Args:
        html_content: HTML content (can be partial or complete document)

    Returns:
        Complete HTML document with sandbox client script
    """
    script = generate_sandbox_client_script()

    # If already complete document, inject script into head
    if '<html' in html_content.lower():
        # Insert before closing </head> or after <head>
        if '</head>' in html_content:
            return html_content.replace('</head>', f'<script>{script}</script>\n</head>', 1)
        elif '<head>' in html_content:
            return html_content.replace('<head>', f'<head>\n<script>{script}</script>', 1)
        else:
            # No head tag, add it
            return html_content.replace('<html', f'<html>\n<head><script>{script}</script></head>', 1)
    else:
        # Partial HTML, wrap it
        return f"""<!DOCTYPE html>
<html>
<head>
    <meta charset="UTF-8">
    <script>{script}</script>
</head>
<body>
{html_content}
</body>
</html>"""


def load_plugin_html(
    caller_file: str,
    template_name: str,
    inject_sandbox: bool = True,
) -> str:
    """
    Load an HTML template from a plugin's ``static/`` directory.

    If *inject_sandbox* is True, the sandbox client script is injected into
    the ``<head>`` via :func:`wrap_html_with_sandbox_client`.

    Args:
        caller_file: ``__file__`` of the calling module – used to locate the
            plugin's ``static/`` directory.
        template_name: File name inside ``static/`` (e.g. ``"view.html"``).
        inject_sandbox: Inject the sandbox client script (default True).

    Returns:
        HTML string ready to be returned as ``HTMLResponse``.

    Example::

        from fastapi_app.lib.plugins.plugin_tools import load_plugin_html

        @router.get("/view", response_class=HTMLResponse)
        async def view(...):
            html = load_plugin_html(__file__, "view.html")
            return HTMLResponse(content=html)
    """
    plugin_dir = Path(caller_file).resolve().parent
    template_path = plugin_dir / "static" / template_name
    if not template_path.exists():
        raise FileNotFoundError(f"Plugin HTML template not found in 'static/': {template_name}")

    html = template_path.read_text(encoding="utf-8")
    if inject_sandbox:
        html = wrap_html_with_sandbox_client(html)
    return html


def escape_html(text: str) -> str:
    """
    Escape HTML special characters.

    Args:
        text: Text to escape

    Returns:
        Escaped text safe for HTML insertion
    """
    if not text:
        return ""
    return (
        text.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
        .replace("'", "&#x27;")
    )


_OBJECT_KEY_STORAGE_NAMES = re.compile(r'([{,]\s*)(?:localStorage|sessionStorage|indexedDB)(?=\s*:)')
"""A storage name used as an object literal key: after `{` or `,`, before `:`."""


def validate_javascript_content(content: str, filename: str) -> tuple[bool, list[str]]:
    """
    Check frontend extension code against the extension conventions.

    This is a lint, not a security boundary: extensions run with the user's session in the
    editor's origin, and a plugin's Python code runs on the server, so installing a plugin is the
    trust decision. The textual patterns are easy to evade. Matches are reported (server log,
    browser console), and the extension is served anyway; the plugin repositories' tests enforce
    the conventions. Flagged:
    - Network access (fetch, XMLHttpRequest, WebSocket)
    - Dynamic code execution (eval, Function constructor)
    - Dynamic imports
    - Storage access (cookies, localStorage, sessionStorage, indexedDB)

    Args:
        content: JavaScript source code
        filename: Name of the file (for error messages)

    Returns:
        Tuple of (is_valid, list of warning messages)

    Example:
        >>> valid, warnings = validate_javascript_content(code, "my-extension.js")
        >>> if not valid:
        ...     for warning in warnings:
        ...         logger.warning(warning)
    """
    warnings = []

    # Strip comments before checking so JSDoc/TypeScript annotations
    # (e.g. @param {import('...')}) don't trigger false positives.
    # Order matters: block comments first, then line comments.
    code = re.sub(r'/\*.*?\*/', '', content, flags=re.DOTALL)
    code = re.sub(r'^\s*//[^\n]*', '', code, flags=re.MULTILINE)

    # Keys of object literals are names, not storage access, e.g. the
    # `{ sessionStorage: new SessionStorage(...) }` option of the shared llm-findings module
    code = _OBJECT_KEY_STORAGE_NAMES.sub(r'\1_', code)

    # Patterns that indicate potential security issues
    dangerous_patterns = [
        (r'\bfetch\s*\(\s*(?![\'"`]/api/)', 'Network access via fetch() to external URLs'),
        (r'\bXMLHttpRequest\b', 'Network access via XMLHttpRequest'),
        (r'\bWebSocket\b', 'WebSocket connection'),
        (r'\beval\s*\(', 'Dynamic code execution via eval()'),
        (r'\bnew\s+Function\s*\(', 'Dynamic code execution via Function constructor'),
        (r'(?<!@)\bimport\s*\(', 'Dynamic import'),
        (r'\bwindow\s*\.\s*open\s*\(', 'Opening new windows'),
        (r'\blocation\s*\.\s*href\s*=', 'Navigation/redirect'),
        (r'\bdocument\s*\.\s*cookie\b', 'Cookie access'),
        (r'\blocalStorage\b', 'localStorage access'),
        (r'\bsessionStorage\b', 'sessionStorage access'),
        (r'\bindexedDB\b', 'IndexedDB access'),
    ]

    for pattern, description in dangerous_patterns:
        if re.search(pattern, code):
            warnings.append(f"{filename}: {description} detected")

    return (len(warnings) == 0, warnings)


def generate_datatable_page(
    title: str,
    headers: list[str],
    rows: list[list[str]],
    table_id: str = "dataTable",
    page_length: int = 25,
    default_sort_col: int = 0,
    default_sort_dir: str = "desc",
    enable_sandbox_client: bool = True,
    custom_css: str = "",
    custom_js: str = "",
    extra_content_before_table: str = "",
    title_key: str | None = None,
    header_keys: list[str | None] | None = None,
) -> str:
    """
    Generate a complete HTML page with a DataTables-powered table.

    Args:
        title: Page title
        headers: List of column headers
        rows: List of rows, each row is a list of cell values (can include HTML)
        table_id: HTML ID for the table element
        page_length: Number of rows per page
        default_sort_col: Column index to sort by default
        default_sort_dir: Sort direction ("asc" or "desc")
        enable_sandbox_client: Include sandbox client script for inter-window communication
        custom_css: Additional CSS to include in <style> tag
        custom_js: Additional JavaScript to run after DataTable initialization
        extra_content_before_table: Additional HTML content to insert before the table
        title_key: Catalog key of the title (``plugin.<id>:<key>``); the page shows its message in
            the user's locale, ``title`` until the catalogs are loaded and where the key is missing
        header_keys: Catalog keys of the column headers, in the order of ``headers``; None for a
            header that is not translated

    With the sandbox client, the marks are translated and the DataTables texts (search, paging,
    entry counts) taken from the catalog (``server:plugin_page.datatable.*``) before the table is set
    up, so ``custom_js`` runs after the translation.

    Returns:
        Complete HTML document as string
    """
    # Generate table rows HTML
    rows_html = []
    for row in rows:
        cells = "".join(f"<td>{cell}</td>" for cell in row)
        rows_html.append(f"<tr>{cells}</tr>")

    # Build DataTable initialization options
    datatable_options = {
        "order": [[default_sort_col, default_sort_dir]],
        "pageLength": page_length,
        "language": {
            "search": "Search:",
            "lengthMenu": "Show _MENU_ entries",
            "info": "Showing _START_ to _END_ of _TOTAL_ entries"
        }
    }

    import json
    datatable_options_json = json.dumps(datatable_options)

    def i18n_mark(key: str | None) -> str:
        return f' data-i18n="{escape_html(key)}"' if key else ""

    keys = header_keys or []
    header_cells = "".join(
        f"<th{i18n_mark(keys[i] if i < len(keys) else None)}>{escape_html(h)}</th>" for i, h in enumerate(headers)
    )

    # Generate sandbox client script if requested
    sandbox_script = ""
    if enable_sandbox_client:
        sandbox_script = f"<script>{generate_sandbox_client_script()}</script>"

    # Build complete HTML
    html = f"""<!DOCTYPE html>
<html>
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title{i18n_mark(title_key)}>{escape_html(title)}</title>

    {sandbox_script}

    <!-- DataTables CSS -->
    <link rel="stylesheet" href="{VENDOR_URLS['datatables.css']}">

    <style>
        body {{
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
            margin: 20px;
            background-color: #fff;
        }}
        h1 {{
            margin-bottom: 20px;
            color: #333;
        }}
        #{table_id} {{
            font-size: 0.9em;
            width: 100%;
        }}
        #{table_id} thead th {{
            background-color: #f5f5f5;
            font-weight: 600;
        }}
        #{table_id} tbody tr:nth-child(even) {{
            background-color: #f9f9f9;
        }}
        #{table_id} tbody tr:hover {{
            background-color: #f0f0f0;
        }}
        .dt-container .dt-paging .dt-paging-button {{
            padding: 0.3em 0.8em;
        }}
        {custom_css}
    </style>
</head>
<body>
    <h1{i18n_mark(title_key)}>{escape_html(title)}</h1>

    {extra_content_before_table}

    <table id="{table_id}" class="display stripe hover">
        <thead>
            <tr>
                {header_cells}
            </tr>
        </thead>
        <tbody>
            {''.join(rows_html)}
        </tbody>
    </table>

    <!-- jQuery (required for DataTables) -->
    <script src="{VENDOR_URLS['jquery']}"></script>

    <!-- DataTables JS -->
    <script src="{VENDOR_URLS['datatables.js']}"></script>

    <script>
        $(document).ready(function() {{
            var options = {datatable_options_json};
            var i18n = window.pteI18n;
            // translate the marks and the DataTables texts before DataTables wraps the headers
            (i18n ? i18n.ready.catch(function() {{}}) : Promise.resolve()).then(function() {{
                if (i18n) {{
                    ['search', 'lengthMenu', 'info', 'infoEmpty', 'infoFiltered', 'zeroRecords', 'emptyTable'].forEach(function(name) {{
                        var key = 'server:plugin_page.datatable.' + name;
                        if (i18n.hasTranslation(key)) options.language[name] = i18n.t(key);
                    }});
                }}
                var table = $('#{table_id}').DataTable(options);
                console.log('DataTable initialized');

                {custom_js}
            }});
        }});
    </script>
</body>
</html>"""

    return html
