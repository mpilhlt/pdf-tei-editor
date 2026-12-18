/**
 * Errors of backend plugin routes (`/api/plugins/<id>/...`) for the browser: a `detail` with a
 * message code (`user_error()` on the server, #1227) is shown in the user's locale.
 */

import { translateServerMessage } from './i18n.js';

/**
 * @typedef {Error & { statusCode: number, detail: unknown }} PluginApiError
 */

/**
 * The text of an error `detail`: a text as it is, a detail with a `code` as the message of the
 * code in the user's locale (else its English `message`); null for anything else.
 * @param {unknown} detail
 * @returns {string | null}
 */
export function errorDetailText(detail) {
  if (typeof detail === 'string') return detail || null;
  if (detail && typeof detail === 'object' && typeof (/** @type {{code?: unknown}} */ (detail).code) === 'string') {
    return translateServerMessage(/** @type {{code: string, params?: Record<string, any>, message?: string}} */ (detail));
  }
  return null;
}

/**
 * The error of a failed plugin API call, with the text of its `detail` (see errorDetailText()),
 * else the status text. The detail stays on the error, so callers can branch on
 * `error.detail.code`, and `getSecretRequired()` recognizes a 428.
 * @param {unknown} detail - The `detail` of the error response
 * @param {Response} response
 * @returns {PluginApiError}
 */
export function pluginApiError(detail, response) {
  const message = errorDetailText(detail) ?? (response.statusText || `HTTP ${response.status}`);
  const error = /** @type {PluginApiError} */ (new Error(message));
  error.statusCode = response.status;
  error.detail = detail;
  return error;
}
