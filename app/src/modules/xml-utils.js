/**
 * @file XML utility functions shared across the application. They are not specific to TEI, which
 * has its helpers in `tei-utils.js`. Functions with a counterpart in `fastapi_app/lib/utils/xml_utils.py`
 * carry the same name in camelCase (`encodeXmlEntities` ↔ `encode_xml_entities`) and the same
 * options (`encodeQuotes` ↔ `encode_quotes`), so that the two modules can be kept in sync.
 * @registerModule
 */

/**
 * Elements of the `teiHeader` whose content is never reformatted by {@link prettyPrintXmlDom}
 * (besides those with mixed content)
 * @type {string[]}
 */
export const HEADER_KEEP_ELEMENTS = ['desc'];

/**
 * Returns true if an element has mixed content: at least one child element and at least one text
 * child that is not whitespace only (whitespace as defined by XML: space, tab, CR, LF).
 * @param {Element} element
 * @returns {boolean}
 */
export function hasMixedContent(element) {
  if (element.children.length === 0) return false;
  return Array.from(element.childNodes).some(child =>
    child.nodeType === Node.TEXT_NODE && /[^ \t\r\n]/.test(child.nodeValue || ''));
}

/**
 * Returns the elements of the `teiHeader` at or below `root` whose content is left untouched when
 * pretty-printing: the {@link HEADER_KEEP_ELEMENTS} and the elements with mixed content. A kept
 * element is not searched further.
 * @param {Element} root
 * @returns {Set<Node>}
 */
function keptHeaderElements(root) {
  /** @type {Set<Node>} */
  const keep = new Set();
  /** @param {Element} element */
  const walk = element => {
    for (const child of Array.from(element.children)) {
      if (HEADER_KEEP_ELEMENTS.includes(child.localName) || hasMixedContent(child)) {
        keep.add(child);
      } else {
        walk(child);
      }
    }
  };
  const headers = root.localName === 'teiHeader'
    ? [root]
    : Array.from(root.getElementsByTagNameNS('*', 'teiHeader'));
  headers.forEach(walk);
  return keep;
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
 * Pretty-prints an element in place by replacing the whitespace-only text nodes in it with
 * indentation. Comments and processing instructions directly in the element are put on lines of
 * their own.
 *
 * In a `teiHeader` at or below the element, the content of `desc` elements and of elements with
 * mixed content (text and markup) is left exactly as it is, so that the text flow, including the
 * spaces between inline elements, is not changed.
 *
 * @param {Element} node - The element to pretty-print
 * @param {string} [spacing='  '] - The string to use for each level of indentation (e.g., '  ' or '\t')
 * @returns {Element} - The modified element (same reference)
 */
export function prettyPrintNode(node, spacing = '  ') {
  if (!node || node.nodeType !== Node.ELEMENT_NODE) {
    throw new Error('Invalid parameter: Expected Element node');
  }
  const doc = /** @type {Document} */ (node.ownerDocument);
  const keep = keptHeaderElements(node);

  /**
   * Removes the whitespace-only text nodes in an element and its descendants, except in kept elements.
   * @param {Element} element
   */
  function removeWhitespaceNodes(element) {
    for (const child of Array.from(element.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        if (/^\s*$/.test(child.nodeValue || '')) {
          element.removeChild(child);
        }
      } else if (child.nodeType === Node.ELEMENT_NODE && !keep.has(child)) {
        removeWhitespaceNodes(/** @type {Element} */ (child));
      }
    }
  }

  /**
   * Indents the element children of an element and their descendants, except in kept elements.
   * @param {Element} element
   * @param {number} depth
   */
  function addIndentation(element, depth) {
    if (keep.has(element)) {
      return;
    }
    const indent = '\n' + spacing.repeat(depth);
    /** @type {Element|null} */
    let lastElementChild = null;
    for (const child of Array.from(element.children)) {
      element.insertBefore(doc.createTextNode(indent + spacing), child);
      addIndentation(child, depth + 1);
      lastElementChild = child;
    }
    if (lastElementChild !== null) {
      element.insertBefore(doc.createTextNode(indent), lastElementChild.nextSibling);
    }
  }

  removeWhitespaceNodes(node);

  /** @type {ChildNode|null} */
  let lastProcessedChild = null;
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === Node.ELEMENT_NODE) {
      node.insertBefore(doc.createTextNode('\n' + spacing), child);
      addIndentation(/** @type {Element} */ (child), 1);
      lastProcessedChild = child;
    } else if (child.nodeType === Node.PROCESSING_INSTRUCTION_NODE || child.nodeType === Node.COMMENT_NODE) {
      const nextSibling = child.nextSibling;
      if (nextSibling && nextSibling.nodeType === Node.ELEMENT_NODE) {
        const previous = nextSibling.previousSibling;
        if (!(previous && previous.nodeType === Node.TEXT_NODE && previous.nodeValue?.includes('\n'))) {
          node.insertBefore(doc.createTextNode('\n'), nextSibling);
        }
      }
      lastProcessedChild = child;
    } else if (child.nodeType === Node.TEXT_NODE && child.nodeValue?.trim() !== '') {
      lastProcessedChild = child;
    }
  }

  // Final newline before the closing tag
  const actualLastChild = node.lastChild;
  if (lastProcessedChild && !(actualLastChild && actualLastChild.nodeType === Node.TEXT_NODE && actualLastChild.nodeValue?.endsWith('\n'))) {
    node.appendChild(doc.createTextNode('\n'));
  }

  return node;
}

/**
 * Pretty-prints an XML DOM Document, or the element in it that a selector targets, in place, see
 * {@link prettyPrintNode}.
 *
 * @param {Document} xmlDoc - The XML DOM Document object
 * @param {string|null} selector - A selector for querySelector() that targets a sub-node for pretty-printing
 * @param {string} [spacing='  '] - The string to use for each level of indentation (e.g., '  ' or '\t').
 * @returns {Document} - The modified XML DOM Document object.
 */
export function prettyPrintXmlDom(xmlDoc, selector = null, spacing = '  ') {
  if (!(xmlDoc instanceof Document)) {
    throw new Error(`Invalid parameter: Expected document, got ${xmlDoc}`);
  }
  const root = selector ? xmlDoc.querySelector(selector) : xmlDoc.documentElement;
  if (!root) {
    throw new Error(selector ? `Invalid selector: no node found for "${selector}"` : 'Document has no root element');
  }
  prettyPrintNode(root, spacing);
  return xmlDoc;
}
