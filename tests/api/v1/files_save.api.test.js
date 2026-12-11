/**
 * E2E Backend Tests for Files Save API
 * @testCovers fastapi_app/routers/files_save.py
 * @testCovers fastapi_app/lib/file_repository.py
 *
 * Tests cover:
 * - First-time file save (creates new gold standard)
 * - Update existing file (content changes)
 * - Update existing file (no content changes, metadata only)
 * - Create new version from existing file
 * - Create new version from gold standard
 * - Permission checks (reviewer vs annotator)
 * - Variant handling
 * - File ID resolution (stable_id vs content hash)
 */

import { test, describe } from 'node:test';
import assert from 'node:assert';
import { login, authenticatedApiCall } from '../helpers/test-auth.js';
import { logger } from '../helpers/test-logger.js';
import { createEventSource } from 'eventsource-client';

const BASE_URL = process.env.E2E_BASE_URL || 'http://localhost:8000';

// TEI XML with revisionDesc status for status-persistence tests
const createTeiXmlWithStatus = (docId, status, content = 'Content with revision status') => `<?xml version="1.0" encoding="UTF-8"?>
<TEI xmlns="http://www.tei-c.org/ns/1.0">
  <teiHeader>
    <fileDesc>
      <titleStmt>
        <title>Status Test Document ${docId}</title>
      </titleStmt>
      <editionStmt>
        <edition>
          <idno type="fileref">${docId}</idno>
        </edition>
      </editionStmt>
      <publicationStmt><p>Test</p></publicationStmt>
      <sourceDesc><p>Test</p></sourceDesc>
    </fileDesc>
    <revisionDesc>
      <change when="2024-01-01" status="${status}">Status set to ${status}</change>
    </revisionDesc>
  </teiHeader>
  <text><body><div><p>${content}</p></div></body></text>
</TEI>`;

// Sample TEI XML templates
const createTeiXml = (docId, content, variant = null) => {
  const variantLabel = variant ? `<label type="variant-id">${variant}</label>` : '';
  return `<?xml version="1.0" encoding="UTF-8"?>
<TEI xmlns="http://www.tei-c.org/ns/1.0">
  <teiHeader>
    <fileDesc>
      <titleStmt>
        <title>Test Document ${docId}</title>
      </titleStmt>
      <editionStmt>
        <edition>
          <title>Original Edition</title>
          <idno type="fileref">${docId}</idno>
        </edition>
      </editionStmt>
      <publicationStmt>
        <p>Test publication</p>
      </publicationStmt>
      <sourceDesc>
        <p>Test source</p>
        <application type="extractor">
          ${variantLabel}
        </application>
      </sourceDesc>
    </fileDesc>
  </teiHeader>
  <text>
    <body>
      <div>
        <p>${content}</p>
      </div>
    </body>
  </text>
</TEI>`;
};

// TEI XML with full metadata for PDF update tests
const createTeiXmlWithMetadata = (docId, variant = null) => {
  const variantLabel = variant ? `<label type="variant-id">${variant}</label>` : '';
  return `<?xml version="1.0" encoding="UTF-8"?>
<TEI xmlns="http://www.tei-c.org/ns/1.0">
  <teiHeader>
    <fileDesc>
      <titleStmt>
        <title level="a">Machine Learning in Digital Humanities</title>
      </titleStmt>
      <editionStmt>
        <edition>
          <title>Test Edition</title>
          <idno type="fileref">${docId}</idno>
        </edition>
      </editionStmt>
      <publicationStmt>
        <publisher>Academic Press</publisher>
        <date type="publication">2023</date>
        <idno type="DOI">10.1234/ml.dh.2023</idno>
      </publicationStmt>
      <sourceDesc>
        <biblStruct>
          <analytic>
            <title level="a">Machine Learning in Digital Humanities</title>
            <author>
              <persName>
                <forename>Jane</forename>
                <surname>Smith</surname>
              </persName>
            </author>
          </analytic>
          <monogr>
            <title level="j">Digital Humanities Quarterly</title>
            <imprint>
              <publisher>Academic Press</publisher>
              <date when="2023">2023</date>
            </imprint>
          </monogr>
        </biblStruct>
      </sourceDesc>
    </fileDesc>
    <encodingDesc>
      <appInfo>
        <application version="0.7.1" ident="GROBID" type="extractor">
          ${variantLabel}
        </application>
      </appInfo>
    </encodingDesc>
  </teiHeader>
  <text>
    <body>
      <div>
        <p>Sample content for metadata testing</p>
      </div>
    </body>
  </text>
</TEI>`;
};

describe('Files Save API E2E Tests', () => {
  let reviewerSession = null;
  let annotatorSession = null;
  const testRunId = Math.random().toString(36).substring(2, 15);

  // Shared test state
  const testState = {
    docId: `test-save-${testRunId}`,
    goldFileId: null,
    versionFileId: null,
    variantGoldFileId: null,
  };

  // Setup: Login sessions
  test('Setup: login as reviewer', async () => {
    reviewerSession = await login('reviewer', 'reviewer', BASE_URL);
    assert.ok(reviewerSession?.sessionId, 'Should have reviewer session');
    logger.success('Reviewer session created');
  });

  test('Setup: login as annotator', async () => {
    annotatorSession = await login('annotator', 'annotator', BASE_URL);
    assert.ok(annotatorSession?.sessionId, 'Should have annotator session');
    logger.success('Annotator session created');
  });

  // Test 1: First save creates new gold standard file
  test('POST /api/files/save should create new gold standard file on first save', async () => {
    const xmlContent = createTeiXml(testState.docId, 'Initial content for gold standard');

    const response = await authenticatedApiCall(
      reviewerSession.sessionId,
      '/files/save',
      'POST',
      {
        file_id: testState.docId,
        xml_string: xmlContent,
        new_version: false
      },
      BASE_URL
    );

    assert.ok(response, 'Should receive response');
    assert.strictEqual(response.status, 'new_gold', 'Should return new_gold status');
    assert.ok(response.file_id, 'Should return file_id');
    assert.match(response.file_id, /^[a-z0-9]{6,}$/, 'file_id should be stable ID format');

    testState.goldFileId = response.file_id;
    logger.success(`Created gold standard file: ${testState.goldFileId}`);

    // Release lock for future tests
    await authenticatedApiCall(
      reviewerSession.sessionId,
      '/files/release_lock',
      'POST',
      { file_id: response.file_id },
      BASE_URL
    );
  });

  // Test 2: Annotator cannot create gold standard
  test('POST /api/files/save should reject gold standard creation by annotator', async () => {
    const docId = `${testState.docId}-annotator-gold`;
    const xmlContent = createTeiXml(docId, 'Annotator trying to create gold');

    try {
      await authenticatedApiCall(
        annotatorSession.sessionId,
        '/files/save',
        'POST',
        {
          file_id: docId,
          xml_string: xmlContent,
          new_version: false
        },
        BASE_URL
      );
      assert.fail('Should have rejected annotator creating gold standard');
    } catch (error) {
      assert.match(
        error.message,
        /Only reviewers can create new gold standard files|403/i,
        'Should reject with permission error'
      );
      logger.success('Correctly rejected annotator creating gold standard');
    }
  });

  // Test 3: Update existing gold standard file (content changes)
  test('POST /api/files/save should update gold standard with content changes', async () => {
    const xmlContent = createTeiXml(testState.docId, 'Updated content for gold standard');

    const response = await authenticatedApiCall(
      reviewerSession.sessionId,
      '/files/save',
      'POST',
      {
        file_id: testState.goldFileId,
        xml_string: xmlContent,
        new_version: false
      },
      BASE_URL
    );

    assert.ok(response, 'Should receive response');
    assert.strictEqual(response.status, 'saved', 'Should return saved status');
    assert.ok(response.file_id, 'Should return file_id');
    // Stable ID should remain the same even though content hash changed
    assert.strictEqual(response.file_id, testState.goldFileId, 'Stable ID should remain unchanged');

    logger.success(`Updated gold standard file: ${response.file_id}`);

    // Release lock
    await authenticatedApiCall(
      reviewerSession.sessionId,
      '/files/release_lock',
      'POST',
      { file_id: response.file_id },
      BASE_URL
    );
  });

  // Test 4: Update existing file with no content changes (metadata only)
  test('POST /api/files/save should handle save with no content changes', async () => {
    // Save the exact same content again
    const xmlContent = createTeiXml(testState.docId, 'Updated content for gold standard');

    const response = await authenticatedApiCall(
      reviewerSession.sessionId,
      '/files/save',
      'POST',
      {
        file_id: testState.goldFileId,
        xml_string: xmlContent,
        new_version: false
      },
      BASE_URL
    );

    assert.ok(response, 'Should receive response');
    assert.strictEqual(response.status, 'saved', 'Should return saved status');
    assert.strictEqual(response.file_id, testState.goldFileId, 'Should return same file_id');

    logger.success('Handled no-content-change save correctly');

    // Release lock
    await authenticatedApiCall(
      reviewerSession.sessionId,
      '/files/release_lock',
      'POST',
      { file_id: response.file_id },
      BASE_URL
    );
  });

  // Test 5: Annotator cannot edit gold standard
  test('POST /api/files/save should reject gold standard edit by annotator', async () => {
    const xmlContent = createTeiXml(testState.docId, 'Annotator trying to edit gold');

    try {
      await authenticatedApiCall(
        annotatorSession.sessionId,
        '/files/save',
        'POST',
        {
          file_id: testState.goldFileId,
          xml_string: xmlContent,
          new_version: false
        },
        BASE_URL
      );
      assert.fail('Should have rejected annotator editing gold standard');
    } catch (error) {
      assert.match(
        error.message,
        /Only reviewers can edit gold standard files|403/i,
        'Should reject with permission error'
      );
      logger.success('Correctly rejected annotator editing gold standard');
    }
  });

  // Test 6: Create new version (annotator)
  test('POST /api/files/save should create new version (annotator)', async () => {
    const xmlContent = createTeiXml(testState.docId, 'First version by annotator');

    const response = await authenticatedApiCall(
      annotatorSession.sessionId,
      '/files/save',
      'POST',
      {
        file_id: testState.goldFileId,
        xml_string: xmlContent,
        new_version: true
      },
      BASE_URL
    );

    assert.ok(response, 'Should receive response');
    assert.strictEqual(response.status, 'new', 'Should return new status');
    assert.ok(response.file_id, 'Should return file_id');
    assert.notStrictEqual(response.file_id, testState.goldFileId, 'Should have different file_id than gold');

    testState.versionFileId = response.file_id;
    logger.success(`Created version file: ${testState.versionFileId}`);

    // Release lock
    await authenticatedApiCall(
      annotatorSession.sessionId,
      '/files/release_lock',
      'POST',
      { file_id: response.file_id },
      BASE_URL
    );
  });

  // Test 7: Update existing version
  test('POST /api/files/save should update existing version', async () => {
    const xmlContent = createTeiXml(testState.docId, 'Updated version content');

    const response = await authenticatedApiCall(
      annotatorSession.sessionId,
      '/files/save',
      'POST',
      {
        file_id: testState.versionFileId,
        xml_string: xmlContent,
        new_version: false
      },
      BASE_URL
    );

    assert.ok(response, 'Should receive response');
    assert.strictEqual(response.status, 'saved', 'Should return saved status');
    assert.strictEqual(response.file_id, testState.versionFileId, 'Should return same stable ID');

    logger.success(`Updated version file: ${response.file_id}`);

    // Release lock
    await authenticatedApiCall(
      annotatorSession.sessionId,
      '/files/release_lock',
      'POST',
      { file_id: response.file_id },
      BASE_URL
    );
  });

  // Test 8: Create second version (increments version number)
  test('POST /api/files/save should create second version with incremented version number', async () => {
    const xmlContent = createTeiXml(testState.docId, 'Second version content');

    const response = await authenticatedApiCall(
      annotatorSession.sessionId,
      '/files/save',
      'POST',
      {
        file_id: testState.goldFileId, // Base on gold, not first version
        xml_string: xmlContent,
        new_version: true
      },
      BASE_URL
    );

    assert.ok(response, 'Should receive response');
    assert.strictEqual(response.status, 'new', 'Should return new status');
    assert.ok(response.file_id, 'Should return file_id');
    assert.notStrictEqual(response.file_id, testState.versionFileId, 'Should be different from first version');

    logger.success(`Created second version: ${response.file_id}`);

    // Release lock
    await authenticatedApiCall(
      annotatorSession.sessionId,
      '/files/release_lock',
      'POST',
      { file_id: response.file_id },
      BASE_URL
    );
  });

  // Test 9: Variant handling - create gold with variant
  test('POST /api/files/save should create gold standard with variant', async () => {
    const variantDocId = `${testState.docId}-variant`;
    const xmlContent = createTeiXml(variantDocId, 'Content with variant', 'grobid.training');

    const response = await authenticatedApiCall(
      reviewerSession.sessionId,
      '/files/save',
      'POST',
      {
        file_id: variantDocId,
        xml_string: xmlContent,
        new_version: false
      },
      BASE_URL
    );

    assert.ok(response, 'Should receive response');
    assert.strictEqual(response.status, 'new_gold', 'Should create new gold with variant');
    assert.ok(response.file_id, 'Should return file_id');

    testState.variantGoldFileId = response.file_id;
    logger.success(`Created variant gold standard: ${testState.variantGoldFileId}`);

    // Release lock
    await authenticatedApiCall(
      reviewerSession.sessionId,
      '/files/release_lock',
      'POST',
      { file_id: response.file_id },
      BASE_URL
    );
  });

  // Test 10: Create version from variant gold
  test('POST /api/files/save should create version from variant gold', async () => {
    const variantDocId = `${testState.docId}-variant`;
    const xmlContent = createTeiXml(variantDocId, 'First version of variant', 'grobid.training');

    const response = await authenticatedApiCall(
      annotatorSession.sessionId,
      '/files/save',
      'POST',
      {
        file_id: testState.variantGoldFileId,
        xml_string: xmlContent,
        new_version: true
      },
      BASE_URL
    );

    assert.ok(response, 'Should receive response');
    assert.strictEqual(response.status, 'new', 'Should create new version');
    assert.ok(response.file_id, 'Should return file_id');
    assert.notStrictEqual(response.file_id, testState.variantGoldFileId, 'Should differ from variant gold');

    logger.success(`Created variant version: ${response.file_id}`);

    // Release lock
    await authenticatedApiCall(
      annotatorSession.sessionId,
      '/files/release_lock',
      'POST',
      { file_id: response.file_id },
      BASE_URL
    );
  });

  // Test 11: Stable ID resolution (using stable_id instead of content hash)
  test('POST /api/files/save should resolve stable_id to file', async () => {
    const xmlContent = createTeiXml(testState.docId, 'Content updated via stable ID');

    // Use the stable ID (short form) instead of content hash. The gold file is frozen by now
    // (versions were copied from it), so the first version, which has no copies, is used.
    const response = await authenticatedApiCall(
      reviewerSession.sessionId,
      '/files/save',
      'POST',
      {
        file_id: testState.versionFileId, // This is the stable_id
        xml_string: xmlContent,
        new_version: false
      },
      BASE_URL
    );

    assert.ok(response, 'Should receive response');
    assert.strictEqual(response.status, 'saved', 'Should update file');
    assert.strictEqual(response.file_id, testState.versionFileId, 'Should return same stable_id');

    logger.success('Stable ID resolution works correctly');

    // Release lock
    await authenticatedApiCall(
      reviewerSession.sessionId,
      '/files/release_lock',
      'POST',
      { file_id: response.file_id },
      BASE_URL
    );
  });

  // Test 12: Abbreviated stable ID resolution
  test('POST /api/files/save should resolve abbreviated stable_id', async () => {
    const xmlContent = createTeiXml(testState.docId, 'Content updated via abbreviated ID');

    // Use abbreviated stable ID (first 6 characters)
    const abbreviatedId = testState.versionFileId.substring(0, 6);

    const response = await authenticatedApiCall(
      reviewerSession.sessionId,
      '/files/save',
      'POST',
      {
        file_id: abbreviatedId,
        xml_string: xmlContent,
        new_version: false
      },
      BASE_URL
    );

    assert.ok(response, 'Should receive response');
    assert.strictEqual(response.status, 'saved', 'Should update file');
    assert.strictEqual(response.file_id, testState.versionFileId, 'Should return full stable_id');

    logger.success(`Abbreviated ID ${abbreviatedId} resolved correctly`);

    // Release lock
    await authenticatedApiCall(
      reviewerSession.sessionId,
      '/files/release_lock',
      'POST',
      { file_id: response.file_id },
      BASE_URL
    );
  });

  // Test 13: Invalid XML rejection
  test('POST /api/files/save should reject invalid XML', async () => {
    const invalidXml = '<not-valid-xml>';

    try {
      await authenticatedApiCall(
        reviewerSession.sessionId,
        '/files/save',
        'POST',
        {
          file_id: testState.docId,
          xml_string: invalidXml,
          new_version: false
        },
        BASE_URL
      );
      assert.fail('Should have rejected invalid XML');
    } catch (error) {
      assert.match(
        error.message,
        /Invalid XML|400/i,
        'Should reject with validation error'
      );
      logger.success('Correctly rejected invalid XML');
    }
  });

  // Test 14: Base64 encoding support
  test('POST /api/files/save should support base64 encoded XML', async () => {
    const xmlContent = createTeiXml(testState.docId, 'Base64 encoded content');
    const base64Content = Buffer.from(xmlContent).toString('base64');

    const response = await authenticatedApiCall(
      reviewerSession.sessionId,
      '/files/save',
      'POST',
      {
        file_id: testState.versionFileId,
        xml_string: base64Content,
        encoding: 'base64',
        new_version: false
      },
      BASE_URL
    );

    assert.ok(response, 'Should receive response');
    assert.strictEqual(response.status, 'saved', 'Should save base64 content');
    assert.ok(response.file_id, 'Should return file_id');

    logger.success('Base64 encoding support works');

    // Release lock
    await authenticatedApiCall(
      reviewerSession.sessionId,
      '/files/release_lock',
      'POST',
      { file_id: response.file_id },
      BASE_URL
    );
  });

  // Test 15: Same content as an existing file (#1079): a new version is always a new file
  test('POST /api/files/save with new_version creates a new file even if the content exists', async () => {
    const xmlContent = createTeiXml(testState.docId, `Duplicate content test ${Date.now()}`);

    // First save: the annotator's copy
    const response1 = await authenticatedApiCall(
      annotatorSession.sessionId,
      '/files/save',
      'POST',
      { file_id: testState.goldFileId, xml_string: xmlContent, new_version: true },
      BASE_URL
    );
    assert.strictEqual(response1.status, 'new', 'First save should create a version');
    const firstFileId = response1.file_id;
    await authenticatedApiCall(annotatorSession.sessionId, '/files/release_lock', 'POST', { file_id: firstFileId }, BASE_URL);

    // Second save with identical content by another user: their own new version, not the annotator's file
    const response2 = await authenticatedApiCall(
      reviewerSession.sessionId,
      '/files/save',
      'POST',
      { file_id: testState.goldFileId, xml_string: xmlContent, new_version: true },
      BASE_URL
    );
    assert.strictEqual(response2.status, 'new', 'Second save should create a version');
    assert.notStrictEqual(response2.file_id, firstFileId, 'Second save must not return the existing file');

    // Saving over the second file leaves the first one (same content hash before) unchanged
    const changed = createTeiXml(testState.docId, `Changed after duplicate ${Date.now()}`);
    const response3 = await authenticatedApiCall(
      reviewerSession.sessionId,
      '/files/save',
      'POST',
      { file_id: response2.file_id, xml_string: changed, new_version: false },
      BASE_URL
    );
    assert.strictEqual(response3.file_id, response2.file_id, 'Update should keep the stable_id');
    const firstXml = await authenticatedApiCall(annotatorSession.sessionId, `/api/v1/files/${firstFileId}`, 'GET', null, BASE_URL);
    assert.ok(!String(firstXml).includes('Changed after duplicate'), 'First file must keep its content');
    const secondXml = await authenticatedApiCall(reviewerSession.sessionId, `/api/v1/files/${response2.file_id}`, 'GET', null, BASE_URL);
    assert.ok(String(secondXml).includes('Changed after duplicate'), 'Second file has the new content');

    await authenticatedApiCall(reviewerSession.sessionId, '/files/release_lock', 'POST', { file_id: response2.file_id }, BASE_URL);
    for (const [session, id] of [[annotatorSession, firstFileId], [reviewerSession, response2.file_id]]) {
      await authenticatedApiCall(session.sessionId, '/files/delete', 'POST', { files: [id] }, BASE_URL).catch(() => {});
    }
  });

  // Test: PDF metadata updates when saving gold standard TEI
  test('POST /api/files/save should update PDF metadata when saving gold standard TEI with full metadata', async () => {
    const metadataTestDocId = `test-pdf-metadata-${testRunId}`;

    // First, upload a PDF file using the upload endpoint
    const pdfContent = Buffer.from('%PDF-1.4 fake pdf content for metadata test');
    const formData = new FormData();
    formData.append('file', new Blob([pdfContent], { type: 'application/pdf' }), `${metadataTestDocId}.pdf`);

    const uploadResponse = await fetch(`${BASE_URL}/api/v1/files/upload`, {
      method: 'POST',
      headers: {
        'X-Session-ID': reviewerSession.sessionId
      },
      body: formData
    });

    assert.ok(uploadResponse.ok, 'PDF upload should succeed');
    const uploadResult = await uploadResponse.json();
    const pdfFileId = uploadResult.filename; // filename contains stable_id
    logger.info(`Uploaded PDF with stable_id: ${pdfFileId}`);

    // Get initial PDF metadata (should have no label or doc_metadata)
    const initialMetadataResponse = await authenticatedApiCall(
      reviewerSession.sessionId,
      `/files/${pdfFileId}/metadata`,
      'GET',
      null,
      BASE_URL
    );

    logger.info(`Initial PDF metadata: label="${initialMetadataResponse.label}", has doc_metadata=${!!initialMetadataResponse.doc_metadata}`);

    // Now save a gold standard TEI with full metadata
    const teiXml = createTeiXmlWithMetadata(metadataTestDocId, 'grobid-segmentation');

    const saveResponse = await authenticatedApiCall(
      reviewerSession.sessionId,
      '/files/save',
      'POST',
      {
        file_id: metadataTestDocId,
        xml_string: teiXml,
        new_version: false
      },
      BASE_URL
    );

    assert.ok(saveResponse, 'Should save TEI file');
    assert.strictEqual(saveResponse.status, 'new_gold', 'Should create new gold standard');
    const teiFileId = saveResponse.file_id;
    logger.success(`Created gold TEI with file_id: ${teiFileId}`);

    // Get updated PDF metadata
    const updatedMetadataResponse = await authenticatedApiCall(
      reviewerSession.sessionId,
      `/files/${pdfFileId}/metadata`,
      'GET',
      null,
      BASE_URL
    );

    // Verify PDF metadata was updated
    assert.ok(updatedMetadataResponse.label, 'PDF should have a label after TEI save');
    assert.strictEqual(
      updatedMetadataResponse.label,
      'Smith (2023) Machine Learning in Digital Humanities',
      'PDF label should be formatted as "Author (Year) Title"'
    );

    assert.ok(updatedMetadataResponse.doc_metadata, 'PDF should have doc_metadata');
    assert.strictEqual(
      updatedMetadataResponse.doc_metadata.title,
      'Machine Learning in Digital Humanities',
      'PDF doc_metadata should include title'
    );
    assert.strictEqual(
      updatedMetadataResponse.doc_metadata.date,
      '2023',
      'PDF doc_metadata should include date'
    );
    assert.strictEqual(
      updatedMetadataResponse.doc_metadata.publisher,
      'Academic Press',
      'PDF doc_metadata should include publisher'
    );

    logger.success('PDF metadata correctly updated from gold TEI');

    // Cleanup
    await authenticatedApiCall(
      reviewerSession.sessionId,
      '/files/release_lock',
      'POST',
      { file_id: teiFileId },
      BASE_URL
    );

    await authenticatedApiCall(
      reviewerSession.sessionId,
      '/files/delete',
      'POST',
      { files: [teiFileId, pdfFileId] },
      BASE_URL
    );
  });

  // Test: Version files should NOT update PDF metadata
  test('POST /api/files/save should NOT update PDF metadata when saving version (non-gold) TEI', async () => {
    const versionTestDocId = `test-version-no-update-${testRunId}`;

    // Upload PDF
    const pdfContent = Buffer.from('%PDF-1.4 fake pdf for version test');
    const formData = new FormData();
    formData.append('file', new Blob([pdfContent], { type: 'application/pdf' }), `${versionTestDocId}.pdf`);

    const uploadResponse = await fetch(`${BASE_URL}/api/v1/files/upload`, {
      method: 'POST',
      headers: {
        'X-Session-ID': reviewerSession.sessionId
      },
      body: formData
    });

    const uploadResult = await uploadResponse.json();
    const pdfFileId = uploadResult.filename; // filename contains stable_id

    // Create gold standard first with basic metadata
    const goldTeiXml = createTeiXml(versionTestDocId, 'Gold content');
    const goldSaveResponse = await authenticatedApiCall(
      reviewerSession.sessionId,
      '/files/save',
      'POST',
      {
        file_id: versionTestDocId,
        xml_string: goldTeiXml,
        new_version: false
      },
      BASE_URL
    );

    const goldFileId = goldSaveResponse.file_id;

    // Release lock on gold file
    await authenticatedApiCall(
      reviewerSession.sessionId,
      '/files/release_lock',
      'POST',
      { file_id: goldFileId },
      BASE_URL
    );

    // Get PDF metadata after gold save
    const afterGoldMetadata = await authenticatedApiCall(
      reviewerSession.sessionId,
      `/files/${pdfFileId}/metadata`,
      'GET',
      null,
      BASE_URL
    );

    const goldLabel = afterGoldMetadata.label;
    logger.info(`PDF label after gold save: "${goldLabel}"`);

    // Now create a version with DIFFERENT metadata (as annotator)
    const versionTeiXml = createTeiXmlWithMetadata(versionTestDocId);
    const versionSaveResponse = await authenticatedApiCall(
      annotatorSession.sessionId,
      '/files/save',
      'POST',
      {
        file_id: versionTestDocId,
        xml_string: versionTeiXml,
        new_version: true
      },
      BASE_URL
    );

    assert.strictEqual(versionSaveResponse.status, 'new', 'Should create new version');
    const versionFileId = versionSaveResponse.file_id;
    logger.info(`Created version TEI with file_id: ${versionFileId}`);

    // Get PDF metadata after version save
    const afterVersionMetadata = await authenticatedApiCall(
      reviewerSession.sessionId,
      `/files/${pdfFileId}/metadata`,
      'GET',
      null,
      BASE_URL
    );

    // Verify PDF metadata was NOT changed by version save
    assert.strictEqual(
      afterVersionMetadata.label,
      goldLabel,
      'PDF label should NOT change when saving version TEI'
    );

    // The metadata should NOT have been updated with the version's metadata
    if (afterVersionMetadata.doc_metadata) {
      assert.notStrictEqual(
        afterVersionMetadata.doc_metadata.title,
        'Machine Learning in Digital Humanities',
        'PDF metadata should NOT be updated from version TEI'
      );
    }

    logger.success('PDF metadata correctly NOT updated from version TEI');

    // Cleanup
    await authenticatedApiCall(
      annotatorSession.sessionId,
      '/files/release_lock',
      'POST',
      { file_id: versionFileId },
      BASE_URL
    );

    await authenticatedApiCall(
      reviewerSession.sessionId,
      '/files/delete',
      'POST',
      { files: [goldFileId, versionFileId, pdfFileId] },
      BASE_URL
    );
  });

  // Test: revisionDesc status is persisted in the database
  test('POST /api/files/save should persist revisionDesc status to the database', async () => {
    const statusDocId = `test-status-persist-${testRunId}`;
    const expectedStatus = 'published';

    // Upload a PDF so the TEI appears as an artifact (not as standalone source)
    const pdfContent = Buffer.from('%PDF-1.4 fake pdf for status test');
    const formData = new FormData();
    formData.append('file', new Blob([pdfContent], { type: 'application/pdf' }), `${statusDocId}.pdf`);
    const uploadResp = await fetch(`${BASE_URL}/api/v1/files/upload`, {
      method: 'POST',
      headers: { 'X-Session-ID': reviewerSession.sessionId },
      body: formData
    });
    assert.ok(uploadResp.ok, 'PDF upload should succeed');
    const uploadResult = await uploadResp.json();
    const pdfFileId = uploadResult.filename;

    // Save TEI with revisionDesc status
    const xmlContent = createTeiXmlWithStatus(statusDocId, expectedStatus);
    const saveResponse = await authenticatedApiCall(
      reviewerSession.sessionId,
      '/files/save',
      'POST',
      { file_id: statusDocId, xml_string: xmlContent, new_version: false },
      BASE_URL
    );

    assert.ok(saveResponse, 'Should receive save response');
    assert.strictEqual(saveResponse.status, 'new_gold', 'Should create new gold standard');
    const teiFileId = saveResponse.file_id;

    // Fetch the file list and verify the artifact's status field
    const listResponse = await authenticatedApiCall(
      reviewerSession.sessionId,
      '/files/list',
      'GET',
      null,
      BASE_URL
    );

    assert.ok(listResponse?.files, 'Should return file list');
    const doc = listResponse.files.find(d => d.doc_id === statusDocId);
    assert.ok(doc, `Document ${statusDocId} should appear in file list`);

    const artifact = doc.artifacts.find(a => a.id === teiFileId);
    assert.ok(artifact, 'Saved TEI should appear as artifact');
    assert.strictEqual(
      artifact.status,
      expectedStatus,
      `Artifact status should be "${expectedStatus}" (from revisionDesc), not null or "saved"`
    );

    logger.success(`Status "${artifact.status}" correctly persisted from revisionDesc`);

    // Cleanup
    await authenticatedApiCall(
      reviewerSession.sessionId,
      '/files/release_lock',
      'POST',
      { file_id: teiFileId },
      BASE_URL
    );
    await authenticatedApiCall(
      reviewerSession.sessionId,
      '/files/delete',
      'POST',
      { files: [teiFileId, pdfFileId] },
      BASE_URL
    );
  });

  // Test: file_saved events tell other sessions whether the file list changed
  test('POST /api/files/save should flag file_saved events with metadata_changed', { timeout: 20000 }, async () => {
    const docId = `test-save-sse-${testRunId}`;
    const listenerSession = await login('reviewer', 'reviewer', BASE_URL);
    /** @type {{reason: string, stable_id: string, metadata_changed?: boolean}[]} */
    const events = [];
    const eventSource = createEventSource({
      url: `${BASE_URL}/api/v1/sse/subscribe`,
      headers: { 'X-Session-Id': listenerSession.sessionId },
      onMessage: (message) => {
        if (message.event === 'fileDataChanged') events.push(JSON.parse(message.data));
      }
    });
    /** @param {string} fileId @returns {Promise<{reason: string, stable_id: string, metadata_changed?: boolean}>} */
    const nextSavedEvent = async (fileId) => {
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        const index = events.findIndex(e => e.reason === 'file_saved' && e.stable_id === fileId);
        if (index >= 0) return events.splice(index, 1)[0];
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      throw new Error(`No file_saved event for ${fileId}`);
    };
    /** @param {string} fileId @param {string} xml */
    const save = (fileId, xml) => authenticatedApiCall(reviewerSession.sessionId, '/files/save', 'POST', { file_id: fileId, xml_string: xml, new_version: false }, BASE_URL);

    let fileId = null;
    try {
      await new Promise(resolve => setTimeout(resolve, 500)); // let the SSE connection open
      fileId = (await save(docId, createTeiXmlWithStatus(docId, 'draft', 'v1'))).file_id;

      // Content-only change while holding the lock: the file list is unaffected
      await save(fileId, createTeiXmlWithStatus(docId, 'draft', 'v2'));
      assert.strictEqual((await nextSavedEvent(fileId)).metadata_changed, false, 'Content-only save should not flag a metadata change');

      // Status change
      await save(fileId, createTeiXmlWithStatus(docId, 'published', 'v2'));
      assert.strictEqual((await nextSavedEvent(fileId)).metadata_changed, true, 'Status change should flag a metadata change');

      // Lock newly acquired by the save
      await authenticatedApiCall(reviewerSession.sessionId, '/files/release_lock', 'POST', { file_id: fileId }, BASE_URL);
      await save(fileId, createTeiXmlWithStatus(docId, 'published', 'v3'));
      assert.strictEqual((await nextSavedEvent(fileId)).metadata_changed, true, 'Save that acquires the lock should flag a metadata change');
    } finally {
      eventSource.close();
      if (fileId) {
        await authenticatedApiCall(reviewerSession.sessionId, '/files/release_lock', 'POST', { file_id: fileId }, BASE_URL);
        await authenticatedApiCall(reviewerSession.sessionId, '/files/delete', 'POST', { files: [fileId] }, BASE_URL);
      }
    }
  });

  // Cleanup: Release all locks and delete test files
  test('Cleanup: delete test files', async () => {
    const filesToDelete = [
      testState.goldFileId,
      testState.versionFileId,
      testState.variantGoldFileId,
    ].filter(Boolean);

    if (filesToDelete.length > 0) {
      try {
        await authenticatedApiCall(
          reviewerSession.sessionId,
          '/files/delete',
          'POST',
          { files: filesToDelete },
          BASE_URL
        );
        logger.success(`Cleaned up ${filesToDelete.length} test files`);
      } catch (error) {
        logger.warn(`Cleanup error (non-critical): ${error.message}`);
      }
    }
  });
});
