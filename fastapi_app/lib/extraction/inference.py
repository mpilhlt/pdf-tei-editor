"""
The LLM requirements of extractors: `inference: {capabilities: [...]}` in the extractor info.

An extractor that runs on an LLM declares the capabilities the model must have (see
`LLMModel.capabilities`, e.g. "chat", "vision"). The older flag `uses_inference_model` is an
alias of `inference: {capabilities: ["chat"]}`. `normalize_inference()` gives every extractor
info both keys, so that clients and checks can rely on either.
"""

from typing import Any

#: Capabilities an extractor gets that only sets `uses_inference_model`
DEFAULT_CAPABILITIES: list[str] = ["chat"]

#: How capabilities are named in messages to the user
CAPABILITY_LABELS: dict[str, str] = {"chat": "text input", "vision": "image input"}


def required_capabilities(extractor_info: dict[str, Any]) -> list[str] | None:
    """
    The capabilities the model of an extractor must have, or None if it does not run on an LLM.

    "chat" is always included, since every model the extractors use is a chat model.
    """
    inference = extractor_info.get("inference")
    if isinstance(inference, dict):
        capabilities = [str(c) for c in inference.get("capabilities") or []]
    elif extractor_info.get("uses_inference_model"):
        capabilities = []
    else:
        return None
    return sorted(set(DEFAULT_CAPABILITIES) | set(capabilities))


def normalize_inference(extractor_info: dict[str, Any]) -> dict[str, Any]:
    """
    A copy of the extractor info with `inference` and `uses_inference_model` in agreement:
    `inference` set (with its capabilities completed) if either was given, and
    `uses_inference_model` true exactly when `inference` is set.
    """
    capabilities = required_capabilities(extractor_info)
    info = dict(extractor_info)
    if capabilities is None:
        info["inference"] = None
        info["uses_inference_model"] = False
    else:
        info["inference"] = {**(extractor_info.get("inference") or {}), "capabilities": capabilities}
        info["uses_inference_model"] = True
    return info
