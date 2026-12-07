/**
 * Application state management
 * 
 * This file contains the application state definition and initial state object.
 */

/**
 * @import { FileListItem } from './modules/file-data-utils'
 * @import { UserData } from './plugins/authentication'
 */

/**
 * Collection information
 * @typedef {object} CollectionInfo
 * @property {string} id - Unique collection identifier
 * @property {string} name - Display name for the collection
 * @property {string} description - Collection description
 */

/**
 * Project information
 * @typedef {object} ProjectInfo
 * @property {string} id - Unique project identifier
 * @property {string} name - Project display name
 * @property {string} description - Project description
 * @property {string[]} collections - Collection IDs in this project
 * @property {string[]} members - Member usernames
 * @property {boolean} [archived] - Archived projects and their collections are hidden from file selection UIs
 */

/**
 * The application state, which is often passed to the plugin endpoints
 *
 * @typedef {object} ApplicationState
 * @property {string|null} sessionId - The session id of the particular app instance in a browser tab/window
 * @property {string|null} pdf - The document identifier for the PDF file in the viewer
 * @property {string|null} xml - The document identifier for the XML file in the editor
 * @property {string|null} diff - The document identifier for an XML file which is used to create a diff, if any
 * @property {string|null} xpath - The current node of the navigation, as `(path)[n]`: the n-th node, in document order, of all nodes that the navigation expression `path` selects
 * @property {string|null} variant - The variant filter to show only files with matching variant-id
 * @property {boolean} editorReadOnly - Whether the XML editor is read-only
 * @property {boolean} connectionLost - Whether the browser cannot reach the backend server (client-server connectivity)
 * @property {boolean} offline  - Whether the application is in offline mode, i.e. the backend has disconnected
 * @property {UserData|null} user - The currently logged-in user
 * @property {string|null} collection - The collection the current document is in
 * @property {string|null} collectionFilter - The collection filter for the file selection (empty string = all)
 * @property {FileListItem[]|null} fileData - The file data loaded from the server
 * @property {CollectionInfo[]|null} collections - The list of accessible collections
 * @property {string|null} project - ID of the project owning the current collection; null if none
 * @property {ProjectInfo[]|null} projects - All projects accessible to the current user
 * @property {boolean} hasInternet - Whether the backend has internet access
 * @property {boolean} maintenanceMode - Whether the application is in maintenance mode (UI blocked by admin)
 * @property {string|null} view - Active editor view mode; 'annotation' for annotation view, null for raw XML
 * @property {Record<string, any>} ext - Extension object for plugins to store additional state properties
 * @property {ApplicationState|null} previousState - Links to the previous state object
 * @property {string} titleTemplate - Template for the browser tab title, with `{slot}`
 * placeholders. Unresolved/empty slots become empty strings; a resulting empty `()`/`[]`
 * pair is stripped. See `ep.title.updateSlots` and `PageTitlePlugin`.
 */

/**
 * The initial application state
 * @type{ApplicationState}
 */
const initialState = {
  pdf: null,
  xml: null,
  diff: null,
  xpath: null,
  variant: null,
  editorReadOnly: false,
  connectionLost: false,
  sessionId: null,
  user: null,
  collection: null,
  collectionFilter: null,
  fileData: null,
  collections: null,
  project: null,
  projects: null,
  offline: false,
  hasInternet: false,
  maintenanceMode: false,
  view: null,
  ext: {},
  titleTemplate: '{status}{appTitle} ({username})',
  previousState: null
}

export default initialState
export { initialState }