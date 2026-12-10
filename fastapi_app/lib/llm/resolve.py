"""
The model an inference task runs on, from its options.

Extractors and other tasks that run on an LLM take `provider_id` and `model_id` from their options
(the model choice of the extraction dialog) and fall back to the default model (AI tools > Model).
:func:`resolve_inference_model` does this for them: it returns the provider for the user (with the
user's own key where stored, metered for the user) and checks that the user may use the model and
that the model has the capabilities the task needs.
"""

from collections.abc import Mapping, Sequence
from typing import Any

from fastapi_app.lib.core.dependencies import get_auth_manager
from fastapi_app.lib.extraction.inference import CAPABILITY_LABELS

from .base import VISION_CAPABILITY, LLMProvider
from .default_model import get_default_model
from .model_access import check_model_access
from .registry import LLMProviderRegistry

NO_MODEL_MESSAGE = "No model is selected. Choose a model in the extraction options or under AI tools > Model."


def resolve_inference_model(
    options: Mapping[str, Any],
    capabilities: Sequence[str] = (),
    no_model_message: str = NO_MODEL_MESSAGE,
) -> tuple[LLMProvider, str]:
    """
    The provider and model to run on: `provider_id`/`model_id` of the options, else the default
    model. The user is the one named by `username` in the options (set by the extraction routes);
    without one, the shared keys are used and no access check applies to a user.

    Args:
        options: Options of the task, with `provider_id`, `model_id` and `username`
        capabilities: Capabilities the model must have (`vision` for image input); a model the
            provider does not list is accepted; `vision` is checked with the provider's `supports_image_input()`
        no_model_message: Error message if neither the options nor the configuration name a model

    Raises:
        ValueError: If no model is chosen or configured, the provider is unknown or the model
            lacks a capability
        MissingSecretError: If the provider needs a key the user has not stored; the editor then asks for it
        ModelAccessDenied: If the user may not use the model
    """
    provider_id = options.get("provider_id")
    model_id = options.get("model_id")
    if not (provider_id and model_id):
        default = get_default_model()
        if default is None:
            raise ValueError(no_model_message)
        provider_id, model_id = default
    username = options.get("username") or None
    try:
        provider = LLMProviderRegistry.get_instance().get_provider_for_user(str(provider_id), username)
    except KeyError as e:
        raise ValueError(f"LLM provider '{provider_id}' is not available. {no_model_message}") from e
    model_id = str(model_id)
    _check_capabilities(provider, model_id, capabilities)
    user = get_auth_manager().get_user_by_username(username) if username else None
    check_model_access(provider, model_id, user)
    return provider, model_id


def _check_capabilities(provider: LLMProvider, model_id: str, capabilities: Sequence[str]) -> None:
    """Raise ValueError if the model lacks one of the capabilities."""
    wanted = [c for c in capabilities if c != "chat"]
    if not wanted:
        return
    if VISION_CAPABILITY in wanted and not provider.supports_image_input(model_id):
        raise ValueError(f"The model '{model_id}' of {provider.label} cannot read images; choose a model with image input")
    wanted = [c for c in wanted if c != VISION_CAPABILITY]
    if not wanted:
        return
    try:
        models = provider.list_models()
    except Exception:  # noqa: BLE001 - a provider that cannot list its models is checked by its own calls
        return
    model = next((m for m in models if m["id"] == model_id), None)
    if model is None:
        return
    missing = [c for c in wanted if c not in model.get("capabilities", ())]
    if missing:
        raise ValueError(f"The model {model['label']} of {provider.label} does not offer {', '.join(CAPABILITY_LABELS.get(c, c) for c in missing)}")
