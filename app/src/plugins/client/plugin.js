/**
 * Client of the FastAPI backend: the only place in the frontend where REST routes are written out.
 *
 * `getDependency('client')` returns {@link api}: `apiClient` has one typed method per `/api/v1`
 * route (`app/src/modules/api-client-v1.js`); the helpers here cover what `callApi` cannot,
 * because it parses every response as JSON: file URLs and content, export downloads, the event
 * stream URL and file uploads. See docs/code-assistant/api-client.md.
 */

/**
 * @typedef {object} ErrorResponse
 * @property {string} error
 */

/**
 * @import { ApplicationState } from '../../state.js'
 * @import { PluginContext } from '../../modules/plugin-context.js'
 * @import { LockedDetail, UploadResponse } from '../../modules/api-client-v1.js'
 */

import Plugin from '../../modules/plugin-base.js';
import { ApiClientV1 } from '../../modules/api-client-v1.js';
import { t, translateServerMessage } from '../../modules/i18n.js';
import { localizeSecretRequired } from '../../modules/secret-required.js';

/**
 * Parent class for all API errors
 * @extends {Error}
 * @property {string} message - The error message
 * @property {number} statusCode - The HTTP status code associated with the error, defaults to 400
 * @property {any} [detail] - The structured `detail` of the response, if the server sent an object
 */
class ApiError extends Error {
  /**
   * @param {string} message - The error message
   * @param {number} statusCode - The HTTP status code associated with the error, defaults to 400
   * @param {any} [detail] - The structured `detail` of the response, if the server sent an object
   */  
  constructor(message, statusCode = 400, detail = undefined) {
    super(message);
    this.name = "ApiError";
    this.statusCode = statusCode;
    this.detail = detail;
  }
}

/**
 * Error indicating that a resource is locked
 * @extends {ApiError}
 */
class LockedError extends ApiError {
  /**
   * @param {string} message - The error message
   * @param {number} statusCode - The HTTP status code associated with the error, defaults to 423
   * @param {LockedDetail} [detail] - Who holds the lock, if the server said so (acquire_lock)
   */    
  constructor(message, statusCode = 423, detail = undefined) {
    super(message, statusCode, detail);
    this.name = "LockedError";
    /** @type {LockedDetail|undefined} */
    this.detail = detail;
  }
}

/**
 * Error indicating server-side connection issues, such as timeouts or unreachable endpoints.
 * @extends {ApiError}
 */
class ConnectionError extends ApiError {
  /**
   * @param {string} message - The error message
   * @param {number} statusCode - The HTTP status code associated with the error, defaults to 504
   */    
  constructor(message, statusCode = 504) {
    super(message);
    this.name = "ConnectError";
    this.statusCode = statusCode;
  }
}

/**
 * Error indicating an unexpected server-side error.
 * @extends {Error}
 * @property {number} statusCode - The HTTP status code associated with the error, defaults to 500
 * @property {string} name - The name of the error, defaults to "ApiError"
 * @property {string} message - The error message
 */
class ServerError extends Error {
  /**
   * @param {string} message - The error message
   * @param {number} statusCode - The HTTP status code associated with the error, defaults to 500
   */    
  constructor(message, statusCode = 500) {
    super(message);
    this.name = "ServerError";
    this.statusCode = statusCode;
  }
}

// Current sessionId stored locally for API requests (updated when state changes)
/** @type {string|null} */
let sessionId = null;
/** @type {number|null} */
let lastHttpStatus = null;

const api_base_url = '/api/v1';
const upload_route = api_base_url + '/files/upload'

// Create singleton API client instance using the callApi function
const apiClient = new ApiClientV1(callApi);

/**
 * Keeps the session id of API requests in step with the application state; `getApi()` returns
 * the {@link api} object.
 */
class ClientPlugin extends Plugin {
  /** @param {PluginContext} context */
  constructor(context) {
    super(context, {
      name: 'client',
      deps: ['logger']
    });
  }

  /** @param {ApplicationState} initialState */
  async install(initialState) {
    await super.install(initialState);
    if (initialState.sessionId) {
      sessionId = initialState.sessionId;
      this.getDependency('logger').debug(`Initialized session id from initial state: ${sessionId}`);
    }
  }

  /**
   * Sync sessionId early (step 2 of updateState), before other plugins' onStateUpdate
   * handlers fire API requests that require a valid session header.
   * @param {ApplicationState} state
   */
  updateInternalState(state) {
    if (state.sessionId !== sessionId) {
      sessionId = state.sessionId;
      this.getDependency('logger').debug(`Setting session id to ${sessionId}`);
    }
  }

  /**
   * Returns the module-level api object so getDependency('client') returns it
   * rather than the Plugin instance.
   */
  getApi() {
    return api;
  }
}

export default ClientPlugin;

/**
 * Create the error for a response whose body is not JSON. Such responses come from a reverse
 * proxy or web server in front of the application, typically an HTML error page.
 *
 * Gateway errors (502-504) of GET requests become a {@link ConnectionError}, which `callApi`
 * retries. Other requests are not retried, since the server may still be processing them.
 *
 * @param {Response} response - The response
 * @param {string} method - The HTTP method of the request
 * @returns {ApiError|ServerError}
 */
function nonJsonResponseError(response, method) {
  const status = `${response.status}${response.statusText ? ' ' + response.statusText : ''}`
  if (response.status === 504) {
    return method === 'GET' ? new ConnectionError(t('client:error.timeout', { status }), 504) : new ServerError(t('client:error.timeout_may_run', { status }), 504)
  }
  if (response.status === 502 || response.status === 503) {
    const message = t('client:error.unavailable', { status })
    return method === 'GET' ? new ConnectionError(message, response.status) : new ServerError(message, response.status)
  }
  if (response.ok) {
    return new ServerError(t('client:error.invalid_response', { status }), response.status)
  }
  if (response.status >= 400 && response.status < 500) {
    return new ApiError(t('client:error.request_failed', { status }), response.status)
  }
  return new ServerError(t('client:error.server_error', { status }), response.status)
}

/**
 * A generic function to make API requests against the application backend.
 * Expects a JSON response which is an arbitrary value in case of success or a 
 * `{errror: "Error message"}` object in case of an error handled by the API methods. 
 *
 * @param {string} endpoint - The API endpoint to call.
 * @param {string} method - The HTTP method to use (e.g., 'GET', 'POST').
 * @param {object|null} body - The request body (optional).  Will be stringified to JSON.
 * @param {Number} [retryAttempts] - The number of retry attempts after a timeout
 * @param {Record<string, string>} [headers] - Additional request headers, e.g. `Idempotency-Key`
 * @returns {Promise<any>} - A promise that resolves to the response data,
 *                           or rejects with an error message if the request fails.
 */
async function callApi(endpoint, method = 'GET', body = null, retryAttempts = 3, headers = {}) {
  // If endpoint already starts with /api, use it directly (skip api_base_url prefix)
  let url = endpoint.startsWith('/api') ? endpoint : `${api_base_url}${endpoint}`;
  /** @type {RequestInit} */
  const options = {
    method,
    headers: {
      'X-Session-ID': sessionId || '',
      ...headers,
    }
  };

  // Handle request body based on method and content type
  if (body !== null && body !== undefined) {
    if (method === 'GET') {
      // GET requests: convert body to query string
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(body)) {
        if (value !== null && value !== undefined) {
          params.append(key, String(value));
        }
      }
      const queryString = params.toString();
      if (queryString) {
        url += (url.includes('?') ? '&' : '?') + queryString;
      }
    } else if (body instanceof FormData) {
      // FormData (file uploads) - don't stringify or set Content-Type
      options.body = body;
      // Don't set Content-Type header - browser will set it with boundary
    } else {
      // POST/PUT/PATCH/DELETE with JSON body
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(body);
    }
  }
  // else: no body (valid for GET without params, DELETE without body, etc.)

  // function to send the request which can be repeatedly called in case of a timeout
  const sendRequest = async () => {

    // send request
    const response = await fetch(url, options);

    // save the last  HTTP status code for later use   
    lastHttpStatus = response.status

    // 204 No Content (e.g. saving a job step) has no body
    if (response.status === 204) {
      return null
    }

    let result;
    try {
      result = await response.json()
    } catch (jsonError) {
      // a reverse proxy in front of the server answers errors such as "504 Gateway Time-out" with an HTML page
      throw nonJsonResponseError(response, method)
    }

    // Check for all 2XX success status codes (200, 201, 204, etc.)
    if (response.ok) {
      return result
    }

    // handle error responses
    let message = result.detail
    // structured errors ({code, message, ...}) keep the object for callers that react to the code;
    // the message is shown in the user's locale if the code has a translation (see i18n.js). A detail
    // whose `code` is a condition for callers (e.g. 'locked') names the message in `message_code`.
    let detail = (message && typeof message === 'object' && !Array.isArray(message)) ? message : undefined
    // the service of an "API key required" detail is named in the user's locale, in the message and the prompt
    if (detail?.code === 'secret_required') detail = localizeSecretRequired(detail)
    if (detail) {
      const code = typeof detail.message_code === 'string' ? detail.message_code : detail.code
      message = typeof code === 'string' ? translateServerMessage({ code, params: detail.params, message: detail.message }) : (detail.message || JSON.stringify(detail))
    }

    // FastAPI validation errors (422) return detail as an array of error objects
    if (response.status === 422 && Array.isArray(message)) {
      // Format validation errors into readable messages
      const errorMessages = message.map(err => {
        const field = err.loc ? err.loc.slice(1).join('.') : 'unknown'
        return `${field}: ${err.msg}`
      })
      message = t('client:error.validation', { errors: errorMessages.join(', ') })
    }

    // handle app-specific error types
    switch (response.status) {
      case 423:
        throw new LockedError(message, 423, detail)
      case 504:
        // Timeout
        throw new ConnectionError(message)
      default:
        // other 4XX errors
        if (response.status && String(response.status)[0] === '4') {
          throw new ApiError(message, response.status, detail);
        }
        throw new ServerError(message, response.status);
    }
  }

  let error;
  do {
    try {
      // return the non-error result
      return await sendRequest()
    } catch (e) {
      error = e
      if (error instanceof ConnectionError) {
        // retry in case of ConnectionError
        LoggerPlugin.getInstance().warn(`Connection error: ${String(error)}. ${retryAttempts} retries remainig..`)
        // wait one second
        await new Promise(resolve => setTimeout(resolve, 1000))
      } else {
        // throw the error
        break;
      }
    }
  } while (retryAttempts-- > 0);

  throw error
}


/**
 * @typedef {object} ValidationError
 * @property {number} line
 * @property {number} column
 * @property {string} message
 */

/**
 * Uploads a file selected by the user to a specified URL using `fetch()`.
 *
 * @param {string} uploadUrl - The URL to which the file will be uploaded.
 * @param {object} [options={}] - Optional configuration options.
 * @param {string} [options.method='POST'] - The HTTP method to use for the upload.
 * @param {string} [options.fieldName='file'] - The name of the form field for the file.
 * @param {object} [options.headers={}] - Additional headers to include in the request.
 * @param {function} [options.onProgress] - A callback function to handle upload progress events.
 *    The function receives a progress event object as an argument.
 * @param {string} [options.accept='.pdf, .xml'] - The accepted file types for the file input.
 *    This is a string that will be set as the `accept` attribute of the file
 * @returns {Promise<UploadResponse & { originalFilename: string }>} - A Promise that resolves with the
 *    json-deserialized result of the upload, with the key "originalFilename" added (the name of the
 *    selected file), or rejects with an error.
 * @throws {Error} If the upload fails or if no file is selected.
 * @example
 * // Async/Await example (requires an async function context):
 * async function myUploadFunction() {
 *   try {
 *     const response = await uploadFile('https://example.com/upload', {
 *       fieldName: 'my_file',
 *       headers: {
 *         'X-Custom-Header': 'value'
 *       },
 *       onProgress: (event) => {
 *         if (event.lengthComputable) {
 *           const percentComplete = (event.loaded / event.total) * 100;
 *           logger.info(`Uploaded: ${percentComplete.toFixed(2)}%`);
 *         } else {
 *           logger.info("Total size is unknown");
 *         }
 *       } 
 *     });
 *
 *     if (response.ok) {
 *       const data = await response.json();
 *       logger.info('Upload successful:', data);
 *     } else {
 *       throw new Error(`Upload failed: ${response.status} ${response.statusText}`);
 *     }
 *   } catch (error) {
 *     console.error('Error uploading file:', error);
 *   }
 * }
 */
export async function uploadFile(uploadUrl = upload_route, options = {}) {
  return new Promise((resolve, reject) => {
    const {
      method = 'POST',
      fieldName = 'file',
      headers = {},
      onProgress,
      accept = '.pdf, .xml'
    } = options;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      if (!file) {
        reject(new Error('No file selected.'));
        return;
      }
      const formData = new FormData();
      console.debug("Uploading file:", file.name, "to", uploadUrl);
      formData.append(fieldName, file);
      const fetchOptions = {
        method: method,
        body: formData,
        headers: {
          ...headers,
          'X-Session-ID': sessionId || ''
        }
      };
      try {
        const response = await fetch(uploadUrl, fetchOptions);
        if (!response.ok) {
          reject(new Error(`HTTP error! Status: ${response.status}`));
          return;
        }
        let result = await response.json()
        if (typeof result !== 'object' || !result) {
          reject(new Error("Invalid response format, expected an object"));
          return;
        }
        // Ensure the result contains the original filename
        if (!result.originalFilename) {
          result.originalFilename = file.name; //   Fallback to the input file name
        }
        resolve(result);
      } catch (error) {
        reject(error);
      }
    });

    // Programmatically trigger the file chooser dialog.  Crucially, this must be initiated from a user action,
    // such as a button click, to work correctly in most browsers. Directly calling input.click() on page
    // load will generally be blocked.
    input.click();
  });
}

/**
 * Backend plugin endpoint definition
 * @typedef {Object} BackendPluginEndpoint
 * @property {string} name - Endpoint method name
 * @property {string} label - Display label for menu item
 * @property {string} [description] - Optional description shown as tooltip
 * @property {string[]} state_params - Required frontend state fields to pass as parameters
 * @property {string} [icon] - Optional Shoelace/Bootstrap icon name shown as the menu item's prefix icon
 * @property {boolean} [url_openable] - If true, the endpoint can be opened from a link (`#plugin=<plugin-id>/<name>`)
 * @property {string} [category] - Section of the toolbar's task menus, overriding the plugin's category (see `SECTIONS` in tools.js); `upload` makes the endpoint an upload method in the menu of the upload split button instead
 * @property {Record<string, any>} [image_upload] - With category `upload`: settings of the "Document from images" dialog that the upload method opens instead of executing the endpoint (`variant`, `extractor`, `extractor_options`, `ocr`, `label_scheme`, `doc_id_field`, `title`, `description`)
 */

/**
 * A backend plugin, as listed by `apiClient.plugins()`
 * @typedef {Object} BackendPlugin
 * @property {string} id - Plugin identifier
 * @property {string} name - Plugin display name
 * @property {string} description - Plugin description
 * @property {string} category - Plugin category
 * @property {string} version - Plugin version
 * @property {BackendPluginEndpoint[]} [endpoints] - Optional menu endpoint definitions
 */

/**
 * Returns the URL at which the backend serves the content of a file. Use it only for consumers that
 * load a document from a URL themselves, such as the PDF viewer (PDF.js loads PDFs in range requests)
 * or the XML editor; otherwise use {@link getFileContent}.
 * @param {string} documentId - stable_id or full hash of the file
 * @returns {string} The URL of the file content
 */
function getFileUrl(documentId) {
  return `${api_base_url}/files/${encodeURIComponent(documentId)}`;
}

/**
 * Downloads the content of a file as a `Blob`, with the session of this tab. A plain link to
 * {@link getFileUrl} cannot be used for downloads: navigations send no `X-Session-ID` header.
 * @param {string} documentId - stable_id or full hash of the file
 * @param {{print?: boolean}} [options] - `print`: a copy of a PDF for printing, with the document ID
 *   and the page label below each page (`GET /api/v1/files/{id}/print`)
 * @returns {Promise<Blob>} The file content
 * @throws {ApiError} If the server refuses the request or the file does not exist
 */
async function downloadFile(documentId, { print = false } = {}) {
  const response = await fetch(print ? `${getFileUrl(documentId)}/print` : getFileUrl(documentId), {
    headers: { 'X-Session-ID': sessionId || '' }
  });
  lastHttpStatus = response.status;
  if (!response.ok) {
    let message = t('client:error.download_file', { id: documentId, status: response.status });
    try {
      const errorData = await response.json();
      if (errorData.detail) message = errorData.detail;
    } catch { /* not JSON */ }
    throw new ApiError(message, response.status);
  }
  return response.blob();
}

/**
 * Fetches the text content of a file (e.g. a TEI document), bypassing the HTTP cache.
 * @param {string} documentId - stable_id or full hash of the file
 * @returns {Promise<string>} The file content
 * @throws {ApiError} If the server refuses the request or the file does not exist
 */
async function getFileContent(documentId) {
  const response = await fetch(getFileUrl(documentId), {
    cache: 'no-store',
    headers: { 'X-Session-ID': sessionId || '' }
  });
  lastHttpStatus = response.status;
  if (!response.ok) {
    throw new ApiError(t('client:error.load_file', { id: documentId, status: response.status }), response.status);
  }
  return response.text();
}

/**
 * Returns a URL of the server-sent event stream of the current session, for an `EventSource`,
 * which cannot send the session id as a header. The URL carries a single-use stream token instead
 * of the session id, so call this again for every connection, including reconnects.
 * @returns {Promise<string>} The URL of the event stream
 */
async function getEventStreamUrl() {
  const { token } = await apiClient.sseToken();
  return `${api_base_url}/sse/subscribe?stream_token=${encodeURIComponent(token)}`;
}

/**
 * Returns a URL of the job event stream (`/api/v1/jobs/events`) of the current session, for an
 * `EventSource`. Like {@link getEventStreamUrl}, it carries a single-use stream token.
 * @param {Record<string, string>} [params] - Further query parameters, e.g. `{ mine: 'true' }`
 * @returns {Promise<string>} The URL of the job event stream
 */
async function getJobEventsUrl(params = {}) {
  const { token } = await apiClient.sseToken();
  const query = new URLSearchParams({ ...params, stream_token: token });
  return `${api_base_url}/jobs/events?${query}`;
}

/**
 * Downloads the zip archive of an export. For the statistics of the export (without download),
 * use `apiClient.export()`.
 * @param {Object} params - Query parameters of `apiClient.export()`, without `download`
 * @returns {Promise<Blob>} The zip archive
 * @throws {ApiError} If the server refuses the export
 */
async function downloadExport(params) {
  const query = new URLSearchParams({ download: 'true' });
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined) query.append(key, String(value));
  }
  const response = await fetch(`${api_base_url}/export?${query}`, {
    headers: { 'X-Session-ID': sessionId || '' }
  });
  lastHttpStatus = response.status;
  if (!response.ok) {
    let message = t('client:error.download', { status: response.statusText });
    try {
      const errorData = await response.json();
      if (errorData.detail) message = errorData.detail;
    } catch { /* not JSON */ }
    throw new ApiError(message, response.status);
  }
  return response.blob();
}

const api = {
  get lastHttpStatus() { return lastHttpStatus; },
  ApiError,
  LockedError,
  ConnectionError,
  ServerError,
  get apiClient() { return apiClient; },
  callApi,
  uploadFile,
  getFileUrl,
  downloadFile,
  getFileContent,
  getEventStreamUrl,
  getJobEventsUrl,
  downloadExport
};
