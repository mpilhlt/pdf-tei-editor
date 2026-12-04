/**
 * @registerModule
 */

import { xml } from "@codemirror/lang-xml";

const teiNamespaceURI = 'http://www.tei-c.org/ns/1.0';
const xmlNamespace = 'http://www.w3.org/XML/1998/namespace'

/**
 * Returns the TEI header element or throws an error if not found.
 * @param {Document} xmlDoc The XML DOM Document object.
 * @returns {Element} - The TEI header element
 * @throws {Error} If the TEI header is not found in the document.
 */
export function getTeiHeader(xmlDoc) {
  let teiHeader = xmlDoc.getElementsByTagName('teiHeader');
  if (!teiHeader.length) {
    throw new Error("TEI header not found in the document.");
  } 
  return teiHeader[0];
}

/**
 * Whether the given node is `/TEI/text` or one of its descendants, i.e. part of the
 * document's transcribed text rather than its header or other metadata.
 * @param {Node} node
 * @returns {boolean}
 */
export function isInTeiText(node) {
  /** @type {Node | null} */
  let current = node;
  while (current) {
    const parent = current.parentNode;
    if (current.nodeType === 1 && /** @type {Element} */ (current).localName === 'text'
      && parent?.nodeType === 1 && /** @type {Element} */ (parent).localName === 'TEI'
      && parent.parentNode?.nodeType === 9) {
      return true;
    }
    current = parent;
  }
  return false;
}

/**
 * The page break (`<pb/>`) at which a node starts: the node itself if it is a `<pb/>`,
 * otherwise the nearest `<pb/>` preceding it in document order (a `<pb/>` inside the node
 * does not count).
 * @typedef {object} PageBreakHint
 * @property {number} ordinal - 1-based position of the `<pb/>` among all `<pb/>` elements of the document
 * @property {number|null} n - The `n` attribute of the `<pb/>` if it is a positive integer, otherwise null
 */

/**
 * Returns the page break at which a node starts, see {@link PageBreakHint}.
 * @param {Node} node
 * @returns {PageBreakHint|null} null if no `<pb/>` precedes the node
 */
export function getPageBreakHint(node) {
  const doc = node.ownerDocument;
  if (!doc) return null;
  const DOCUMENT_POSITION_PRECEDING = 2;
  const DOCUMENT_POSITION_CONTAINED_BY = 16;
  const pbs = doc.getElementsByTagNameNS('*', 'pb');
  /** @type {Element|null} */
  let pb = null;
  let ordinal = 0;
  for (let i = 0; i < pbs.length; i++) {
    const candidate = pbs[i];
    const position = node.compareDocumentPosition(candidate);
    if (candidate === node || (position & DOCUMENT_POSITION_PRECEDING && !(position & DOCUMENT_POSITION_CONTAINED_BY))) {
      pb = candidate;
      ordinal = i + 1;
    } else {
      // pbs are in document order: all further ones follow the node or lie inside it
      break;
    }
  }
  if (!pb) return null;
  return { ordinal, n: getPageBreakNumber(pb) };
}

/**
 * The `n` attribute of a `<pb/>` if it is a positive integer.
 * @param {Element} pb
 * @returns {number|null}
 */
function getPageBreakNumber(pb) {
  const nAttr = (pb.getAttribute('n') ?? '').trim();
  const n = /^\d+$/.test(nAttr) ? parseInt(nAttr, 10) : 0;
  return n > 0 ? n : null;
}

/**
 * Finds a `<pb/>` of a document by its `n` attribute or by its 1-based position among all
 * `<pb/>` elements (the inverse of {@link getPageBreakHint}). Exactly one of the two must be given.
 * @param {Document} doc
 * @param {{n?: number, ordinal?: number}} query
 * @returns {Element|null}
 */
export function findPageBreak(doc, { n, ordinal }) {
  const pbs = doc.getElementsByTagNameNS('*', 'pb');
  if (ordinal !== undefined) {
    return pbs[ordinal - 1] ?? null;
  }
  for (let i = 0; i < pbs.length; i++) {
    if (getPageBreakNumber(pbs[i]) === n) return pbs[i];
  }
  return null;
}

/**
 * Returns the node whose position should be looked up in the PDF for a selection in the XML
 * editor: the node selected via the navigation xpath, or the element at the cursor if the
 * cursor is not inside it (e.g. in the text between two `<pb/>` with `//tei:pb`) or if no
 * navigation xpath is active.
 *
 * Returns null if the element at the cursor is used but has no single position in the PDF:
 * if it is an ancestor of the selected node or contains a `<pb/>`. This is the case when
 * the cursor is in the whitespace between elements, e.g. directly inside `<text>` or
 * `<body>`; looking up the text of such a container would jump to the beginning of the PDF.
 * A selected `<pb/>` is the exception: the cursor of a navigation through `<pb/>` elements
 * stays in the element that contains the `<pb/>`, and a `<pb/>` is looked up by its page.
 * @param {Element|null} selectedNode - the node selected via the navigation xpath, null if none is active
 * @param {Element|null} cursorNode - the element at the cursor
 * @returns {Element|null}
 */
export function getPdfLookupNode(selectedNode, cursorNode) {
  if (!cursorNode || selectedNode?.contains(cursorNode)) {
    return selectedNode;
  }
  if (selectedNode && cursorNode.contains(selectedNode)) {
    return selectedNode.localName === 'pb' ? selectedNode : null;
  }
  if (cursorNode.getElementsByTagNameNS('*', 'pb').length > 0) {
    return null;
  }
  return cursorNode;
}

/**
 * Returns the text that follows a `<pb/>` up to the next `<pb/>` (the text of the page),
 * whitespace-normalized and cut at `maxLength` characters.
 * @param {Element} pb
 * @param {number} [maxLength=2000]
 * @returns {string}
 */
export function getPageBreakText(pb, maxLength = 2000) {
  const doc = pb.ownerDocument;
  const SHOW_ALL = 0xFFFFFFFF;
  const walker = doc.createTreeWalker(doc, SHOW_ALL);
  walker.currentNode = pb;
  let text = '';
  for (let node = walker.nextNode(); node && text.length < maxLength; node = walker.nextNode()) {
    if (node.nodeType === 1 && /** @type {Element} */ (node).localName === 'pb') break;
    if (node.nodeType === 3) text += ' ' + node.textContent;
  }
  return text.replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

/**
 * Returns the <respStmt> containing a <persName> with the given xml:id or null if none can be found  
 * @param {Document} xmlDoc 
 * @param {string} id 
 * @returns {Element | null}
 */
export function getRespStmtById(xmlDoc, id) {
  for (const respStmtElem of xmlDoc.getElementsByTagName('respStmt')) {
    for (const persNameElem of respStmtElem.getElementsByTagName('persName')) {
      const xmlId = persNameElem?.getAttributeNodeNS('http://www.w3.org/XML/1998/namespace', 'id')?.value
      if (xmlId === id) {
        return respStmtElem
      }
    }
  }
  return null
}


/**
 * Represents a responsibility statement.
 * @typedef {object} RespStmt
 * @property {string} persId - The ID of the person.
 * @property {string} persName - The name of the person 
 * @property {string} resp - The responsibility.
 */

/**
 * Adds a respStmt element to the titleStmt of a TEI header.
 *
 * @param {Document} xmlDoc The XML DOM Document object.
 * @param {RespStmt} respStmt Object containing data for the 'respStmt' element.
 * @throws {Error} If the TEI header is not found in the document or the persId already exists.
 * @returns {void}
 */
export function addRespStmt(xmlDoc, respStmt) {
  const { persName, persId, resp } = respStmt
  if (!(persName || persId) || !resp ) {
    throw new Error("Missing required parameters: persName, resp, or persId.");
  }
  if (getRespStmtById(xmlDoc, persId)) {
    throw new Error(`Element with xml:id="${persId}" already exists in the document.`);
  }
  const teiHeader = getTeiHeader(xmlDoc);
  let titleStmts = teiHeader.getElementsByTagName('titleStmt');
  let titleStmt;
  if (!titleStmts.length) {
    titleStmt = xmlDoc.createElementNS(teiNamespaceURI, 'titleStmt');
    teiHeader.appendChild(titleStmt);
  } else {
    titleStmt = titleStmts[0];
  }

  const respStmtElem = xmlDoc.createElementNS(teiNamespaceURI, 'respStmt');
  const persNameElem = xmlDoc.createElementNS(teiNamespaceURI, 'persName');
  persNameElem.setAttributeNS(xmlNamespace, 'xml:id', persId);
  persNameElem.textContent = persName || persId;
  respStmtElem.appendChild(persNameElem);

  const respElem = xmlDoc.createElementNS(teiNamespaceURI, 'resp');
  respElem.textContent = resp;
  respStmtElem.appendChild(respElem);

  titleStmt.appendChild(respStmtElem);
}


/**
 * Represents a revision change statement.
 * @typedef {object} RevisionChange
 * @property {string} status - The status of the revision.
 * @property {string} persId - The ID of the person making the revision.
 * @property {string} desc - A description of the revision.
 * @property {string} [fullName] - The full name of the person making the revision.
 * @property {string} [label] - Optional label for this version, stored as <note type="label"> inside <change>.
 */

/**
 * Add a <change> node to the /TEI/teiHeader/revisionDesc section of an XML DOM document.
 *
 * @param {Document} xmlDoc - The XML DOM Document object.
 * @param {RevisionChange} revisionChange - Object containing data for the 'change' element
 * @throws {Error} If the TEI header is not found in the document
 * @returns {void}
 */
export function addRevisionChange(xmlDoc, revisionChange) {
  const { status = "draft", persId, desc, fullName, label } = revisionChange
  if (!persId || !desc) {
    throw new Error("persId and desc data required")
  }

  // Ensure respStmt exists for the user
  if (fullName) {
    ensureRespStmtForUser(xmlDoc, persId, fullName);
  }

  const currentDateString = new Date().toISOString();
  // Stand-off annotations have revisionDesc elements of their own, so look in teiHeader only
  let revisionDescElement = xmlDoc.querySelector('teiHeader > revisionDesc');
  if (!revisionDescElement) {
    const teiHeader = getTeiHeader(xmlDoc);
    revisionDescElement = xmlDoc.createElementNS(teiNamespaceURI, 'revisionDesc');
    teiHeader.appendChild(revisionDescElement);
  }

  // Create the <change> element
  const changeElem = xmlDoc.createElementNS(teiNamespaceURI, 'change');
  changeElem.setAttribute('when', currentDateString);
  changeElem.setAttribute('status', status);

  if (persId) { // Conditional check for 'who' parameter
    changeElem.setAttribute('who', '#' + persId);
  }

  // Optional label stored as <note type="label"> — comes before <desc>
  if (label && label.trim()) {
    const noteElem = xmlDoc.createElementNS(teiNamespaceURI, 'note');
    noteElem.setAttribute('type', 'label');
    noteElem.textContent = label.trim();
    changeElem.appendChild(noteElem);
  }

  if (desc) {
    const descElement = xmlDoc.createElementNS(teiNamespaceURI, 'desc');
    const textNode = xmlDoc.createTextNode(desc);
    descElement.appendChild(textNode);
    changeElem.appendChild(descElement);
  }

  revisionDescElement.appendChild(changeElem);
}

/**
 * The OCR corrections accepted in a document and recorded in one revision change.
 * @typedef {object} OcrCorrectionsRecord
 * @property {string} when - The `when` of the change that records them
 * @property {number} count - Number of accepted corrections
 * @property {string[]} models - Names of the models that suggested them
 */

/**
 * Record accepted OCR corrections in the document history (teiHeader/revisionDesc). If the last
 * change of the history is the one `previous` was recorded in, its description is updated, so that
 * the corrections accepted in a row share one change; otherwise a change is added. The version
 * label is not changed (no `note[@type="label"]`).
 *
 * @param {Document} xmlDoc - The XML DOM Document object
 * @param {object} options
 * @param {string} options.persId - The ID of the user who accepted the correction
 * @param {string} [options.fullName] - The full name of the user
 * @param {string} options.status - Status of an added change
 * @param {number} [options.count] - Number of corrections accepted
 * @param {(string|null)[]} [options.models] - Names of the models that suggested them (null if unknown)
 * @param {OcrCorrectionsRecord|null} [options.previous] - The record of earlier corrections
 * @returns {OcrCorrectionsRecord} The record of the change that holds the corrections
 * @throws {Error} If the TEI header is not found in the document
 */
export function recordOcrCorrections(xmlDoc, { persId, fullName, status, count = 1, models: newModels = [], previous = null }) {
  const changes = xmlDoc.querySelectorAll('teiHeader > revisionDesc > change')
  const last = changes[changes.length - 1]
  const continued = Boolean(previous && last && last.getAttribute('when') === previous.when)
  const models = continued && previous ? [...previous.models] : []
  for (const model of newModels) {
    if (model && !models.includes(model)) models.push(model)
  }
  if (continued && previous) {
    const record = { when: previous.when, count: previous.count + count, models }
    let desc = Array.from(last.children).find(c => c.localName === 'desc')
    if (!desc) {
      desc = xmlDoc.createElementNS(teiNamespaceURI, 'desc')
      last.appendChild(desc)
    }
    desc.textContent = describeOcrCorrections(record)
    return record
  }
  const record = { when: '', count, models }
  addRevisionChange(xmlDoc, { status, persId, fullName, desc: describeOcrCorrections(record) })
  const added = xmlDoc.querySelectorAll('teiHeader > revisionDesc > change')
  record.when = added[added.length - 1].getAttribute('when') || ''
  return record
}

/**
 * The description of the revision change that records accepted OCR corrections.
 * @param {OcrCorrectionsRecord} record
 * @returns {string} E.g. "Accepted 3 OCR corrections suggested by Gemini Flash"
 */
export function describeOcrCorrections(record) {
  const what = `Accepted ${record.count} OCR correction${record.count === 1 ? '' : 's'}`
  return record.models.length ? `${what} suggested by ${record.models.join(', ')}` : `${what} suggested by a language model`
}

/**
 * Returns the label from the last revisionDesc/change/note[@type="label"], or null if none.
 * Falls back to editionStmt/edition/title for backward compatibility.
 * @param {Document} xmlDoc
 * @returns {string|null}
 */
export function getRevisionLabel(xmlDoc) {
  const notes = xmlDoc.querySelectorAll('teiHeader > revisionDesc > change > note[type="label"]')
  if (notes.length) {
    return notes[notes.length - 1].textContent.trim() || null
  }
  // Backward compat: read from editionStmt/edition/title
  const titleEl = xmlDoc.querySelector('teiHeader fileDesc editionStmt edition title')
  return titleEl?.textContent?.trim() || null
}

/**
 * Returns the lifecycle status of the document: the status attribute of the last
 * teiHeader/revisionDesc/change element that has one, or null if there is none.
 * Every change should carry a status; a change without one keeps the status set before it.
 * @param {Document} xmlDoc
 * @returns {string|null}
 */
export function getRevisionStatus(xmlDoc) {
  const changes = Array.from(xmlDoc.querySelectorAll('teiHeader > revisionDesc > change'))
  for (const change of changes.reverse()) {
    const status = change.getAttribute('status')?.trim()
    if (status) return status
  }
  return null
}

/**
 * Represents an 'edition' statement within a 'editionStmt' element.
 * @typedef {object} Edition
 * @property {string} [title] - The title of the edition (optional).
 * @property {string} [note] - An optional note about the edition.
 */

/**
 * @deprecated editionStmt is no longer used for document identity or version labelling.
 * Document identity is stored as {@code xml:id} on {@code fileDesc}.
 * Version labels are stored in {@code revisionDesc/change/note[@type="label"]}.
 * This function is a no-op and will be removed in a future version.
 *
 * @param {Document} _xmlDoc - The XML DOM Document object.
 * @param {Edition} _edition - Object containing data for the 'edition' element
 * @returns {void}
 */
export function addEdition(_xmlDoc, _edition) {
  // no-op: editionStmt is deprecated
}

/**
 * Make an encode_filename()-encoded file_id valid as an xml:id attribute value.
 * encode_filename() now produces _xXX_ patterns which are already NCName-safe,
 * so only the leading-digit case needs handling.
 * BC: also converts legacy $XX$ patterns to _xXX_ for old-format file_ids.
 * @param {string} fileId - File ID in encode_filename() format
 * @returns {string} NCName-safe xml:id value
 */
export function encodeFileIdForXmlId(fileId) {
  // BC: translate any remaining old $XX$ patterns to _xXX_
  let result = fileId.replace(/\$([0-9A-F]{2})\$/g, '_x$1_')
  if (result && /^\d/.test(result)) result = '_' + result
  return result
}

/**
 * Decode an xml:id value back to encode_filename() format.
 * Since encode_filename() now uses _xXX_ patterns (NCName-safe), xml:id values
 * only differ by the optional leading '_' prepended for digit-starting IDs.
 * @param {string} xmlId - xml:id value produced by encodeFileIdForXmlId
 * @returns {string} File ID in encode_filename() format
 */
export function decodeXmlIdToFileId(xmlId) {
  if (xmlId && xmlId.length > 1 && xmlId[0] === '_' && /\d/.test(xmlId[1])) {
    xmlId = xmlId.slice(1)
  }
  return xmlId
}

/**
 * Escapes special XML characters in a string to their corresponding entities.
 * The order of replacements is important to avoid double-escaping.
 * Ampersand (&) must be replaced first.
 *
 * By default, only escapes characters strictly required in XML text content:
 * - & (ampersand)
 * - < (less-than)
 * - > (greater-than)
 *
 * @param {string} unsafeString The raw string that may contain special characters.
 * @param {Object} [options] Options for escaping
 * @param {boolean} [options.encodeQuotes=false] If true, also encode quotes and apostrophes (not required by XML spec for text content)
 * @returns {string} The string with special characters converted to XML entities.
 */
export function escapeXml(unsafeString, options = {}) {
  if (typeof unsafeString !== 'string') {
    return '';
  }
  let result = unsafeString
    .replaceAll(/&/g, '&amp;')
    .replaceAll(/</g, '&lt;')
    .replaceAll(/>/g, '&gt;');

  // Only encode quotes if explicitly requested
  if (options.encodeQuotes) {
    result = result
      .replaceAll(/"/g, '&quot;')
      .replaceAll(/'/g, '&apos;');
  }

  return result;
}

/**
 * Un-escapes common XML/HTML entities in a string back to their original characters.
 * The order is important here as well; ampersand (&) must be last.
 *
 * @param {string} escapedString The string containing XML entities.
 * @returns {string} The string with entities converted back to characters.
 */
export function unescapeXml(escapedString) {
  if (typeof escapedString !== 'string') {
    return '';
  }
  return escapedString
    .replaceAll(/&quot;/g, '"')
    .replaceAll(/&apos;/g, "'")
    .replaceAll(/&lt;/g, '<')
    .replaceAll(/&gt;/g, '>')
    .replaceAll(/&amp;/g, '&');
}

/**
 * Escapes special characters in XML content using a manual string-parsing approach.
 *
 * This function iterates through the string, keeping track of whether the
 * current position is inside a tag, comment, CDATA, or processing instruction.
 * Only applies escaping to regular text content, not to special XML constructs.
 *
 * By default, only escapes characters strictly required in XML text content:
 * - & (ampersand)
 * - < (less-than)
 * - > (greater-than)
 *
 * @param {string} xmlString The raw XML string to be processed.
 * @param {Object} [options] Options for escaping
 * @param {boolean} [options.encodeQuotes=false] If true, also encode quotes and apostrophes (not required by XML spec for text content)
 * @returns {string} A new XML string with its node content properly escaped.
 */
export function encodeXmlEntities(xmlString, options = {}) {
  if (typeof xmlString !== 'string') {
    return "";
  }

  let inTag = false;
  let inComment = false;
  let inCdata = false;
  let inPi = false; // processing instruction
  const resultParts = [];
  let contentBuffer = [];
  let i = 0;
  const length = xmlString.length;

  while (i < length) {
    const char = xmlString[i];

    // Check for comment start: <!--
    if (!inComment && !inCdata && !inPi && i + 3 < length) {
      if (xmlString.substring(i, i + 4) === '<!--') {
        // Flush content buffer
        if (contentBuffer.length > 0) {
          const contentToProcess = contentBuffer.join('');
          const unescapedContent = unescapeXml(contentToProcess);
          const escapedContent = escapeXml(unescapedContent, options);
          resultParts.push(escapedContent);
          contentBuffer = [];
        }

        inComment = true;
        resultParts.push('<!--');
        i += 4;
        continue;
      }
    }

    // Check for comment end: -->
    if (inComment && i + 2 < length) {
      if (xmlString.substring(i, i + 3) === '-->') {
        inComment = false;
        resultParts.push('-->');
        i += 3;
        continue;
      }
    }

    // Check for CDATA start: <![CDATA[
    if (!inComment && !inCdata && !inPi && i + 8 < length) {
      if (xmlString.substring(i, i + 9) === '<![CDATA[') {
        // Flush content buffer
        if (contentBuffer.length > 0) {
          const contentToProcess = contentBuffer.join('');
          const unescapedContent = unescapeXml(contentToProcess);
          const escapedContent = escapeXml(unescapedContent, options);
          resultParts.push(escapedContent);
          contentBuffer = [];
        }

        inCdata = true;
        resultParts.push('<![CDATA[');
        i += 9;
        continue;
      }
    }

    // Check for CDATA end: ]]>
    if (inCdata && i + 2 < length) {
      if (xmlString.substring(i, i + 3) === ']]>') {
        inCdata = false;
        resultParts.push(']]>');
        i += 3;
        continue;
      }
    }

    // Check for processing instruction start: <?
    if (!inComment && !inCdata && !inPi && i + 1 < length) {
      if (xmlString.substring(i, i + 2) === '<?') {
        // Flush content buffer
        if (contentBuffer.length > 0) {
          const contentToProcess = contentBuffer.join('');
          const unescapedContent = unescapeXml(contentToProcess);
          const escapedContent = escapeXml(unescapedContent, options);
          resultParts.push(escapedContent);
          contentBuffer = [];
        }

        inPi = true;
        resultParts.push('<?');
        i += 2;
        continue;
      }
    }

    // Check for processing instruction end: ?>
    if (inPi && i + 1 < length) {
      if (xmlString.substring(i, i + 2) === '?>') {
        inPi = false;
        resultParts.push('?>');
        i += 2;
        continue;
      }
    }

    // Handle special sections (comment, CDATA, PI) - pass through unchanged
    if (inComment || inCdata || inPi) {
      resultParts.push(char);
      i++;
      continue;
    }

    // Normal tag/content handling
    if (char === '<') {
      // When a '<' is found, the preceding text in the buffer is content.
      // Un-escape it first to prevent double-escaping, then re-escape it.
      if (contentBuffer.length > 0) {
        const contentToProcess = contentBuffer.join('');
        const unescapedContent = unescapeXml(contentToProcess);
        const escapedContent = escapeXml(unescapedContent, options);
        resultParts.push(escapedContent);
        contentBuffer = []; // Reset the buffer.
      }

      inTag = true;
      resultParts.push(char);

    } else if (char === '>') {
      // A '>' signifies the end of a tag.
      inTag = false;
      resultParts.push(char);

    } else {
      if (inTag) {
        // Characters inside a tag are appended directly.
        resultParts.push(char);
      } else {
        // Characters outside a tag are content and are buffered.
        contentBuffer.push(char);
      }
    }

    i++;
  }

  // After the loop, process any final remaining content from the buffer.
  if (contentBuffer.length > 0) {
    const contentToProcess = contentBuffer.join('');
    const unescapedContent = unescapeXml(contentToProcess);
    const escapedContent = escapeXml(unescapedContent, options);
    resultParts.push(escapedContent);
  }

  return resultParts.join('');
}

/**
 * Pretty-prints a specific DOM node by inserting whitespace text nodes for proper indentation.
 * This function modifies the node in place, adding proper indentation while preserving
 * the formatting of other parts of the document.
 * 
 * @param {Element} node - The DOM element to pretty-print
 * @param {string} [spacing='  '] - The string to use for each level of indentation
 * @returns {Element} - The modified node (same reference, modified in place)
 */
export function prettyPrintNode(node, spacing = '  ') {
  if (!node || node.nodeType !== Node.ELEMENT_NODE) {
    throw new Error('Invalid parameter: Expected Element node')
  }

  // Helper function to remove existing pure whitespace text nodes
  /** @param {ChildNode} element */
  function removeWhitespaceNodes(element) {
    const children = Array.from(element.childNodes);
    for (const child of children) {
      if (child.nodeType === Node.TEXT_NODE && child.nodeValue) {
        // Check if the text node consists only of whitespace
        if (/^\s*$/.test(child.nodeValue)) {
          element.removeChild(child);
        }
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        removeWhitespaceNodes(child);
      }
    }
  }

  /** 
   * Helper function to add indentation recursively
   * @param {ChildNode} element 
   * @param {Number} depth
   * @param {Document} doc  
  */
  function addIndentation(element, depth, doc) {
    if (element.nodeType !== Node.ELEMENT_NODE) {
      return;
    }

    const indent = '\n' + spacing.repeat(depth);
    const children = Array.from(element.childNodes);
    
    let lastElementChild = null;

    for (const child of children) {
      if (child.nodeType === Node.ELEMENT_NODE) {
        // Add indentation before the element child
        element.insertBefore(doc.createTextNode(indent + spacing), child);
        
        // Recursively indent the child's content
        addIndentation(child, depth + 1, doc);
        
        lastElementChild = child;
      }
    }

    // Add indentation before the closing tag if there were element children
    if (lastElementChild !== null) {
      element.insertBefore(doc.createTextNode(indent), lastElementChild.nextSibling);
    }
  }

  // Get the document reference
  const doc = node.ownerDocument;
  
  // Clean up any existing whitespace formatting
  removeWhitespaceNodes(node);
  
  // Add proper indentation
  const rootChildren = Array.from(node.childNodes);
  let lastProcessedChild = null;

  for (const child of rootChildren) {
    if (child.nodeType === Node.ELEMENT_NODE) {
      // Add indent before child elements
      node.insertBefore(doc.createTextNode('\n' + spacing), child);
      
      // Recursively indent the child and its descendants  
      addIndentation(child, 1, doc);
      
      lastProcessedChild = child;
    } else if (child.nodeType === Node.PROCESSING_INSTRUCTION_NODE || 
               child.nodeType === Node.COMMENT_NODE) {
      // Handle processing instructions and comments
      const nextSibling = child.nextSibling;
      if (nextSibling && nextSibling.nodeType === Node.ELEMENT_NODE) {
        if (!(nextSibling.previousSibling && 
              nextSibling.previousSibling.nodeType === Node.TEXT_NODE && 
              nextSibling.previousSibling.nodeValue?.includes('\n'))) {
          node.insertBefore(doc.createTextNode('\n'), nextSibling);
        }
      }
      lastProcessedChild = child;
    } else if (child.nodeType === Node.TEXT_NODE && child.nodeValue?.trim() !== '') {
      // Handle non-whitespace text nodes
      lastProcessedChild = child;
    }
  }

  // Add a final newline before the closing tag if there was content
  const actualLastChild = node.lastChild;
  if (lastProcessedChild && 
      !(actualLastChild && 
        actualLastChild.nodeType === Node.TEXT_NODE && 
        actualLastChild.nodeValue?.endsWith('\n'))) {
    node.appendChild(doc.createTextNode('\n'));
  }

  return node;
}

/**
 * Ensures a respStmt exists for the given user, creating one if necessary
 * @param {Document} xmlDoc - The XML DOM Document object
 * @param {string} username - The username to check/create respStmt for
 * @param {string} fullName - The full name of the user
 * @param {string} [responsibility='editor'] - The responsibility role
 * @returns {Element} - The existing or newly created respStmt element
 */
export function ensureRespStmtForUser(xmlDoc, username, fullName, responsibility = 'editor') {
  try {
    if (!xmlDoc) {
      throw new Error('xmlDoc is required');
    }
    if (!username) {
      throw new Error('username is required');
    }
    if (!fullName) {
      throw new Error('fullName is required');
    }
    
    // Check if respStmt already exists
    const existing = getRespStmtById(xmlDoc, username);
    if (existing) {
      return existing;
    }
    
    // Create new respStmt
    addRespStmt(xmlDoc, {
      persId: username,
      persName: fullName,
      resp: responsibility
    });
    
    // Return the newly created respStmt (should always exist at this point)
    const created = getRespStmtById(xmlDoc, username);
    if (!created) {
      throw new Error(`Failed to create respStmt for user ${username} - addRespStmt succeeded but respStmt not found afterwards`);
    }
    return created;
  } catch (error) {
    throw new Error(`ensureRespStmtForUser failed for user ${username}: ${String(error)}`);
  }
}

/**
 * Extract comprehensive document metadata from a TEI XML document using XPath queries.
 * This function mirrors the metadata extraction performed by the server-side file_data.py module.
 * 
 * @param {Document} xmlDoc - The XML Document object to extract metadata from
 * @returns {Record<string, string>} - Object containing all extracted metadata fields
 */
export function getDocumentMetadata(xmlDoc) {
  if (!xmlDoc || !xmlDoc.evaluate) {
    throw new Error('Valid XML Document with XPath support is required');
  }

  /** @param {string} prefix */
  const namespaceResolver = (prefix) => {
    /** @type {Record<string, string>} */
    const namespaces = {
      'tei': 'http://www.tei-c.org/ns/1.0',
      'xml': 'http://www.w3.org/XML/1998/namespace'
    };
    return namespaces[prefix] || null;
  };

  const xpaths = {
    author: "//tei:teiHeader//tei:author//tei:surname",
    title: "//tei:teiHeader//tei:title",
    date: '//tei:teiHeader//tei:date[@type="publication"]',
    doi: '//tei:teiHeader//tei:idno[@type="DOI"]',
    fileref: '//tei:teiHeader/tei:fileDesc/@xml:id',
    variant_id: '//tei:application[@type="extractor"]//tei:label[@type="variant-id"]',
    last_update: '//tei:teiHeader/tei:revisionDesc/tei:change[@when][last()]/@when',
    last_updated_by: '//tei:teiHeader/tei:revisionDesc/tei:change[@who][last()]/@who',
    last_status: '//tei:teiHeader/tei:revisionDesc/tei:change[@status][last()]/@status',
    // Additional metadata for extraction options
    extractor_id: '//tei:application[@type="extractor"]/@ident',
    extractor_version: '//tei:application[@type="extractor"]/@version',
    extractor_flavor: '//tei:application[@type="extractor"]//tei:label[@type="flavor"]'
  }
  
  const metadata = {}
  
  for (const [key, xpath] of Object.entries(xpaths)) {
    let value = null
    
    try {
      const result = xmlDoc.evaluate(
        xpath,
        xmlDoc,   
        namespaceResolver,
        XPathResult.FIRST_ORDERED_NODE_TYPE,
        null
      );
      
      const node = result.singleNodeValue;
      
      if (node) {
        if (node.nodeType === Node.ATTRIBUTE_NODE) {
          // Attribute node - get the value
          value = node.value?.trim() || null;
        } else if (node.nodeType === Node.ELEMENT_NODE) {
          // Element node - get text content
          value = node.textContent?.trim() || null;
        }
      }
    } catch (error) {
      console.warn(`Error evaluating XPath "${xpath}" for key "${key}":`, error);
      value = null;
    }
    
    metadata[key] = value;
  }
  
  // Post-process fileref: decode xml:id value; fall back to deprecated idno[@type="fileref"]
  if (metadata.fileref) {
    metadata.fileref = decodeXmlIdToFileId(metadata.fileref)
  } else {
    // Deprecated fallback: editionStmt/edition/idno[@type="fileref"]
    try {
      const result = xmlDoc.evaluate(
        '//tei:teiHeader//tei:idno[@type="fileref"]',
        xmlDoc,
        (prefix) => prefix === 'tei' ? 'http://www.tei-c.org/ns/1.0' : null,
        XPathResult.FIRST_ORDERED_NODE_TYPE,
        null
      )
      const node = result.singleNodeValue
      if (node?.textContent?.trim()) {
        metadata.fileref = node.textContent.trim()
      }
    } catch (_) {
      // ignore
    }
  }

  // Post-process extractor ID to match frontend extractor list format
  if (metadata.extractor_id) {
    // Extractor ids are lowercase; application idents in documents may not be
    metadata.extractor_id = metadata.extractor_id.toLowerCase();
  }

  return metadata;
}

/**
 * Extracts annotation-rules references from a TEI document's editorialDecl.
 *
 * Reads `editorialDecl/interpretation[@type]` entries, each containing one
 * or two nested `<ref>` descendants distinguished by `@subtype` ("human":
 * a heading-anchor URL for the drawer; "machine": an auto-derived
 * line-range URL for token-bounded fetching) - see
 * docs/superpowers/specs/2026-09-22-annotation-guide-dual-target-refs-design.md.
 * The interpretation's own `@type` is the rule category (e.g. "primary",
 * "footnote-annotation"); each ref's own `@type` is its content type
 * ("markdown" or "html") - independent from both `@subtype` and the
 * interpretation's `@type`.
 *
 * Note: this uses plain tag-name traversal (`getElementsByTagName`) rather
 * than XPath, because JSDOM's XPath engine does not reliably resolve
 * namespace-prefixed expressions against a default-namespaced XML document
 * (see "JSDOM Limitations for Browser-Targeted Code" in
 * docs/code-assistant/testing-guide.md). All TEI documents handled here use
 * a single default namespace, so unprefixed tag names are unambiguous.
 *
 * An interpretation missing `@type`, or whose only `<ref>`(s) are missing
 * `@target` or carry an unrecognized/missing `@subtype`, is skipped
 * entirely (not returned with an empty refs list).
 *
 * @param {Document} xmlDoc - The XML DOM Document object
 * @returns {Array<{category: string, refs: Array<{target: string, contentType: string|null, subtype: 'human'|'machine'}>}>}
 */
export function getEditorialDeclGuides(xmlDoc) {
  if (!xmlDoc || typeof xmlDoc.getElementsByTagName !== 'function') {
    throw new Error('Valid XML Document is required');
  }

  const editorialDecl = xmlDoc.getElementsByTagName('editorialDecl')[0];
  if (!editorialDecl) {
    return [];
  }

  const guides = [];
  for (const interpretation of editorialDecl.getElementsByTagName('interpretation')) {
    const category = interpretation.getAttribute('type');
    if (!category) continue;

    const refs = [];
    for (const ref of interpretation.getElementsByTagName('ref')) {
      const target = ref.getAttribute('target');
      const subtype = ref.getAttribute('subtype');
      if (!target || (subtype !== 'human' && subtype !== 'machine')) continue;
      refs.push({
        target,
        contentType: ref.getAttribute('type'),
        subtype
      });
    }
    if (refs.length === 0) continue;
    guides.push({ category, refs });
  }
  return guides;
}

/**
 * Ensures the extractor variant metadata is present in the TEI XML.
 * This preserves the variant when creating new versions from existing files.
 *
 * @param {Document} xmlDoc - The XML DOM Document object
 * @param {string} variantId - The variant ID to set (e.g., "grobid.training.segmentation")
 */
export function ensureExtractorVariant(xmlDoc, variantId) {
  const teiHeader = getTeiHeader(xmlDoc);
  let encodingDesc = teiHeader.getElementsByTagName('encodingDesc')[0];

  // Create encodingDesc if it doesn't exist
  if (!encodingDesc) {
    encodingDesc = xmlDoc.createElementNS(teiNamespaceURI, 'encodingDesc');
    // Insert after fileDesc (TEI standard order)
    const fileDesc = teiHeader.getElementsByTagName('fileDesc')[0];
    if (fileDesc && fileDesc.nextSibling) {
      teiHeader.insertBefore(encodingDesc, fileDesc.nextSibling);
    } else {
      teiHeader.appendChild(encodingDesc);
    }
  }

  let appInfo = encodingDesc.getElementsByTagName('appInfo')[0];

  // Create appInfo if it doesn't exist
  if (!appInfo) {
    appInfo = xmlDoc.createElementNS(teiNamespaceURI, 'appInfo');
    encodingDesc.appendChild(appInfo);
  }

  // Find or create the extractor application element
  let extractorApp = null;
  const applications = appInfo.getElementsByTagName('application');
  for (const app of applications) {
    if (app.getAttribute('type') === 'extractor') {
      extractorApp = app;
      break;
    }
  }

  if (!extractorApp) {
    extractorApp = xmlDoc.createElementNS(teiNamespaceURI, 'application');
    extractorApp.setAttribute('type', 'extractor');
    appInfo.appendChild(extractorApp);
  }

  // Find or create the variant label element
  let variantLabel = null;
  const labels = extractorApp.getElementsByTagName('label');
  for (const label of labels) {
    if (label.getAttribute('type') === 'variant-id') {
      variantLabel = label;
      break;
    }
  }

  if (!variantLabel) {
    variantLabel = xmlDoc.createElementNS(teiNamespaceURI, 'label');
    variantLabel.setAttribute('type', 'variant-id');
    extractorApp.appendChild(variantLabel);
  }

  // Set the variant ID
  variantLabel.textContent = variantId;
}
