/**
 * Hand-maintained API client for PDF-TEI Editor API v1.
 *
 * One method per `/api/v1/...` operation, mirroring the FastAPI router's path,
 * request body, and response model. When you add, remove, or change a route in
 * `fastapi_app/routers/*.py`, add or update the matching method here in the same
 * change — read the route and its Pydantic models directly, do not guess.
 *
 * Upload (multipart/form-data) and SSE (text/event-stream) endpoints are
 * intentionally excluded; call `callApi`/`EventSource` directly for those, as
 * documented in docs/code-assistant/api-client.md. So is the zip download
 * `GET /ocr/training-lines`, which only `scripts/dev/tesseract-lines.py` uses.
 */

// Type Definitions
/**
 * @typedef {Object} AccessControlModeResponse
 * @property {string} mode
 * @property {string} default_visibility
 * @property {string} default_editability
 */

/**
 * @typedef {Object} AcquireLockRequest
 * @property {string} file_id
 * @property {boolean=} take_over - Take the lock over if another session of the same user holds it;
 *   that session receives a `lockTakenOver` event
 */

/**
 * @typedef {Object} AnnotateRequest
 * @property {string} stable_id
 * @property {string} xpath
 * @property {string} annotator_id
 */

/**
 * @typedef {Object} AnnotationGuideInfo
 * @property {Array<string>} variant_ids - The variant identifier(s) this guide applies to; "*" means every variant
 * @property {string=} category - The rule category this guide belongs to (e.g. "primary"); not every extractor plugin populates this
 * @property {string} type - The content type: 'html' or 'markdown'
 * @property {string} url - The URL to fetch the guide from
 */

/**
 * @typedef {Object} AnnotationTagAttribute
 * @property {string} name - XML attribute name
 * @property {Array<string>=} values - Allowed values; if None, a free-text input is shown
 * @property {boolean=} required - Whether this attribute must always be present; if False, the properties popup offers a way to clear it once set
 */

/**
 * @typedef {Object} AnnotationTagDef
 * @property {string} tag - XML element name (e.g. 'bibl')
 * @property {string} label - Chip label; always the bare tag name
 * @property {string} color - CSS colour for this tag's badge and underline
 * @property {Array<AnnotationTagAttribute>=} attributes - Attributes shown in the properties popup for an already-tagged element
 * @property {Array<AnnotationTagVariant>=} variants - Attribute-value dropdown options for the split-button chip; empty if the tag has no enumerated attributes
 * @property {boolean=} bareAllowed - Whether clicking the chip body (as opposed to only the dropdown) inserts the bare tag with no attributes
 * @property {string=} description - Tooltip text for the chip itself
 * @property {Array<string>=} childTags - Tag names that may be nested inside this element rather than splitting it
 * @property {boolean=} empty - Element without content (e.g. gap, pb): shown as a clickable badge for its attributes, but not offered in the palette for wrapping text
 * @property {boolean=} readOnly - Display-only element (e.g. text): shown as a badge, but not editable, not offered in the palette and without coloring of its content, so that its children are displayed as top-level elements
 */

/**
 * @typedef {Object} AnnotationTagVariant
 * @property {Object<string, any>} attrs - Attribute name/value pairs applied when this variant is chosen
 * @property {string=} description - Tooltip text for this specific variant
 */

/**
 * @typedef {Object} ArtifactModel
 * @property {string} id
 * @property {string} filename
 * @property {string} file_type
 * @property {string} label
 * @property {number} file_size
 * @property {string} created_at
 * @property {string} updated_at
 * @property {string=} created_by
 * @property {string=} variant
 * @property {number=} version
 * @property {boolean} is_gold_standard
 * @property {string=} status
 * @property {boolean} is_locked
 * @property {Object<string, any>=} access_control
 * @property {string=} parent_id - Stable ID of the version this file was copied from
 * @property {boolean=} is_frozen - True if a version was copied from this file (read-only history)
 * @property {('verified'|'unrevised_edits'|'broken_link'|'altered'|'unverifiable')|null=} verification - State of the revision hash chain of a TEI version (#207)
 * @property {string|null=} pdf_id - Stable ID of the PDF the file is attached to (#944)
 */

/**
 * @typedef {Object} AvailablePlugin
 * @property {string} id
 * @property {string} repository - GitHub repository (owner/repo)
 * @property {string} description
 * @property {string=} readme_url - Link to the plugin's README
 * @property {string} index_version - Version listed in the repository's pte-plugins.json
 * @property {string=} latest_version - Version of the newest installable release
 * @property {string=} latest_tag
 * @property {Array<string>} versions - Versions of all installable releases, newest first
 * @property {string=} installed_version
 * @property {string=} installed_source - "site" (installed in the plugin manager), "external", "builtin" or null
 * @property {Array<string>} requires - Ids of the plugins it requires
 * @property {Array<string>} unmet_requirements - Python requirements that prevent a runtime install; the plugin must be installed with uv sync
 * @property {Array<string>} install_packages - Missing Python requirements that are installed with the plugin (PTE_PLUGIN_INSTALL_DEPENDENCIES)
 * @property {boolean} trusted - Whether the repository belongs to a trusted owner (PTE_PLUGIN_TRUSTED_OWNERS)
 * @property {boolean} compatible
 * @property {string=} incompatible_reason
 * @property {boolean} installable
 * @property {boolean} update_available
 */

/**
 * @typedef {Object} AvailablePluginsResponse
 * @property {Array<AvailablePlugin>} plugins
 * @property {Object<string, string>} errors - Error messages by repository that could not be read
 * @property {number} fetched_at
 * @property {Array<string>} trusted_owners
 * @property {boolean} trusted_only
 */

/**
 * @typedef {Object} AutocompleteDataRequest
 * @property {string} xml_string - XML document containing schema reference
 * @property {boolean=} invalidate_cache - Whether to invalidate cache and re-download schema
 */

/**
 * @typedef {Object} AutocompleteDataResponse
 * @property {Object<string, any>} data - CodeMirror autocomplete map with element definitions
 */

/**
 * @typedef {Object} TeiHeaderStructureRequest
 * @property {string} xml_string - XML document to resolve the governing schema from
 */

/**
 * @typedef {Object} ChildCardinality
 * @property {boolean} required
 * @property {boolean} repeatable
 */

/**
 * @typedef {Object} TeiHeaderAttribute
 * @property {string} name
 * @property {Array<string>=} values
 * @property {boolean} required
 */

/**
 * @typedef {Object} TeiHeaderTagDefinition
 * @property {string=} description
 * @property {Array<string>} children
 * @property {Array<TeiHeaderAttribute>} attributes
 * @property {Object<string, ChildCardinality>} childCardinality
 */

/**
 * @typedef {Object} TeiHeaderStructureResponse
 * @property {Array<string>} roots
 * @property {Object<string, TeiHeaderTagDefinition>} tags
 */

/**
 * @typedef {Object} Body_import_files_api_v1_import_post
 * @property {string} file - Zip archive containing files to import
 */

/**
 * @typedef {Object} Body_upload_file_api_v1_files_upload_post
 * @property {string=} collection_id
 * @property {string} file
 */

/**
 * @typedef {Object} CascadeRequiredResponse
 * @property {string} detail
 * @property {Array<string>} affected
 * @property {string} direction
 */

/**
 * @typedef {Object} ChangeRequest
 * @property {boolean=} cascade
 */

/**
 * @typedef {Object} ChangeResult
 * @property {Object<string, any>} changed
 * @property {Object<string, any>} errors
 * @property {boolean} reload_required
 * @property {number} generation
 */

/**
 * @typedef {Object} CheckLockRequest
 * @property {string} file_id
 */

/**
 * `detail` of the 423 response of `filesAcquireLock`: who holds the lock
 * @typedef {Object} LockedDetail
 * @property {'locked'} code
 * @property {'user'|'own_session'|'process'} holder - A session of another (or an unknown) user,
 *   another session of the requesting user, or a non-session holder such as a background job
 * @property {string=} username - The user holding the lock, if `holder` is 'user' or 'own_session'
 * @property {string} message - Notice to show to the user, in English
 * @property {string=} message_code - Message code of the notice, which the client translates
 * @property {Object<string, string|number|boolean|null>=} params - Parameters of the message
 */

/**
 * @typedef {Object} CheckLockResponse
 * @property {boolean} is_locked
 * @property {string=} locked_by
 */

/**
 * @typedef {Object} Collection
 * @property {string} id - Unique collection identifier
 * @property {string} name - Display name for the collection
 * @property {string=} description - Collection description
 * @property {string=} owner - Username of the collection owner
 */

/**
 * @typedef {Object} CollectionDeleteResponse
 * @property {boolean} success - Whether deletion was successful
 * @property {string} collection_id - ID of the deleted collection
 * @property {number} files_updated - Number of files updated (collection removed)
 * @property {number} files_deleted - Number of files marked as deleted
 */

/**
 * @typedef {Object} RenameRequest
 * @property {string} new_id - The new id
 */

/**
 * @typedef {Object} RenameResponse
 * @property {string} old_id - The previous id
 * @property {string} new_id - The new id
 * @property {Record<string, number>} changes - Number of changed records per data store
 */

/**
 * @typedef {Object} CollectionFileItem
 * @property {string} filename - Original filename
 * @property {string} stable_id - Stable file identifier
 * @property {string} file_type - File type (pdf, tei, etc.)
 */

/**
 * @typedef {Object} CollectionFilesResponse
 * @property {string} collection_id - Collection identifier
 * @property {Array<CollectionFileItem>} files - List of files in collection
 */

/**
 * @typedef {Object} CollectionDeleteResponse
 * @property {boolean} success - Whether deletion was successful
 * @property {string} collection_id - ID of the deleted collection
 * @property {number} files_updated - Number of files updated (collection removed)
 * @property {number} files_deleted - Number of files marked as deleted
 */

/**
 * @typedef {Object} ImportResponse
 * @property {number} files_imported - Number of imported files
 * @property {number} files_skipped - Number of skipped files
 * @property {Array<any>=} errors - Errors of files that could not be imported
 */

/**
 * @typedef {Object} ConfigMetadataResponse
 * @property {string} key
 * @property {string=} type
 * @property {Array<any>=} values
 * @property {string=} description
 * @property {boolean=} masked
 * @property {string=} format
 */

/**
 * @typedef {Object} ConfigSetRequest
 * @property {string} key
 * @property {any} value
 * @property {string=} value_type
 * @property {Array<any>=} allowed_values
 * @property {string=} description
 * @property {boolean=} masked
 * @property {string=} value_format
 */

/**
 * @typedef {Object} ConfigSetResponse
 * @property {string} result
 */

/**
 * @typedef {Object} ConfigDeleteResponse
 * @property {string} result
 */

/**
 * @typedef {Object} CopyFilesRequest
 * @property {string} pdf_id
 * @property {string} destination_collection
 */

/**
 * @typedef {Object} CopyFilesResponse
 * @property {string} new_pdf_id
 */

/**
 * @typedef {Object} CreateGroupRequest
 * @property {string} id - Unique group identifier
 * @property {string} name - Group display name
 * @property {string=} description - Group description
 * @property {Array<string>=} collections - List of collection IDs
 * @property {boolean=} archived - Archived projects and their collections are hidden from file selection UIs
 */

/**
 * @typedef {Object} CreateOverrideRequest
 * @property {string} kind
 * @property {string} fragment_url
 * @property {string=} note
 * @property {string=} text
 */

/**
 * @typedef {Object} CreateProjectRequest
 * @property {string} id
 * @property {string} name
 * @property {string=} description
 * @property {Array<string>=} members
 * @property {Array<string>=} collections
 * @property {boolean=} archived
 */

/**
 * @typedef {Object} CreateRoleRequest
 * @property {string} id - Unique role identifier
 * @property {string} roleName - Role display name
 * @property {string=} description - Role description
 */

/**
 * @typedef {Object} CreateUserRequest
 * @property {string} username - Unique username
 * @property {string} password - User password (will be hashed server-side)
 * @property {string=} fullname - User's full name
 * @property {string=} email - User's email address
 * @property {Array<string>=} roles - List of user roles
 * @property {Array<string>=} groups - List of groups
 */

/**
 * @typedef {Object} DefaultModelResponse
 * @property {string} provider_id
 * @property {string} model_id
 */

/**
 * @typedef {Object} DeleteFilesRequest
 * @property {Array<string>} files
 */

/**
 * @typedef {Object} DeleteFilesResponse
 * @property {string} result
 */

/**
 * @typedef {Object} DeleteHistoryRequest
 * @property {string} file_id - Stable ID or hash of the version to delete
 * @property {boolean=} dry_run - Only return the files that would be deleted
 */

/**
 * @typedef {Object} DeleteHistoryResponse
 * @property {Array<string>} files - Stable IDs, the version first, then its ancestors
 * @property {boolean} deleted - False for a dry run
 */

/**
 * @typedef {Object} DocumentGroupModel
 * @property {string} doc_id
 * @property {Array<string>} collections
 * @property {Object<string, any>} doc_metadata
 * @property {FileItemModel} source - The canonical PDF of the document (#944), or the primary XML
 * @property {Array<ArtifactModel>} artifacts
 * @property {Array<FileItemModel>=} pdfs - All PDFs of the document, oldest first (#944)
 */

/**
 * @typedef {Object} DocumentPermissionsModel
 * @property {string} stable_id
 * @property {string} visibility
 * @property {string} editability
 * @property {string} owner
 * @property {string} created_at
 * @property {string} updated_at
 */

/**
 * @typedef {Object} ExecuteRequest
 * @property {string} endpoint
 * @property {Object<string, any>} params
 */

/**
 * @typedef {Object} ExecuteResponse
 * @property {boolean} success
 * @property {any} result
 */

/**
 * @typedef {Object} LaunchTokenResponse
 * @property {string} token
 * @property {number} expires_in
 */

/**
 * @typedef {string|boolean|number} OcrOptionValue
 */

/**
 * @typedef {Object} StreamTokenResponse
 * @property {string} token
 * @property {number} expires_in
 */

/**
 * A message for the user that the client translates (`fastapi_app/lib/i18n/messages.py`), see `translateServerMessage()`
 * @typedef {Object} UserMessage
 * @property {string} code - Catalog key; without ':' a key of the 'server' namespace
 * @property {Object<string, string|number|boolean|null>} params - Values of the placeholders
 * @property {string} message - The message in English
 */

/**
 * @typedef {Object} OcrOptionInfo
 * @property {'string'|'boolean'|'integer'} type - Value type; a 'string' option with 'options' is a choice
 * @property {string|null=} label - Field label
 * @property {string|null=} description - Help text
 * @property {Array<string>|null=} options - Allowed values of a 'string' option
 * @property {OcrOptionValue|null=} default - Default value
 * @property {Object<string, string>=} valueLabels - Labels of the values of a choice in the active locale (set by the `ocr` plugin, not sent by the server)
 */

/**
 * @typedef {Object} OcrEngineInfo
 * @property {string} id - Unique identifier of the engine
 * @property {string} name - Human-readable name
 * @property {string} description - Short description
 * @property {Array<string>} languages - Supported languages as normalized BCP 47 codes
 * @property {Array<string>} default_languages - Languages used when none are given
 * @property {Object<string, OcrOptionInfo>} options - Parameters apart from the languages
 * @property {string|null=} i18n_prefix - Prefix of the catalog keys that translate the texts of the engine: `<prefix>.name`, `.description`, `.options.<option>.label`, `.description`, `.values.<value>`
 */

/**
 * Request to correct the OCR errors of the text layer of a stored PDF with an LLM
 * @typedef {Object} OcrLlmCorrectionRequest
 * @property {string} stable_id - stable_id of the PDF
 * @property {string} provider_id - Id of the LLM provider
 * @property {string} model_id - Id of the model
 * @property {string[]=} languages - Languages of the document as BCP 47 codes; if empty, those of the last OCR run of the PDF
 */

/**
 * @typedef {Object} OcrRequest
 * @property {string} stable_id - stable_id of the PDF
 * @property {string} engine - Id of the OCR engine
 * @property {Array<string>=} languages - Languages of the document as BCP 47 codes; the engine default if empty
 * @property {Object<string, OcrOptionValue>=} options - Engine parameters
 * @property {boolean=} rebuild - The user explicitly asked to recreate the text layer: a digital text layer is replaced even if it looks fine
 * @property {boolean=} llm_correction - Let an LLM correct OCR errors of the new text layer before the PDF is stored; requires provider_id and model_id
 * @property {string|null=} provider_id - Id of the LLM provider of the correction pass
 * @property {string|null=} model_id - Id of the model of the correction pass
 */

/**
 * @typedef {Object} OcrLlmCorrection
 * @property {number} page - Page index (0-based)
 * @property {string} old - Text of the text layer before the correction
 * @property {string} new - Corrected text
 * @property {string} rationale - Why the text is an OCR error
 */

/**
 * @typedef {'skip'|'redo'|'force'|'vectorize'} OcrMethod
 */

/**
 * @typedef {Object} OcrRecord
 * @property {string} engine - Id of the engine that was used
 * @property {Array<string>} languages - Languages that were used
 * @property {string} applied_at - ISO timestamp
 * @property {string} applied_by - Username
 * @property {OcrMethod=} method - How the text layer was created, if the engine reports it
 * @property {string=} fallback_reason - Why the engine fell back from the preferred method
 * @property {Array<string>=} models - Recognition models used, if the engine reports them (e.g. `deu`, `best/deu`)
 */

/**
 * @typedef {Object} TextQualityReport
 * @property {'missing'|'poor'|'good'} status - 'missing': no usable text layer, 'poor': text layer of bad quality, 'good': no problems found
 * @property {string} summary - One-sentence description of the result
 * @property {Array<string>} reasons - Problems that were found
 * @property {number} page_count - Number of pages in the PDF
 * @property {number} pages_analyzed - Number of pages that were analyzed
 * @property {number} pages_without_text - Analyzed pages without a text layer
 * @property {number} image_only_pages - Analyzed pages that contain images but no text
 * @property {number} ocr_layer_pages - Analyzed pages with invisible text (an existing OCR layer)
 * @property {number} char_count - Number of non-whitespace characters found
 * @property {number} garbled_char_ratio - Share of garbled characters
 * @property {number|null=} plausible_word_ratio - Share of tokens that look like words or numbers
 * @property {string|null=} language - Language detected in the text layer
 * @property {number|null=} language_confidence - Confidence of the language detection (0-1)
 * @property {boolean=} layout_checked - Whether the text layer was compared with the words recognized on sample page images
 * @property {number|null=} layout_text_match - Share of recognized words that match the text layer (0-1)
 * @property {number|null=} layout_position_match - Share of matching words at the same place in the text layer (0-1)
 * @property {number|null=} layout_order_agreement - Share of matching words in the same order in the text layer (0-1)
 * @property {OcrRecord|null=} ocr_applied - Record of a previous OCR run by this application
 */

/**
 * @typedef {Object} OcrResponse
 * @property {string} stable_id - stable_id of the PDF that holds the result: a new PDF of the document if the content changed (#944), else the source
 * @property {string} source_stable_id - stable_id of the PDF the run started from; it is not changed
 * @property {boolean} changed - Whether a new PDF was created
 * @property {string|null=} message - Message of the engine, if any
 * @property {Array<UserMessage>=} message_parts - The message as sentences that the client translates
 * @property {OcrMethod|null=} method - How the text layer was created, if the engine reports it
 * @property {string|null=} fallback_reason - Why the engine fell back from the preferred method
 * @property {TextQualityReport} quality - Text layer quality after OCR
 * @property {Array<OcrLlmCorrection>=} llm_corrections - Corrections made by the LLM correction pass, if it was requested
 * @property {string|null=} llm_correction_error - Why the LLM correction pass stopped or failed; the OCR result is kept
 * @property {boolean=} llm_correction_cancelled - Whether the user cancelled the LLM correction pass; the OCR result was stored before it started and is kept
 */

/**
 * Request to preview or write the text corrections of a TEI document into the PDF's OCR text layer
 * @typedef {Object} TextCorrectionsRequest
 * @property {string} stable_id - stable_id of the TEI document
 * @property {boolean=} skip_unwritable - Write the corrections even though some differences cannot be written (they are skipped)
 * @property {string|null=} job_id - Id of a client job (type `ocr.text-corrections`) of the user that the request runs as: it reports its steps to the job, and the job's cancel makes the request fail with 409 `{code: 'cancelled'}`
 * @property {Array<number>|null=} pages - Only the corrections on these pages (0-based page indices of the PDF, see OcrReviewPlanResponse.pages). Writing them updates the given version instead of creating a new one
 */

/**
 * Request for the number of page windows of the LLM review of OCR errors
 * @typedef {Object} OcrReviewPlanRequest
 * @property {string} stable_id - stable_id of the TEI document (zone document with a line layout)
 * @property {string} xml - Current, possibly unsaved XML content of the document
 * @property {string|null=} scope - Raw XML of a node of `xml` to review instead of the whole text
 */

/**
 * The number of page windows the review needs
 * @typedef {Object} OcrReviewPlanResponse
 * @property {number} window_count - Number of windows; request each `window_index` below it in turn
 * @property {Array<number>=} pages - The pages of the windows (0-based page indices of the PDF); with a scope, the pages the node lies on
 * @property {Array<Array<number>>=} windows - The pages of each window (0-based page indices of the PDF)
 */

/**
 * Request to review one page window of a TEI document for OCR errors with an LLM
 * @typedef {Object} OcrReviewRequest
 * @property {string} stable_id - stable_id of the TEI document (zone document with a line layout)
 * @property {string} xml - Current, possibly unsaved XML content of the document
 * @property {string} provider_id - Id of the LLM provider
 * @property {string} model_id - Id of the model
 * @property {number=} window_index - Index of the page window to review (0-based, default 0)
 * @property {number|null=} page - Review only this page of the window (0-based within the window), e.g. after the whole window failed
 * @property {string|null=} scope - Raw XML of a node of `xml` to review instead of the whole text
 */

/**
 * A proposed correction: replace `old` (unique in the XML) by `new`
 * @typedef {Object} OcrReviewFinding
 * @property {number} id - Id of the finding, unique within its window
 * @property {string} old - Exact text of the XML to replace
 * @property {string} new - Replacement
 * @property {string} rationale - Why the text is an OCR error
 */

/**
 * The findings of one page window
 * @typedef {Object} OcrReviewResponse
 * @property {OcrReviewFinding[]} findings - Proposed corrections
 * @property {number} window_count - Number of windows of the document
 * @property {number} discarded - Proposals of the model that were dropped as implausible or not applicable
 * @property {number|null=} window_start - Start of the window's text in `xml` (UTF-16 code units)
 * @property {number|null=} window_end - End of the window's text in `xml` (UTF-16 code units)
 * @property {boolean=} page_images - Whether the model was sent the images of the window's pages (it accepts images)
 */

/**
 * A word of the text layer that is replaced by the TEI's word
 * @typedef {Object} TextCorrectionItem
 * @property {number} page - Page index (0-based)
 * @property {number} line - Index of the TEI line
 * @property {string} old - Word of the text layer
 * @property {string} new - Word of the TEI; empty if the layer word is removed
 */

/**
 * A difference between text layer and TEI that cannot be written into the layer
 * @typedef {Object} UnwritableItem
 * @property {number} page - Page index (0-based)
 * @property {number|null=} line - Index of the TEI line, if the TEI has words there
 * @property {string} layer_text - Text of the text layer
 * @property {string} tei_text - Text of the TEI
 * @property {string} reason - Why the difference cannot be written
 */

/**
 * What writing the text corrections would do, or why it is not possible
 * @typedef {Object} TextCorrectionsPreview
 * @property {Array<TextCorrectionItem>} corrections - Corrections that would be written
 * @property {Array<UnwritableItem>} unwritable - Differences that cannot be written
 * @property {string|null=} reason - Why the corrections cannot be written; set means the action is not possible. The lists are then empty, except when there are no corrections: `unwritable` explains why
 * @property {boolean=} update_pending - Corrections were written page by page without updating the document for the corrected PDF (the data of the extractor, such as GROBID's feature file). Writing the whole document does this, even if there are no corrections left
 */

/**
 * Result of writing the text corrections into the PDF
 * @typedef {Object} TextCorrectionsResult
 * @property {string} xml - The TEI document updated for the corrected PDF, as stored in the new version (or in the given version if only some pages were written)
 * @property {string} tei_stable_id - stable_id of the new version of the document, which is attached to the corrected PDF
 * @property {string} pdf_stable_id - stable_id of the corrected PDF, a new PDF of the document (#944)
 * @property {string} source_pdf_stable_id - stable_id of the PDF the corrections were derived from; it is not changed
 * @property {number} corrections - Number of corrections written
 * @property {boolean=} new_version - False if the corrections of some pages were written into the given version, which is now attached to the corrected PDF; true if a new version was created
 */

/**
 * @typedef {Object} ExtractorInfo
 * @property {string} id - Unique identifier for the extractor
 * @property {string} name - Human-readable name of the extractor
 * @property {string} description - Description of what the extractor does
 * @property {Array<string>} input - Supported input types (e.g., ['pdf'], ['xml'])
 * @property {Array<string>} output - Supported output types (e.g., ['xml'])
 * @property {boolean} available - Whether the extractor is currently available
 * @property {ExtractorInference|null=} inference - Set if the extractor runs on an LLM: the capabilities the model must have; the client offers the models that have them and sends the chosen one as the provider_id/model_id options
 * @property {boolean=} uses_inference_model - Alias of `inference`: true if `inference` is set
 * @property {Object<string, any>=} options - Configuration options supported by the extractor
 * @property {string|null=} i18n_prefix - Prefix of the catalog keys that translate the texts of the extractor: `<prefix>.name`, `.description`, `.options.<option>.label`, `.options.<option>.description`, `.options.<option>.values.<value>`, `.variants.<variant_id>.label`, `.variants.<variant_id>.description`
 * @property {Array<string>=} variants - List of supported variant identifiers
 * @property {Object<string, VariantInfo>=} variantInfo - Display metadata of the variants, keyed by variant_id; variants without an entry are shown by their id
 * @property {Object<string, any>=} navigation_xpath - XPath expressions for navigation, keyed by variant_id
 * @property {Array<AnnotationGuideInfo>=} annotationGuides - Annotation guide URLs for each variant
 * @property {Object<string, any>=} annotationTags - Annotation tag definitions keyed by variant_id
 * @property {Object<string, any>=} annotationTagsCutoff - Per-variant count of top-level menu items; tags beyond this go in 'More...' submenu
 * @property {Object<string, string>=} reviewUnits - Per-variant path of the review units below TEI/text for unit review mode, keyed by variant_id; `pages` for the page units of zone documents
 * @property {Object<string, Array<ZoneLabelDef>>=} zoneLabels - Per-variant zone labels of zone documents (the children of `<text>` partition the text), keyed by variant_id
 */

/**
 * @typedef {Object} ExtractorInference
 * @property {Array<string>} capabilities - Capabilities the model must have, e.g. ['chat', 'vision']
 */

/**
 * @typedef {Object} VariantInfo
 * @property {string} label - Human-readable label of the variant, shown in the Model Variant menu
 * @property {string=} description - Longer description, shown as tooltip
 * @property {string=} icon - Name of a Shoelace/Bootstrap icon shown before the label
 */

/**
 * @typedef {Object} ZoneLabelDef
 * @property {string} code - Short code shown to models and in the unit review, e.g. `note:headnote`
 * @property {string} element - Element name of the zone, e.g. `note`
 * @property {Object<string, string>=} attributes - Attributes of the zone element, e.g. `{place: 'headnote'}`
 */

/**
 * @typedef {Object} LineLayoutResponse
 * @property {'ok'|'missing'|'unsupported'} status - ok: the layout is in `pages` and `hints`; missing: the variant has a layout provider, but it has no layout for this document; unsupported: no layout provider for the variant
 * @property {Array<number>} pages - Page index (0-based) of every line of `<text>`
 * @property {Array<Array<string>>} hints - Layout hints of every line (e.g. top, repeated, bold)
 * @property {string|null=} message - Why there is no layout (status missing)
 */

/**
 * @typedef {Object} FieldResult
 * @property {string} field
 * @property {number} updated
 * @property {number} errors
 * @property {number} skipped
 * @property {number} total
 */

/**
 * @typedef {Object} FileItemModel
 * @property {string} id
 * @property {string} filename
 * @property {string} file_type
 * @property {string} label
 * @property {number} file_size
 * @property {string} created_at
 * @property {string} updated_at
 * @property {string=} created_by
 */

/**
 * @typedef {Object} FileListResponseModel
 * @property {Array<DocumentGroupModel>} files
 */

/**
 * @typedef {Object} FileMetadata
 * @property {string} id
 * @property {string} stable_id
 * @property {string} filename
 * @property {string} doc_id
 * @property {string} file_type
 * @property {number} file_size
 * @property {string=} label
 * @property {string=} variant
 * @property {string=} status
 * @property {string=} last_revision
 * @property {number=} version
 * @property {boolean=} is_gold_standard
 * @property {Array<string>=} doc_collections
 * @property {Object<string, any>=} doc_metadata
 * @property {Object<string, any>=} file_metadata
 * @property {string=} sync_status
 * @property {string=} local_modified_at
 * @property {string=} sync_hash
 * @property {boolean=} deleted
 * @property {string=} created_at
 * @property {string=} updated_at
 * @property {string=} created_by
 */

/**
 * @typedef {Object} FindingResponse
 * @property {number} id
 * @property {string} old
 * @property {string} new
 * @property {string} rationale
 */

/**
 * @typedef {Object} GarbageCollectRequest
 * @property {string=} deleted_before - Purge files in the trash deleted before this ISO timestamp; default: the trash retention (`files.trash.retention-days`)
 * @property {string=} sync_status - Only purge files in the trash with this sync status
 * @property {boolean=} dry_run - Report what would be deleted without deleting anything
 * @property {Array<string>=} tasks - Only run these GC task ids (all if omitted)
 */

/**
 * @typedef {Object} TrashFileItem
 * @property {string} stable_id
 * @property {string} file_type - `pdf`, `tei` or `rng`
 * @property {string|null=} label
 * @property {string|null=} variant
 * @property {boolean} is_gold_standard
 * @property {boolean} restorable - False if the stored content is missing
 */

/**
 * @typedef {Object} TrashGroupItem
 * @property {string} deletion_id - Id of the delete request
 * @property {string} doc_id
 * @property {string} doc_label - Title of the document
 * @property {Array<string>} collections
 * @property {string|null=} deleted_at - ISO timestamp
 * @property {string|null=} deleted_by - Username
 * @property {string|null=} purge_at - When the retention purges the files; null if the retention is off
 * @property {Array<TrashFileItem>} files - PDF first
 */

/**
 * @typedef {Object} TrashListResponse
 * @property {Array<TrashGroupItem>} groups - Most recently deleted first
 * @property {number} retention_days - 0: files stay until an admin purges them
 * @property {boolean} can_purge - Whether the current user may purge (admins)
 */

/**
 * @typedef {Object} RestoreFilesRequest
 * @property {Array<string>=} deletion_ids - Restore the files of these delete requests
 * @property {Array<string>=} stable_ids - Restore these files
 * @property {boolean=} dry_run
 */

/**
 * @typedef {Object} RestoreFilesResponse
 * @property {Array<string>} restored - Stable IDs of the (to be) restored files, PDFs first
 * @property {Array<string>} gold_removed - Restored gold standard versions that became normal versions
 * @property {Array<string>} missing_content - Files that cannot be restored, their content is gone
 * @property {boolean} dry_run
 */

/**
 * @typedef {Object} PurgeFilesRequest
 * @property {Array<string>=} deletion_ids
 * @property {Array<string>=} stable_ids
 * @property {boolean=} all - Empty the trash
 * @property {boolean=} dry_run
 */

/**
 * @typedef {Object} PurgeFilesResponse
 * @property {Array<string>} purged - Stable IDs of the (to be) purged files
 * @property {number} files_deleted - Stored files deleted
 * @property {number} bytes_freed
 * @property {Array<string>} errors
 * @property {boolean} dry_run
 */

/**
 * @typedef {Object} GarbageCollectTaskResult
 * @property {string} id - Task id, e.g. `deleted-files`, `message-index`, `plugin:grobid`
 * @property {string} label - Human-readable task name
 * @property {number} items_deleted
 * @property {number} bytes_freed
 * @property {Object<string, number>} details - Task-specific counts, e.g. `records_purged`, `rows_updated`
 * @property {Array<string>} errors
 * @property {boolean} skipped - True if the task did not run (no dry-run support)
 * @property {string|null=} i18n_prefix - Prefix of the catalog key that translates the label: `<prefix>.label`
 */

/**
 * @typedef {Object} GarbageCollectTotals
 * @property {number} items_deleted
 * @property {number} bytes_freed
 */

/**
 * @typedef {Object} GarbageCollectResponse
 * @property {Array<GarbageCollectTaskResult>} tasks - One entry per task, in run order
 * @property {GarbageCollectTotals} totals
 * @property {boolean} dry_run
 * @property {number} purged_count - Deprecated: sum of `records_purged` of the tasks
 * @property {number} files_deleted - Deprecated: sum of `files_deleted` of the tasks
 * @property {number} storage_freed - Deprecated: bytes freed by the tasks that delete stored files (without caches)
 * @property {number=} orphaned_xml_deleted - Deprecated: items of the `orphaned-xml` task
 * @property {Object<string, number>=} plugin_items_deleted - Deprecated: items of the `plugin:<id>` tasks
 * @property {number=} annotation_rules_cache_deleted - Deprecated: items of the `annotation-rules-cache` task
 */

/**
 * @typedef {Object} GetLocksResponse
 * @property {Array<string>} locked_files
 */

/**
 * @typedef {Object} Group
 * @property {string} id - Unique group identifier
 * @property {string} name - Group display name
 * @property {string=} description - Group description
 * @property {Array<string>=} collections - List of collection IDs accessible to this group
 */

/**
 * @typedef {Object} HTTPValidationError
 * @property {Array<ValidationError>=} detail
 */

/**
 * @typedef {Object} HeartbeatRequest
 * @property {string} file_id
 */

/**
 * @typedef {Object} HeartbeatResponse
 * @property {string} status
 */

/**
 * @typedef {Object} InstallErrorDetail
 * @property {string} code - "not_installable", "unmet_requirements" or "confirmation_required"
 * @property {string} message
 * @property {Array<string>=} unmet - Requirements the server environment does not satisfy
 * @property {string=} repository
 */

/**
 * @typedef {Object} InstallRequest
 * @property {string} repository - GitHub repository (owner/repo)
 * @property {string} id - Plugin id
 * @property {string=} version - Release version (default: the latest)
 * @property {string=} confirm - The repository name, required for untrusted repositories
 */

/**
 * @typedef {Object} InstallResult
 * @property {string} plugin
 * @property {string} version
 * @property {string} action - "install", "upgrade" or "remove"
 * @property {boolean} restart_required
 * @property {number} generation
 * @property {Array<string>} packages - Python packages installed with the plugin (name==version)
 */

/**
 * @typedef {Object} ListResourcesRequest
 * @property {string} xml_string
 */

/**
 * @typedef {Object} ListResourcesResponse
 * @property {Array<ResourceDescriptorModel>} resources
 */

/**
 * @typedef {Object} LoginRequest
 * @property {string} username
 * @property {string} password - Plain text password
 */

/**
 * @typedef {Object} LoginResponse
 * @property {string} username
 * @property {string=} fullname
 * @property {Array<string>=} roles
 * @property {string} sessionId
 */

/**
 * @typedef {Object} LogoutResponse
 * @property {string} status
 */

/**
 * @typedef {Object} TokenLoginRequest
 * @property {string} token - Personal access token (`pte_...`)
 */

/**
 * @typedef {Object} AccessTokenInfo
 * @property {string} token_id - Public id of the token, part of the token string
 * @property {string} label
 * @property {string} username - The user the token authenticates as
 * @property {string} created_by - The user who created the token
 * @property {number} created_at - Epoch seconds
 * @property {number|null=} expires_at - Epoch seconds; null if the token does not expire
 * @property {number|null=} last_used_at - Epoch seconds of the last token login
 * @property {boolean} expired
 */

/**
 * @typedef {Object} CreateAccessTokenRequest
 * @property {string} label
 * @property {string|null=} username - The user the token authenticates as (default: the current user)
 * @property {number|null=} expires_in_days - Days until the token expires (default 90); null for no expiry (admins only, if allowed by config)
 */

/**
 * @typedef {Object} CreateAccessTokenResponse
 * @property {string} token - The full token; returned only by this call
 * @property {AccessTokenInfo} info
 */

/**
 * @typedef {Object} EligibleUser
 * @property {string} username
 * @property {string|null=} fullname
 */

/**
 * @typedef {Object} RevokeAccessTokenResponse
 * @property {boolean} revoked
 */

/**
 * @typedef {Object} DataRestoreInfo
 * @property {string} id
 * @property {string} applied_at
 */

/**
 * @typedef {Object} MaintenanceStatus
 * @property {(DataRestoreInfo | null)} data_restore
 * @property {(number | null)} plugins_version
 */

/**
 * @typedef {Object} MaintenanceOffRequest
 * @property {string=} message
 */

/**
 * @typedef {Object} MaintenanceOnRequest
 * @property {string=} message
 */

/**
 * @typedef {Object} ModelResponse
 * @property {string} id
 * @property {string} label
 * @property {Array<string>} capabilities
 * @property {ModelStatusResponse} status
 * @property {boolean} free
 */

/**
 * @typedef {Object} ModelStatusResponse
 * @property {string} availability
 * @property {string} detail
 */

/**
 * @typedef {Object} MoveFilesRequest
 * @property {string} pdf_id
 * @property {string} destination_collection
 */

/**
 * @typedef {Object} MoveFilesResponse
 * @property {string} new_pdf_id
 */

/**
 * @typedef {Object} OkResponse
 * @property {string=} result
 */

/**
 * @typedef {Object} OverrideModel
 * @property {string} id
 * @property {string} note
 * @property {string} text
 * @property {string} format
 * @property {string} created_at
 * @property {string} updated_at
 * @property {boolean=} outdated - True when the original has changed since this override was copied from it (set by /query only; overrides migrated without a base hash are never outdated).
 */

/**
 * @typedef {Object} PlanRequest
 * @property {string} xml
 */

/**
 * @typedef {Object} PlanResponse
 * @property {number} chunk_count
 */

/**
 * @typedef {Object} PropagationInfo
 * @property {number} generation
 * @property {number} workers
 * @property {number} pending
 * @property {number} restart_pending - Workers that still run code replaced by an upgrade or removal
 */

/**
 * @typedef {Object} PluginAdminInfo
 * @property {string} id
 * @property {string} name
 * @property {string} version
 * @property {string=} requires_pte - Range of PDF-TEI-Editor versions the plugin declares in pte-plugin.json
 * @property {string} description
 * @property {string} category
 * @property {Array<string>} required_roles
 * @property {string} status
 * @property {string} status_reason
 * @property {UserMessage|null} [status_reason_detail] - `status_reason` as a message the client translates
 * @property {boolean} enabled
 * @property {boolean} protected
 * @property {Array<string>} dependencies
 * @property {Array<string>} dependents
 * @property {string} source - "builtin", "external" or "site" (installed in the plugin manager)
 * @property {string=} installed_version
 * @property {string=} installed_from - repository@tag of a plugin installed in the plugin manager
 * @property {boolean} removable
 * @property {boolean} restart_pending - An upgrade or removal of the plugin waits for a restart
 * @property {string} readme_url
 * @property {boolean} has_routes
 * @property {boolean} has_frontend_extension
 * @property {number} menu_endpoints
 */

/**
 * @typedef {Object} PluginAdminListResponse
 * @property {Array<PluginAdminInfo>} plugins
 * @property {PropagationInfo} propagation
 * @property {boolean} install_enabled - Whether the operator enabled runtime install (PTE_PLUGIN_INSTALL)
 * @property {boolean} restart_supported - Whether the server can restart its workers itself
 */

/**
 * @typedef {Object} PluginListResponse
 * @property {Array<Object<string, any>>} plugins
 */

/**
 * @typedef {Object} Project
 * @property {string} id - Unique project identifier
 * @property {string} name - Project display name
 * @property {string=} description - Project description
 * @property {Array<string>=} members - List of member usernames
 * @property {Array<string>=} collections - List of collection IDs
 */

/**
 * @typedef {Object} ProjectConfigItem
 * @property {string} key
 * @property {any} value
 */

/**
 * @typedef {Object} ProjectConfigResponse
 * @property {string} project_id
 * @property {Object<string, any>} config
 */

/**
 * @typedef {Object} ProjectConfigSetRequest
 * @property {string} key
 * @property {any} value
 */

/**
 * @typedef {Object} ProposeChangeUrlRequest
 * @property {string} url
 * @property {string} text
 */

/**
 * @typedef {Object} ProposeChangeUrlResponse
 * @property {string=} url - The forge URL to open, or null if the resource's host isn't a recognized git forge.
 * @property {boolean} content_prefilled - Whether `url` already embeds the override text.
 * @property {string} text - The request's `text` with same-repo absolute links rewritten back to their upstream-relative form - copy *this* to the clipboard, not the original text.
 */

/**
 * @typedef {Object} ProviderResponse
 * @property {string} id
 * @property {string} label
 * @property {Array<ModelResponse>} models
 * @property {boolean=} key_required - True if the user has to store their own API key before the provider's models can be listed
 * @property {string|null=} secret_service - Id of the secret service holding the provider's API key
 * @property {string|null=} error - Why the provider's models could not be listed (models is then empty)
 * @property {('shared'|'user_key'|'user_account')=} key_source - Whose credentials the provider runs on for the user: the installation's key, the user's own API key, or an endpoint of the user's own account
 */

/**
 * @typedef {Object} SecretServiceResponse
 * @property {string} id
 * @property {string} label
 * @property {string} description
 * @property {string} help_url
 * @property {boolean} is_set - Whether the current user has stored a key for the service
 * @property {string=} i18n_prefix - Prefix of the catalog keys that translate the label and the description: `<prefix>.label`, `<prefix>.description` (empty: none)
 * @property {Object<string, string|number|boolean|null>=} i18n_params - Parameters of these messages
 */

/**
 * @typedef {Object} SecretValueRequest
 * @property {string} value
 */

/**
 * @typedef {Object} SecretsDeleteAllResponse
 * @property {number} removed - Number of keys that were removed
 */

/**
 * @typedef {Object} MessageItem
 * @property {string} key - Message key: `c:<doc_id>:<comment id>`, `r:<doc_id>:<variant>:<reviewer>:<fingerprint>`, `q:<doc_id>:<variant>:<when>` or `d:<doc_id>:<uuid>` (direct messages)
 * @property {'review'|'comment'|'mention'|'review-request'|'direct'} kind
 * @property {'owner'|'mention'|'thread-author'|'thread-mention'|'reviewer'|'direct'} reason - Why the user receives it
 * @property {string} doc_id
 * @property {string} stable_id - The file of the newest occurrence, which the message opens
 * @property {string} doc_label
 * @property {string} author - User name or LLM reviewer id
 * @property {string|null=} author_name
 * @property {string} text - Comment text or the mark's comment (may be empty)
 * @property {string|null=} excerpt - Text of the commented element or reviewed unit
 * @property {string|null=} thread_id - Comment thread id (comments)
 * @property {string|null=} fingerprint - Unit fingerprint (reviews) or element fingerprint (comments)
 * @property {boolean} settled - The thread was resolved, or the mark is gone
 * @property {string|null=} settled_note - `resolved`, `unit-edited`, `changed-to-ok` or `superseded`
 * @property {boolean} read
 * @property {string} created_at
 */

/**
 * @typedef {Object} MessageListResponse
 * @property {Array<MessageItem>} items
 * @property {number} total - Number of messages matching the filter
 * @property {number} unread - Unread messages of the user
 */

/**
 * @typedef {Object} ManualContributionItem
 * @property {string} plugin_id - Id of the contributing plugin
 * @property {string} plugin_name - Name of the contributing plugin
 * @property {string} plugin_version - Version of the contributing plugin
 * @property {string} id - Id of the page, unique within the plugin
 * @property {string} slot - Manual slot the page is listed in, e.g. 'tutorials'
 * @property {string} title - Link text
 * @property {string} description - One sentence shown after the link
 * @property {Object<string, string>} files - Markdown file per language code, relative to the plugin directory; fetch it from /api/v1/manual/plugins/{plugin_id}/{file}
 * @property {Object<string, string>=} anchors - Heading anchor per language code, for the files the page opens at a heading of
 * @property {number} order - Sort key within the slot
 * @property {boolean} active - False if the plugin or one of the plugins the page requires is not active (only listed for administrators)
 */

/**
 * @typedef {Object} ManualContributionsResponse
 * @property {Array<ManualContributionItem>} contributions - Sorted by slot, order and title
 */

/**
 * @typedef {Object} ManualPageItem
 * @property {string} path - Path relative to docs/, e.g. "user-manual/review-workflow.md"
 * @property {string} title - First level-1 heading of the page
 * @property {Record<string, string>} [translations] - Locale -> title of the translation in docs/i18n/<locale>/<path>
 */

/**
 * @typedef {Object} ManualPagesResponse
 * @property {Array<ManualPageItem>} pages - The pages of the core manual in reading order
 */

/**
 * @typedef {Object} AnnotationGuideSectionItem
 * @property {string} anchor - Heading anchor of the section, e.g. 'citation-model'
 * @property {string} label - Label of the guide entry, e.g. 'Citation model guidelines'
 * @property {string} category - Rule category of the entry; 'primary' for the main section of a variant
 * @property {Array<string>} variant_ids - Variants the section applies to; '*' means every variant
 */

/**
 * @typedef {Object} AnnotationGuideItem
 * @property {string} id - Id of the guide in the guide window URL /guide/<id>, e.g. 'fossil-guidelines'
 * @property {string} url - URL of the guide file as configured (a forge blob URL, without anchor)
 * @property {string|null} url_template - The URL with '{ref}' in place of the branch or commit, if the URL is a recognized forge blob URL; null otherwise
 * @property {Array<AnnotationGuideSectionItem>} sections - The sections the extractors point to, in declaration order
 */

/**
 * @typedef {Object} AnnotationGuidesResponse
 * @property {Array<AnnotationGuideItem>} guides
 */

/**
 * @typedef {Object} NavigationXpathItem
 * @property {string} value - XPath expression, e.g. `//tei:listBibl/tei:bibl`
 * @property {string} label - HTML-escaped label shown in the dropdown
 * @property {boolean=} edit - False for the defaults of the extractors, which cannot be changed or deleted
 */

/**
 * @typedef {Object} NavigationXpathResponse
 * @property {Object<string, Array<NavigationXpathItem>>} variants - Entries by variant id, defaults first
 */

/**
 * @typedef {Object} NavigationXpathInput
 * @property {string} value - XPath expression
 * @property {string=} label - Plain-text label; empty to show the expression
 */

/**
 * @typedef {string|Array<string>|Array<{given?: string, family?: string}>} MetadataFieldValue
 */

/**
 * @typedef {Object} MetadataFieldInfo
 * @property {string} id - Field id, e.g. `core.title`
 * @property {string} label
 * @property {string} kind - `text`, `textarea`, `date`, `names`, `choice`, `languages`, `keywords`, `identifier` or `url`
 * @property {string} help
 * @property {string} section
 * @property {number} order
 * @property {boolean} required
 * @property {boolean} repeatable
 * @property {Array<string>} choices
 * @property {string|null} xmp - Prefixed XMP property, e.g. `dc:title`
 * @property {string|null} tei - Path relative to teiHeader where the value is written
 * @property {{field: string, values: Array<string>}|null} [visible_when] - Shown in forms only while another field has one of the values (case-insensitive)
 * @property {boolean} [derived] - Follows from other fields: not shown in forms, not edited
 * @property {boolean} [read_only] - Shown, but not edited
 * @property {boolean} [shared] - Kept by "New document from this one" of the upload form
 * @property {string|null} [i18n_prefix] - Prefix of the catalog keys that translate the texts of the field: `<prefix>.label`, `.help`, `.section`, `.values.<choice>`
 * @property {Object<string, string>} [valueLabels] - Labels of the choices in the active locale (set by `localizeMetadataField()`, not sent by the server)
 */

/**
 * @typedef {Object} MetadataWarning
 * @property {string} field - Field id
 * @property {string} label
 * @property {string} message
 * @property {UserMessage|null=} message_detail - The message with its code, which the client translates; its parameter `label` is the field's label
 */

/**
 * @typedef {Object} MetadataFieldState
 * @property {MetadataFieldInfo} field
 * @property {MetadataFieldValue|null} value
 * @property {boolean} structured - The element holds markup the field cannot write; shown read-only
 * @property {string} display - Text content of a structured field
 * @property {Array<Array<number>>} sources - Element-child index paths, relative to teiHeader, of the elements the value was read from
 * @property {MetadataFieldValue|null} pdf_value - Value in the PDF's XMP, if it differs
 */

/**
 * @typedef {Object} ReadMetadataResponse
 * @property {string|null} variant
 * @property {Array<MetadataFieldState>} fields
 */

/**
 * @typedef {Object} ApplyMetadataResponse
 * @property {string} header - The changed teiHeader element as XML
 * @property {Array<string>} changed
 * @property {Array<string>} skipped - Fields not written because their element holds markup
 */

/**
 * @typedef {Object} SaveNavigationXpathRequest
 * @property {Array<NavigationXpathInput>} entries - The user entries of the variant, replacing the stored ones
 */

/**
 * @typedef {Object} VariantNavigationXpathResponse
 * @property {string} variant
 * @property {Array<NavigationXpathItem>} entries - All entries of the variant, defaults first
 */

/**
 * @typedef {Object} BookmarkItem
 * @property {string} id
 * @property {string} stable_id - The file the bookmark opens
 * @property {string} doc_id
 * @property {string} doc_label
 * @property {string} path - XPath of the element, e.g. `/TEI/text/body/listBibl/bibl[3]`
 * @property {string|null=} fingerprint - Fingerprint of the element's content when it was bookmarked
 * @property {string} element - Local name of the element
 * @property {string} title
 * @property {string|null=} excerpt - Start of the element's text when it was bookmarked
 * @property {boolean} available - False if the file was deleted or the user can no longer view it
 * @property {string} created_at
 * @property {string} updated_at
 */

/**
 * A preference of the current user (`/api/v1/users/me/preferences/{key}`).
 * @typedef {Object} UserPreferenceResponse
 * @property {string} key - Namespaced key, e.g. `inference-settings.favorites`
 * @property {any} value - The stored JSON value, or null if the preference is not set
 */

/**
 * The locales the language chooser offers (`/api/v1/i18n/locales`).
 * @typedef {Object} I18nLocalesResponse
 * @property {Array<string>} locales - Locale codes, English first: shipped catalogs and this instance's catalogs
 */

/**
 * How complete a locale of a catalog source is; plural forms of one message count once.
 * @typedef {Object} I18nLocaleSummary
 * @property {number} messages - English messages
 * @property {number} translated
 * @property {number} reviewed
 * @property {number} draft - Translated, not reviewed
 * @property {number} outdated - The English message changed since it was translated
 * @property {number} missing - Shown in English
 * @property {number} instance - Messages of this instance's catalog
 */

/**
 * A translation catalog source: a namespace and the place of its files.
 * @typedef {Object} I18nCatalogSource
 * @property {string} namespace - `common`, a frontend plugin name, `server` or `plugin.<id>`
 * @property {'frontend'|'server'|'plugin'} origin
 * @property {string} label - English name: the plugin name, or the namespace
 * @property {string|null} [plugin_id]
 * @property {string|null} [repository] - `owner/repo` on GitHub, null if unknown
 * @property {string|null} [path] - Path of the `locales` directory in the repository
 * @property {Record<string, I18nLocaleSummary>} locales - Summary per locale
 */

/**
 * The translation catalog sources (`/api/v1/i18n/sources`).
 * @typedef {Object} I18nSourcesResponse
 * @property {Array<string>} locales - Locales other than English, shipped or of this instance
 * @property {Array<I18nCatalogSource>} sources
 */

/**
 * @typedef {Object} BookmarkListResponse
 * @property {Array<BookmarkItem>} items - Newest first
 */

/**
 * @typedef {Object} CreateBookmarkRequest
 * @property {string} stable_id
 * @property {string} path - XPath of an element below `/TEI/text`
 * @property {string|null=} fingerprint
 * @property {string} element
 * @property {string} title
 * @property {string|null=} excerpt
 */

/**
 * @typedef {Object} DeleteBookmarkResponse
 * @property {boolean} deleted
 */

/**
 * @typedef {Object} MessageCountResponse
 * @property {number} unread
 */

/**
 * @typedef {Object} MarkReadRequest
 * @property {Array<string>} keys
 * @property {boolean=} read - Default true
 */

/**
 * @typedef {Object} DeleteMessagesRequest
 * @property {Array<string>} keys
 */

/**
 * @typedef {Object} DirectMessageRequest
 * @property {string} stable_id - The file the message is about
 * @property {string} recipient - User name of the recipient
 * @property {string} text - At most 500 characters
 */

/**
 * @typedef {Object} DirectMessageResponse
 * @property {string} key - The key of the new message (`d:...`)
 */

/**
 * @typedef {Object} MessageRebuildResponse
 * @property {number} files - Number of indexed TEI files
 */

/**
 * @typedef {Object} ReplyRequest
 * @property {string} text
 */

/**
 * @typedef {Object} ReplyResponse
 * @property {string} stable_id
 * @property {string} thread_id
 * @property {string} comment_id
 * @property {string} annotation_xml - The added `annotation` element
 */

/**
 * @typedef {Object} StandOffSaveRequest
 * @property {string} xml_string - The text of the user's editor
 */

/**
 * @typedef {Object} StandOffSaveResponse
 * @property {string} stable_id
 * @property {('saved'|'unchanged')} status
 */

/**
 * @typedef {Object} PersonAddRequest
 * @property {string} username
 * @property {('annotator'|'reviewer'|'commenter')} role
 */

/**
 * @typedef {Object} PersonAddResponse
 * @property {string} stable_id
 * @property {('added'|'unchanged')} status
 * @property {string} xml_string - The stored text of the file
 */

/**
 * @typedef {Object} QueryResourceRequest
 * @property {string} kind
 * @property {string} url
 */

/**
 * @typedef {Object} QueryResourceResponse
 * @property {string} original_text
 * @property {Array<OverrideModel>} overrides
 * @property {string=} selected_override_id - The caller's selected override id, or null if this resource currently uses the original.
 */

/**
 * @typedef {Object} RefreshOutcomeResponse
 * @property {boolean} available
 * @property {boolean} changed
 * @property {number} entry_count
 * @property {string=} variant_id
 * @property {string} message
 */

/**
 * @typedef {Object} RefreshRequest
 * @property {string} xml
 */

/**
 * @typedef {Object} RefTargetModel
 * @property {string} target
 * @property {string=} content_type
 * @property {'human'|'machine'} subtype
 */

/**
 * @typedef {Object} RefreshResourceRequest
 * @property {string} xml
 * @property {string} url
 */

/**
 * @typedef {Object} RefreshResourceResponse
 * @property {'ok'|'unavailable'|'not_found'|'orphaned'} status
 * @property {Array<RefTargetModel>} refs
 * @property {boolean} changed
 * @property {string} message
 */

/**
 * @typedef {Object} SyncStatusRequest
 * @property {string} human_url
 * @property {string} machine_url
 */

/**
 * @typedef {Object} SyncStatusResponse
 * @property {'in_sync'|'machine_outdated'|'machine_edited'|'both_changed'|'no_marker'} status
 * @property {'original'|'override'} human_source
 * @property {'original'|'override'} machine_source
 * @property {string|null} [synced_commit]
 */

/**
 * @typedef {Object} UpstreamStatusRequest
 * @property {string} xml - Stable id of the open document
 * @property {string} url - One of the document's refs
 * @property {boolean} [refetch] - Ignore cached upstream lookups such as branch heads (upstream-status only)
 */

/**
 * @typedef {Object} LayerUpstreamStatus
 * @property {string} layer
 * @property {string} url
 * @property {string|null} [error]
 * @property {string[]} in_upstream - Override ids (the deleted ones after a removal)
 * @property {string[]} kept - Override ids
 */

/**
 * @typedef {Object} UpstreamStatusResponse
 * @property {boolean} refs_behind
 * @property {string|null} [refresh_message]
 * @property {LayerUpstreamStatus[]} layers
 */

/**
 * @typedef {Object} HumanChangeRequest
 * @property {string} human_url
 * @property {string} machine_url
 */

/**
 * @typedef {Object} HumanChangeResponse
 * @property {'delta'|'align'} mode
 * @property {string|null} [old_human]
 * @property {string} new_human
 * @property {string} machine
 * @property {string|null} [base_commit]
 * @property {boolean} unchanged - Delta mode only: the guide section has not changed since the sync
 */

/**
 * @typedef {Object} ProposePatchRequest
 * @property {string} human_url
 * @property {string} machine_url
 * @property {boolean} include_human
 * @property {boolean} include_machine
 * @property {string} label - The rule category's label, e.g. "Data correction"
 */

/**
 * @typedef {Object} ProposedFileModel
 * @property {string} path
 * @property {string} before
 * @property {string} after
 */

/**
 * @typedef {Object} ProposePatchResponse
 * @property {Array<ProposedFileModel>} files
 * @property {string} patch
 * @property {string} filename
 * @property {string} branch
 * @property {Array<string>} upstream_changed - Repository paths (human first) of the included layers whose section on the default branch differs from the pinned original; the patch replaces those changes
 * @property {boolean} in_sync - True iff the machine rules are included and their new sync marker matches the guide section upstream after the patch
 * @property {boolean} can_open_pull_request - True iff the guide is on GitHub, so that a pull request can be opened
 * @property {string} pull_request_title - The default title of the pull request
 * @property {string} pull_request_body - The default description of the pull request
 * @property {string|null} [pull_request_repository] - The `owner/repo` the pull request is opened on, if `can_open_pull_request`
 * @property {Object<string, string>} base_hashes - The SHA-256 (hex) of each changed file's text on the default branch (`before`), by path; sent back to /propose-pull-request to detect upstream changes since the preview
 */

/**
 * @typedef {Object} ProposePullRequestRequest
 * @property {string} human_url
 * @property {string} machine_url
 * @property {boolean} include_human
 * @property {boolean} include_machine
 * @property {string} label - The rule category's label, e.g. "Data correction"
 * @property {string} title
 * @property {string} body
 * @property {Object<string, string>} base_hashes - The `base_hashes` of the previewed /propose-patch response
 */

/**
 * @typedef {Object} ProposePullRequestResponse
 * @property {string} url
 * @property {number} number
 * @property {string} branch
 * @property {string|null} [fork] - Full name of the user's fork if the pull request was opened from one
 */

/**
 * @typedef {Object} UpdateFromGuideRequest
 * @property {string} xml
 * @property {string} human_url
 * @property {string} machine_url
 * @property {string} provider_id
 * @property {string} model_id
 */

/**
 * @typedef {Object} UpdateFromGuideResponse
 * @property {'delta'|'align'} mode
 * @property {string|null} [old_human]
 * @property {string} new_human
 * @property {string} machine
 * @property {string} proposed
 * @property {string|null} [base_commit]
 * @property {boolean} unchanged - Delta mode only: the guide section has not changed since the sync
 */

/**
 * @typedef {Object} RestartResult
 * @property {boolean} restarting
 */

/**
 * @typedef {Object} RestartJobInfo
 * @property {string} id
 * @property {string} type
 * @property {string} title
 * @property {string} owner
 * @property {boolean} resumes - Whether the job is resumed after the restart; otherwise it fails
 */

/**
 * @typedef {Object} RestartJobsResponse
 * @property {RestartJobInfo[]} jobs
 */

/**
 * @typedef {Object} ReleaseLockRequest
 * @property {string} file_id
 */

/**
 * @typedef {Object} ReleaseLockResponse
 * @property {string} action
 * @property {string} message
 */

/**
 * @typedef {Object} RemoveAllSessionsRequest
 * @property {string=} message
 */

/**
 * @typedef {Object} RemoveSessionRequest
 * @property {string} target_session_id
 * @property {string=} message
 */

/**
 * @typedef {Object} RepopulateRequest
 * @property {Array<string>=} fields
 */

/**
 * @typedef {Object} RepopulateResponse
 * @property {boolean} success
 * @property {Array<FieldResult>} results
 * @property {string} message
 */

/**
 * @typedef {Object} ResetSelectionRequest
 * @property {Array<ResourceRef>} resources
 */

/**
 * @typedef {Object} ResourceDescriptorModel
 * @property {string} kind
 * @property {string} url
 * @property {string} key
 * @property {string} label
 * @property {string} format
 * @property {Array<string>=} related_urls - Every URL in the document referring to this same resource (including `url`); e.g. an interpretation-ref entry's human and auto-derived machine ref share one resource but have different target URLs.
 * @property {('human'|'machine'|null)=} layer - Which layer of a multi-layer resource this is ("human" guide or "machine" rules); null for kinds without layers.
 * @property {string|null=} group - Resources sharing a group are layers of one rule category (e.g. "interpretation-ref:primary"); null for kinds without layers.
 */

/**
 * @typedef {Object} ResourceRef
 * @property {string} kind
 * @property {string} url
 */

/**
 * @typedef {Object} ReviewRequest
 * @property {string} xml
 * @property {string} provider_id
 * @property {string} model_id
 * @property {number=} chunk_index
 */

/**
 * @typedef {Object} ReviewResponse
 * @property {Array<FindingResponse>} findings
 * @property {number} chunk_count
 */

/**
 * @typedef {Object} Role
 * @property {string} id - Unique role identifier
 * @property {string} roleName - Role display name
 * @property {string=} description - Role description
 */

/**
 * @typedef {Object} SaveFileRequest
 * @property {string} xml_string
 * @property {string} file_id
 * @property {boolean=} new_version
 * @property {string=} encoding
 */

/**
 * @typedef {Object} SaveFileResponse
 * @property {string} status
 * @property {string} file_id
 * @property {string[]=} warnings - Problems of the revision history of a new version; the file is saved anyway
 */

/**
 * @typedef {Object} SelectedOverrideResponse
 * @property {OverrideModel|null=} override - The caller's selected override, or null if the resource currently uses the original.
 */

/**
 * @typedef {Object} SelectionInfo
 * @property {string} kind
 * @property {string} url
 * @property {boolean} selected
 */

/**
 * @typedef {Object} SelectionsRequest
 * @property {Array<ResourceRef>} resources
 */

/**
 * @typedef {Object} SelectionsResponse
 * @property {Array<SelectionInfo>} selections
 */

/**
 * @typedef {Object} SetPermissionsRequest
 * @property {string} stable_id
 * @property {string} visibility
 * @property {string} editability
 * @property {string} owner
 */

/**
 * @typedef {Object} SetSelectionRequest
 * @property {string} kind
 * @property {string} fragment_url
 * @property {string=} override_id
 */

/**
 * @typedef {Object} StateResponse
 * @property {boolean=} hasInternet
 * @property {Object<string, any>=} publicConfig
 */

/**
 * @typedef {Object} StatusResponse
 * @property {string} username
 * @property {string=} fullname
 * @property {Array<string>=} roles
 */

/**
 * @typedef {Object} UpdateDocIdRequest
 * @property {string} doc_id
 */

/**
 * @typedef {Object} UpdateFileMetadataRequest
 * @property {string=} fileref
 * @property {string=} title
 * @property {string=} doi
 * @property {string=} variant
 * @property {string=} label
 */

/**
 * @typedef {Object} UpdateGroupRequest
 * @property {string=} name - Group display name
 * @property {string=} description - Group description
 * @property {Array<string>=} collections - List of collection IDs
 */

/**
 * @typedef {Object} UpdateOverrideRequest
 * @property {string=} note
 * @property {string=} text
 * @property {string=} fragment_url - The resource as currently shown; rebases the override on its current original, clearing `outdated`
 */

/**
 * @typedef {Object} UpdateProfileRequest
 * @property {string=} fullname - User's full name
 * @property {string=} email - User's email address
 * @property {string=} password - New password (will be hashed server-side)
 */

/**
 * @typedef {Object} UpdateProjectRequest
 * @property {string=} name
 * @property {string=} description
 * @property {Array<string>=} members
 * @property {Array<string>=} collections
 * @property {boolean=} archived
 */

/**
 * @typedef {Object} UpdateRoleRequest
 * @property {string=} roleName - Role display name
 * @property {string=} description - Role description
 */

/**
 * @typedef {Object} UpdateUserRequest
 * @property {string=} fullname - User's full name
 * @property {string=} email - User's email address
 * @property {string=} password - New password (will be hashed server-side)
 * @property {Array<string>=} roles - List of user roles
 * @property {Array<string>=} groups - List of groups
 */

/**
 * @typedef {Object} UploadResponse
 * @property {string} type
 * @property {string} stable_id
 * @property {string} doc_id
 */

/**
 * @typedef {Object} User
 * @property {string} username - Unique username
 * @property {string=} fullname - User's full name
 * @property {string=} email - User's email address
 * @property {Array<string>=} roles - List of user roles
 * @property {Array<string>=} groups - List of groups user belongs to
 * @property {string=} session_id - Current session ID
 */

/**
 * @typedef {Object} ValidateRequest
 * @property {string} xml_string - XML document to validate
 */

/**
 * @typedef {Object} ValidateResponse
 * @property {Array<ValidationErrorModel>=} errors - List of validation errors/warnings. Empty if validation passed.
 */

/**
 * @typedef {Object} ValidationError
 * @property {Array<(string | number)>} loc
 * @property {string} msg
 * @property {string} type
 * @property {any=} input
 * @property {Object<string, any>=} ctx
 */

/**
 * @typedef {Object} ValidationErrorModel
 * @property {string} message - Error or warning message
 * @property {number} line - Line number where error occurred
 * @property {number} column - Column number where error occurred
 * @property {string=} severity - Error severity (e.g., 'warning' for timeout messages)
 */

/**
 * @typedef {Object} fastapi_app__lib__models__models_extraction__ExtractRequest
 * @property {string} extractor - ID of the extractor to use
 * @property {string} file_id - File identifier (hash, stable ID, or upload filename)
 * @property {Object<string, any>=} options - Extractor-specific options (e.g., doi, collection, variant_id)
 */

/**
 * @typedef {Object} LanguageConflict
 * @property {string} declared - Language declared in teiHeader/profileDesc/langUsage, e.g. taken from CrossRef
 * @property {string} detected - Language detected with high confidence from the text of the document
 */

/**
 * @typedef {Object} fastapi_app__lib__models__models_extraction__ExtractResponse
 * @property {string=} id - Document ID (for PDF-based extractions)
 * @property {string=} pdf - PDF file hash (if applicable)
 * @property {string} xml - Extracted/generated XML file hash
 * @property {LanguageConflict|null=} language_conflict - Set if the declared language contradicts the detected one; the client asks the user whether to declare the detected language
 */

/**
 * Request of `POST /api/v1/extract/job`: an extraction run as a job, with text recognition as its optional first step
 * @typedef {Object} ExtractJobRequest
 * @property {string} extractor - ID of the extractor to use
 * @property {string} file_id - File identifier (stable ID or hash)
 * @property {Record<string, any>=} options - Extractor-specific options (e.g., doi, collection, variant_id)
 * @property {OcrRequest|null=} ocr - If set and the extractor extracts from the PDF, text recognition is applied to the PDF (`stable_id` must be the PDF of `file_id`) before the extraction, which then extracts from the new PDF
 */

/**
 * Result of a job of type `extract`: the extraction response, and the result of the text recognition if it ran
 * @typedef {Object} ExtractJobResult
 * @property {string|null=} id - Document ID (for PDF-based extractions)
 * @property {string|null=} pdf - PDF file (stable_id), if applicable
 * @property {string|null=} xml - Extracted XML file (stable_id); null if nothing was extracted because the job was cancelled after the text recognition result was stored
 * @property {LanguageConflict|null=} language_conflict - Set if the declared language contradicts the detected one
 * @property {OcrResponse|null=} ocr - Result of the text recognition, if the job ran it
 * @property {boolean=} cancelled - The job was cancelled after the text recognition result was stored (also during its LLM correction pass): the new PDF is kept, nothing was extracted
 */

/**
 * Request to check whether an extractor can run now
 * @typedef {Object} ExtractorCheckRequest
 * @property {string} extractor - ID of the extractor
 * @property {Record<string, any>=} options - The extraction options that will be used
 */

/**
 * Whether an extractor can run now
 * @typedef {Object} ExtractorCheckResponse
 * @property {boolean} ready - Whether the extractor can run now
 * @property {string|null=} message - Why the extractor cannot run, if it is not ready
 */

/**
 * Progress of a job
 * @typedef {Object} JobProgress
 * @property {number|null} value - Percentage 0-100, or null if indeterminate
 * @property {number|null} done - Units done in the current phase
 * @property {number|null} total - Units of the current phase
 * @property {string|null} unit - Name of the units, e.g. 'pages'
 * @property {string|null} phase - Name of the current phase
 * @property {JobMessageDetail|null=} phase_detail - Code of `phase`, if it has one
 * @property {number|null} eta_seconds - Estimated seconds until the phase is done
 */

/**
 * Error of a failed job
 * @typedef {Object} JobErrorInfo
 * @property {string} message
 * @property {string|null=} code - Message code, for a message in the user's locale
 * @property {Record<string, *>=} params - Parameters of the message code
 * @property {number} status - HTTP-like status: below 500 for errors caused by the request, 500 and above for failures
 */

/**
 * Code and parameters of the message of a job, for a message in the user's locale
 * @typedef {Object} JobMessageDetail
 * @property {string} code - Message code, e.g. 'jobqueue.not_resumed' or 'plugin.<id>:<key>'
 * @property {Record<string, *>} params
 */

/**
 * A checkpoint saved by a client job
 * @typedef {Object} JobStep
 * @property {*} result
 * @property {string} at
 */

/**
 * A job of the job queue (`/api/v1/jobs`)
 * @typedef {Object} Job
 * @property {string} id
 * @property {string} type
 * @property {string} owner
 * @property {string} visibility - 'owner' or 'shared'
 * @property {string} driver - 'server' or 'client'
 * @property {string} status - 'queued', 'active', 'interrupted', 'done', 'error', 'cancelled' or 'expired'
 * @property {JobProgress} progress
 * @property {string|null=} message
 * @property {JobMessageDetail|null=} message_detail - Code of `message`, if it has one
 * @property {*=} data
 * @property {*=} params
 * @property {string|null=} input_hash
 * @property {*=} result - Set when the status is 'done'
 * @property {JobErrorInfo|null=} error - Set when the status is 'error'
 * @property {Array<string>} resources
 * @property {{holder: string, expires_at: string}|null=} lease
 * @property {string|null=} lease_holder - Holder of the lease, if the host adds it
 * @property {boolean} cancel_requested
 * @property {number} attempts
 * @property {number} seq - Sequence number of the latest event
 * @property {string} created_at
 * @property {string} updated_at
 * @property {string|null=} finished_at
 * @property {string|null=} expires_at
 * @property {Record<string, JobStep>|null=} steps - Only included where requested
 */

/**
 * An event of the job event streams
 * @typedef {Object} JobEvent
 * @property {number|null} id - Global event id, null in snapshots
 * @property {number} seq - Sequence number within the job
 * @property {string} job_id
 * @property {string} type
 * @property {string} status
 * @property {JobProgress} progress
 * @property {string|null=} message
 * @property {JobMessageDetail|null=} message_detail - Code of `message`, if it has one
 * @property {*=} data
 * @property {*=} result - Only in the 'done' event
 * @property {JobErrorInfo|null=} error - Only in the 'error' event
 * @property {boolean} cancel_requested
 * @property {string} at
 * @property {string=} owner - The job's owner; set in the `job` events of the editor's SSE stream (`/api/v1/sse/subscribe`)
 */

/**
 * A registered job type (`GET /api/v1/jobs/types`)
 * @typedef {Object} JobTypeInfo
 * @property {string} name
 * @property {string} title
 * @property {string} driver - 'server' or 'client'
 * @property {Array<string>} roles - Roles allowed to submit the type; empty if every user may
 */

/**
 * Request body of {@link ApiClientV1#jobsSubmit}
 * @typedef {Object} JobSubmitRequest
 * @property {string} type
 * @property {*=} params
 * @property {string=} visibility
 * @property {Array<string>=} resources
 * @property {string=} input_hash
 */

/**
 * Filter of {@link ApiClientV1#jobsList}
 * @typedef {Object} JobListFilter
 * @property {string|Array<string>=} status
 * @property {string=} type
 * @property {boolean=} mine
 * @property {boolean=} resumable
 */

/**
 * Filter of the bulk operations {@link ApiClientV1#jobsCancelAll} and {@link ApiClientV1#jobsDeleteAll}
 * @typedef {Object} JobBulkFilter
 * @property {string=} type
 * @property {string=} owner
 * @property {string|Array<string>=} status
 */

/**
 * Build the query string of a jobs request. Array values are repeated, undefined and null are skipped.
 * @param {Record<string, string|number|boolean|Array<string>|null|undefined>} params
 * @returns {string} Query string with a leading "?", or an empty string
 */
function jobsQuery(params) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue
    for (const item of Array.isArray(value) ? value : [value]) query.append(key, String(item))
  }
  const text = query.toString()
  return text ? `?${text}` : ''
}

/**
 * API Client for FastAPI v1 endpoints
 *
 * This client wraps the callApi function to provide typed methods for all API endpoints.
 *
 * @example
 * const client = new ApiClientV1(callApi);
 * const { sessionId } = await client.authLogin({ username: 'admin', password: '...' });
 */
export class ApiClientV1 {
  /**
   * Create a new API client
   * @param {Function} callApiFn - The callApi function from the application
   */
  constructor(callApiFn) {
    this.callApi = callApiFn;
  }

  /**
   * Authenticate user and create session.
   * Returns user data and session ID for client to store in state.
   *
   * @param {LoginRequest} requestBody
   * @returns {Promise<LoginResponse>}
   */
  async authLogin(requestBody) {
    const endpoint = `/auth/login`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Logout user by deleting their session.
   * Returns success even if no session exists.
   *
   * @returns {Promise<LogoutResponse>}
   */
  async authLogout() {
    const endpoint = `/auth/logout`
    return this.callApi(endpoint, 'POST');
  }

  /**
   * Check current user's authentication status.
   * Refreshes session access time if valid.
   *
   * @returns {Promise<StatusResponse>}
   */
  async authStatus() {
    const endpoint = `/auth/status`
    return this.callApi(endpoint);
  }

  /**
   * Exchange a personal access token for a session. Scripts send the token as
   * `Authorization: Bearer pte_...`; this method sends it in the body.
   *
   * @param {TokenLoginRequest} requestBody
   * @returns {Promise<LoginResponse>}
   */
  async authTokenLogin(requestBody) {
    const endpoint = `/auth/token-login`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * List the access tokens the current user may see and revoke (all tokens for admins).
   * Revoked tokens are not listed; the tokens themselves are never returned.
   *
   * @returns {Promise<Array<AccessTokenInfo>>}
   */
  async authListTokens() {
    const endpoint = `/auth/tokens`
    return this.callApi(endpoint);
  }

  /**
   * Create an access token (reviewers and admins). The full token is only in this response.
   *
   * @param {CreateAccessTokenRequest} requestBody
   * @returns {Promise<CreateAccessTokenResponse>}
   */
  async authCreateToken(requestBody) {
    const endpoint = `/auth/tokens`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Revoke an access token and end the sessions created from it.
   *
   * @param {string} tokenId
   * @returns {Promise<RevokeAccessTokenResponse>}
   */
  async authRevokeToken(tokenId) {
    const endpoint = `/auth/tokens/${encodeURIComponent(tokenId)}`
    return this.callApi(endpoint, 'DELETE');
  }

  /**
   * The users the current user may create access tokens for (reviewers and admins).
   *
   * @returns {Promise<Array<EligibleUser>>}
   */
  async authTokenEligibleUsers() {
    const endpoint = `/auth/tokens/eligible-users`
    return this.callApi(endpoint);
  }

  /**
   * List all configuration values, optionally merged with project-specific overrides.
   * If project is provided, project-level config keys override global defaults.
   * Requires authentication.
   *
   * @param {Object=} params - Query parameters
   * @param {(string | null)=} params.project
   * @returns {Promise<Object<string, any>>}
   */
  async configList(params) {
    const endpoint = `/config/list`
    return this.callApi(endpoint, 'GET', params);
  }

  /**
   * Get a specific configuration value by key.
   * Returns the value associated with the key.
   * Requires authentication.
   *
   * @param {string} key
   * @returns {Promise<any>}
   */
  async configGet(key) {
    const endpoint = `/config/get/${key}`
    return this.callApi(endpoint);
  }

  /**
   * Get metadata (type, allowed values, description) for a config key. Requires authentication.
   *
   * @param {string} key
   * @returns {Promise<ConfigMetadataResponse>}
   */
  async configMetadata(key) {
    const endpoint = `/config/metadata/${key}`
    return this.callApi(endpoint);
  }

  /**
   * Set a configuration value.
   * Requires the admin role.
   *
   * @param {ConfigSetRequest} requestBody
   * @returns {Promise<ConfigSetResponse>}
   */
  async configSet(requestBody) {
    const endpoint = `/config/set`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Delete a plugin configuration value together with its type, allowed values and description.
   * Requires the admin role. Only keys starting with "plugin." can be deleted.
   *
   * @param {string} key
   * @returns {Promise<ConfigDeleteResponse>}
   */
  async configDelete(key) {
    const endpoint = `/config/${key}`
    return this.callApi(endpoint, 'DELETE');
  }

  /**
   * Get application state information.
   * Returns internet connectivity and all non-sensitive config values (publicConfig).
   * This is the only config endpoint that does not require authentication.
   * Sensitive config keys (API keys, passwords) are excluded from publicConfig.
   *
   * @returns {Promise<StateResponse>}
   */
  async configState() {
    const endpoint = `/config/state`
    return this.callApi(endpoint);
  }

  /**
   * List all collections accessible to the current user.
   * Filters collections based on user's group memberships. Admin users and
   * users with wildcard access see all collections.
   * Returns:
   * List of Collection objects
   *
   * @returns {Promise<Array<Collection>>}
   */
  async listCollections() {
    const endpoint = `/collections`
    return this.callApi(endpoint);
  }

  /**
   * Create a new collection.
   * Args:
   * collection: Collection data
   * current_user: Current user dict (injected)
   * Returns:
   * Created Collection object
   * Raises:
   * HTTPException: 400 if validation fails or collection exists
   *
   * @param {Collection} requestBody
   * @returns {Promise<void>}
   */
  async createCollections(requestBody) {
    const endpoint = `/collections`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Get a specific collection by ID.
   * Args:
   * collection_id: Collection identifier
   * current_user: Current user dict (injected)
   * Returns:
   * Collection object
   * Raises:
   * HTTPException: 404 if collection not found
   *
   * @param {string} collection_id
   * @returns {Promise<Collection>}
   */
  async getCollections(collection_id) {
    const endpoint = `/collections/${collection_id}`
    return this.callApi(endpoint);
  }

  /**
   * Update an existing collection.
   * Args:
   * collection_id: Collection identifier
   * collection: Updated collection data
   * current_user: Current user dict (injected)
   * Returns:
   * Updated Collection object
   * Raises:
   * HTTPException: 404 if collection not found, 400 if validation fails
   *
   * @param {string} collection_id
   * @param {Collection} requestBody
   * @returns {Promise<Collection>}
   */
  async updateCollections(collection_id, requestBody) {
    const endpoint = `/collections/${collection_id}`
    return this.callApi(endpoint, 'PUT', requestBody);
  }

  /**
   * Delete a collection and clean up file metadata.
   * For each file in the collection:
   * - Removes the collection from the file's collections list
   * - If the file has no other collections, marks it as deleted
   * Args:
   * collection_id: Collection identifier
   * current_user: Current user dict (injected)
   * Returns:
   * CollectionDeleteResponse with deletion statistics
   * Raises:
   * HTTPException: 403 if user lacks permission, 404 if collection not found
   *
   * @param {string} collection_id
   * @returns {Promise<CollectionDeleteResponse>}
   */
  async deleteCollections(collection_id) {
    const endpoint = `/collections/${collection_id}`
    return this.callApi(endpoint, 'DELETE');
  }

  /**
   * Rename a collection and replace its id in projects, groups and the collections of all files.
   * Requires admin role.
   *
   * @param {string} collection_id
   * @param {RenameRequest} requestBody
   * @returns {Promise<RenameResponse>}
   */
  async renameCollections(collection_id, requestBody) {
    const endpoint = `/collections/${collection_id}/rename`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * List all files in a specific collection.
   * Returns a simplified list of files (filename and stable_id only) for resume/skip logic
   * in batch operations. Only returns PDF files as those are the source files that get
   * uploaded and extracted.
   * Args:
   * collection_id: Collection identifier
   * current_user: Current user dict (injected)
   * repo: File repository (injected)
   * Returns:
   * CollectionFilesResponse with list of files
   * Raises:
   * HTTPException: 404 if collection not found
   *
   * @param {string} collection_id
   * @returns {Promise<CollectionFilesResponse>}
   */
  async collectionsFiles(collection_id) {
    const endpoint = `/collections/${collection_id}/files`
    return this.callApi(endpoint);
  }

  /**
   * Delete a collection and clean up file metadata: the collection is removed from the
   * collections of its files, and files without other collections are marked as deleted.
   *
   * @param {string} collection_id
   * @returns {Promise<CollectionDeleteResponse>}
   */
  async collectionsDelete(collection_id) {
    const endpoint = `/collections/${encodeURIComponent(collection_id)}`
    return this.callApi(endpoint, 'DELETE');
  }

  /**
   * List all users.
   * Requires authentication.
   * Returns:
   * List of User objects (passwords excluded)
   *
   * @returns {Promise<Array<User>>}
   */
  async listUsers() {
    const endpoint = `/users`
    return this.callApi(endpoint);
  }

  /**
   * Create a new user.
   * Requires admin role.
   * Returns:
   * Created user information (password excluded)
   *
   * @param {CreateUserRequest} requestBody
   * @returns {Promise<User>}
   */
  async createUsers(requestBody) {
    const endpoint = `/users`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Get a specific user by username.
   * Requires authentication.
   * Returns:
   * User information (password excluded)
   *
   * @param {string} username
   * @returns {Promise<User>}
   */
  async getUsers(username) {
    const endpoint = `/users/${username}`
    return this.callApi(endpoint);
  }

  /**
   * Update an existing user.
   * Requires admin role.
   * Returns:
   * Updated user information (password excluded)
   *
   * @param {string} username
   * @param {UpdateUserRequest} requestBody
   * @returns {Promise<User>}
   */
  async updateUsers(username, requestBody) {
    const endpoint = `/users/${username}`
    return this.callApi(endpoint, 'PUT', requestBody);
  }

  /**
   * Delete a user.
   * Requires admin role.
   * Cannot delete yourself.
   * Returns:
   * Success message
   *
   * @param {string} username
   * @returns {Promise<any>}
   */
  async deleteUsers(username) {
    const endpoint = `/users/${username}`
    return this.callApi(endpoint, 'DELETE');
  }

  /**
   * Rename a user and replace the username in all application data stores.
   * Requires admin role. Sessions move to the new username; TEI documents are not changed.
   *
   * @param {string} username
   * @param {RenameRequest} requestBody
   * @returns {Promise<RenameResponse>}
   */
  async renameUsers(username, requestBody) {
    const endpoint = `/users/${username}/rename`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Update own user profile.
   * Allows authenticated users to update their own fullname, email, and password.
   * Cannot modify roles or groups.
   * Returns:
   * Updated user information (password excluded)
   *
   * @param {UpdateProfileRequest} requestBody
   * @returns {Promise<User>}
   */
  async usersMeProfile(requestBody) {
    const endpoint = `/users/me/profile`
    return this.callApi(endpoint, 'PUT', requestBody);
  }

  /**
   * List projects. Admin sees all; regular users see only projects they are members of.
   *
   * @returns {Promise<Array<Project>>}
   */
  async listProjects() {
    const endpoint = `/projects`
    return this.callApi(endpoint);
  }

  /**
   * Create Project Endpoint
   *
   * @param {CreateProjectRequest} requestBody
   * @returns {Promise<void>}
   */
  async createProjects(requestBody) {
    const endpoint = `/projects`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Get project. Returns 404 if not found or if non-admin user is not a member.
   *
   * @param {string} project_id
   * @returns {Promise<Project>}
   */
  async getProjects(project_id) {
    const endpoint = `/projects/${project_id}`
    return this.callApi(endpoint);
  }

  /**
   * Update Project Endpoint
   *
   * @param {string} project_id
   * @param {UpdateProjectRequest} requestBody
   * @returns {Promise<Project>}
   */
  async updateProjects(project_id, requestBody) {
    const endpoint = `/projects/${project_id}`
    return this.callApi(endpoint, 'PUT', requestBody);
  }

  /**
   * Delete Project Endpoint
   *
   * @param {string} project_id
   * @returns {Promise<any>}
   */
  async deleteProjects(project_id) {
    const endpoint = `/projects/${project_id}`
    return this.callApi(endpoint, 'DELETE');
  }

  /**
   * Rename a project (admin).
   *
   * @param {string} project_id
   * @param {RenameRequest} requestBody
   * @returns {Promise<RenameResponse>}
   */
  async renameProjects(project_id, requestBody) {
    const endpoint = `/projects/${project_id}/rename`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Get Project Config
   *
   * @param {string} project_id
   * @returns {Promise<ProjectConfigResponse>}
   */
  async projectsGetConfig(project_id) {
    const endpoint = `/projects/${project_id}/config`
    return this.callApi(endpoint);
  }

  /**
   * Set Project Config
   *
   * @param {string} project_id
   * @param {ProjectConfigSetRequest} requestBody
   * @returns {Promise<ProjectConfigItem>}
   */
  async projectsCreateConfig(project_id, requestBody) {
    const endpoint = `/projects/${project_id}/config`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Delete Project Config
   *
   * @param {string} project_id
   * @param {string} key
   * @returns {Promise<any>}
   */
  async projectsConfig(project_id, key) {
    const endpoint = `/projects/${project_id}/config/${key}`
    return this.callApi(endpoint, 'DELETE');
  }

  /**
   * List all groups.
   * Requires authentication.
   * Returns:
   * List of Group objects
   *
   * @returns {Promise<Array<Group>>}
   */
  async listGroups() {
    const endpoint = `/groups`
    return this.callApi(endpoint);
  }

  /**
   * Create a new group.
   * Requires admin role.
   * Returns:
   * Created group information
   *
   * @param {CreateGroupRequest} requestBody
   * @returns {Promise<Group>}
   */
  async createGroups(requestBody) {
    const endpoint = `/groups`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Get a specific group by ID.
   * Requires authentication.
   * Returns:
   * Group information
   *
   * @param {string} group_id
   * @returns {Promise<Group>}
   */
  async getGroups(group_id) {
    const endpoint = `/groups/${group_id}`
    return this.callApi(endpoint);
  }

  /**
   * Update an existing group.
   * Requires admin role.
   * Returns:
   * Updated group information
   *
   * @param {string} group_id
   * @param {UpdateGroupRequest} requestBody
   * @returns {Promise<Group>}
   */
  async updateGroups(group_id, requestBody) {
    const endpoint = `/groups/${group_id}`
    return this.callApi(endpoint, 'PUT', requestBody);
  }

  /**
   * Delete a group.
   * Requires admin role.
   * Returns:
   * Success message
   *
   * @param {string} group_id
   * @returns {Promise<any>}
   */
  async deleteGroups(group_id) {
    const endpoint = `/groups/${group_id}`
    return this.callApi(endpoint, 'DELETE');
  }

  /**
   * List all roles.
   * Requires authentication.
   * Returns:
   * List of Role objects
   *
   * @returns {Promise<Array<Role>>}
   */
  async listRoles() {
    const endpoint = `/roles`
    return this.callApi(endpoint);
  }

  /**
   * Create a new role.
   * Requires admin role.
   * Returns:
   * Created role information
   *
   * @param {CreateRoleRequest} requestBody
   * @returns {Promise<Role>}
   */
  async createRoles(requestBody) {
    const endpoint = `/roles`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Get a specific role by ID.
   * Requires authentication.
   * Returns:
   * Role information
   *
   * @param {string} role_id
   * @returns {Promise<Role>}
   */
  async getRoles(role_id) {
    const endpoint = `/roles/${role_id}`
    return this.callApi(endpoint);
  }

  /**
   * Update an existing role.
   * Requires admin role.
   * Returns:
   * Updated role information
   *
   * @param {string} role_id
   * @param {UpdateRoleRequest} requestBody
   * @returns {Promise<Role>}
   */
  async updateRoles(role_id, requestBody) {
    const endpoint = `/roles/${role_id}`
    return this.callApi(endpoint, 'PUT', requestBody);
  }

  /**
   * Delete a role.
   * Requires admin role.
   * Cannot delete built-in roles (admin, user, reviewer, annotator).
   * Returns:
   * Success message
   *
   * @param {string} role_id
   * @returns {Promise<any>}
   */
  async deleteRoles(role_id) {
    const endpoint = `/roles/${role_id}`
    return this.callApi(endpoint, 'DELETE');
  }

  /**
   * Validate XML document against embedded schema references.
   * Supports both XSD (xsi:schemaLocation) and RelaxNG (xml-model) schemas.
   * Automatically downloads and caches schemas on first use.
   * Uses subprocess isolation for timeout protection on complex schemas.
   * If the caller has selected a schema override via the document rules
   * registry, validates against that instead of the shared cached schema.
   * Returns:
   * List of validation errors. Empty list if validation passed.
   *
   * @param {ValidateRequest} requestBody
   * @returns {Promise<ValidateResponse>}
   */
  async validate(requestBody) {
    const endpoint = `/validate`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Generate CodeMirror autocomplete data from the schema associated with an XML document.
   * Only supports RelaxNG schemas. The schema is extracted from the XML document's
   * schema reference (xml-model processing instruction or xsi:schemaLocation).
   * If invalidate_cache is True, requires internet connectivity to re-download the schema.
   * Returns:
   * JSON autocomplete data suitable for CodeMirror XML mode.
   *
   * @param {AutocompleteDataRequest} requestBody
   * @returns {Promise<AutocompleteDataResponse>}
   */
  async validateAutocompleteData(requestBody) {
    const endpoint = `/validate/autocomplete-data`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Schema-derived field structure for the teiHeader editor's
   * titleStmt/publicationStmt/sourceDesc sections.
   *
   * @param {TeiHeaderStructureRequest} requestBody
   * @returns {Promise<TeiHeaderStructureResponse>}
   */
  async validateTeiheaderStructure(requestBody) {
    const endpoint = `/validate/teiheader-structure`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * List all available extractors with their capabilities.
   * Returns only extractors that are currently available (dependencies satisfied).
   * Returns:
   * List of extractor information including input/output types and availability
   *
   * @returns {Promise<Array<ExtractorInfo>>}
   */
  async extractList() {
    const endpoint = `/extract/list`
    return this.callApi(endpoint);
  }

  /**
   * Check whether an extractor can run now, e.g. whether the service it uses is reachable.
   * Call it before steps that take long, such as text recognition of the PDF, so that an
   * extraction that would fail is not prepared in vain. Extractors without a check are
   * reported as ready.
   *
   * @param {ExtractorCheckRequest} requestBody
   * @returns {Promise<ExtractorCheckResponse>}
   */
  async extractCheck(requestBody) {
    const endpoint = `/extract/check`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Perform metadata extraction using the specified extractor.
   * Supports:
   * - PDF-based extraction (e.g., Grobid, Gemini)
   * - XML-based extraction (e.g., metadata refiners)
   * The extracted content is saved as a new file with appropriate metadata.
   * Args:
   * request: Extraction request with extractor ID, file ID, and options
   * repo: File repository (injected)
   * storage: File storage (injected)
   * current_user: Authenticated user (injected)
   * settings: Application settings (injected)
   * Returns:
   * Response with PDF hash (if applicable) and extracted XML hash
   *
   * @param {fastapi_app__lib__models__models_extraction__ExtractRequest} requestBody
   * @returns {Promise<fastapi_app__lib__models__models_extraction__ExtractResponse>}
   */
  async extract(requestBody) {
    const endpoint = `/extract`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Submit a job (type `extract`) that runs the extraction of {@link ApiClientV1#extract}, with
   * text recognition of the PDF first if `ocr` is set. Invalid requests are rejected at once (400,
   * 404, and for `ocr` the errors of {@link ApiClientV1#ocr}), a PDF that another job holds with
   * 409. Wait for the job with the `jobs` plugin; its result is an {@link ExtractJobResult}. An
   * extractor that needs an API key the user has not stored fails the job with status 428.
   *
   * @param {ExtractJobRequest} requestBody
   * @returns {Promise<Job>}
   */
  async extractJob(requestBody) {
    const endpoint = `/extract/job`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * List the available OCR engines with their languages and parameters.
   *
   * @returns {Promise<Array<OcrEngineInfo>>}
   */
  async ocrEngines() {
    const endpoint = `/ocr/engines`
    return this.callApi(endpoint);
  }

  /**
   * Assess the quality of the text layer of a PDF: whether it is missing or of poor quality,
   * and the language detected in it.
   *
   * @param {string} stableId - stable_id of the PDF
   * @param {boolean} [layout=false] - Also compare the text layer with the words an OCR engine recognizes on sample pages (takes a few seconds)
   * @returns {Promise<TextQualityReport>}
   */
  async ocrTextQuality(stableId, layout = false) {
    const endpoint = `/ocr/text-quality/${encodeURIComponent(stableId)}`
    return this.callApi(endpoint, 'GET', layout ? { layout: true } : {});
  }

  /**
   * Submit a job (type `ocr`) that applies OCR to a PDF and stores the result as a new PDF of the
   * document. Invalid requests are rejected at once (400, 403, 404, 428 if the provider of the
   * LLM correction needs a key of the user), a PDF that another job holds with 409. Wait for the
   * job with the `jobs` plugin; its result is an {@link OcrResponse}.
   *
   * @param {OcrRequest} requestBody
   * @returns {Promise<Job>}
   */
  async ocr(requestBody) {
    const endpoint = `/ocr`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Submit a job (type `ocr.llm-correction`) that corrects the OCR errors of the text layer of a
   * stored PDF with an LLM, e.g. after the correction pass of an OCR run was cancelled. Rejected
   * like {@link ApiClientV1#ocr}; the job's result is an {@link OcrResponse}.
   *
   * @param {OcrLlmCorrectionRequest} requestBody
   * @returns {Promise<Job>}
   */
  async ocrLlmCorrection(requestBody) {
    const endpoint = `/ocr/llm-correction`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Show what writing the text corrections of a TEI document into the OCR text layer of its PDF
   * would do. If it is not possible, `reason` says why. Requires the reviewer role.
   *
   * @param {TextCorrectionsRequest} requestBody
   * @returns {Promise<TextCorrectionsPreview>}
   */
  async ocrTextCorrectionsPreview(requestBody) {
    const endpoint = `/ocr/text-corrections/preview`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Number of page windows the LLM review of OCR errors needs for the given document content.
   * Rejected with 422 if the document has no line layout or is no zone document.
   *
   * @param {OcrReviewPlanRequest} requestBody
   * @returns {Promise<OcrReviewPlanResponse>}
   */
  async ocrLlmReviewPlan(requestBody) {
    const endpoint = `/ocr/llm-review/plan`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Review one page window (or one page of it) of a zone document for OCR errors with an LLM.
   * Rejected with 422 (no line layout, invalid window or page), 404 (unknown provider), 428 (the
   * provider needs a secret), 403 (model not permitted), 429 (rate limit) or 502 (provider
   * failure, unusable answer, no answer within `ocr.llm-review.window-timeout` seconds).
   *
   * @param {OcrReviewRequest} requestBody
   * @returns {Promise<OcrReviewResponse>}
   */
  async ocrLlmReview(requestBody) {
    const endpoint = `/ocr/llm-review`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Write the text corrections of a TEI document into the OCR text layer of its PDF, replacing the
   * stored PDF. The TEI updated for the corrected PDF is saved as a new version (`tei_stable_id`),
   * locked for the session. Rejected with 409 if not possible, 423 if another session holds the
   * lock of the TEI, 422 (`{message, lines}`) if the corrected PDF does not match the document,
   * 502 if the extractor service is unreachable or fails. Requires the reviewer role.
   *
   * @param {TextCorrectionsRequest} requestBody
   * @returns {Promise<TextCorrectionsResult>}
   */
  async ocrTextCorrectionsApply(requestBody) {
    const endpoint = `/ocr/text-corrections/apply`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * List every resource the posted document content references. Used to build the "Edit document rules" submenu.
   *
   * @param {ListResourcesRequest} requestBody
   * @returns {Promise<ListResourcesResponse>}
   */
  async documentRulesList(requestBody) {
    const endpoint = `/document-rules/list`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Original text, the caller's overrides, and the caller's current selection for one resource.
   *
   * @param {QueryResourceRequest} requestBody
   * @returns {Promise<QueryResourceResponse>}
   */
  async documentRulesQuery(requestBody) {
    const endpoint = `/document-rules/query`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * The caller's selected override for one resource, without fetching the original (so `outdated` is always false).
   *
   * @param {ResourceRef} requestBody
   * @returns {Promise<SelectedOverrideResponse>}
   */
  async documentRulesSelectedOverride(requestBody) {
    const endpoint = `/document-rules/selected-override`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Create a new override, copying the resource's original text unless `text` is given.
   *
   * @param {CreateOverrideRequest} requestBody
   * @returns {Promise<OverrideModel>}
   */
  async documentRulesOverrides(requestBody) {
    const endpoint = `/document-rules/overrides`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Update an override's note and/or text. Owner only. With `fragment_url`,
   * the override is rebased on that resource's current original.
   *
   * @param {string} override_id
   * @param {UpdateOverrideRequest} requestBody
   * @returns {Promise<OverrideModel>}
   */
  async documentRulesUpdateOverrides(override_id, requestBody) {
    const endpoint = `/document-rules/overrides/${override_id}`
    return this.callApi(endpoint, 'PUT', requestBody);
  }

  /**
   * Delete an override. Owner only; also clears any selection pointing at it.
   *
   * @param {string} override_id
   * @returns {Promise<OkResponse>}
   */
  async documentRulesDeleteOverrides(override_id) {
    const endpoint = `/document-rules/overrides/${override_id}`
    return this.callApi(endpoint, 'DELETE');
  }

  /**
   * Select an override (or `null` for the original) for one resource.
   *
   * @param {SetSelectionRequest} requestBody
   * @returns {Promise<OkResponse>}
   */
  async documentRulesSelection(requestBody) {
    const endpoint = `/document-rules/selection`
    return this.callApi(endpoint, 'PUT', requestBody);
  }

  /**
   * Clear the caller's selection for each listed resource, keeping all overrides.
   *
   * @param {ResetSelectionRequest} requestBody
   * @returns {Promise<OkResponse>}
   */
  async documentRulesSelectionReset(requestBody) {
    const endpoint = `/document-rules/selection/reset`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Whether the caller currently has a selection (an override in use) for
   * each listed resource - used to show an "overrides active" indicator
   * without fetching every resource's full original/override text via
   * repeated /query calls.
   *
   * @param {SelectionsRequest} requestBody
   * @returns {Promise<SelectionsResponse>}
   */
  async documentRulesSelections(requestBody) {
    const endpoint = `/document-rules/selections`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Read-only preview of what "Refresh document rules" would change for this document.
   *
   * @param {RefreshRequest} requestBody
   * @returns {Promise<RefreshOutcomeResponse>}
   */
  async documentRulesRefreshPreview(requestBody) {
    const endpoint = `/document-rules/refresh/preview`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Perform the document rules refresh: regenerate and save if anything changed.
   *
   * @param {RefreshRequest} requestBody
   * @returns {Promise<RefreshOutcomeResponse>}
   */
  async documentRulesRefreshExecute(requestBody) {
    const endpoint = `/document-rules/refresh/execute`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Build a URL that lets the caller's own GitHub/GitLab session propose
   * `text` as the resource's new upstream content - no server-side git
   * write or stored credential involved. `url` is null when the resource's
   * host isn't a recognized git forge.
   *
   * @param {ProposeChangeUrlRequest} requestBody
   * @returns {Promise<ProposeChangeUrlResponse>}
   */
  async documentRulesProposeChangeUrl(requestBody) {
    const endpoint = `/document-rules/propose-change-url`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Compute what one interpretation-ref resource's <ref>s should be now,
   * without writing anything - the caller applies the returned `refs` to
   * the open document client-side. See RefreshResourceResponse's `status`
   * values.
   *
   * @param {RefreshResourceRequest} requestBody
   * @returns {Promise<RefreshResourceResponse>}
   */
  async documentRulesRefreshResource(requestBody) {
    const endpoint = `/document-rules/refresh-resource`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Whether a human guideline section and its condensed machine section are
   * in sync, per the sync marker in the machine section. Each layer's text
   * is the caller's selected override if there is one, else the original.
   *
   * @param {SyncStatusRequest} requestBody
   * @returns {Promise<SyncStatusResponse>}
   */
  async documentRulesSyncStatus(requestBody) {
    const endpoint = `/document-rules/sync-status`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Which of the caller's overrides of a rule category the upstream guide
   * already contains.
   *
   * @param {UpstreamStatusRequest} requestBody
   * @returns {Promise<UpstreamStatusResponse>}
   */
  async documentRulesUpstreamStatus(requestBody) {
    const endpoint = `/document-rules/upstream-status`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Delete the caller's overrides of a rule category that the upstream guide
   * already contains. The `in_upstream` lists hold the deleted ids.
   *
   * @param {UpstreamStatusRequest} requestBody
   * @returns {Promise<UpstreamStatusResponse>}
   */
  async documentRulesRemoveOverridesInUpstream(requestBody) {
    const endpoint = `/document-rules/remove-overrides-in-upstream`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * The change of a human guideline section since its machine section was
   * last synced (delta mode), or the whole section if no sync base is found
   * (align mode), together with the current machine section.
   *
   * @param {HumanChangeRequest} requestBody
   * @returns {Promise<HumanChangeResponse>}
   */
  async documentRulesHumanChange(requestBody) {
    const endpoint = `/document-rules/human-change`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * The upstream patch of the caller's current text of a rule category's
   * human and/or machine section, as a unified diff against the default
   * branch. Nothing is stored.
   *
   * @param {ProposePatchRequest} requestBody
   * @returns {Promise<ProposePatchResponse>}
   */
  async documentRulesProposePatch(requestBody) {
    const endpoint = `/document-rules/propose-patch`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Open a GitHub pull request with the changes of the propose-patch result,
   * using the caller's stored GitHub token (HTTP 428 if there is none).
   *
   * @param {ProposePullRequestRequest} requestBody
   * @returns {Promise<ProposePullRequestResponse>}
   */
  async documentRulesProposePullRequest(requestBody) {
    const endpoint = `/document-rules/propose-pull-request`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Have a language model update the machine section from the change of its
   * human section and return the proposed text. Nothing is stored.
   *
   * @param {UpdateFromGuideRequest} requestBody
   * @returns {Promise<UpdateFromGuideResponse>}
   */
  async documentRulesUpdateFromGuide(requestBody) {
    const endpoint = `/document-rules/update-from-guide`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * List available LLM providers and their models.
   * A provider whose list_models() call fails (network error, malformed
   * response, etc.) is skipped rather than failing the whole request -
   * other providers should still be listed. Models rejected by the
   * admin-configured `llm.model-filter.include`/`.exclude` filters (see
   * fastapi_app/lib/llm/model_filter.py) are silently omitted rather than
   * returned with a flag - the picker should simply never offer them. The
   * filter only applies to providers using the shared key, not to those
   * running on the current user's own API key.
   *
   * @returns {Promise<Array<ProviderResponse>>}
   */
  async llmProviders() {
    const endpoint = `/llm/providers`
    return this.callApi(endpoint);
  }

  /**
   * List the services that need a user-supplied API key, with `is_set` for the current user.
   * Key values are never returned.
   *
   * @returns {Promise<Array<SecretServiceResponse>>}
   */
  async secretsList() {
    const endpoint = `/secrets`
    return this.callApi(endpoint);
  }

  /**
   * Store the current user's API key for a service (encrypted on the server).
   *
   * @param {string} service
   * @param {SecretValueRequest} requestBody
   * @returns {Promise<SecretServiceResponse>}
   */
  async secretsSet(service, requestBody) {
    const endpoint = `/secrets/${encodeURIComponent(service)}`
    return this.callApi(endpoint, 'PUT', requestBody);
  }

  /**
   * Remove the current user's API key for a service.
   *
   * @param {string} service
   * @returns {Promise<SecretServiceResponse>}
   */
  async secretsDelete(service) {
    const endpoint = `/secrets/${encodeURIComponent(service)}`
    return this.callApi(endpoint, 'DELETE');
  }

  /**
   * Remove all API keys of the current user, including those of services that are no longer
   * registered. Other users' keys are not affected.
   *
   * @returns {Promise<SecretsDeleteAllResponse>}
   */
  async secretsDeleteAll() {
    const endpoint = `/secrets`
    return this.callApi(endpoint, 'DELETE');
  }

  /**
   * The number of unread messages of the current user.
   *
   * @returns {Promise<MessageCountResponse>}
   */
  async messagesCount() {
    const endpoint = `/messages/count`
    return this.callApi(endpoint);
  }

  /**
   * The messages of the current user (reviews and comments addressed to them), newest first.
   *
   * @param {{status?: 'unread'|'all', kind?: 'review'|'comment'|'direct', older_than_days?: number, limit?: number, offset?: number}} [params]
   * @returns {Promise<MessageListResponse>}
   */
  async messagesList(params = {}) {
    const endpoint = `/messages`
    return this.callApi(endpoint, 'GET', params);
  }

  /**
   * Marks messages of the current user as read or unread.
   *
   * @param {MarkReadRequest} requestBody
   * @returns {Promise<MessageCountResponse>}
   */
  async messagesMarkRead(requestBody) {
    const endpoint = `/messages/read`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Marks all messages of the current user as read.
   *
   * @returns {Promise<MessageCountResponse>}
   */
  async messagesMarkAllRead() {
    const endpoint = `/messages/read-all`
    return this.callApi(endpoint, 'POST');
  }

  /**
   * Deletes messages from the current user's list. Direct messages are removed, reviews and
   * comments stay in their documents and are only hidden from the list.
   *
   * @param {DeleteMessagesRequest} requestBody
   * @returns {Promise<MessageCountResponse>}
   */
  async messagesDelete(requestBody) {
    const endpoint = `/messages/delete`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Sends a short message about a document to another user. It is shown in the recipient's
   * messages and not stored in the document; both users must be able to view the file.
   *
   * @param {DirectMessageRequest} requestBody
   * @returns {Promise<DirectMessageResponse>}
   */
  async messagesSendDirect(requestBody) {
    const endpoint = `/messages/direct`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Rebuilds the message index from all TEI files (admin).
   *
   * @returns {Promise<MessageRebuildResponse>}
   */
  async messagesRebuild() {
    const endpoint = `/messages/rebuild`
    return this.callApi(endpoint, 'POST');
  }

  /**
   * The metadata fields of a variant (the core base set without a variant).
   *
   * @param {{variant?: string}} [params]
   * @returns {Promise<Array<MetadataFieldInfo>>}
   */
  async metadataFields(params = {}) {
    const endpoint = `/metadata/fields`
    return this.callApi(endpoint, 'GET', params);
  }

  /**
   * Builds a PDF from images (or ZIP archives of images) as a new document, as a job of type
   * `files.from-images` (see docs/code-assistant/pdf-from-images.md for the form fields).
   *
   * @param {FormData} formData - `files` (repeated), `doc_id`, `collection`, `order`, `labels`,
   *   `rotations`, `title`, `variant`, `metadata`, `extractor`, `extractor_options`
   * @returns {Promise<Job>}
   */
  async filesFromImages(formData) {
    const endpoint = `/files/from-images`
    return this.callApi(endpoint, 'POST', formData);
  }

  /**
   * Warnings about metadata values before a document is created from them: empty required fields
   * and the checks of the fields. Fields hidden by their `visible_when` condition are not checked.
   *
   * @param {{variant?: string|null, values: Object<string, MetadataFieldValue|null>}} requestBody
   * @returns {Promise<Array<MetadataWarning>>}
   */
  async metadataCheck(requestBody) {
    const endpoint = `/metadata/check`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * The metadata fields of a document's variant with their values in its teiHeader, for the header editor.
   *
   * @param {{header: string, pdf_id?: string|null}} requestBody - `header`: the teiHeader as XML; `pdf_id`:
   *   stable_id of a PDF whose XMP values are compared
   * @returns {Promise<ReadMetadataResponse>}
   */
  async metadataRead(requestBody) {
    const endpoint = `/metadata/read`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Writes changed metadata field values into a teiHeader and returns the changed header (nothing is saved).
   *
   * @param {{header: string, values: Object<string, MetadataFieldValue|null>}} requestBody
   * @returns {Promise<ApplyMetadataResponse>}
   */
  async metadataApply(requestBody) {
    const endpoint = `/metadata/apply`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * The navigation XPath entries of all variants: the defaults of the extractors first, then the user entries.
   *
   * @returns {Promise<NavigationXpathResponse>}
   */
  async navigationXpathList() {
    const endpoint = `/navigation-xpath`
    return this.callApi(endpoint, 'GET');
  }

  /**
   * Replaces the user entries of the navigation XPath list of a variant (annotators, reviewers and admins).
   *
   * @param {string} variant
   * @param {SaveNavigationXpathRequest} requestBody
   * @returns {Promise<VariantNavigationXpathResponse>}
   */
  async navigationXpathSave(variant, requestBody) {
    const endpoint = `/navigation-xpath/${encodeURIComponent(variant)}`
    return this.callApi(endpoint, 'PUT', requestBody);
  }

  /**
   * The pages plugins contribute to the user manual that the current user can see. Administrators also get the
   * pages of plugins that are not active (`active: false`). The files are served (without authentication) at
   * `/api/v1/manual/plugins/{plugin_id}/{file}`.
   *
   * @param {{all_roles?: boolean}} [params] - `all_roles`: the pages of all active plugins whatever their roles, and
   *   no pages of inactive plugins (as in the standalone manual window)
   * @returns {Promise<ManualContributionsResponse>}
   */
  async manualContributions(params = {}) {
    const endpoint = `/manual/contributions`
    return this.callApi(endpoint, 'GET', params);
  }

  /**
   * The pages of the core user manual (`index.md`, `about.md`, `user-manual/**`) in reading order. Served without
   * authentication.
   *
   * @returns {Promise<ManualPagesResponse>}
   */
  async manualPages() {
    const endpoint = `/manual/pages`
    return this.callApi(endpoint, 'GET');
  }

  /**
   * The Markdown annotation guides that the available extractors declare, one entry per file. Served without
   * authentication; the annotation guide window renders only these files.
   *
   * @returns {Promise<AnnotationGuidesResponse>}
   */
  async annotationGuides() {
    const endpoint = `/annotation-guides`
    return this.callApi(endpoint, 'GET');
  }

  /**
   * The bookmarks of the current user, newest first.
   *
   * @param {{stable_id?: string}} [params] - `stable_id`: only the bookmarks of this file
   * @returns {Promise<BookmarkListResponse>}
   */
  async bookmarksList(params = {}) {
    const endpoint = `/bookmarks`
    return this.callApi(endpoint, 'GET', params);
  }

  /**
   * Adds a bookmark of the current user on an element below `/TEI/text`.
   *
   * @param {CreateBookmarkRequest} requestBody
   * @returns {Promise<BookmarkItem>}
   */
  async bookmarksCreate(requestBody) {
    const endpoint = `/bookmarks`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Renames a bookmark of the current user.
   *
   * @param {string} bookmarkId
   * @param {{title: string}} requestBody
   * @returns {Promise<BookmarkItem>}
   */
  async bookmarksUpdate(bookmarkId, requestBody) {
    const endpoint = `/bookmarks/${encodeURIComponent(bookmarkId)}`
    return this.callApi(endpoint, 'PATCH', requestBody);
  }

  /**
   * Deletes a bookmark of the current user.
   *
   * @param {string} bookmarkId
   * @returns {Promise<DeleteBookmarkResponse>}
   */
  async bookmarksDelete(bookmarkId) {
    const endpoint = `/bookmarks/${encodeURIComponent(bookmarkId)}`
    return this.callApi(endpoint, 'DELETE');
  }

  /**
   * The translation catalog of the server and the active backend plugins for a locale, with flat
   * `<namespace>:<key>` keys (`server:...`, `plugin.<id>:...`). No login needed.
   *
   * @param {string} locale - Locale code, e.g. `de`
   * @returns {Promise<Record<string, string>>}
   */
  async i18nCatalog(locale) {
    const endpoint = `/i18n/catalogs/${encodeURIComponent(locale)}`
    return this.callApi(endpoint, 'GET');
  }

  /**
   * The locales that have a catalog: shipped with the application or a plugin, or of this instance
   * (no login required).
   *
   * @returns {Promise<I18nLocalesResponse>}
   */
  async i18nLocales() {
    return this.callApi('/i18n/locales', 'GET');
  }

  /**
   * The translation catalog sources (frontend namespaces, server, backend plugins) with the place of
   * their files upstream and a summary per locale. Requires the `translator` or `admin` role.
   *
   * @returns {Promise<I18nSourcesResponse>}
   */
  async i18nSources() {
    return this.callApi('/i18n/sources', 'GET');
  }

  /**
   * A preference of the current user; `value` is null if it is not set.
   *
   * @param {string} key - Namespaced key, e.g. `inference-settings.favorites`
   * @returns {Promise<UserPreferenceResponse>}
   */
  async userPreferencesGet(key) {
    const endpoint = `/users/me/preferences/${encodeURIComponent(key)}`
    return this.callApi(endpoint, 'GET');
  }

  /**
   * Sets a preference of the current user (a JSON value of at most 16 KB); null deletes it.
   *
   * @param {string} key - Namespaced key, e.g. `inference-settings.favorites`
   * @param {{value: any}} requestBody
   * @returns {Promise<UserPreferenceResponse>}
   */
  async userPreferencesSet(key, requestBody) {
    const endpoint = `/users/me/preferences/${encodeURIComponent(key)}`
    return this.callApi(endpoint, 'PUT', requestBody);
  }

  /**
   * Deletes a preference of the current user.
   *
   * @param {string} key - Namespaced key, e.g. `inference-settings.favorites`
   * @returns {Promise<UserPreferenceResponse>}
   */
  async userPreferencesDelete(key) {
    const endpoint = `/users/me/preferences/${encodeURIComponent(key)}`
    return this.callApi(endpoint, 'DELETE');
  }

  /**
   * Adds a reply to a comment thread of a file the user can view but not necessarily edit.
   *
   * @param {string} stable_id
   * @param {string} thread_id
   * @param {ReplyRequest} requestBody
   * @returns {Promise<ReplyResponse>}
   */
  async filesCommentReply(stable_id, thread_id, requestBody) {
    const endpoint = `/files/${encodeURIComponent(stable_id)}/comments/${encodeURIComponent(thread_id)}/replies`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Saves the user's review marks and comments in a file they cannot edit: the server takes the
   * user's own review annotation and comments from the text and ignores everything else. Answers
   * 409 with `detail.code` `document_text_changed` if the text differs from the stored text
   * (another user changed it), since the marks refer to units of the text.
   *
   * @param {string} stable_id
   * @param {StandOffSaveRequest} requestBody
   * @returns {Promise<StandOffSaveResponse>}
   */
  async filesSaveStandOff(stable_id, requestBody) {
    const endpoint = `/files/${encodeURIComponent(stable_id)}/standoff`
    return this.callApi(endpoint, 'PUT', requestBody);
  }

  /**
   * Gives a user a responsibility (respStmt) in a file the reviewer can view but not edit. The
   * server checks that the user has the role the responsibility requires.
   *
   * @param {string} stable_id
   * @param {PersonAddRequest} requestBody
   * @returns {Promise<PersonAddResponse>}
   */
  async filesAddPerson(stable_id, requestBody) {
    const endpoint = `/files/${encodeURIComponent(stable_id)}/people`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * The installation-wide default model set by an admin, or null if none is set.
   *
   * @returns {Promise<(DefaultModelResponse | null)>}
   */
  async llmListDefaultModel() {
    const endpoint = `/llm/default-model`
    return this.callApi(endpoint);
  }

  /**
   * Set the installation-wide default model (admin only). The model must exist and pass the model filter.
   *
   * @param {DefaultModelResponse} requestBody
   * @returns {Promise<DefaultModelResponse>}
   */
  async llmUpdateDefaultModel(requestBody) {
    const endpoint = `/llm/default-model`
    return this.callApi(endpoint, 'PUT', requestBody);
  }

  /**
   * List all files grouped by document.
   * Returns files in simplified document-centric structure:
   * - One entry per document (doc_id)
   * - Source file (PDF or primary XML) + flattened artifacts array
   * - Lock information for each file
   * - Access control filtering applied
   * - Stable IDs throughout
   * Note: 'refresh' parameter ignored - database is always current.
   * Args:
   * variant: Optional variant filter (e.g., "grobid")
   * refresh: Deprecated parameter (ignored)
   * repo: File repository (injected)
   * session_id: Current session ID (injected)
   * current_user: Current user dict (injected)
   * Returns:
   * FileListResponseModel with files property containing List of DocumentGroupModel objects
   *
   * @param {Object=} params - Query parameters
   * @param {(string | null)=} params.variant
   * @param {boolean=} params.refresh
   * @returns {Promise<FileListResponseModel>}
   */
  async filesList(params) {
    const endpoint = `/files/list`
    return this.callApi(endpoint, 'GET', params);
  }

  /**
   * Save TEI XML file with version management.
   * Steps:
   * 1. Extract file_id and variant from XML
   * 2. Query database for existing file
   * 3. Determine save strategy (update, new version, new gold)
   * 4. Save to hash-sharded storage
   * 5. Update database with metadata
   * Role-based access:
   * - Reviewers can edit gold files
   * - Annotators can create versions
   * - Reviewers can promote versions to gold
   *
   * @param {SaveFileRequest} requestBody
   * @returns {Promise<SaveFileResponse>}
   */
  async filesSave(requestBody) {
    const endpoint = `/files/save`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Delete files (soft delete with reference counting).
   * Sets deleted=1 and sync_status='pending_delete' in database.
   * Reference counting ensures physical files are deleted only when:
   * - No database entries reference the file (ref_count = 0)
   * - Safe for deduplication (same content shared by multiple entries)
   * Args:
   * body: DeleteFilesRequest with list of file IDs (stable_id or full hash)
   * repo: File repository (injected)
   * storage: File storage with reference counting (injected)
   * current_user: Current user dict (injected)
   * Returns:
   * {"result": "ok"}
   * Raises:
   * HTTPException: 403 if insufficient permissions
   *
   * @param {DeleteFilesRequest} requestBody
   * @returns {Promise<DeleteFilesResponse>}
   */
  async filesDelete(requestBody) {
    const endpoint = `/files/delete`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Delete a version together with its history: the ancestors that no other version descends
   * from. The walk stops before the first ancestor that has another descendant or is a gold
   * standard. Permissions are checked for all files before any is deleted. With `dry_run`, only
   * the files that would be deleted are returned.
   * Errors: 404 file not found, 400 gold standard or non-TEI file, 409 other versions were copied
   * from the file, 403 a file may not be deleted.
   *
   * @param {DeleteHistoryRequest} requestBody
   * @returns {Promise<DeleteHistoryResponse>}
   */
  async filesDeleteHistory(requestBody) {
    const endpoint = `/files/delete_history`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * The deleted files the current user may restore (files they could delete, in collections they
   * can access; admins: all), grouped by delete request, most recently deleted first.
   *
   * @returns {Promise<TrashListResponse>}
   */
  async filesTrash() {
    const endpoint = `/files/trash`
    return this.callApi(endpoint, 'GET');
  }

  /**
   * Restore files from the trash: the files of the given delete requests that the user may
   * restore, and the given single files. A restored TEI file brings back the deleted PDF of its
   * document if the document has no other PDF. With `dry_run`, only the files that would come
   * back are returned.
   * Errors: 400 no files given, 403 a given single file may not be restored.
   *
   * @param {RestoreFilesRequest} requestBody
   * @returns {Promise<RestoreFilesResponse>}
   */
  async filesRestore(requestBody) {
    const endpoint = `/files/restore`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Permanently delete files from the trash (admins): the files of the given delete requests and
   * the given single files, or with `all` the whole trash.
   * Errors: 400 no files given, 403 not an admin.
   *
   * @param {PurgeFilesRequest} requestBody
   * @returns {Promise<PurgeFilesResponse>}
   */
  async filesPurge(requestBody) {
    const endpoint = `/files/purge`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Run all garbage-collection tasks (purge of expired files in the trash, orphan scans, message
   * index, caches, plugin data, tmp dir); each task reports its own statistics.
   * Files in the trash are purged if they were deleted before `deleted_before` (default: the trash
   * retention) and match `sync_status` (if given). With `dry_run`, tasks only report what they would delete; tasks
   * that cannot do a dry run are skipped. `tasks` restricts the run to these task ids.
   * Admin role required for timestamps younger than 24 hours.
   *
   * @param {GarbageCollectRequest} requestBody
   * @returns {Promise<GarbageCollectResponse>}
   */
  async filesGarbageCollect(requestBody) {
    const endpoint = `/files/garbage_collect`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Re-populate database fields from TEI documents.
   * Extracts metadata from TEI files and updates the corresponding database fields.
   * This is useful for maintenance when extraction logic has been updated or when
   * fields need to be refreshed.
   * Available fields:
   * - status: Revision status from revisionDesc/change/@status
   * - last_revision: Timestamp from revisionDesc/change/@when
   * Security:
   * - Admin role required
   * Args:
   * body: RepopulateRequest with optional list of fields to repopulate
   * db: Database manager (injected)
   * current_user: Current user dict (injected)
   * Returns:
   * RepopulateResponse with statistics for each field
   * Raises:
   * HTTPException: 403 if user is not admin
   * HTTPException: 400 if invalid field name provided
   *
   * @param {RepopulateRequest} requestBody
   * @returns {Promise<RepopulateResponse>}
   */
  async filesRepopulate(requestBody) {
    const endpoint = `/files/repopulate`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Move files to a different collection.
   * In the multi-collection system, this replaces the document's doc_collections
   * array with the destination collection for both the PDF and all associated TEI files.
   * No physical file move occurs - hash-sharded storage is collection-agnostic.
   * Args:
   * request: MoveFilesRequest with pdf_path, xml_path, and destination_collection
   * repo: File repository (injected)
   * current_user: Current user dict (injected)
   * Returns:
   * MoveFilesResponse with new paths (same as input in hash-based system)
   * Raises:
   * HTTPException: 403 if insufficient permissions, 404 if file not found
   *
   * @param {MoveFilesRequest} requestBody
   * @returns {Promise<MoveFilesResponse>}
   */
  async filesMove(requestBody) {
    const endpoint = `/files/move`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Copy files to an additional collection.
   * In the multi-collection system, this adds the destination collection
   * to the document's doc_collections array while keeping existing collections.
   * No physical file copy occurs - hash-sharded storage is collection-agnostic.
   * TEI files inherit collections from their associated PDF.
   * Args:
   * body: CopyFilesRequest with pdf_path, xml_path, and destination_collection
   * repo: File repository (injected)
   * current_user: Current user dict (injected)
   * Returns:
   * CopyFilesResponse with paths (same as input in hash-based system)
   * Raises:
   * HTTPException: 403 if insufficient permissions, 404 if file not found
   *
   * @param {CopyFilesRequest} requestBody
   * @returns {Promise<CopyFilesResponse>}
   */
  async filesCopy(requestBody) {
    const endpoint = `/files/copy`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Get all active locks for the current session.
   * Returns a list of file stable_ids locked by this session.
   * Args:
   * repo: File repository (injected)
   * session_id: Current session ID (injected)
   * Returns:
   * GetLocksResponse: List of file stable_ids locked by this session
   *
   * @returns {Promise<GetLocksResponse>}
   */
  async filesLocks() {
    const endpoint = `/files/locks`
    return this.callApi(endpoint);
  }

  /**
   * Check if a file is locked.
   * Args:
   * request: CheckLockRequest with file_id (stable_id or full hash)
   * repo: File repository (injected)
   * session_id: Current session ID (injected)
   * Returns:
   * CheckLockResponse with is_locked and locked_by fields
   *
   * @param {CheckLockRequest} requestBody
   * @returns {Promise<CheckLockResponse>}
   */
  async filesCheckLock(requestBody) {
    const endpoint = `/files/check_lock`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Acquire a lock for editing. With `take_over`, a lock held by another session of the same user
   * is transferred to this session, and the other session receives a `lockTakenOver` event.
   * Args:
   * request: AcquireLockRequest with file_id (stable_id or full hash) and take_over
   * repo: File repository (injected)
   * session_id: Current session ID (injected)
   * current_user: Current user dict (injected)
   * sse_service: SSE service (injected)
   * session_manager: Session manager (injected)
   * Returns:
   * "OK" string on success
   * Raises:
   * HTTPException: 403 if insufficient permissions, 404 if file not found, 423 if cannot acquire lock,
   * with a LockedDetail that says who holds the lock
   *
   * @param {AcquireLockRequest} requestBody
   * @returns {Promise<string>}
   */
  async filesAcquireLock(requestBody) {
    const endpoint = `/files/acquire_lock`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Release a lock.
   * Args:
   * request: ReleaseLockRequest with file_id (stable_id or full hash)
   * repo: File repository (injected)
   * session_id: Current session ID (injected)
   * Returns:
   * ReleaseLockResponse with action and message
   * Raises:
   * HTTPException: 409 if failed to release lock
   *
   * @param {ReleaseLockRequest} requestBody
   * @returns {Promise<ReleaseLockResponse>}
   */
  async filesReleaseLock(requestBody) {
    const endpoint = `/files/release_lock`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Refresh file lock (keep-alive).
   * The existing acquire_lock function already handles refreshing
   * a lock if it's owned by the same session.
   * Note: No cache_status in FastAPI (deprecated - database is always current).
   * Args:
   * request: HeartbeatRequest with file_id (stable_id or full hash)
   * repo: File repository (injected)
   * session_id: Current session ID (injected)
   * Returns:
   * HeartbeatResponse with status='lock_refreshed'
   * Raises:
   * HTTPException: 409 if failed to refresh lock
   *
   * @param {HeartbeatRequest} requestBody
   * @returns {Promise<HeartbeatResponse>}
   */
  async filesHeartbeat(requestBody) {
    const endpoint = `/files/heartbeat`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Export files as a downloadable zip archive or return export statistics.
   * Two-step export process:
   * 1. Call without download=true to get stats (files_exported count)
   * 2. If files_exported > 0, call with download=true to get the ZIP
   * Requires valid session authentication. Exports files filtered by:
   * - Collections: If specified, only those collections (filtered by user access)
   * - Variants: Optional variant filtering with glob pattern support
   * - User access control: Only collections user has access to
   * Args:
   * collections: Comma-separated collection names (optional)
   * variants: Comma-separated variant names (optional)
   * include_versions: Include versioned TEI files (default: False)
   * group_by: Directory grouping: "type", "collection", or "variant"
   * download: If true, return ZIP file; if false, return stats JSON
   * additional_formats: JSON array of additional export formats [{'id': str, 'url': str}]
   * db: Database manager (injected)
   * repo: File repository (injected)
   * storage: File storage (injected)
   * current_user: Current user dict (injected)
   * Returns:
   * FileResponse with zip archive (download=true) or JSONResponse with stats
   *
   * @param {Object=} params - Query parameters
   * @param {(string | null)=} params.collections
   * @param {(string | null)=} params.variants
   * @param {boolean=} params.include_versions
   * @param {boolean=} params.tei_only
   * @param {string=} params.group_by
   * @param {boolean=} params.download
   * @param {(string | null)=} params.additional_formats
   * @returns {Promise<any>}
   */
  async export(params) {
    const endpoint = `/export`
    return this.callApi(endpoint, 'GET', params);
  }

  /**
   * Import files from an uploaded zip archive.
   *
   * @param {File|Blob} file - Zip archive containing the files to import
   * @param {Object=} params - Query parameters
   * @param {(string | null)=} params.collection - Collection name for all imported files
   * @param {boolean=} params.recursive_collections - Use subdirectory names as collection names
   * @returns {Promise<ImportResponse>}
   */
  async import(file, params = {}) {
    const query = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
      if (value !== null && value !== undefined) query.append(key, String(value))
    }
    const queryString = query.toString()
    const endpoint = `/import${queryString ? '?' + queryString : ''}`
    const formData = new FormData()
    formData.append('file', file)
    return this.callApi(endpoint, 'POST', formData);
  }

  /**
   * Get file metadata by stable_id.
   * Returns complete file metadata if user has access to the file's collections.
   * Args:
   * stable_id: The stable_id of the file
   * user: Authenticated user
   * file_repo: File repository instance
   * Returns:
   * Complete file metadata
   * Raises:
   * HTTPException: If file not found or user doesn't have access
   *
   * @param {string} stable_id
   * @returns {Promise<FileMetadata>}
   */
  async filesGetMetadata(stable_id) {
    const endpoint = `/files/${stable_id}/metadata`
    return this.callApi(endpoint);
  }

  /**
   * The page and layout hints of every line of the document's `<text>`, from the layout provider
   * of its variant.
   *
   * @param {string} stable_id
   * @returns {Promise<LineLayoutResponse>}
   */
  async filesGetLayout(stable_id) {
    const endpoint = `/files/${stable_id}/layout`
    return this.callApi(endpoint);
  }

  /**
   * Update file metadata in the database.
   * Args:
   * stable_id: The stable_id of the file to update
   * metadata: Updated metadata fields
   * user: Authenticated user
   * file_repo: File repository instance
   * Returns:
   * Success message
   * Raises:
   * HTTPException: If file not found or user doesn't have access
   *
   * @param {string} stable_id
   * @param {UpdateFileMetadataRequest} requestBody
   * @returns {Promise<any>}
   */
  async filesPatchMetadata(stable_id, requestBody) {
    const endpoint = `/files/${stable_id}/metadata`
    return this.callApi(endpoint, 'PATCH', requestBody);
  }

  /**
   * Set a file as the gold standard for its document and variant.
   * Only users with reviewer or admin role can set gold standard.
   * Unsets gold standard for all other files with the same doc_id and variant.
   * Args:
   * stable_id: The stable_id of the file to make gold standard
   * user: Authenticated user
   * file_repo: File repository instance
   * Returns:
   * Success message
   * Raises:
   * HTTPException: If file not found, user doesn't have access, or user lacks reviewer role
   *
   * @param {string} stable_id
   * @returns {Promise<any>}
   */
  async filesGoldStandard(stable_id) {
    const endpoint = `/files/${stable_id}/gold-standard`
    return this.callApi(endpoint, 'POST');
  }

  /**
   * Update document ID for all files belonging to a document.
   * Only users with reviewer or admin role can update doc_id.
   * Updates doc_id for all files (PDF and artifacts) with the same doc_id.
   * Also updates the fileref in all TEI XML files.
   * Args:
   * stable_id: The stable_id of any file belonging to the document
   * request: Request body with new doc_id
   * user: Authenticated user
   * file_repo: File repository instance
   * file_storage: File storage instance
   * Returns:
   * Success message
   * Raises:
   * HTTPException: If file not found, user doesn't have access, or lacks reviewer role
   *
   * @param {string} stable_id
   * @param {UpdateDocIdRequest} requestBody
   * @returns {Promise<any>}
   */
  async filesDocId(stable_id, requestBody) {
    const endpoint = `/files/${stable_id}/doc-id`
    return this.callApi(endpoint, 'PATCH', requestBody);
  }

  /**
   * Get current access control mode and defaults.
   *
   * @param {Object=} params - Query parameters
   * @param {(string | null)=} params.project
   * @returns {Promise<AccessControlModeResponse>}
   */
  async filesAccessControlMode(params) {
    const endpoint = `/files/access_control_mode`
    return this.callApi(endpoint, 'GET', params);
  }

  /**
   * Get permissions for an artifact (granular mode only).
   *
   * @param {string} stable_id
   * @returns {Promise<DocumentPermissionsModel>}
   */
  async filesPermissions(stable_id) {
    const endpoint = `/files/permissions/${stable_id}`
    return this.callApi(endpoint);
  }

  /**
   * Set permissions for an artifact (owner/reviewer only, granular mode only).
   *
   * @param {SetPermissionsRequest} requestBody
   * @returns {Promise<DocumentPermissionsModel>}
   */
  async filesSetPermissions(requestBody) {
    const endpoint = `/files/set_permissions`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Subscribe to Server-Sent Events stream.
   * Establishes a long-lived HTTP connection for receiving real-time updates.
   * Client should connect before initiating sync operations.
   * The stream sends events in SSE format:
   * ```
   * event: syncProgress
   * data: 42
   * event: syncMessage
   * data: Downloading files...
   * ```
   * Example event types:
   * - connected: Initial connection confirmation
   * - syncProgress: Progress percentage (0-100)
   * - syncMessage: Status message
   * - syncComplete: Sync finished successfully
   * - syncError: Sync error occurred
   * Returns:
   * StreamingResponse with text/event-stream content type
   *
   * @returns {Promise<any>}
   */
  async sseSubscribe() {
    const endpoint = `/sse/subscribe`
    return this.callApi(endpoint);
  }

  /**
   * Test endpoint that echoes a list of messages as SSE events.
   * This endpoint is used for testing SSE functionality. It sends each message
   * in the provided list as a separate SSE event to the client.
   * Args:
   * messages: List of strings to echo as SSE messages
   * Returns:
   * dict: Summary of messages sent
   * Note:
   * Client must be subscribed to /sse/subscribe before calling this endpoint.
   * Messages are sent to the session's SSE queue (based on session_id).
   *
   * @param {Array<string>} requestBody
   * @returns {Promise<any>}
   */
  async sseTestEcho(requestBody) {
    const endpoint = `/sse/test/echo`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Test endpoint that broadcasts a message to all active sessions.
   * This endpoint is used for testing the broadcast_to_all_sessions utility.
   * It sends the provided message as an SSE event to all active sessions.
   * Args:
   * body: Dictionary containing "message" field to broadcast
   * Returns:
   * dict: Summary with status and sessions notified
   * Note:
   * All clients must be subscribed to /sse/subscribe to receive the broadcast.
   *
   * @param {Object<string, any>} requestBody
   * @returns {Promise<any>}
   */
  async sseTestBroadcast(requestBody) {
    const endpoint = `/sse/test/broadcast`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Test endpoint that simulates a progress bar workflow.
   * Sends progressShow, progressValue, progressLabel, progressTitle and progressHide events
   * to test the frontend progress widget.
   * Args:
   * body: Optional dictionary with:
   * - steps: Number of progress steps (default: 5)
   * - delay_ms: Delay between steps in ms (default: 500)
   * - label_prefix: Prefix for step labels (default: "Processing step")
   * - title: Widget title (default: "Progress test")
   * Returns:
   * dict: Summary with status and progress_id
   * Note:
   * Client must be subscribed to /sse/subscribe before calling this endpoint.
   *
   * @param {Object<string, any>} requestBody
   * @returns {Promise<any>}
   */
  async sseTestProgress(requestBody) {
    const endpoint = `/sse/test/progress`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Enable maintenance mode: show a blocking spinner on all clients.
   *
   * @param {MaintenanceOnRequest} requestBody
   * @returns {Promise<any>}
   */
  async maintenanceOn(requestBody) {
    const endpoint = `/maintenance/on`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Disable maintenance mode: remove the blocking spinner on all clients.
   *
   * @param {MaintenanceOffRequest} requestBody
   * @returns {Promise<any>}
   */
  async maintenanceOff(requestBody) {
    const endpoint = `/maintenance/off`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Server-side state that the loaded frontend depends on; no authentication required.
   *
   * Clients compare it with the value at page load and reload when it changes:
   * `data_restore` changes when a backup has been restored, `plugins_version` when the
   * plugins were changed (it is null while the workers still have to restart).
   *
   * @returns {Promise<MaintenanceStatus>}
   */
  async maintenanceStatus() {
    const endpoint = `/maintenance/status`
    return this.callApi(endpoint, 'GET');
  }

  /**
   * Force all clients to reload the page.
   *
   * @returns {Promise<any>}
   */
  async maintenanceReload() {
    const endpoint = `/maintenance/reload`
    return this.callApi(endpoint, 'POST');
  }

  /**
   * List all discovered plugins with status, dependencies and README link.
   *
   * @returns {Promise<PluginAdminListResponse>}
   */
  async pluginsAdmin() {
    const endpoint = `/plugins/admin`
    return this.callApi(endpoint);
  }

  /**
   * Enable a plugin (and, with cascade, the disabled plugins it requires).
   *
   * @param {string} plugin_id
   * @param {ChangeRequest} requestBody
   * @returns {Promise<ChangeResult>}
   */
  async pluginsAdminEnable(plugin_id, requestBody) {
    const endpoint = `/plugins/admin/${plugin_id}/enable`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Disable a plugin (and, with cascade, deactivate the plugins that depend on it).
   *
   * @param {string} plugin_id
   * @param {ChangeRequest} requestBody
   * @returns {Promise<ChangeResult>}
   */
  async pluginsAdminDisable(plugin_id, requestBody) {
    const endpoint = `/plugins/admin/${plugin_id}/disable`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * List the plugins that can be installed from the plugin repositories (cached for an hour unless refresh is set).
   *
   * @param {Object=} params - Query parameters
   * @param {boolean=} params.refresh
   * @returns {Promise<AvailablePluginsResponse>}
   */
  async pluginsAdminAvailable(params) {
    const endpoint = `/plugins/admin/available`
    return this.callApi(endpoint, 'GET', params);
  }

  /**
   * Install or upgrade a plugin from a release of a plugin repository.
   * A new plugin is installed disabled. Refusals have a structured detail (InstallErrorDetail).
   *
   * @param {InstallRequest} requestBody
   * @returns {Promise<InstallResult>}
   */
  async pluginsAdminInstall(requestBody) {
    const endpoint = `/plugins/admin/install`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Remove a plugin installed in the plugin manager; its files are deleted at the next restart.
   *
   * @param {string} plugin_id
   * @param {ChangeRequest} requestBody
   * @returns {Promise<InstallResult>}
   */
  async pluginsAdminRemove(plugin_id, requestBody) {
    const endpoint = `/plugins/admin/${plugin_id}/remove`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Restart the server's worker processes one after the other, to apply plugin upgrades and removals.
   *
   * @returns {Promise<RestartResult>}
   */
  async pluginsAdminRestart() {
    const endpoint = `/plugins/admin/restart`
    return this.callApi(endpoint, 'POST');
  }

  /**
   * List the running jobs of all users that a restart of the worker processes interrupts, and whether each is resumed afterwards.
   *
   * @returns {Promise<RestartJobsResponse>}
   */
  async pluginsAdminRestartJobs() {
    const endpoint = `/plugins/admin/restart/jobs`
    return this.callApi(endpoint, 'GET');
  }

  /**
   * List available plugins filtered by user roles and optional category.
   * Args:
   * category: Optional category filter (e.g., "document")
   * current_user: Current authenticated user (optional)
   * Returns:
   * List of plugin metadata dicts
   *
   * @param {Object=} params - Query parameters
   * @param {(string | null)=} params.category
   * @returns {Promise<PluginListResponse>}
   */
  async plugins(params) {
    const endpoint = `/plugins`
    return this.callApi(endpoint, 'GET', params);
  }

  /**
   * Execute a plugin endpoint.
   * Args:
   * plugin_id: Plugin identifier
   * exec_request: Execution request with endpoint and params
   * request: FastAPI request object (for session_id extraction)
   * current_user: Current authenticated user (optional)
   * Returns:
   * Execution result
   * Raises:
   * HTTPException: If plugin/endpoint not found or execution fails
   *
   * @param {string} plugin_id
   * @param {ExecuteRequest} requestBody
   * @returns {Promise<ExecuteResponse>}
   */
  async pluginsExecute(plugin_id, requestBody) {
    const endpoint = `/plugins/${plugin_id}/execute`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Create a single-use token that opens a backend plugin page without the session id in its URL.
   * Open the page as `/api/plugins/<id>/<route>?launch=<token>`. The server redeems the token, sets
   * an HttpOnly cookie scoped to `/api/plugins/` and redirects to the URL without the token. The
   * token expires after `expires_in` seconds.
   *
   * @returns {Promise<LaunchTokenResponse>}
   */
  async pluginsLaunchToken() {
    const endpoint = `/plugins/launch-token`
    return this.callApi(endpoint, 'POST');
  }

  /**
   * Create a single-use token that opens an event stream without the session id in its URL.
   * `EventSource` cannot send the `X-Session-ID` header. Open the stream as
   * `/api/v1/sse/subscribe?stream_token=<token>` or `/api/v1/jobs/events?stream_token=<token>`.
   * The token can be used once and expires after `expires_in` seconds; request a new one for
   * each connection, including reconnects.
   *
   * @returns {Promise<StreamTokenResponse>}
   */
  async sseToken() {
    const endpoint = `/sse/token`
    return this.callApi(endpoint, 'POST');
  }

  /**
   * Serve file content by document identifier (stable_id or full hash).
   * Returns the actual file content with appropriate MIME type.
   * Access control is enforced.
   * Args:
   * document_id: stable_id or full hash (64 chars)
   * repo: File repository (injected)
   * storage: File storage (injected)
   * current_user: Current user dict (injected)
   * Returns:
   * FileResponse with file content
   * Raises:
   * HTTPException: 404 if file not found, 403 if access denied
   *
   * @param {string} document_id
   * @returns {Promise<any>}
   */
  async files(document_id) {
    const endpoint = `/files/${document_id}`
    return this.callApi(endpoint);
  }

  /**
   * Submit a job. With `idempotencyKey`, a retry returns the same job.
   *
   * @param {JobSubmitRequest} requestBody
   * @param {{idempotencyKey?: string}} [options]
   * @returns {Promise<Job>}
   */
  async jobsSubmit(requestBody, { idempotencyKey } = {}) {
    const endpoint = `/jobs`
    const headers = idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}
    return this.callApi(endpoint, 'POST', requestBody, undefined, headers);
  }

  /**
   * List the jobs visible to the user, oldest first.
   *
   * @param {JobListFilter} [filter]
   * @returns {Promise<Array<Job>>}
   */
  async jobsList({ status, type, mine, resumable } = {}) {
    const endpoint = `/jobs${jobsQuery({ status, type, mine, resumable })}`
    return this.callApi(endpoint);
  }

  /**
   * Return a job.
   *
   * @param {string} jobId
   * @param {{steps?: boolean}} [options] - `steps`: include the saved steps
   * @returns {Promise<Job>}
   */
  async jobsGet(jobId, { steps = false } = {}) {
    const endpoint = `/jobs/${encodeURIComponent(jobId)}${jobsQuery({ steps: steps || undefined })}`
    return this.callApi(endpoint);
  }

  /**
   * Cancel a job: a queued or interrupted one at once, an active one at its driver's next check.
   *
   * @param {string} jobId
   * @returns {Promise<Job>}
   */
  async jobsCancel(jobId) {
    const endpoint = `/jobs/${encodeURIComponent(jobId)}/cancel`
    return this.callApi(endpoint, 'POST');
  }

  /**
   * Delete a job.
   *
   * @param {string} jobId
   * @returns {Promise<void>}
   */
  async jobsDelete(jobId) {
    const endpoint = `/jobs/${encodeURIComponent(jobId)}`
    return this.callApi(endpoint, 'DELETE');
  }

  /**
   * Start, take over or resume a client job. Returns the job with its steps.
   * Rejected with 409 if another holder's lease is valid.
   *
   * @param {string} jobId
   * @param {{holder: string}} requestBody
   * @returns {Promise<Job>}
   */
  async jobsClaim(jobId, { holder }) {
    const endpoint = `/jobs/${encodeURIComponent(jobId)}/claim`
    return this.callApi(endpoint, 'POST', { holder });
  }

  /**
   * Renew the lease of a client job; the job says whether a cancel was requested.
   *
   * @param {string} jobId
   * @param {{holder: string}} requestBody
   * @returns {Promise<Job>}
   */
  async jobsHeartbeat(jobId, { holder }) {
    const endpoint = `/jobs/${encodeURIComponent(jobId)}/heartbeat`
    return this.callApi(endpoint, 'POST', { holder });
  }

  /**
   * Save a step (checkpoint) of a client job.
   *
   * @param {string} jobId
   * @param {string} key
   * @param {{holder: string, result: *}} requestBody
   * @returns {Promise<void>}
   */
  async jobsSaveStep(jobId, key, { holder, result }) {
    const endpoint = `/jobs/${encodeURIComponent(jobId)}/steps/${encodeURIComponent(key)}`
    return this.callApi(endpoint, 'PUT', { holder, result });
  }

  /**
   * Report progress of a client job and renew its lease.
   *
   * @param {string} jobId
   * @param {{holder: string, progress?: Partial<JobProgress>, message?: string, data?: *}} requestBody
   * @returns {Promise<Job>}
   */
  async jobsReport(jobId, { holder, progress, message, data }) {
    const endpoint = `/jobs/${encodeURIComponent(jobId)}/report`
    return this.callApi(endpoint, 'POST', { holder, progress, message, data });
  }

  /**
   * Finish a client job with `{holder, result}`, `{holder, error: {message, status}}` or `{holder, cancelled: true}`.
   *
   * @param {string} jobId
   * @param {{holder: string, result?: *, error?: JobErrorInfo, cancelled?: boolean}} requestBody
   * @returns {Promise<Job>}
   */
  async jobsFinish(jobId, requestBody) {
    const endpoint = `/jobs/${encodeURIComponent(jobId)}/finish`
    return this.callApi(endpoint, 'POST', requestBody);
  }

  /**
   * Cancel all matching unfinished jobs (admin).
   *
   * @param {JobBulkFilter} [filter]
   * @returns {Promise<{count: number}>}
   */
  async jobsCancelAll(filter = {}) {
    const endpoint = `/jobs/cancel-all`
    return this.callApi(endpoint, 'POST', filter);
  }

  /**
   * Delete all matching jobs (admin).
   *
   * @param {JobBulkFilter} [filter]
   * @returns {Promise<{count: number}>}
   */
  async jobsDeleteAll({ type, owner, status } = {}) {
    const endpoint = `/jobs${jobsQuery({ type, owner, status })}`
    return this.callApi(endpoint, 'DELETE');
  }

  /**
   * List the registered job types.
   *
   * @returns {Promise<Array<JobTypeInfo>>}
   */
  async jobsTypes() {
    const endpoint = `/jobs/types`
    return this.callApi(endpoint);
  }

}
