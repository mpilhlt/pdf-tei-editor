/**
 * API tests for the trash (#126): deleted files are listed, restored together with the files of
 * their delete request, and purged by admins only.
 * @testCovers fastapi_app/routers/files_trash.py
 * @testCovers fastapi_app/lib/services/trash.py
 * @testCovers fastapi_app/routers/files_delete.py
 */

import { test, describe, after } from 'node:test';
import assert from 'node:assert';
import { login, logout, authenticatedApiCall, authenticatedRequest } from '../helpers/test-auth.js';
import { encodeFileIdForXmlId } from '../../../app/src/modules/tei-utils.js';

const BASE_URL = process.env.E2E_BASE_URL || 'http://localhost:8000';

/**
 * @param {string} docId
 * @param {number} n - number of change elements
 * @param {string} content - paragraph text
 */
const createTei = (docId, n, content) => `<?xml version="1.0" encoding="UTF-8"?>
<TEI xmlns="http://www.tei-c.org/ns/1.0">
  <teiHeader>
    <fileDesc xml:id="${encodeFileIdForXmlId(docId)}">
      <titleStmt><title>Trash Test ${docId}</title></titleStmt>
      <publicationStmt><p>Test</p></publicationStmt>
      <sourceDesc>
        <p>Test</p>
        <application type="extractor"><label type="variant-id">trash-test</label></application>
      </sourceDesc>
    </fileDesc>
    <revisionDesc>
      ${Array.from({ length: n }, (_, i) => `<change when="2026-12-0${i + 1}T10:00:00Z" who="#reviewer" status="draft"><desc>Change ${i}</desc></change>`).join('')}
    </revisionDesc>
  </teiHeader>
  <text><body><div><p>${content}</p></div></body></text>
</TEI>`;

describe('Trash API tests', { concurrency: 1 }, () => {
  /** @type {{sessionId: string}|null} */
  let reviewer = null;
  /** @type {{sessionId: string}|null} */
  let admin = null;
  const docId = `test-trash-${Math.random().toString(36).substring(2, 12)}`;
  /** @type {Record<string, string>} */
  const ids = {};

  after(async () => {
    if (reviewer) await logout(reviewer.sessionId, BASE_URL);
    if (admin) await logout(admin.sessionId, BASE_URL);
  });

  /**
   * @param {string} fileId
   * @param {number} n
   * @param {string} content
   * @param {boolean} newVersion
   */
  async function save(fileId, n, content, newVersion) {
    const response = await authenticatedApiCall(reviewer.sessionId, '/files/save', 'POST', {
      file_id: fileId, xml_string: createTei(docId, n, content), new_version: newVersion
    }, BASE_URL);
    await authenticatedApiCall(reviewer.sessionId, '/files/release_lock', 'POST', { file_id: response.file_id }, BASE_URL);
    return response.file_id;
  }

  async function artifactIds() {
    const list = await authenticatedApiCall(reviewer.sessionId, '/files/list', 'GET', null, BASE_URL);
    const doc = list.files.find(f => f.doc_id === docId);
    return new Set(doc ? doc.artifacts.map(a => a.id) : []);
  }

  /** @param {{sessionId: string}} session */
  async function trashGroupsOfDoc(session) {
    const trash = await authenticatedApiCall(session.sessionId, '/files/trash', 'GET', null, BASE_URL);
    return trash.groups.filter(g => g.doc_id === docId);
  }

  test('Setup: create a gold version and two versions copied from it', async () => {
    reviewer = await login('reviewer', 'reviewer', BASE_URL);
    admin = await login('admin', 'admin', BASE_URL);
    ids.gold = await save(docId, 1, 'Gold', false);
    ids.a = await save(ids.gold, 2, 'A', true);
    ids.b = await save(ids.a, 3, 'B', true);
  });

  test('a version deleted with its history is one entry of the trash', async () => {
    await authenticatedApiCall(reviewer.sessionId, '/files/delete_history', 'POST', { file_id: ids.b }, BASE_URL);
    const groups = await trashGroupsOfDoc(reviewer);
    assert.strictEqual(groups.length, 1);
    assert.deepStrictEqual(new Set(groups[0].files.map(f => f.stable_id)), new Set([ids.a, ids.b]));
    assert.strictEqual(groups[0].deleted_by, 'reviewer');
    assert.ok(groups[0].files.every(f => f.restorable), 'content of deleted files is kept');
    ids.deletion = groups[0].deletion_id;
  });

  test('restore brings back all files of the delete request', async () => {
    const dry = await authenticatedApiCall(reviewer.sessionId, '/files/restore', 'POST', {
      deletion_ids: [ids.deletion], dry_run: true
    }, BASE_URL);
    assert.deepStrictEqual(new Set(dry.restored), new Set([ids.a, ids.b]));
    assert.ok(!(await artifactIds()).has(ids.b));

    const result = await authenticatedApiCall(reviewer.sessionId, '/files/restore', 'POST', {
      deletion_ids: [ids.deletion]
    }, BASE_URL);
    assert.deepStrictEqual(new Set(result.restored), new Set([ids.a, ids.b]));
    const artifacts = await artifactIds();
    assert.ok(artifacts.has(ids.a) && artifacts.has(ids.b));
    assert.strictEqual((await trashGroupsOfDoc(reviewer)).length, 0);
  });

  test('only admins purge', async () => {
    await authenticatedApiCall(reviewer.sessionId, '/files/delete', 'POST', { files: [ids.b] }, BASE_URL);
    const [group] = await trashGroupsOfDoc(reviewer);
    const refused = await authenticatedRequest(reviewer.sessionId, '/files/purge', 'POST', {
      deletion_ids: [group.deletion_id]
    }, BASE_URL);
    assert.strictEqual(refused.status, 403);

    const trash = await authenticatedApiCall(admin.sessionId, '/files/trash', 'GET', null, BASE_URL);
    assert.strictEqual(trash.can_purge, true);
    const result = await authenticatedApiCall(admin.sessionId, '/files/purge', 'POST', {
      deletion_ids: [group.deletion_id]
    }, BASE_URL);
    assert.deepStrictEqual(result.purged, [ids.b]);
    assert.strictEqual((await trashGroupsOfDoc(admin)).length, 0);
  });

  test('restore without files is refused with 400', async () => {
    const response = await authenticatedRequest(reviewer.sessionId, '/files/restore', 'POST', {}, BASE_URL);
    assert.strictEqual(response.status, 400);
  });

  test('Cleanup: delete and purge the test document', async () => {
    await authenticatedApiCall(reviewer.sessionId, '/files/delete', 'POST', { files: [ids.a, ids.gold] }, BASE_URL);
    for (const group of await trashGroupsOfDoc(admin)) {
      await authenticatedApiCall(admin.sessionId, '/files/purge', 'POST', { deletion_ids: [group.deletion_id] }, BASE_URL);
    }
  });
});
