/**
 * API tests for adding people to a file that the reviewer can view but not edit (People dialog,
 * issue #1055): the server writes the respStmt into the stored file and checks the roles of the
 * reviewer and of the added user.
 * @testCovers fastapi_app/routers/files_comments.py
 * @testCovers fastapi_app/lib/messages/comment_edit.py
 */

import { test, describe } from 'node:test';
import assert from 'node:assert';
import { login, authenticatedApiCall, authenticatedRequest } from '../helpers/test-auth.js';
import { encodeFileIdForXmlId } from '../../../app/src/modules/tei-utils.js';

const BASE_URL = process.env.E2E_BASE_URL || 'http://localhost:8000';

/**
 * A TEI document with the annotator in a respStmt.
 * @param {string} docId
 * @returns {string}
 */
const createTei = (docId) => `<?xml version="1.0" encoding="UTF-8"?>
<TEI xmlns="http://www.tei-c.org/ns/1.0">
  <teiHeader>
    <fileDesc xml:id="${encodeFileIdForXmlId(docId)}">
      <titleStmt>
        <title>People Test ${docId}</title>
        <respStmt>
          <persName xml:id="annotator">Test Annotator</persName>
          <resp>Annotator</resp>
        </respStmt>
      </titleStmt>
      <publicationStmt><p>Test</p></publicationStmt>
      <sourceDesc><p>Test</p></sourceDesc>
    </fileDesc>
  </teiHeader>
  <text><body><p>Text</p></body></text>
</TEI>`;

describe('Adding people to a file', () => {
  let reviewer = null;
  let annotator = null;
  const docId = `test-people-${Math.random().toString(36).substring(2, 12)}`;
  const state = { fileId: null };

  test('Setup: save a document', async () => {
    reviewer = await login('reviewer', 'reviewer', BASE_URL);
    annotator = await login('annotator', 'annotator', BASE_URL);
    const response = await authenticatedApiCall(reviewer.sessionId, '/files/save', 'POST', {
      file_id: docId, xml_string: createTei(docId), new_version: false
    }, BASE_URL);
    state.fileId = response.file_id;
    await authenticatedApiCall(reviewer.sessionId, '/files/release_lock', 'POST', { file_id: state.fileId }, BASE_URL);
  });

  test('a reviewer adds a person and a responsibility to an existing person', async () => {
    const added = await authenticatedApiCall(reviewer.sessionId, `/files/${state.fileId}/people`, 'POST', {
      username: 'user', role: 'commenter'
    }, BASE_URL);
    assert.strictEqual(added.status, 'added');
    assert.match(added.xml_string, /<respStmt>\s*<persName xml:id="user">Test User<\/persName>\s*<resp>Commenter<\/resp>\s*<\/respStmt>/);

    const reviewerAdded = await authenticatedApiCall(reviewer.sessionId, `/files/${state.fileId}/people`, 'POST', {
      username: 'annotator', role: 'commenter'
    }, BASE_URL);
    assert.strictEqual(reviewerAdded.status, 'added');

    const xml = await authenticatedApiCall(reviewer.sessionId, `/api/v1/files/${state.fileId}`, 'GET', null, BASE_URL);
    assert.strictEqual(xml, reviewerAdded.xml_string);
    assert.match(xml, /<persName xml:id="annotator">Test Annotator<\/persName>\s*<resp>Annotator<\/resp>\s*<resp>Commenter<\/resp>/);
    assert.ok(xml.includes('<p>Text</p>'), 'text unchanged');
  });

  test('a responsibility the person has is not added again', async () => {
    const response = await authenticatedApiCall(reviewer.sessionId, `/files/${state.fileId}/people`, 'POST', {
      username: 'annotator', role: 'annotator'
    }, BASE_URL);
    assert.strictEqual(response.status, 'unchanged');
  });

  test('responsibilities the user has no role for, unknown users and non-reviewers are refused', async () => {
    const noRole = await authenticatedRequest(reviewer.sessionId, `/files/${state.fileId}/people`, 'POST', { username: 'user', role: 'reviewer' }, BASE_URL);
    assert.strictEqual(noRole.status, 400);
    const unknown = await authenticatedRequest(reviewer.sessionId, `/files/${state.fileId}/people`, 'POST', { username: 'nobody-xyz', role: 'commenter' }, BASE_URL);
    assert.strictEqual(unknown.status, 404);
    const forbidden = await authenticatedRequest(annotator.sessionId, `/files/${state.fileId}/people`, 'POST', { username: 'user', role: 'commenter' }, BASE_URL);
    assert.strictEqual(forbidden.status, 403);
  });
});
