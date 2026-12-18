/**
 * Document Actions Plugin - Handles document operations (save, version, delete)
 */

/**
 * @import { PluginContext } from '../../modules/plugin-context.js'
 * @import { ApplicationState } from '../../state.js'
 * @import { RespStmt, RevisionChange, Edition} from '../../modules/tei-utils.js'
 * @import { Artifact } from '../../modules/file-data-utils.js'
 * @import { documentActionButtonsPart } from './document-action-buttons.types.js'
 * @import { saveDocumentDialogPart } from './save-document-dialog.types.js'
 */

import { Plugin } from '../../modules/plugin-base.js'
import ep from '../../extension-points.js'
import { testLog } from '../../modules/test-log.js'
import { getFileDataById, documentHasPdf, findCurrentDescendants } from '../../modules/file-data-utils.js'
import { registerTemplate, createSingleFromTemplate } from '../../ui.js'
import { notify } from '../../modules/sl-utils.js'
import * as tei_utils from '../../modules/tei-utils.js'
import { prettyPrintXmlDom } from '../../modules/xml-utils.js'
import { userHasRole, isGoldFile, isFrozenFile } from '../../modules/acl-utils.js'
import { removeUnitReviews, parseSummary, LIST_TYPE as UNIT_REVIEW_LIST_TYPE } from '../../modules/unit-review.js'
import { LIST_TYPE as UNIT_COMMENT_LIST_TYPE } from '../../modules/unit-comments.js'
import { removeStandOffLists } from '../../modules/standoff-list.js'
import { hasTranslation, t } from '../../modules/i18n.js'


// Register templates
await registerTemplate('document-action-buttons', new URL('./document-action-buttons.html', import.meta.url))
await registerTemplate('save-document-dialog', new URL('./save-document-dialog.html', import.meta.url))

class DocumentActionsPlugin extends Plugin {
  static extensionPoints = [ep.toolbar.contentItems];

  /** @param {PluginContext} context */
  constructor(context) {
    super(context, { name: 'document-actions', deps: ['file-selection', 'authentication', 'access-control', 'config', 'logger', 'dialog', 'client'], lazyDeps: ['filedata', 'services', 'xmleditor'] })
  }

  /** @type {HTMLSpanElement & documentActionButtonsPart} */
  #ui = null

  /** @type {import('../../ui.js').SlDialog & saveDocumentDialogPart} */
  #dialogUi = null

  get #client() { return this.getDependency('client') }
  get #logger() { return this.getDependency('logger') }
  get #filedata() { return this.getDependency('filedata') }
  get #services() { return this.getDependency('services') }

  /**
   * Hides the merge view, if the merge-view plugin is active
   * @returns {Promise<void>}
   */
  async #hideMergeView() {
    await this.context.invokePluginEndpoint(ep.mergeView.hide, [], { throws: true })
  }
  get #xmlEditor() { return this.getDependency('xmleditor') }

  /**
   * Extension point handler for `ep.toolbar.contentItems`.
   * Called by ToolbarPlugin during start() to collect this plugin's toolbar contribution.
   * @returns {Array<{element: HTMLElement, section: 'center', order: number, priority: number}>}
   */
  [ep.toolbar.contentItems]() {
    return [{ element: this.#ui, section: 'center', order: 92, priority: 8 }]
  }

  /**
   * @param {ApplicationState} _state
   */
  async install(_state) {
    await super.install(_state)
    this.#logger.debug(`Installing plugin "document-actions"`)

    const span = createSingleFromTemplate('document-action-buttons')
    this.#ui = this.createUi(span)
    const dialog = createSingleFromTemplate('save-document-dialog', document.body)
    this.#dialogUi = this.createUi(dialog)

    const da = this.#ui.documentActions
    da.saveRevision.addEventListener('click', () => this.saveRevision())
    da.deleteCurrentVersion.addEventListener('click', () => this.deleteCurrentVersion())
    da.deleteVersionHistory.addEventListener('click', () => this.deleteVersionHistory().catch(e => {
      console.error(e)
      notify(String(e?.message || e), "danger", "exclamation-octagon")
    }))
    da.deleteAllVersions.addEventListener('click', () => this.deleteAllVersions())
    da.deleteAll.addEventListener('click', () => this.deleteAll().catch(e => {
      console.error(e)
      notify(String(e), "danger", "exclamation-octagon")
    }))
  }

  /**
   * Append a button to the document-actions button group.
   * Use this instead of accessing `ui.toolbar.documentActions` directly.
   * @param {HTMLElement} element
   */
  addButton(element) {
    this.#ui.documentActions.append(element)
  }

  /**
   * @param {string[]} _changedKeys
   */
  async onStateUpdate(_changedKeys) {
    const state = this.state
    const da = this.#ui.documentActions

    da.childNodes.forEach(el => {
      if (el instanceof HTMLElement && 'disabled' in el) {
        // @ts-ignore
        el.disabled = state.offline
      }
    })
    if (state.offline) return

    const isReviewer = userHasRole(state.user, ["admin", "reviewer"])
    const isAnnotator = userHasRole(state.user, ["admin", "reviewer", "annotator"])
    const userData = this.getDependency('authentication').getUser()
    const pdfData = state.fileData?.find(/** @param {any} f */ f => documentHasPdf(f, state.pdf))
    const isPdfOwner = Boolean(userData?.username && pdfData?.source?.created_by === userData.username)

    if (isAnnotator || isReviewer || isPdfOwner) {
      da.deleteAll.disabled = !Boolean(state.pdf) || (!isReviewer && !isPdfOwner)
      da.deleteAllVersions.disabled = !isReviewer || this.getDependency('file-selection').getOptionValues('xml').length < 2
      da.deleteCurrentVersion.disabled = !state.xml || state.editorReadOnly || (isGoldFile(state.xml) && !isReviewer)
      da.deleteVersionHistory.disabled = !this.#hasDeletableHistory(state.xml) || state.editorReadOnly
    } else {
      for (const btn of [da.deleteAll, da.deleteAllVersions, da.deleteCurrentVersion, da.deleteVersionHistory]) {
        btn.disabled = true
      }
    }

    da.deleteBtn.disabled =
      da.deleteCurrentVersion.disabled &&
      da.deleteVersionHistory.disabled &&
      da.deleteAllVersions.disabled &&
      da.deleteAll.disabled

    da.saveRevision.disabled = isAnnotator ? !Boolean(state.xml) : true
  }

  /**
   * Deletes the current version of the document
   */
  async deleteCurrentVersion() {
    const state = this.state
    const xmlValue = state.xml || ''
    const fileSelection = this.getDependency('file-selection')
    const versionLabel = fileSelection.getOptionValues('xml').find(o => o.value === xmlValue)?.label

    if (!xmlValue) {
      this.getDependency('dialog').error(t('document-actions:delete.no_file'))
      return
    }

    if (state.pdf && typeof xmlValue === 'string') {
      const fileData = getFileDataById(xmlValue)
      if (fileData && fileData.type === 'gold' && !userHasRole(state.user, ['admin', 'reviewer'])) {
        this.getDependency('dialog').error(t('document-actions:delete.gold'))
      }
    }

    const filePathsToDelete = [xmlValue]
    if (filePathsToDelete.length > 0) {
      const versionName = versionLabel || t('document-actions:delete.current_version')
      const msg = t('document-actions:delete.confirm_current', { name: versionName })
      if (!await this.getDependency('dialog').confirm(msg, t('common:delete'), 'warning')) return

      await this.#hideMergeView()
      await this.#client.apiClient.filesDelete({ files: /** @type {string[]} */ (filePathsToDelete) })
      try {
        await this.dispatchStateChange({ xml: null })
        await this.getDependency('file-selection').reload()
        const xml = this.getDependency('file-selection').getDefaultVersion()
        await this.#services.load({ xml })
        testLog('VERSION_DELETED', { deletedId: xmlValue, loadedId: xml ?? null })
        notify(t('document-actions:delete.deleted_current', { name: versionName }))
        this.context.invokePluginEndpoint(ep.sync.syncFiles, state)
          .then(summary => summary && console.debug(summary))
          .catch(e => console.error(e))
      } catch (error) {
        console.error(error)
        this.getDependency('dialog').error(String(error))
      }
    }
  }

  /**
   * Whether a file is a version (not gold, not frozen) copied from another version, so that
   * deleting it with its history can remove more than the version itself
   * @param {string|null} xml - The file id
   * @returns {boolean}
   */
  #hasDeletableHistory(xml) {
    if (!xml || isGoldFile(xml) || isFrozenFile(xml)) return false
    const fileData = getFileDataById(xml)
    if (fileData?.type !== 'artifact') return false
    const parentId = /** @type {Artifact} */ (fileData.item).parent_id
    if (!parentId) return false
    const parent = getFileDataById(parentId)
    return parent?.type === 'artifact' && !/** @type {Artifact} */ (parent.item).is_gold_standard
  }

  /**
   * Deletes the current version together with its history: the ancestors that no other version
   * descends from. The server determines the files (it sees versions the user may not see), so
   * a dry run lists them for the confirmation first.
   */
  async deleteVersionHistory() {
    const state = this.state
    const xml = state.xml
    if (!xml) {
      this.getDependency('dialog').error(t('document-actions:delete.no_file'))
      return
    }

    const api = this.#client.apiClient
    const { files } = await api.filesDeleteHistory({ file_id: xml, dry_run: true })
    const labels = this.getDependency('file-selection').getOptionValues('xml')
    const describe = (/** @type {string} */ id) =>
      labels.find(o => o.value === id)?.label || getFileDataById(id)?.item?.label || id
    const list = files.map(id => `- ${describe(id)}`).join('\n')
    const msg = files.length > 1
      ? t('document-actions:delete.confirm_history', { count: files.length - 1, list })
      : t('document-actions:delete.confirm_history_none', { name: describe(xml) })
    if (!await this.getDependency('dialog').confirm(msg, t('common:delete'), 'warning')) return

    await this.#hideMergeView()
    const result = await api.filesDeleteHistory({ file_id: xml })
    try {
      await this.dispatchStateChange({ xml: null })
      await this.getDependency('file-selection').reload()
      const next = this.getDependency('file-selection').getDefaultVersion()
      await this.#services.load({ xml: next })
      notify(t('document-actions:delete.deleted_versions', { count: result.files.length }))
      this.context.invokePluginEndpoint(ep.sync.syncFiles, state)
        .then(summary => summary && console.debug(summary))
        .catch(e => console.error(e))
    } catch (error) {
      console.error(error)
      this.getDependency('dialog').error(String(error))
    }
  }

  /**
   * Deletes all versions of the document, leaving only the gold standard version
   */
  async deleteAllVersions() {
    const state = this.state
    if (!state?.fileData) throw new Error("No file data")

    const selectedFile = state.fileData.find(file => documentHasPdf(file, state.pdf))

    if (!selectedFile || !selectedFile.artifacts) return

    let artifactsToDelete = selectedFile.artifacts.filter(/** @param {any} a */ a => !a.is_gold_standard)
    const { variant } = state

    if (variant === "none") {
      artifactsToDelete = artifactsToDelete.filter(/** @param {any} artifact */ artifact => !artifact.variant)
    } else if (variant && variant !== "") {
      artifactsToDelete = artifactsToDelete.filter(/** @param {any} artifact */ artifact => artifact.variant === variant)
    }

    const filePathsToDelete = artifactsToDelete.map(/** @param {any} artifact */ artifact => artifact.id)

    if (filePathsToDelete.length > 0) {
      const msg = t(`document-actions:delete.confirm_versions${variantSuffix(variant)}`, { count: filePathsToDelete.length, variant })
      if (!await this.getDependency('dialog').confirm(msg, t('common:delete'), 'warning')) return
    } else {
      notify(variant === "none" ? t('document-actions:delete.none_no_variant') : t('document-actions:delete.none_variant', { variant }))
      return
    }

    await this.#hideMergeView()
    try {
      await this.#client.apiClient.filesDelete({ files: filePathsToDelete })
    } catch (err) {
      notify(err.message || t('document-actions:delete.failed'), 'danger', 'exclamation-octagon')
      await this.getDependency('file-selection').reload()
      return
    }
    try {
      await this.dispatchStateChange({ xml: null })
      await this.getDependency('file-selection').reload()

      let goldToLoad = null
      if (selectedFile.artifacts) {
        const goldArtifacts = selectedFile.artifacts.filter(/** @param {any} a */ a => a.is_gold_standard)
        if (variant === "none") {
          goldToLoad = goldArtifacts.find(/** @param {any} gold */ gold => !gold.variant)
        } else if (variant && variant !== "") {
          goldToLoad = goldArtifacts.find(/** @param {any} gold */ gold => gold.variant === variant)
        } else {
          goldToLoad = goldArtifacts[0]
        }
      }

      if (goldToLoad) {
        await this.#services.load({ xml: goldToLoad.id })
      }

      notify(t(`document-actions:delete.deleted_all_versions${variantSuffix(variant)}`, { variant }))
      this.context.invokePluginEndpoint(ep.sync.syncFiles, state)
        .then(summary => summary && console.debug(summary))
        .catch(e => console.error(e))
    } catch (error) {
      console.error(error)
      this.getDependency('dialog').error(String(error))
    }
  }

  /**
   * Deletes all versions of the document and the PDF file
   */
  async deleteAll() {
    const state = this.state
    const userData = this.getDependency('authentication').getUser()
    const pdfData = state.fileData?.find(/** @param {any} f */ f => documentHasPdf(f, state.pdf))
    const isOwner = Boolean(userData?.username && pdfData?.source?.created_by === userData.username)
    const isReviewer = userHasRole(state.user, ["admin", "reviewer"])

    if (!isReviewer && !isOwner) {
      notify(t('document-actions:delete.not_owner'), "warning", "exclamation-triangle")
      return
    }

    const fileSelection = this.getDependency('file-selection')

    // all PDFs of the document (#944) and its versions
    const pdfIds = pdfData ? (pdfData.pdfs?.length ? pdfData.pdfs.map(/** @param {any} p */ p => p.id) : [pdfData.source.id]) : [state.pdf]
    const filePathsToDelete = Array.from(new Set(
      pdfIds
        .concat(fileSelection.getOptionValues('xml').map(o => o.value))
    )).filter(Boolean)

    if (filePathsToDelete.length > 0) {
      const msg = t('document-actions:delete.confirm_files', { count: filePathsToDelete.length })
      if (!await this.getDependency('dialog').confirm(msg, t('common:delete'), 'warning')) return
    }

    await this.#hideMergeView()
    this.#logger.debug("Deleting files:" + filePathsToDelete.join(", "))

    try {
      await this.#client.apiClient.filesDelete({ files: /** @type {string[]} */ (filePathsToDelete) })
      notify(t('document-actions:delete.deleted_files', { count: filePathsToDelete.length }))
      this.context.invokePluginEndpoint(ep.sync.syncFiles, state)
        .then(summary => summary && console.debug(summary))
        .catch(e => console.error(e))
    } catch (error) {
      const errorMessage = String(error)
      console.error(errorMessage)
      notify(errorMessage, "warning")
    } finally {
      await this.getDependency('file-selection').reload({ refresh: true })
      await this.dispatchStateChange({ xml: null, pdf: null })
    }
  }

  /**
   * Called when the "Save Revision" button is executed.
   */
  async saveRevision() {
    const state = this.state
    const dlg = this.#dialogUi
    const userData = /** @type {any} */ (this.getDependency('authentication').getUser())

    if (!(await this.#confirmCopyOfOutdatedVersion())) {
      this.#logger.info("User cancelled: copy of an outdated version")
      return
    }

    try {
      if (userData) {
        const isOwnerBasedMode = this.getDependency('access-control').getMode() === 'owner-based'
        const fileData = getFileDataById(state.xml, state.fileData)
        const owner = fileData?.item?.created_by
        // reviewers can edit documents without an owner in owner-based mode
        const canEditInPlace = owner ? owner === userData.username : userHasRole(userData, ["admin", "reviewer"])
        // a superseded (frozen) version can only be continued in a new version
        const forceCopy = (isOwnerBasedMode && !canEditInPlace) || isFrozenFile(state.xml)
        dlg.options.saveToNewCopySection.saveToNewCopy.checked = forceCopy
        dlg.options.saveToNewCopySection.saveToNewCopy.disabled = forceCopy

        const nonGoldCount = /** @type {Artifact[]} */ (fileData?.file?.artifacts ?? [])
          .filter(a => !a.is_gold_standard && a.variant === state.variant).length
        dlg.options.saveToNewCopySection.copyLabel.value = `v${nonGoldCount + 1} (${userData.username})`

        // "Clear reviews" is offered to reviewers only, and only for a new version of a document with review marks
        const canClearReviews = userHasRole(userData, ["admin", "reviewer"])
          && new RegExp(`<listAnnotation\\s[^>]*type="${UNIT_REVIEW_LIST_TYPE}"`).test(this.#xmlEditor.getView().state.doc.toString())
        dlg.options.saveToNewCopySection.clearReviewsSection.clearReviews.checked = false
        // "Keep comments" is offered for a new version of a document with unit comments
        const hasComments = new RegExp(`<listAnnotation\\s[^>]*type="${UNIT_COMMENT_LIST_TYPE}"`).test(this.#xmlEditor.getView().state.doc.toString())
        dlg.options.saveToNewCopySection.keepCommentsSection.keepComments.checked = true
        const updateCopyLabelVisibility = () => {
          const checked = dlg.options.saveToNewCopySection.saveToNewCopy.checked
          dlg.options.saveToNewCopySection.copyLabel.style.display = checked ? '' : 'none'
          dlg.options.saveToNewCopySection.clearReviewsSection.style.display = checked && canClearReviews ? '' : 'none'
          dlg.options.saveToNewCopySection.keepCommentsSection.style.display = checked && hasComments ? '' : 'none'
        }
        updateCopyLabelVisibility()
        dlg.options.saveToNewCopySection.saveToNewCopy.addEventListener('sl-change', updateCopyLabelVisibility, { once: false })

        const xmlDoc = this.#xmlEditor.getXmlTree()
        let currentStatus = 'draft'
        let lastChangeDesc = ''
        if (xmlDoc) {
          const lastChange = xmlDoc.querySelector('teiHeader > revisionDesc > change:last-of-type')
          if (lastChange) {
            currentStatus = tei_utils.getRevisionStatus(xmlDoc) || 'draft'
            const descEl = lastChange.querySelector('desc')
            if (descEl?.textContent?.trim()) {
              lastChangeDesc = descEl.textContent.trim()
            }
          }
        }

        const config = this.getDependency('config')
        const lifecycleOrder = await config.get('annotation.lifecycle.order')
        const changeDescriptions = /** @type {string[]} */ (await config.get('annotation.lifecycle.change-descriptions', []))

        /** @type {Object.<string, string>} */
        const statusDescMap = Object.fromEntries(
          lifecycleOrder.map((/** @type {string} */ s, /** @type {number} */ i) => [s, changeDescriptions[i] ?? ''])
        )

        if (currentStatus === 'extraction') {
          const idx = lifecycleOrder.indexOf('extraction')
          currentStatus = (idx >= 0 && idx < lifecycleOrder.length - 1)
            ? lifecycleOrder[idx + 1]
            : 'unfinished'
        }

        const extractionDesc = changeDescriptions[0] ?? ''
        const reuseLastDesc = lastChangeDesc && lastChangeDesc !== extractionDesc
        const defaultChangeDesc = reuseLastDesc ? lastChangeDesc : (statusDescMap[currentStatus] || '')

        const userRoles = userData.roles || []
        let allowedStatuses = []

        for (const role of userRoles) {
          try {
            const roleStatuses = await config.get(`annotation.lifecycle.role.${role}`)
            if (roleStatuses) {
              allowedStatuses = [...allowedStatuses, ...roleStatuses]
            }
          } catch (e) {
            continue
          }
        }

        allowedStatuses = [...new Set(allowedStatuses)]
        if (!allowedStatuses.includes(currentStatus)) {
          allowedStatuses.push(currentStatus)
        }

        dlg.status.innerHTML = ''
        for (const status of lifecycleOrder) {
          const option = document.createElement('sl-option')
          option.value = status
          option.textContent = hasTranslation(`document-actions:status.${status}`) ? t(`document-actions:status.${status}`) : status.charAt(0).toUpperCase() + status.slice(1)
          option.disabled = !allowedStatuses.includes(status)
          dlg.status.appendChild(option)
        }

        dlg.status.value = currentStatus
        dlg.changeDesc.value = defaultChangeDesc
        dlg._changeDescManuallyEdited = false
        dlg.changeDesc.addEventListener('sl-input', () => { dlg._changeDescManuallyEdited = true }, { once: true })

        const isReviewer = userHasRole(userData, ["admin", "reviewer"])
        dlg.options.saveAsGoldSection.style.display = isReviewer ? '' : 'none'

        const isCurrentlyGold = state.xml ? isGoldFile(state.xml) : false
        // the option is hidden for annotators, who cannot set the gold version
        dlg.options.saveAsGoldSection.saveAsGold.checked = isReviewer && isCurrentlyGold
      }

      const dialogShown = new Promise(resolve => dlg.addEventListener('sl-after-show', resolve, { once: true }))
      dlg.show()
      await dialogShown
      await new Promise((resolve, reject) => {
        dlg.submit.addEventListener('click', resolve, { once: true })
        dlg.cancel.addEventListener('click', reject, { once: true })
        const handleHide = (e) => {
          if (e.target === dlg) reject()
        }
        dlg.addEventListener('sl-hide', handleHide, { once: true })
      })
    } catch (e) {
      if (e instanceof Error) {
        console.error("Error in saveRevision:", e)
        throw e
      }
      this.#logger.info("User cancelled")
      return
    } finally {
      dlg.hide()
      delete dlg._changeDescManuallyEdited
    }

    dlg.hide()

    if (dlg.status.value === 'approved' && !(await this.#confirmOpenReviews())) {
      this.#logger.info("User cancelled: open unit reviews")
      return
    }

    // the DOM tree is synced with a delay after each edit; the header changes below are made on the
    // tree and replace the editor content, so bring it up to date first
    await this.#xmlEditor.sync()

    const saveToNewCopy = dlg.options.saveToNewCopySection.saveToNewCopy.checked
    const clearReviews = saveToNewCopy
      && dlg.options.saveToNewCopySection.clearReviewsSection.style.display !== 'none'
      && dlg.options.saveToNewCopySection.clearReviewsSection.clearReviews.checked
    const clearComments = saveToNewCopy
      && dlg.options.saveToNewCopySection.keepCommentsSection.style.display !== 'none'
      && !dlg.options.saveToNewCopySection.keepCommentsSection.keepComments.checked

    /** @type {RespStmt} */
    const respStmt = {
      persId: userData.username,
      persName: userData.fullname,
      resp: "Annotator"
    }

    /** @type {RevisionChange} */
    const revisionChange = {
      status: dlg.status.value,
      persId: userData.username,
      desc: dlg.changeDesc.value,
      label: saveToNewCopy ? (dlg.options.saveToNewCopySection.copyLabel.value.trim() || undefined) : undefined
    }

    const saveAsGold = dlg.options.saveAsGoldSection.saveAsGold.checked

    this.#ui.documentActions.saveRevision.disabled = true
    try {
      if (saveToNewCopy) {
        if (!state.xml) throw new Error('No XML file loaded')

        const currentFileId = state.xml
        const sourceFile = getFileDataById(currentFileId, state.fileData)
        const sourceVariant = sourceFile?.variant

        await this.addTeiHeaderInfo(respStmt, /** @type {Edition} */ ({ title: undefined, note: undefined }), revisionChange)

        if (sourceVariant || clearReviews || clearComments) {
          const xmlDoc = this.#xmlEditor.getXmlTree()
          if (xmlDoc) {
            if (sourceVariant) tei_utils.ensureExtractorVariant(xmlDoc, sourceVariant)
            if (clearReviews && removeUnitReviews(xmlDoc)) testLog('UNIT_REVIEWS_CLEARED', { fileId: currentFileId })
            if (clearComments && removeStandOffLists(xmlDoc, UNIT_COMMENT_LIST_TYPE)) testLog('UNIT_COMMENTS_CLEARED', { fileId: currentFileId })
            await this.#xmlEditor.updateEditorFromXmlTree()
          }
        }

        this.#xmlEditor.markAsClean()

        const filedata = this.#filedata
        let { file_id: newFileId } = await filedata.saveXml(currentFileId, true)

        testLog('NEW_VERSION_CREATED', { oldFileId: currentFileId, newFileId })

        this.#xmlEditor.markAsClean()

        await this.getDependency('file-selection').reload({ refresh: true })
        await this.#services.load({ xml: newFileId })

        testLog('NEW_VERSION_LOADED', { fileId: newFileId, editorReadOnly: this.state.editorReadOnly })

        if (saveAsGold) {
          await this.applyGoldStandardIfRequested(newFileId, t('document-actions:save.duplicated_gold'))
        } else {
          notify(t('document-actions:save.duplicated'))
        }
      } else {
        await this.addTeiHeaderInfo(respStmt, undefined, revisionChange)
        if (!state.xml) throw new Error('No XML file loaded')

        this.#xmlEditor.markAsClean()

        const filedata = this.#filedata
        await filedata.saveXml(state.xml)

        testLog('REVISION_SAVED', {
          changeDescription: dlg.changeDesc.value,
          status: dlg.status.value
        })

        testLog('REVISION_IN_XML_VERIFIED', {
          changeDescription: dlg.changeDesc.value,
          xmlContainsRevision: this.#xmlEditor.getXML().includes(dlg.changeDesc.value)
        })

        if (saveAsGold) {
          await this.applyGoldStandardIfRequested(state.xml, t('document-actions:save.saved_gold'))
        } else {
          notify(t('document-actions:save.saved'))
        }
      }

      this.context.invokePluginEndpoint(ep.sync.syncFiles, state)
        .then(summary => summary && console.debug(summary))
        .catch(e => console.error(e))

      this.#xmlEditor.markAsClean()
    } catch (error) {
      console.error(error)
      notify(t('document-actions:save.failed', { error: String(error) }), 'danger', 'exclamation-octagon')
    } finally {
      this.#ui.documentActions.saveRevision.disabled = false
    }
  }

  /**
   * Asks for confirmation before a new version is created from an outdated (frozen) version, that is,
   * one from which other versions have already been copied. Their changes would be missing from the
   * new version (#205).
   * @returns {Promise<boolean>} True if the current version is not outdated or the user confirms
   */
  async #confirmCopyOfOutdatedVersion() {
    const xml = this.state.xml
    if (!xml || !isFrozenFile(xml)) return true
    const versions = /** @type {Artifact[]} */ (getFileDataById(xml)?.file?.artifacts ?? [])
    const newer = findCurrentDescendants(versions, xml)
    testLog('OUTDATED_VERSION_COPY_WARNING', { fileId: xml, newerVersions: newer.map(a => a.id) })
    const names = newer.map(a => `• ${a.label || `v${a.version}`}${a.created_by ? ` (${a.created_by})` : ''}`).join('\n')
    return this.getDependency('dialog').confirm(
      names ? t('document-actions:outdated.newer_list', { names }) : t('document-actions:outdated.newer'),
      t('document-actions:outdated.title'),
      'warning'
    )
  }

  /**
   * Asks for confirmation if the unit review summary stored in the document reports units that
   * are not OK, disputed or not reviewed yet.
   * @returns {Promise<boolean>} True if there are none or the user confirms
   */
  async #confirmOpenReviews() {
    const match = new RegExp(`<listAnnotation\\s[^>]*type="${UNIT_REVIEW_LIST_TYPE}"[\\s\\S]*?<note type="summary">([^<]*)</note>`).exec(this.#xmlEditor.getView().state.doc.toString())
    const summary = match ? parseSummary(match[1] ?? '') : null
    if (!summary) return true
    const problems = [
      summary.notOk && t('document-actions:open_reviews.not_ok', { count: summary.notOk }),
      summary.disputed && t('document-actions:open_reviews.disputed', { count: summary.disputed }),
      summary.open && t('document-actions:open_reviews.open', { count: summary.open })
    ].filter(Boolean)
    if (!problems.length) return true
    testLog('UNIT_REVIEW_APPROVAL_WARNING', { ...summary })
    return this.getDependency('dialog').confirm(
      t('document-actions:open_reviews.confirm', { problems: problems.join(', ') }),
      t('document-actions:open_reviews.title')
    )
  }

  /**
   * Mark the given file as the Gold Standard version, notifying the user of success or failure.
   * @param {string} fileId - The stable_id of the file to mark as Gold Standard
   * @param {string} successMessage - Notification message shown when marking succeeds
   */
  async applyGoldStandardIfRequested(fileId, successMessage) {
    try {
      await this.#client.apiClient.filesGoldStandard(fileId)
      testLog('GOLD_STANDARD_SET', { fileId })
      await this.getDependency('file-selection').reload({ refresh: true })
      notify(successMessage)
    } catch (goldError) {
      console.error("Failed to set gold standard:", goldError)
      notify(t('document-actions:save.gold_failed'), "warning")
    }
  }

  /**
   * Add information on responsibility, edition or revisions to the document
   * @param {RespStmt} [respStmt]
   * @param {Edition} [_edition]
   * @param {RevisionChange} [revisionChange]
   * @throws {Error} If any of the operations to add teiHeader info fail
   */
  async addTeiHeaderInfo(respStmt, _edition, revisionChange) {
    const xmlDoc = this.#xmlEditor.getXmlTree()
    if (!xmlDoc) throw new Error("No XML document loaded")

    if (respStmt) {
      if (!respStmt || tei_utils.getRespStmtById(xmlDoc, respStmt.persId)) {
        console.warn("No persId or respStmt already exists for this persId")
      } else {
        tei_utils.addRespStmt(xmlDoc, respStmt)
      }
    }

    if (revisionChange) {
      tei_utils.addRevisionChange(xmlDoc, revisionChange)
    }
    prettyPrintXmlDom(xmlDoc, 'teiHeader')
    await this.#xmlEditor.updateEditorFromXmlTree()
  }
}

export default DocumentActionsPlugin

/**
 * The key suffix of the messages that name the variant whose versions are deleted
 * @param {string|null|undefined} variant - The variant filter: "none", a variant id or empty for all
 * @returns {string} "_no_variant", "_variant" or "" (all variants)
 */
function variantSuffix(variant) {
  if (variant === "none") return "_no_variant"
  return variant ? "_variant" : ""
}
