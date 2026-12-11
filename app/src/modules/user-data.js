/**
 * Types of the logged-in user, shared by plugins, modules and the application state.
 * Kept in a module so that core files and modules do not import types from plugins.
 */

/**
 * @typedef {Object} UserData
 * @property {string} username
 * @property {string} fullname
 * @property {string[]} roles
 */

/**
 * @typedef { UserData & {sessionId: string} } AuthenticationData
 */

export {}
