"""
XML/TEI schema validation module.

Provides validation against XSD and RelaxNG schemas with timeout protection.
Framework-agnostic design using dependency injection.

Ported from server/api/validate.py for FastAPI migration.
"""

import os
import re
import json
import subprocess
import tempfile
import logging
from typing import Any, Iterator, List, Dict, Optional, Tuple
from pathlib import Path
from lxml import etree  # type: ignore
from lxml.etree import XMLSyntaxError
import xmlschema
import requests

from fastapi_app.lib.core.url_cache import UncacheableUrlError, atomic_write, atomic_write_bytes, get_cache_info, is_cache_stale

logger = logging.getLogger(__name__)

RELAXNG_NAMESPACE = "http://relaxng.org/ns/structure/1.0"
XSD_NAMESPACE = "http://www.w3.org/2001/XMLSchema"

# Validation timeout in seconds
VALIDATION_TIMEOUT = 30

# How long a cached schema file is trusted before it is re-fetched
SCHEMA_CACHE_TTL_SECONDS = 3600

# Max size for a schema_text_override entry. The cached-schema download path
# has no equivalent limit either, but a download at least costs an attacker
# a reachable HTTP endpoint and is deduplicated by the TTL cache; an override
# is a same-request string with neither friction, so it gets an explicit
# bound (generous relative to any real schema file) to keep repeated
# submissions from being a cheap way to fill disk.
MAX_SCHEMA_OVERRIDE_BYTES = 5 * 1024 * 1024

# Schemas with special handling requirements, registered by the plugins that
# use them; see register_schema_config(). Maps a schema URL to its settings.
_SCHEMA_CONFIG: Dict[str, Dict[str, Any]] = {}


def register_schema_config(schema_location: str, timeout: float, reason: str = "") -> None:
    """
    Register special validation settings for a schema.

    Complex schemas can take long to compile and validate. A plugin that
    produces documents with such a schema calls this from `initialize()` to
    validate them with a shorter timeout than the default.

    Args:
        schema_location: The exact schema URL that documents reference
        timeout: Validation timeout in seconds
        reason: Why the schema needs the setting (logged at debug level)
    """
    _SCHEMA_CONFIG[schema_location] = {"timeout": timeout, "reason": reason}


def unregister_schema_config(schema_location: str) -> None:
    """Remove previously registered schema settings (e.g. on plugin cleanup)."""
    _SCHEMA_CONFIG.pop(schema_location, None)


# Redirects for schema URLs that have permanently moved (e.g. a renamed GitHub
# repository, whose Pages site does not itself serve HTTP redirects). Maps an
# old URL prefix to its new URL prefix; see register_schema_redirect().
_SCHEMA_URL_REDIRECTS: Dict[str, str] = {}


def register_schema_redirect(old_url_prefix: str, new_url_prefix: str) -> None:
    """
    Register a redirect for schema URLs that have permanently moved.

    Existing documents (already extracted/saved TEI files) embed the schema URL
    that was current at the time they were created. If that URL later moves
    (e.g. the upstream repository is renamed) and the old location stops serving
    the schema, validation would break for every such document. Call this once
    - typically from a plugin's __init__ or config module - for each schema
    location the plugin owns that has moved, so old references keep resolving.

    Any schema location starting with `old_url_prefix` is rewritten by replacing
    that prefix with `new_url_prefix` before it is cached or fetched. This is
    prefix-based (not an exact-URL match) so a single registration covers every
    file under a moved base URL (e.g. a whole schema directory).

    Args:
        old_url_prefix: The obsolete URL, or URL prefix, to redirect from
        new_url_prefix: The URL, or URL prefix, to redirect to
    """
    _SCHEMA_URL_REDIRECTS[old_url_prefix] = new_url_prefix


def unregister_schema_redirect(old_url_prefix: str) -> None:
    """Remove a previously registered schema redirect (e.g. on plugin cleanup)."""
    _SCHEMA_URL_REDIRECTS.pop(old_url_prefix, None)


def resolve_schema_location(schema_location: str) -> str:
    """
    Apply the longest matching registered redirect to a schema location.

    Returns the rewritten URL if a registered old prefix matches, otherwise the
    original URL unchanged. When multiple registered prefixes match, the longest
    (most specific) one wins.
    """
    best_match = max(
        (prefix for prefix in _SCHEMA_URL_REDIRECTS if schema_location.startswith(prefix)),
        key=len,
        default=None
    )
    if best_match is None:
        return schema_location
    new_prefix = _SCHEMA_URL_REDIRECTS[best_match]
    resolved = new_prefix + schema_location[len(best_match):]
    logger.info(f"Redirecting schema location {schema_location} -> {resolved}")
    return resolved


# Local copies of schemas that a plugin ships with its code, keyed by the schema
# URL that documents reference; see register_bundled_schema().
_BUNDLED_SCHEMAS: Dict[str, Path] = {}


def register_bundled_schema(schema_location: str, local_path: Path) -> None:
    """
    Register a local copy of a schema that a plugin ships with its code.

    Documents reference a schema by its public URL (in `<?xml-model?>` or
    `xsi:schemaLocation`), but the plugin that produces them usually bundles
    the same file. Once registered, every fetch of `schema_location` (validation,
    autocomplete data, schema kind detection) copies `local_path` into the
    schema cache instead of downloading it. Validation then works offline and
    before the public URL is reachable, and uses the schema version of the
    installed plugin. Call it from the plugin's `initialize()`.

    Args:
        schema_location: The exact schema URL that documents reference
        local_path: Path of the bundled schema file
    """
    _BUNDLED_SCHEMAS[schema_location] = Path(local_path)


def unregister_bundled_schema(schema_location: str) -> None:
    """Remove a previously registered bundled schema (e.g. on plugin cleanup)."""
    _BUNDLED_SCHEMAS.pop(schema_location, None)


class ValidationTimeoutError(Exception):
    """Raised when schema validation times out"""
    pass


class ValidationError(Exception):
    """Raised when validation configuration or execution fails"""
    pass


def create_validation_script() -> str:
    """
    Create a standalone validation script that can be run in a subprocess.

    Returns:
        Python script as string
    """
    return '''#!/usr/bin/env python3
import sys
import json
from lxml import etree
from lxml.etree import XMLSyntaxError, XMLSchema, RelaxNG, DocumentInvalid

def main():
    if len(sys.argv) != 4:
        print(json.dumps({"error": "Usage: script.py <schema_file> <xml_file> <namespace_type>"}))
        sys.exit(1)

    schema_file, xml_file, namespace_type = sys.argv[1:4]

    try:
        # Parse schema
        schema_tree = etree.parse(schema_file)

        # Parse XML
        with open(xml_file, 'rb') as f:
            xml_bytes = f.read()

        parser = etree.XMLParser(resolve_entities=False, no_network=True)
        validation_xmldoc = etree.XML(xml_bytes, parser)

        # Load schema based on type
        if namespace_type == "http://relaxng.org/ns/structure/1.0":
            schema = RelaxNG(schema_tree)
        else:
            schema = XMLSchema(schema_tree)

        # Perform validation
        errors = []
        try:
            schema.assertValid(validation_xmldoc)
        except DocumentInvalid:
            for error in schema.error_log:
                errors.append({
                    "message": error.message.replace("{http://www.tei-c.org/ns/1.0}", "tei:"),
                    "line": max(1, error.line),
                    "column": max(0, error.column)
                })

        print(json.dumps({"success": True, "errors": errors}))

    except Exception as e:
        print(json.dumps({"success": False, "error": str(e)}))

if __name__ == "__main__":
    main()
'''


def validate_with_timeout(
    schema_file: str,
    validation_xml_bytes: bytes,
    namespace_type: str,
    timeout: int = VALIDATION_TIMEOUT
) -> List[Dict]:
    """
    Validate XML with a timeout using subprocess isolation.

    Args:
        schema_file: Path to the schema file
        validation_xml_bytes: XML content as bytes
        namespace_type: Schema namespace URI
        timeout: Timeout in seconds

    Returns:
        List of validation error dictionaries

    Raises:
        ValidationTimeoutError: If validation times out
        ValidationError: If validation process fails
    """
    # Create temporary files for the validation script and XML data
    with tempfile.NamedTemporaryFile(mode='w', suffix='.py', delete=False) as script_file:
        script_file.write(create_validation_script())
        script_path = script_file.name

    with tempfile.NamedTemporaryFile(mode='wb', delete=False) as xml_file:
        xml_file.write(validation_xml_bytes)
        xml_path = xml_file.name

    try:
        # Run validation in subprocess with timeout
        # Use the Python executable directly instead of 'uv run python'
        # to avoid dependency on uv being in PATH (e.g., in production systemd service)
        import sys
        result = subprocess.run(
            [
                sys.executable,
                script_path,
                schema_file,
                xml_path,
                namespace_type
            ],
            capture_output=True,
            text=True,
            timeout=timeout
        )

        if result.returncode != 0:
            raise ValidationError(f"Validation process failed: {result.stderr}")

        # Parse the JSON response
        try:
            response = json.loads(result.stdout)
            if response.get("success"):
                return response.get("errors", [])
            else:
                raise ValidationError(response.get("error", "Unknown validation error"))
        except json.JSONDecodeError:
            raise ValidationError(f"Invalid response from validation process: {result.stdout}")

    except subprocess.TimeoutExpired:
        raise ValidationTimeoutError(f"Schema validation timed out after {timeout} seconds")
    except ValidationError:
        raise
    except Exception as e:
        raise ValidationError(f"Validation failed: {str(e)}")
    finally:
        # Clean up temporary files
        try:
            os.unlink(script_path)
            os.unlink(xml_path)
        except OSError:
            pass  # Ignore cleanup errors



def _markup_spans(xml_string: str, start: str, end: str) -> Iterator[str]:
    """Yield each markup span of ``xml_string`` that begins with ``start``, up to and including ``end``.

    Plain string scanning, so the time is linear in the length of the document.
    """
    pos = xml_string.find(start)
    while pos != -1:
        close = xml_string.find(end, pos + len(start))
        if close == -1:
            return
        yield xml_string[pos:close + len(end)]
        pos = xml_string.find(start, close + len(end))


def _attribute(tag: str, name: str) -> str | None:
    """Return the value of the double-quoted attribute ``name`` in a start tag or processing instruction."""
    match = re.search(r'\s' + re.escape(name) + r'="([^"]*)"', tag)
    return match.group(1) if match else None


def _root_namespace(xml_string: str) -> str | None:
    """Return the default namespace declared on the first element that declares one."""
    pos = xml_string.find('<')
    while pos != -1:
        close = xml_string.find('>', pos)
        if close == -1:
            return None
        tag = xml_string[pos:close + 1]
        if len(tag) > 1 and (tag[1].isalpha() or tag[1] == '_'):
            namespace = _attribute(tag, 'xmlns')
            if namespace:
                return namespace
        pos = xml_string.find('<', close + 1)
    return None


def extract_schema_locations(xml_string: str) -> List[Dict[str, str]]:
    """
    Extract schema locations from XML document.

    Supports both XSD and RelaxNG approaches:
    - XSD: uses xsi:schemaLocation attribute
    - RelaxNG: uses the xml-model processing instruction, falling back to
      encodingDesc/schemaRef if no PI is present

    Args:
        xml_string: XML document as string

    Returns:
        List of dicts with keys: namespace, schemaLocation, type
    """
    results = []

    # First try XSD-style schemaLocation attribute
    schema_locations_match = re.search(r'schemaLocation="([^"]+)"', xml_string)
    if schema_locations_match:
        schema_locations_str = schema_locations_match.group(1)
        parts = re.split(r'\s+', schema_locations_str.strip())
        while len(parts) >= 2:
            results.append({
                "namespace": parts.pop(0),
                "schemaLocation": parts.pop(0),
                "type": "xsd"
            })

    # Then try RelaxNG-style xml-model processing instruction; fall back to
    # the standard TEI schemaRef element only if no PI is present, so an
    # existing PI stays authoritative when both are declared.
    schema_location = None
    for pi in _markup_spans(xml_string, '<?xml-model', '?>'):
        if _attribute(pi, 'schematypens') == RELAXNG_NAMESPACE:
            schema_location = _attribute(pi, 'href')
            if schema_location:
                break
    if schema_location is None:
        for tag in _markup_spans(xml_string, '<schemaRef', '>'):
            schema_location = _attribute(tag, 'target')
            if schema_location:
                break

    if schema_location:
        # Extract namespace from root element (assuming TEI)
        namespace = _root_namespace(xml_string) or "http://www.tei-c.org/ns/1.0"
        results.append({
            "namespace": namespace,
            "schemaLocation": schema_location,
            "type": "relaxng"
        })

    return results


def get_schema_cache_info(schema_location: str, cache_root: Path) -> Tuple[Path, Path, str]:
    """
    Extract cache directory and file information for a schema location.

    Thin wrapper around the generic url_cache.get_cache_info(), kept under
    its original name because other modules (e.g. the grobid plugin's
    annotation-tags generator) import it directly by this name.

    Args:
        schema_location: URL of the schema
        cache_root: Root directory for schema cache

    Returns:
        Tuple of (cache_dir, cache_file, filename)

    Raises:
        ValidationError: If the cache path would fall outside cache_root
    """
    try:
        return get_cache_info(schema_location, cache_root)
    except UncacheableUrlError as e:
        raise ValidationError(f"Cannot cache schema {schema_location}: {e}")


def is_schema_cache_stale(schema_cache_file: Path, ttl_seconds: int = SCHEMA_CACHE_TTL_SECONDS) -> bool:
    """
    Check whether a cached schema file needs to be re-fetched.

    Thin wrapper around the generic url_cache.is_cache_stale().

    Args:
        schema_cache_file: Path to the cached schema file
        ttl_seconds: Maximum age in seconds before the cache is considered stale

    Returns:
        True if the file is missing or older than the TTL
    """
    return is_cache_stale(schema_cache_file, ttl_seconds)


def download_schema_file(
    schema_location: str,
    schema_cache_dir: Path,
    schema_cache_file: Path
) -> None:
    """
    Download a schema file using simple HTTP request.

    Args:
        schema_location: URL of the schema
        schema_cache_dir: Directory to cache the schema
        schema_cache_file: Path to the cached schema file

    Raises:
        ValidationError: If download fails
    """
    schema_cache_dir.mkdir(parents=True, exist_ok=True)

    bundled_path = _BUNDLED_SCHEMAS.get(schema_location)
    if bundled_path is not None:
        logger.debug(f"Using bundled schema {bundled_path} for {schema_location}")
        try:
            atomic_write_bytes(schema_cache_file, Path(bundled_path).read_bytes())
        except OSError as e:
            raise ValidationError(f"Failed to copy bundled schema {bundled_path} for {schema_location}: {e}")
        return

    logger.debug(f"Downloading schema from {schema_location} and caching it at {schema_cache_file}")
    try:
        with requests.get(schema_location, stream=True, timeout=30) as r:
            r.raise_for_status()
            with atomic_write(schema_cache_file) as f:
                for chunk in r.iter_content(chunk_size=8192):
                    f.write(chunk)
    except requests.HTTPError as e:
        if e.response is not None and e.response.status_code == 404:
            logger.info(f"Schema not found at {schema_location}")
        raise ValidationError(f"Failed to download schema from {schema_location} - check the URL: {e}")
    except Exception as e:
        raise ValidationError(f"Failed to download schema: {str(e)}")


def validate(
    xml_string: str,
    cache_root: Optional[Path] = None,
    schema_text_override: Optional[Dict[str, str]] = None,
) -> List[Dict]:
    """
    Validate an XML string using the schema declaration in the document.

    Framework-agnostic validation function with dependency injection.

    Args:
        xml_string: XML document to validate
        cache_root: Root directory for schema cache (default: schema/cache)
        schema_text_override: Optional map of resolved schema location -> schema
            text to validate against instead of the shared, TTL-cached file for
            that location. Keyed by the location *after* resolve_schema_location()
            is applied (i.e. after any registered redirect), matching how this
            function resolves each location internally. A location with no entry
            uses the shared cache exactly as before; None (the default) is
            byte-for-byte today's behavior. The override text is written to a
            private temporary file for the duration of this call and never
            touches the shared schema cache other callers read from.

    Returns:
        List of error dictionaries with keys: message, line, column, severity (optional)
    """
    if cache_root is None:
        from fastapi_app.config import get_settings
        cache_root = get_settings().schema_cache_dir

    parser = etree.XMLParser(resolve_entities=False, no_network=True)
    errors = []

    # First check for XML syntax errors
    try:
        xml_bytes = xml_string.encode('utf-8') if isinstance(xml_string, str) else xml_string
        etree.XML(xml_bytes, parser)
    except XMLSyntaxError as e:
        for error in e.error_log:  # type: ignore
            errors.append({
                "message": error.message,
                "line": max(1, error.line),  # Ensure line >= 1 (some parsers may return 0)
                "column": max(0, error.column)  # Ensure column >= 0
            })
        return errors

    # Validate against schema
    schema_locations = extract_schema_locations(xml_string)
    if not schema_locations:
        logger.debug('No schema location found in XML, skipping validation.')
        return []

    for sl in schema_locations:
        namespace = sl['namespace']
        schema_location = resolve_schema_location(sl['schemaLocation'])
        schema_type = sl.get('type', 'unknown')

        if not schema_location.startswith("http"):
            logger.warning(
                f"Not validating for namespace {namespace} with schema at {schema_location}: "
                "schema location must start with 'http'"
            )
            continue

        logger.debug(f"Validating doc for namespace {namespace} with {schema_type} schema at {schema_location}")

        # Check for schema-specific configuration
        validation_timeout = VALIDATION_TIMEOUT
        if schema_location in _SCHEMA_CONFIG:
            schema_config = _SCHEMA_CONFIG[schema_location]
            validation_timeout = schema_config.get("timeout", VALIDATION_TIMEOUT)
            logger.debug(
                f"Using custom timeout {validation_timeout}s for {schema_location}: "
                f"{schema_config.get('reason', '')}"
            )

        override_text = (schema_text_override or {}).get(schema_location)
        temp_schema_path: Optional[Path] = None
        if override_text is not None:
            override_bytes = len(override_text.encode('utf-8'))
            if override_bytes > MAX_SCHEMA_OVERRIDE_BYTES:
                raise ValidationError(
                    f"Schema override for {schema_location} is {override_bytes} bytes, "
                    f"exceeding the {MAX_SCHEMA_OVERRIDE_BYTES}-byte limit"
                )
            with tempfile.NamedTemporaryFile(mode='w', suffix='.schema', delete=False, encoding='utf-8') as tmp:
                tmp.write(override_text)
                temp_schema_path = Path(tmp.name)
            schema_file_to_validate = temp_schema_path
            logger.debug(f"Using override text for {schema_location} instead of the shared cache")
        else:
            schema_cache_dir, schema_cache_file, _ = get_schema_cache_info(schema_location, cache_root)

            # Download schema if not cached, or if the cached copy is older than the TTL
            if is_schema_cache_stale(schema_cache_file):
                logger.debug(f"Downloading schema from {schema_location} and caching it at {schema_cache_file}")
                schema_cache_dir.mkdir(parents=True, exist_ok=True)
                try:
                    if schema_type == "relaxng":
                        # Download the RelaxNG schema file
                        download_schema_file(schema_location, schema_cache_dir, schema_cache_file)
                    else:
                        # For XSD, use xmlschema which handles includes/imports
                        xmlschema.download_schemas(str(schema_location), target=str(schema_cache_dir), save_remote=True)
                except requests.HTTPError as e:
                    raise ValidationError(
                        f"Failed to download schema for {namespace} from {schema_location} - check the URL: {e}"
                    )
                except xmlschema.XMLSchemaParseError as e:
                    raise ValidationError(
                        f"Failed to parse schema for {namespace} from {schema_location}: {str(e)}"
                    )
            else:
                logger.debug(f"Using cached version at {schema_cache_file}")
            schema_file_to_validate = schema_cache_file

        try:
            # Parse schema to determine actual type from file content. This
            # parse runs in-process, not inside validate_with_timeout()'s
            # subprocess/timeout isolation - a pre-existing gap (schema_location
            # already comes from the document's own, attacker-influenced
            # xml-model/schemaRef, not just a fixed admin URL) that this seam
            # inherits rather than introduces. An override makes repeated
            # probing of this step cheaper (no network round trip, no TTL
            # dedup), which MAX_SCHEMA_OVERRIDE_BYTES above only partially
            # mitigates; moving this sniff behind the subprocess boundary
            # would close it fully but is out of scope here.
            try:
                schema_tree = etree.parse(str(schema_file_to_validate))
                root_namespace = schema_tree.getroot().tag.split('}')[0][1:]
            except Exception as e:
                raise ValidationError(f"Failed to parse schema file {schema_file_to_validate}: {str(e)}")

            if root_namespace not in [XSD_NAMESPACE, RELAXNG_NAMESPACE]:
                raise ValidationError(f'Unsupported schema namespace: {root_namespace}')

            # Prepare XML document for validation based on schema type
            if root_namespace == RELAXNG_NAMESPACE:
                # For RelaxNG, remove schemaLocation attribute if present to avoid validation errors
                validation_xml = re.sub(r'\s(?:xmlns:xsi|xsi:schemaLocation)="[^"]*"', '', xml_string)
                validation_xml_bytes = validation_xml.encode('utf-8') if isinstance(validation_xml, str) else validation_xml
            else:
                # For XSD, use original XML
                validation_xml_bytes = xml_string.encode('utf-8') if isinstance(xml_string, str) else xml_string

            # Perform validation with timeout protection using subprocess isolation
            try:
                logger.debug(f"Starting validation with {validation_timeout}s timeout")
                validation_errors = validate_with_timeout(
                    str(schema_file_to_validate),
                    validation_xml_bytes,
                    root_namespace,
                    timeout=validation_timeout
                )
                errors.extend(validation_errors)
                logger.debug(f"Validation completed with {len(validation_errors)} errors")

            except ValidationTimeoutError as e:
                logger.warning(
                    f"VALIDATION TIMEOUT: {namespace} schema validation timed out after "
                    f"{validation_timeout}s - {schema_location}"
                )
                errors.append({
                    "message": (
                        f"Schema validation timed out after {validation_timeout} seconds. "
                        "The schema may be too complex or the document too large. "
                        "Validation was skipped for performance reasons."
                    ),
                    "line": 1,
                    "column": 1,
                    "severity": "warning"
                })
            except ValidationError as e:
                logger.error(f"Validation failed for {namespace}: {str(e)}")
                errors.append({
                    "message": f"Validation error: {str(e)}",
                    "line": 1,
                    "column": 1
                })
        finally:
            if temp_schema_path is not None:
                temp_schema_path.unlink(missing_ok=True)

    return errors


def register_schema_cache_gc_task() -> None:
    """Register the task that empties the schema cache (downloaded schemas are re-fetched on demand)."""
    from fastapi_app.config import get_settings
    from fastapi_app.lib.core.gc_registry import core_gc_prefix, register_directory_gc_task

    register_directory_gc_task("schema-cache", "Schema cache", lambda: get_settings().schema_cache_dir, order=800, i18n_prefix=core_gc_prefix("schema-cache"))


register_schema_cache_gc_task()
