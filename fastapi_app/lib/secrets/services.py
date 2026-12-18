"""
Registry of services that need a secret from the user.

A plugin registers the services whose API keys users supply themselves, so that
the frontend can show a meaningful prompt (label, where to get a key) when a key
is missing. With ``i18n_prefix``, the browser shows the label and description in the user's locale
(messages ``<prefix>.label`` and ``<prefix>.description``, see docs/code-assistant/i18n.md).
"""

from dataclasses import dataclass, field

from fastapi_app.lib.i18n.messages import ParamValue, user_message

SECRET_REQUIRED_MESSAGE = "secrets.required"
"""Message code of the ``message`` of a ``secret_required`` detail (parameter ``service``, the label)."""


@dataclass(frozen=True)
class SecretService:
    """A service that requires a user-supplied secret."""

    id: str
    label: str
    description: str = ""
    help_url: str = ""
    i18n_prefix: str = ""
    """Prefix of the catalog keys that translate ``label`` and ``description``: ``<prefix>.label``, ``<prefix>.description``"""
    i18n_params: dict[str, ParamValue] = field(default_factory=dict)
    """Parameters of these messages, e.g. the URL of an endpoint for ``{{url}}``"""


class MissingSecretError(Exception):
    """The user has not stored the secret a service needs."""

    def __init__(self, service: str, username: str | None = None):
        self.service = service
        self.username = username
        super().__init__(f"No API key stored for service '{service}'")


class SecretServiceRegistry:
    """Known secret services by id."""

    _services: dict[str, SecretService] = {}

    @classmethod
    def register(cls, service: SecretService) -> None:
        """Register a service; a later registration with the same id replaces the earlier one."""
        cls._services[service.id] = service

    @classmethod
    def unregister(cls, service_id: str) -> None:
        """Remove a registration (no-op if absent); stored secrets of the service are kept."""
        cls._services.pop(service_id, None)

    @classmethod
    def get(cls, service_id: str) -> SecretService | None:
        """The registered service, or None."""
        return cls._services.get(service_id)

    @classmethod
    def describe(cls, service_id: str) -> SecretService:
        """The registered service, or a placeholder with the id as label for unregistered ones."""
        return cls._services.get(service_id) or SecretService(id=service_id, label=service_id)

    @classmethod
    def list(cls) -> list[SecretService]:
        """All registered services, sorted by label."""
        return sorted(cls._services.values(), key=lambda s: s.label.lower())

    @classmethod
    def clear(cls) -> None:
        """Remove all registrations (for tests)."""
        cls._services.clear()


SecretRequiredDetail = dict[str, str | dict[str, ParamValue]]
"""The ``detail`` of a ``secret_required`` response, see :func:`secret_required_detail`."""


def secret_required_detail(error: MissingSecretError) -> SecretRequiredDetail:
    """
    The `detail` of the HTTP 428 response that makes the frontend prompt the user for the key.

    ``code`` is the condition the frontend reacts to; ``message_code`` and ``params`` name the
    message (``secrets.required``) that the client shows in the user's locale, with the service's
    label translated through ``i18n_prefix``.
    """
    service = SecretServiceRegistry.describe(error.service)
    params: dict[str, ParamValue] = {"service": service.label}
    message = user_message(SECRET_REQUIRED_MESSAGE, params)
    return {
        "code": "secret_required",
        "message": message.message,
        "message_code": SECRET_REQUIRED_MESSAGE,
        "params": params,
        "service": service.id,
        "label": service.label,
        "description": service.description,
        "help_url": service.help_url,
        "i18n_prefix": service.i18n_prefix,
        "i18n_params": service.i18n_params,
    }


def register_secret_service(id: str, label: str, description: str = "", help_url: str = "", i18n_prefix: str = "", i18n_params: dict[str, ParamValue] | None = None) -> SecretService:
    """
    Register a service whose secret users supply themselves, see :class:`SecretService`.

    Args:
        id: Service id, e.g. ``"anthropic"``
        label: Name of the service, in English
        description: What the key is used for, in English
        help_url: Where to get a key
        i18n_prefix: Prefix of the catalog keys that translate the label and the description in the
            browser, e.g. ``"plugin.my-plugin:secrets.my-service"`` for ``plugin.my-plugin:secrets.my-service.label``
            and ``.description``; the English texts are shown where the catalogs have no message
        i18n_params: Parameters of these messages, e.g. ``{"url": endpoint_url}`` for a description
            ``"Inference endpoint {{url}}"``
    """
    service = SecretService(id=id, label=label, description=description, help_url=help_url, i18n_prefix=i18n_prefix, i18n_params=dict(i18n_params or {}))
    SecretServiceRegistry.register(service)
    return service


def unregister_secret_service(id: str) -> None:
    """Remove a service registered with :func:`register_secret_service`, e.g. in a plugin's cleanup()."""
    SecretServiceRegistry.unregister(id)
