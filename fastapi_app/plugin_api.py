"""
Supported API surface for backend plugins.

Plugins, in particular those released outside the core repository, should import
core functionality from this module. Its symbols are kept stable within a major
:data:`PLUGIN_API_VERSION`; core bumps the major version only for breaking changes
to them. Imports from other core modules keep working but may break with any
core release.

Plugins declare the API versions they work with in ``pte-plugin.json``::

    { "engines": { "pte-plugin-api": "^1.0" } }

A plugin outside the declared range is not loaded (see plugin_manifest.py).
"""

from fastapi_app.config import get_settings
from fastapi_app.lib.core.dependencies import (
    get_current_user,
    get_db,
    get_file_repository,
    get_file_storage,
    get_session_manager,
    get_sse_service,
    require_admin_user,
    require_authenticated_user,
    require_reviewer_or_admin,
    require_translator_or_admin,
)
from fastapi_app.lib.core.locking import register_lock_holder, unregister_lock_holder
from fastapi_app.lib.core.shared_data import download_shared_file, get_shared_data_dir
from fastapi_app.lib.core.gc_hooks import register_gc_handler, unregister_gc_handler
from fastapi_app.lib.core.gc_registry import (
    GcContext,
    GcResult,
    clear_directory,
    clear_directory_result,
    register_directory_gc_task,
    register_gc_task,
    unregister_gc_task,
)
from fastapi_app.lib.core.schema_validator import (
    register_bundled_schema,
    register_schema_config,
    register_schema_redirect,
    unregister_bundled_schema,
    unregister_schema_config,
    unregister_schema_redirect,
)
from fastapi_app.lib.doc_rules.rules_providers import (
    DocumentRulesProvider,
    register_document_rules_provider,
    unregister_document_rules_provider,
)
from fastapi_app.lib.extraction import (
    BaseExtractor,
    ExtractorRegistry,
    ExtractorUnavailableError,
    LLMBaseExtractor,
)
from fastapi_app.lib.llm.http_errors import llm_http_error
from fastapi_app.lib.llm.json_response import UnusableResponseError, extract_json_list
from fastapi_app.lib.llm.review_call import complete_with_retry
from fastapi_app.lib.llm import (
    LLMImage,
    LLMModel,
    LLMProvider,
    LLMProviderError,
    LLMProviderRegistry,
    LLMRateLimitError,
    MeteredProvider,
    ModelStatus,
    OpenAICompatibleProvider,
    ProviderNotAvailableError,
    get_completion_session,
    inference_context,
    metered_call,
    post_completion,
    rate_limit_http_error,
    report_attempt,
    report_rate_limit_headers,
    report_usage,
    report_usage_from_json,
)
from fastapi_app.lib.metadata import (
    FieldWarning,
    check_field_values,
    normalize_values,
    CHILD_ORDER,
    ChildOrder,
    PathStep,
    ensure_path,
    find_path,
    get_header,
    insert_child,
    new_element,
    parse_write_path,
    prune_empty,
    FieldValue,
    MetadataField,
    MetadataSyncMode,
    PersNameMapping,
    PersonName,
    TeiMapping,
    WriteResult,
    XmpProperty,
    XPathMapping,
    build_xmp,
    embed_xmp,
    get_metadata_fields,
    merge_pdf_metadata,
    read_pdf_xmp,
    read_tei,
    read_xmp,
    register_metadata_fields,
    to_doc_metadata,
    unregister_metadata_fields,
    write_tei,
)
from fastapi_app.lib.plugins.frontend_extension_registry import FrontendExtensionRegistry
from fastapi_app.lib.plugins.plugin_base import Plugin, PluginContext
from fastapi_app.lib.plugins.plugin_manifest import PLUGIN_API_VERSION
from fastapi_app.lib.plugins.plugin_tools import (
    VENDOR_URLS,
    PluginConfigSpec,
    generate_datatable_page,
    get_plugin_config,
    load_plugin_html,
    wrap_html_with_sandbox_client,
)
from fastapi_app.lib.ocr.text_corrections import (
    CorrectedPdfHandler,
    CorrectedPdfMismatch,
    CorrectionPlan,
    UnwritableChange,
    derive_document_corrections,
    get_corrected_pdf_handler,
    register_corrected_pdf_handler,
    unregister_corrected_pdf_handler,
)
from fastapi_app.lib.ocr.provenance import pending_text_correction_pages
from fastapi_app.lib.repository.file_repository import FileRepository
from fastapi_app.lib.services.service_registry import BaseService, get_service_registry
from fastapi_app.lib.sse.event_bus import EventBus, get_event_bus
from fastapi_app.lib.storage.file_storage import FileStorage
from fastapi_app.lib.tei import zone_lines
from fastapi_app.lib.tei.layout import (
    MISSING_LAYOUT_MESSAGE,
    PAGES_UNIT_PATH,
    LayoutProvider,
    LineLayout,
    get_line_layout,
    get_zone_labels,
    has_layout_provider,
    register_layout_provider,
    unregister_layout_provider,
)
from fastapi_app.lib.utils.config_utils import get_config

# Translation tools: catalog sources, review status, instance catalogs, validation, roles (plugin API 1.26)
from fastapi_app.lib.i18n.instance_layer import (
    InstanceCatalogError,
    delete_instance_catalog,
    list_instance_locales,
    list_instance_namespaces,
    read_instance_catalog,
    write_instance_catalog,
)
from fastapi_app.lib.i18n.sources import (
    CatalogSource,
    LocaleSummary,
    find_source,
    list_sources,
    shipped_catalog,
    shipped_locales,
    shipped_status,
    summarize,
)
from fastapi_app.lib.i18n.status import StatusEntry, key_state, parse_status, serialize_status
from fastapi_app.lib.i18n.validation import check_message, placeholders, plural_category, plural_keys
from fastapi_app.lib.permissions.role_utils import ensure_roles

# GitHub pull requests with the user's own token (secret service "github"), files, branches, states (plugin API 1.27)
from fastapi_app.lib.core.github_pull_request import (
    GITHUB_SECRET_SERVICE,
    ChangedFile,
    GitHubError,
    PullRequestResult,
    PullRequestState,
)
from fastapi_app.lib.core.github_pull_request import branch_head as github_branch_head
from fastapi_app.lib.core.github_pull_request import default_branch as github_default_branch
from fastapi_app.lib.core.github_pull_request import open_pull_request as open_github_pull_request
from fastapi_app.lib.core.github_pull_request import pull_request_state as github_pull_request_state
from fastapi_app.lib.core.github_pull_request import read_file as read_github_file
from fastapi_app.lib.secrets import require_user_secret

# PDFs from images and extraction as a step of a plugin's job (plugin API 1.16)
from fastapi_app.lib.extraction.job_types import ExtractJobError, extract_in_job
from fastapi_app.lib.pdf_from_images import (
    FROM_IMAGES_JOB_TYPE,
    BuildResult,
    FromImagesError,
    FromImagesParams,
    ImageError,
    ImagePage,
    PageImage,
    StagedFile,
    build_pdf,
    check_new_doc_id,
    new_staging_dir,
    read_page_images,
    stamp_pdf,
    store_new_pdf,
    submit_from_images_job,
)
from fastapi_app.lib.pdf_from_images.metadata import MetadataError, apply_metadata
from fastapi_app.lib.pdf_from_images.service import ExtractAfter

# Model of an inference task from its options (plugin API 1.17)
from fastapi_app.lib.llm.model_access import ModelAccessDenied
from fastapi_app.lib.llm.resolve import resolve_inference_model
from fastapi_app.lib.secrets.services import MissingSecretError

__all__ = [
    "PLUGIN_API_VERSION",
    # GitHub pull requests (plugin API 1.27)
    "GITHUB_SECRET_SERVICE",
    "ChangedFile",
    "GitHubError",
    "PullRequestResult",
    "PullRequestState",
    "github_branch_head",
    "github_default_branch",
    "github_pull_request_state",
    "open_github_pull_request",
    "read_github_file",
    "require_user_secret",
    "CatalogSource",
    "InstanceCatalogError",
    "LocaleSummary",
    "StatusEntry",
    "check_message",
    "delete_instance_catalog",
    "ensure_roles",
    "find_source",
    "key_state",
    "list_instance_locales",
    "list_instance_namespaces",
    "list_sources",
    "parse_status",
    "placeholders",
    "plural_category",
    "plural_keys",
    "read_instance_catalog",
    "require_translator_or_admin",
    "serialize_status",
    "shipped_catalog",
    "shipped_locales",
    "shipped_status",
    "summarize",
    "write_instance_catalog",
    "BaseExtractor",
    "BaseService",
    "CorrectedPdfHandler",
    "CorrectedPdfMismatch",
    "DocumentRulesProvider",
    "EventBus",
    "ExtractorRegistry",
    "ExtractorUnavailableError",
    "FileRepository",
    "FileStorage",
    "FrontendExtensionRegistry",
    "GcContext",
    "GcResult",
    "LLMBaseExtractor",
    "UnusableResponseError",
    "complete_with_retry",
    "extract_json_list",
    "llm_http_error",
    "LLMImage",
    "LLMModel",
    "LLMProvider",
    "LLMProviderError",
    "LLMProviderRegistry",
    "LLMRateLimitError",
    "LayoutProvider",
    "LineLayout",
    "MISSING_LAYOUT_MESSAGE",
    "PAGES_UNIT_PATH",
    "get_completion_session",
    "get_corrected_pdf_handler",
    "pending_text_correction_pages",
    "CorrectionPlan",
    "UnwritableChange",
    "derive_document_corrections",
    "post_completion",
    "inference_context",
    "metered_call",
    "report_attempt",
    "MeteredProvider",
    "report_rate_limit_headers",
    "report_usage",
    "report_usage_from_json",
    "rate_limit_http_error",
    "ModelStatus",
    "OpenAICompatibleProvider",
    "ProviderNotAvailableError",
    "Plugin",
    "PluginConfigSpec",
    "PluginContext",
    "VENDOR_URLS",
    "clear_directory",
    "clear_directory_result",
    "download_shared_file",
    "generate_datatable_page",
    "get_config",
    "get_current_user",
    "get_db",
    "get_event_bus",
    "get_file_repository",
    "get_file_storage",
    "get_line_layout",
    "get_zone_labels",
    "has_layout_provider",
    "get_plugin_config",
    "get_service_registry",
    "get_session_manager",
    "get_settings",
    "get_shared_data_dir",
    "get_sse_service",
    "load_plugin_html",
    "register_bundled_schema",
    "register_corrected_pdf_handler",
    "register_directory_gc_task",
    "register_document_rules_provider",
    "register_gc_handler",
    "register_gc_task",
    "register_layout_provider",
    "register_lock_holder",
    "register_schema_config",
    "register_schema_redirect",
    "require_admin_user",
    "require_authenticated_user",
    "require_reviewer_or_admin",
    "unregister_bundled_schema",
    "unregister_corrected_pdf_handler",
    "unregister_document_rules_provider",
    "unregister_gc_handler",
    "unregister_gc_task",
    "unregister_layout_provider",
    "unregister_lock_holder",
    "zone_lines",
    "unregister_schema_config",
    "unregister_schema_redirect",
    "FieldValue",
    "MetadataField",
    "MetadataSyncMode",
    "PersNameMapping",
    "PersonName",
    "TeiMapping",
    "WriteResult",
    "XmpProperty",
    "XPathMapping",
    "build_xmp",
    "embed_xmp",
    "get_metadata_fields",
    "merge_pdf_metadata",
    "read_pdf_xmp",
    "read_tei",
    "read_xmp",
    "register_metadata_fields",
    "to_doc_metadata",
    "unregister_metadata_fields",
    "wrap_html_with_sandbox_client",
    "write_tei",
    # Model of an inference task (plugin API 1.17)
    "MissingSecretError",
    "ModelAccessDenied",
    "resolve_inference_model",
    # Form attributes of metadata fields (plugin API 1.17)
    "FieldWarning",
    "check_field_values",
    "normalize_values",
    # TEI header paths for metadata mappings (plugin API 1.17)
    "CHILD_ORDER",
    "ChildOrder",
    "PathStep",
    "ensure_path",
    "find_path",
    "get_header",
    "insert_child",
    "new_element",
    "parse_write_path",
    "prune_empty",
    # PDFs from images, extraction in a job
    "BuildResult",
    "ExtractAfter",
    "ExtractJobError",
    "FROM_IMAGES_JOB_TYPE",
    "FromImagesError",
    "FromImagesParams",
    "ImageError",
    "ImagePage",
    "PageImage",
    "read_page_images",
    "MetadataError",
    "StagedFile",
    "apply_metadata",
    "build_pdf",
    "check_new_doc_id",
    "extract_in_job",
    "new_staging_dir",
    "stamp_pdf",
    "store_new_pdf",
    "submit_from_images_job",
]
