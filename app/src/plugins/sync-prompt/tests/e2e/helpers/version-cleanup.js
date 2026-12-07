/**
 * Cleanup of the TEI versions that an E2E test creates.
 *
 * A version that another version was copied from is frozen (read-only, lock requests get 403)
 * as long as the copy exists. A test that creates versions of a shared fixture document must
 * delete them, or the spec files that run after it load a frozen document. Versions can also
 * be created by the application during the test (e.g. a document rules refresh), so the
 * cleanup deletes every version that did not exist before, not only the ones the test created
 * itself.
 *
 * Usage:
 *   const before = await listVersionIds(page);
 *   try { ...create versions... } finally { await deleteVersionsCreatedSince(page, before); }
 */

/**
 * @import { Page } from '@playwright/test'
 * @import { FileListResponseModel } from '../../../../app/src/modules/api-client-v1.js'
 */

/**
 * Returns the stable ids of all TEI versions the logged-in user can see.
 * @param {Page} page
 * @returns {Promise<string[]>}
 */
export async function listVersionIds(page) {
  return page.evaluate(async () => {
    /** @type {FileListResponseModel} */
    const list = await /** @type {any} */ (window).client.apiClient.filesList({});
    return list.files.flatMap(group => group.artifacts.filter(a => a.file_type === 'tei').map(a => a.id));
  });
}

/**
 * Deletes all TEI versions that are not in `before`, copies before their originals (a version
 * with existing copies cannot be deleted). Versions that cannot be deleted are reported on the
 * console of the test runner.
 * @param {Page} page
 * @param {string[]} before - Result of {@link listVersionIds} before the test created versions
 * @returns {Promise<void>}
 */
export async function deleteVersionsCreatedSince(page, before) {
  const result = await page.evaluate(async (beforeIds) => {
    const api = /** @type {any} */ (window).client.apiClient;
    const known = new Set(beforeIds);
    /** @type {FileListResponseModel} */
    const list = await api.filesList({});
    const created = list.files.flatMap(group => group.artifacts)
      .filter(a => a.file_type === 'tei' && !known.has(a.id));
    const remaining = new Map(created.map(a => [a.id, a]));
    /** @type {string[]} */
    const errors = [];
    let progress = true;
    while (remaining.size > 0 && progress) {
      progress = false;
      const parents = new Set(Array.from(remaining.values()).map(a => a.parent_id).filter(Boolean));
      for (const [id] of remaining) {
        if (parents.has(id)) continue;
        try {
          await api.filesDelete({ files: [id] });
        } catch (error) {
          errors.push(`${id}: ${String(error)}`);
        }
        remaining.delete(id);
        progress = true;
      }
    }
    return { deleted: created.length - remaining.size - errors.length, errors };
  }, before);
  if (result.errors.length > 0) {
    console.warn(`deleteVersionsCreatedSince: could not delete ${result.errors.join('; ')}`);
  }
}
