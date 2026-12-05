/**
 * Plugin imports and configuration
 *
 * This file contains all plugin imports and exports for the PDF-TEI-Editor application.
 * It provides the plugins array for registration and individual plugin APIs for backward compatibility.
 */

/**
 * @import {Plugin} from './modules/plugin-base.js'
 * @import {PluginConfig} from './modules/plugin-manager.js'
 */

// class-based plugins (imported via plugin-registry.js)
import {
  AccessControlPlugin,
  AccessTokensPlugin,
  AnnotationGuidePlugin,
  AuthenticationPlugin,
  EditorSyncPlugin,
  BackendPluginsPlugin,
  ClientPlugin,
  ConfigEditorPlugin,
  ConfigPlugin,
  PluginAdminPlugin,
  JobsAdminPlugin,
  DiagnosticsDrawerPlugin,
  SyncPromptPlugin,
  DialogPlugin,
  DocumentActionsPlugin,
  DocumentRulesPlugin,
  ExtractionPlugin,
  OcrPlugin,
  TextCorrectionsPlugin,
  OcrReviewPlugin,
  OcrCorrectionPlugin,
  FiledataPlugin,
  FileSelectionDrawerPlugin,
  FileSelectionPlugin,
  HeartbeatPlugin,
  HelpPlugin,
  InferenceSettingsPlugin,
  InfoPlugin,
  LayoutPlugin,
  LoggerPlugin,
  MoveFilesPlugin,
  PdfViewerPlugin,
  ProgressPlugin,
  JobsPlugin,
  RbacManagerPlugin,
  ServicesPlugin,
  SsePlugin,
  StartPlugin,
  TeiHeaderEditorPlugin,
  DocumentPeoplePlugin,
  TeiToolsPlugin,
  TeiValidationPlugin,
  ToolbarPlugin,
  ToolsPlugin,
  UrlHashStatePlugin,
  UserAccountPlugin,
  ApiKeysPlugin,
  XmlEditorPlugin,
  MergeViewPlugin,
  XmlAnnotationPlugin,
  XpathNavigationPlugin,
  UnitReviewPlugin,
  UnitCommentsPlugin,
  MessagesPlugin,
  BookmarksPlugin,
  XslViewerPlugin,
} from './plugin-registry.js'



/** @type {Array<Plugin|PluginConfig>} */
const plugins = [
  // class-based
  AuthenticationPlugin,
  BackendPluginsPlugin,
  LoggerPlugin,
  UrlHashStatePlugin,
  ClientPlugin,
  ConfigPlugin,
  DialogPlugin,
  ToolbarPlugin,

  // Help plugin (must come before info plugin which depends on it)
  HelpPlugin,

  // Toolbar menu items (order matters - determines menu item order)
  ApiKeysPlugin,       // API Keys
  AccessTokensPlugin,  // Access Tokens (reviewers and admins), below API Keys
  UserAccountPlugin,   // User Profile + Logout (last)

  // Admin menu (admin only, order determines item order within a section)
  FiledataPlugin,      // Data: Garbage Collection
  RbacManagerPlugin,   // Users & access: Manage Access & Projects
  ConfigEditorPlugin,  // System: Configuration Editor
  PluginAdminPlugin,   // System: Manage Plugins
  JobsAdminPlugin,     // System: Jobs

  // Other plugins
  InfoPlugin,          // User Manual (first)
  AnnotationGuidePlugin, // Annotation Guide
  LayoutPlugin,
  PdfViewerPlugin,
  XmlEditorPlugin,
  MergeViewPlugin,        // merge (diff) view buttons in the XML editor toolbar — depends on XmlEditorPlugin
  EditorSyncPlugin,       // "Locate in PDF" toggle button in the PDF viewer statusbar: syncs XML selection and PDF page
  XpathNavigationPlugin,  // node navigation in the XML editor statusbar — depends on XmlEditorPlugin
  XmlAnnotationPlugin,    // annotation mode — depends on XmlEditorPlugin
  UnitReviewPlugin,       // review marks in the XML editor gutter — depends on XmlEditorPlugin
  UnitCommentsPlugin,     // comments on elements, stored stand-off — depends on XmlEditorPlugin
  MessagesPlugin,         // reviews and comments addressed to the user (user menu: Messages)
  BookmarksPlugin,        // private bookmarks on elements of the text (user menu: Bookmarks, below Messages)
  XslViewerPlugin,
  TeiToolsPlugin,
  TeiHeaderEditorPlugin,  // Edit header metadata (fileDesc) from the XML editor toolbar
  DocumentPeoplePlugin,   // People of the document (respStmt), next to Edit header metadata
  FileSelectionPlugin,
  FileSelectionDrawerPlugin,
  DocumentActionsPlugin,
  ServicesPlugin,
  OcrPlugin,              // text recognition (OCR) engines and options dialog, used by ExtractionPlugin
  ExtractionPlugin,
  ToolsPlugin,
  TextCorrectionsPlugin,  // Tools menu — PDF text layer section: write text corrections to the PDF
  OcrReviewPlugin,        // AI tools menu — OCR section: find OCR errors with an LLM
  OcrCorrectionPlugin,    // AI tools menu — OCR section: correct OCR errors of the PDF text layer with an LLM
  InferenceSettingsPlugin, // AI tools menu — Model section (default LLM model picker)
  DocumentRulesPlugin,     // Tools menu — Document rules section (edit prompts/schemas, refresh)
  TeiValidationPlugin,
  DiagnosticsDrawerPlugin, // lists editor diagnostics in a drawer over the PDF viewer
  SyncPromptPlugin,        // asks reviewers to write text changes that put the TEI out of sync with the PDF into it
  MoveFilesPlugin,
  SsePlugin,
  ProgressPlugin,
  JobsPlugin,           // job progress widgets, cancel, resume after reload — depends on ProgressPlugin
  AccessControlPlugin,
  HeartbeatPlugin,
  StartPlugin
]

// Export plugins array as default
export default plugins
