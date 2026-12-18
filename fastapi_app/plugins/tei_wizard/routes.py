"""
Routes for the TEI Wizard Enhancement Registry.

Provides the /api/plugins/tei-wizard/enhancements.js endpoint that returns
a bundled JavaScript file containing all registered enhancements.
"""

import json
import logging
import re
from pathlib import Path

from fastapi import APIRouter
from fastapi.responses import PlainTextResponse

from fastapi_app.lib.plugins.plugin_manager import PluginManager
from fastapi_app.lib.plugins.plugin_tools import validate_javascript_content

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/plugins/tei-wizard", tags=["tei-wizard"])


def transform_to_registration(content: str, filename: str, plugin_id: str) -> str:
    """
    Transform ES module enhancement to self-registering IIFE format.

    Input (ES module with named exports):
        export const name = "...";
        export const description = "...";
        export function execute(xmlDoc, currentState, configMap) { ... }

    Output (self-registering IIFE):
        (function() {
          const name = "...";
          const description = "...";
          function execute(xmlDoc, currentState, configMap) { ... }
          window.registerTeiEnhancement({
            name: name,
            description: description,
            pluginId: "...",
            id: "<file name without extension>",
            execute: execute,
            variants: typeof variants !== 'undefined' ? variants : undefined,
            appliesTo: typeof appliesTo !== 'undefined' ? appliesTo : undefined,
            confirmation: typeof confirmation !== 'undefined' ? confirmation : undefined
          });
        })();

    The optional exports `variants`, `appliesTo` and `confirmation` (see the plugin README) are
    passed on when the module declares them. `pluginId` and `id` name the translations of the
    texts in the plugin's catalog (`plugin.<pluginId>:enhancements.<id>.name` etc.).

    Args:
        content: Original JavaScript content
        filename: Name of the enhancement file
        plugin_id: ID of the plugin providing this enhancement

    Returns:
        Transformed JavaScript code
    """
    # Remove block comments (/* ... */) - including JSDoc comments
    # This prevents false positives from example code in comments
    content = re.sub(r"/\*.*?\*/", "", content, flags=re.DOTALL)

    # Remove single-line comments (// ...) only at start of line (with optional whitespace)
    # This avoids matching // in URLs like http://example.com
    content = re.sub(r"^\s*//.*$", "", content, flags=re.MULTILINE)

    # Remove import statements
    content = re.sub(r"^import\s+.*?;?\s*$", "", content, flags=re.MULTILINE)

    # Remove 'export' keywords from named exports
    content = re.sub(r"^export\s+const\s+", "const ", content, flags=re.MULTILINE)
    content = re.sub(r"^export\s+async\s+function\s+", "async function ", content, flags=re.MULTILINE)
    content = re.sub(r"^export\s+function\s+", "function ", content, flags=re.MULTILINE)

    # Remove any 'export default' statements
    content = re.sub(r"^export\s+default\s+.*?;\s*$", "", content, flags=re.MULTILINE)

    # Wrap in IIFE with registration call
    return f"""// Enhancement from plugin: {plugin_id} ({filename})
(function() {{
{content.strip()}
window.registerTeiEnhancement({{
  name: name,
  description: description,
  pluginId: "{plugin_id}",
  id: {json.dumps(Path(filename).stem)},
  execute: execute,
  variants: typeof variants !== 'undefined' ? variants : undefined,
  appliesTo: typeof appliesTo !== 'undefined' ? appliesTo : undefined,
  confirmation: typeof confirmation !== 'undefined' ? confirmation : undefined
}});
}})();"""


@router.get("/enhancements.js", response_class=PlainTextResponse)
async def get_enhancements_bundle():
    """
    Return concatenated JavaScript of all registered enhancements.
    Each enhancement self-registers via window.registerTeiEnhancement().
    """
    bundle_parts = []

    plugin_manager = PluginManager.get_instance()
    tei_wizard = plugin_manager.registry.get_plugin("tei-wizard")

    if not tei_wizard:
        return PlainTextResponse(
            content="// tei-wizard plugin not found\n",
            media_type="application/javascript",
        )

    for js_file, plugin_id in tei_wizard.get_enhancement_files():
        try:
            content = js_file.read_text()

            # Convention check, not a security boundary: the enhancement is served anyway
            is_valid, warnings = validate_javascript_content(content, js_file.name)
            if not is_valid:
                for warning in warnings:
                    logger.warning(f"Enhancement validation: {warning}")

            transformed = transform_to_registration(content, js_file.name, plugin_id)
            bundle_parts.append(transformed)
        except Exception as e:
            logger.error(f"Error loading enhancement {js_file.name} from {plugin_id}: {e}")
            bundle_parts.append(f"// Error loading {js_file.name} from {plugin_id}, see the server log\n")

    bundle = "\n\n".join(bundle_parts)

    return PlainTextResponse(content=bundle, media_type="application/javascript")
