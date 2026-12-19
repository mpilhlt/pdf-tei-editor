"""
File save API endpoint.

- Variant and file_id are extracted from the XML
- Version numbers are managed by the database
- The gold standard flag is a database field
- Collections are stored as a JSON array in the database
- Content is stored in hash-sharded storage
"""

import logging
import base64
from typing import Any, Optional
from lxml import etree
from fastapi import APIRouter, Depends, Request, HTTPException
from pathlib import Path

from ..lib.core.dependencies import (
    get_file_repository,
    get_file_storage,
    require_authenticated_user,
    get_session_id,
    get_sse_service,
    get_session_manager
)
from ..lib.repository.file_repository import FileRepository
from ..lib.storage.file_storage import FileStorage
from ..lib.core.content_lock import ContentLockTimeout, locked_content
from ..lib.core.locking import acquire_lock, release_lock, get_all_active_locks
from ..lib.utils.revision_hash import stamp_revision_hashes
from ..lib.utils.xml_utils import parse_untrusted_xml
from ..lib.messages.standoff_merge import merge_foreign_standoff
from ..lib.utils.logging_utils import get_logger
from ..lib.permissions.user_utils import user_has_collection_access
from ..config import get_settings
from ..lib.models import FileCreate, FileUpdate
from ..lib.models.models_files import SaveFileRequest, SaveFileResponse
from ..lib.utils.tei_utils import serialize_tei_with_formatted_header, update_fileref_in_xml, extract_fileref
from ..lib.sse.sse_service import SSEService
from ..lib.core.sessions import SessionManager
from ..lib.sse.sse_utils import broadcast_to_other_sessions
from ..lib.permissions.acl_utils import set_default_permissions_for_new_file
from ..lib.services.tei_versions import create_tei_version, emit_document_saved, validate_collection_access as _validate_collection_access

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/files", tags=["files"])


def _user_has_role(user: dict, role: str) -> bool:
    """Check if user has a specific role.

    Handles wildcard role ('*') which grants all permissions.
    """
    if not user or 'roles' not in user:
        logger.debug(f"_user_has_role: user={user}, role={role} -> False (no user or roles)")
        return False

    user_roles = user.get('roles', [])
    # Check for wildcard role or specific role
    result = '*' in user_roles or role in user_roles
    logger.debug(f"_user_has_role: user={user.get('username')}, roles={user_roles}, checking role={role} -> {result}")
    return result


def _extract_metadata_from_xml(xml_string: str, file_id_hint: Optional[str], logger) -> tuple[str, Optional[str]]:
    """
    Extract file_id and variant from TEI XML.

    Args:
        xml_string: TEI XML content
        file_id_hint: Optional file_id from request (used as fallback if fileref missing)

    Returns:
        (file_id, variant): file_id from fileref or hint, variant from extractor metadata
    """
    try:
        xml_root = parse_untrusted_xml(xml_string)
        ns = {"tei": "http://www.tei-c.org/ns/1.0"}

        # Extract file_id from fileDesc/@xml:id
        file_id = extract_fileref(xml_root)

        # Extract variant from extractor application metadata
        variant_xpath = 'string((.//tei:application[@type="extractor"]/tei:label[@type="variant-id"])[1])'
        variant = xml_root.xpath(variant_xpath, namespaces=ns) or None
        variant = str(variant) if variant else None

        # Fallback: use file_id_hint if no fileref found
        if not file_id and file_id_hint:
            # If hint looks like a path, extract filename without extension
            if '/' in file_id_hint:
                filename = Path(file_id_hint).stem
                # Remove .tei suffix if present
                if filename.endswith('.tei'):
                    filename = filename[:-4]
                file_id = filename
            else:
                file_id = file_id_hint
            logger.debug(f"Using file_id from hint: {file_id}")

        if not file_id:
            raise ValueError("No fileref found in XML and no file_id hint provided")

        logger.debug(f"Extracted from XML: file_id={file_id}, variant={variant}")
        return file_id, variant

    except Exception as e:
        logger.error(f"Failed to extract metadata from XML: {e}")
        raise HTTPException(
            status_code=400,
            detail=f"Cannot extract file_id from XML: {e}"
        )


def _update_fileref_in_xml_with_logging(xml_string: str, file_id: str, logger) -> str:
    """
    Wrapper around update_fileref_in_xml with logging.

    Args:
        xml_string: TEI XML content
        file_id: File ID to set as fileref
        logger: Logger instance for logging operations

    Returns:
        Updated XML string
    """
    try:
        old_fileref = extract_fileref(parse_untrusted_xml(xml_string))

        # Call centralized function
        result = update_fileref_in_xml(xml_string, file_id)

        # Log what happened
        if old_fileref and old_fileref != file_id:
            logger.debug(f"Updated fileref: {old_fileref} -> {file_id}")
        elif not old_fileref:
            logger.debug(f"Added fileref to XML: {file_id}")

        return result
    except Exception as e:
        logger.warning(f"Could not update fileref in XML: {e}")
        return xml_string


@router.post("/save", response_model=SaveFileResponse)
async def save_file(
    request: SaveFileRequest,
    http_request: Request,
    user: dict = Depends(require_authenticated_user),
    session_id: str = Depends(get_session_id),
    file_repo: FileRepository = Depends(get_file_repository),
    file_storage: FileStorage = Depends(get_file_storage),
    sse_service: SSEService = Depends(get_sse_service),
    session_manager: SessionManager = Depends(get_session_manager)
):
    """
    Save TEI XML file with version management.

    Steps:
    1. Extract file_id and variant from XML
    2. Query database for existing file
    3. Determine save strategy (update, new version, new gold)
    4. Save to hash-sharded storage
    5. Update database with metadata

    Role-based access:
    - Reviewers can edit gold files
    - Annotators can create versions
    - Reviewers can promote versions to gold
    """
    logger_inst = get_logger(__name__)
    settings = get_settings()

    try:
        # Decode base64 if needed
        xml_string = request.xml_string
        if request.encoding == "base64":
            xml_string = base64.b64decode(xml_string).decode('utf-8')

        # Validate XML is well-formed
        try:
            parse_untrusted_xml(xml_string)
        except etree.XMLSyntaxError as e:
            raise HTTPException(status_code=400, detail=f"Invalid XML: {str(e)}")

        # Extract metadata from XML
        file_id, variant = _extract_metadata_from_xml(xml_string, request.file_id, logger_inst)

        # Extract full TEI metadata including label, status and last_revision
        from ..lib.utils.tei_utils import extract_tei_metadata
        xml_root = parse_untrusted_xml(xml_string)
        tei_metadata = extract_tei_metadata(xml_root)
        label = tei_metadata.get('edition_title')  # Extract edition title for label
        tei_status = tei_metadata.get('status')  # Extract status from last revision
        last_revision = tei_metadata.get('last_revision')  # Extract timestamp from last revision

        # For new saves, file_id becomes the doc_id (PDF and TEI share same doc_id)
        doc_id = file_id

        # Determine save strategy based on existing files in database
        existing_gold = file_repo.get_gold_standard(doc_id)

        # Resolve file context based on save operation:
        # - For updates (new_version=False): Find the existing file to update
        # - For new versions (new_version=True): Find the source file to extract doc_id
        #   (the source file_id is needed to determine which document this version belongs to)
        existing_file = None
        source_file = None

        if not request.new_version and len(request.file_id) >= 5:
            # UPDATE operation: Resolve file_id to find the file to update
            try:
                existing_file = file_repo.get_file_by_id_or_stable_id(request.file_id)

                if existing_file:
                    # Use the file's doc_id for this operation
                    doc_id = existing_file.doc_id
                    file_id = existing_file.doc_id
                    logger_inst.info(f"Updating existing file: {existing_file.stable_id}")
            except ValueError:
                pass  # Not a valid file_id, treat as new file

        elif request.new_version and len(request.file_id) >= 5:
            # NEW VERSION operation: Resolve source file_id to extract doc_id
            # The source file_id tells us which document this new version belongs to
            try:
                source_file = file_repo.get_file_by_id_or_stable_id(request.file_id)

                if source_file:
                    # Extract doc_id from source - new version will share this doc_id
                    doc_id = source_file.doc_id
                    file_id = source_file.doc_id
                    logger_inst.info(f"Creating new version from source: {source_file.stable_id}, doc_id: {doc_id[:16]}")
            except ValueError:
                # Source file_id not found - use file_id as doc_id for new document
                pass

        # Update fileref in XML to ensure consistency with resolved doc_id
        # This must happen AFTER resolving the correct doc_id from source file
        xml_string = _update_fileref_in_xml_with_logging(xml_string, file_id, logger_inst)

        # Encode XML entities if configured
        from ..lib.utils.xml_utils import apply_entity_encoding_from_config
        xml_string = apply_entity_encoding_from_config(xml_string)

        # Record the revision hash chain in the header changes. The stored file (update) or the
        # source file (new version) supplies hashes the editor's copy does not have yet.
        reference_file = existing_file or source_file
        reference_xml = None
        if reference_file and reference_file.file_type == 'tei':
            reference_bytes = file_storage.read_file(reference_file.id, 'tei')
            reference_xml = reference_bytes.decode('utf-8') if reference_bytes else None
        xml_string = stamp_revision_hashes(xml_string, reference_xml)

        # Saving over a file keeps the comments and review marks others added in place meanwhile
        # (users who cannot edit a file still review and comment it). Admins may delete others' comments.
        # The merge is repeated under the content lock if the stored file changes before it is written.
        unmerged_xml = xml_string
        merges_standoff = bool(existing_file and not request.new_version and reference_xml and not _user_has_role(user, 'admin'))
        if merges_standoff:
            xml_string = merge_foreign_standoff(reference_xml, xml_string, user.get('username') or '')

        # Refresh existing_gold after resolving doc_id
        if existing_file:
            existing_gold = file_repo.get_gold_standard(doc_id)
        elif request.new_version:
            # For new versions, refresh gold based on resolved doc_id
            existing_gold = file_repo.get_gold_standard(doc_id)

        # Determine save operation
        status = "saved"
        is_gold_standard = False
        version = None

        if existing_file and not request.new_version:
        # Update existing file
        # Validate collection access (may assign "_inbox" if empty)
            doc_collections = _validate_collection_access(user, existing_file.doc_collections or [], settings.db_dir, logger_inst)

            # Update file collections if they were modified
            if doc_collections != existing_file.doc_collections:
                existing_file.doc_collections = doc_collections

        # Check permissions based on file type
            logger_inst.debug(f"Permission check: user={user.get('username')}, roles={user.get('roles')}, file.is_gold={existing_file.is_gold_standard}, file.version={existing_file.version}")

            if existing_file.is_gold_standard and not _user_has_role(user, 'reviewer'):
                raise HTTPException(
                    status_code=403,
                    detail="Only reviewers can edit gold standard files"
                )

            has_annotator = _user_has_role(user, 'annotator')
            has_reviewer = _user_has_role(user, 'reviewer')
            logger_inst.debug(f"Version file permission check: has_annotator={has_annotator}, has_reviewer={has_reviewer}")

            if existing_file.version is not None and not has_annotator and not has_reviewer:
                raise HTTPException(
                    status_code=403,
                    detail="Only annotators or reviewers can edit version files"
                )

        # Acquire lock for existing file (using stable_id, not content hash)
            # Versions that other versions were copied from are part of the history and frozen
            if file_repo.is_frozen(existing_file.stable_id):
                raise HTTPException(
                    status_code=409,
                    detail="This version is superseded by a newer version and cannot be changed. Save a new version to edit it."
                )

            # A lock this save newly takes shows in the other sessions' file lists
            lock_was_held = get_all_active_locks(settings.db_dir, logger_inst).get(existing_file.stable_id) == session_id
            if not acquire_lock(existing_file.stable_id, session_id, settings.db_dir, logger_inst):
                raise HTTPException(status_code=423, detail="Failed to acquire lock")

        # Emit document.save event before saving
            from ..lib.sse.event_bus import get_event_bus
            # Build base URL from request
            base_url = f"{http_request.url.scheme}://{http_request.url.netloc}"
            # Get PDF stable_id
            pdf_file = file_repo.get_pdf_for_document(doc_id)
            pdf_stable_id = pdf_file.stable_id if pdf_file else ""
            logger_inst.debug(f"Emitting document.save event for {existing_file.stable_id}")
            await get_event_bus().emit("document.save",
                file_id=existing_file.stable_id,
                doc_id=doc_id,
                pdf_stable_id=pdf_stable_id,
                xml_content=xml_string,
                label=label,
                status=tei_status,
                collections=doc_collections,
                is_gold=existing_file.is_gold_standard,
                version=existing_file.version,
                variant=existing_file.variant,
                base_url=base_url
            )

        # Save to storage (hash might change if content changed). Users who cannot edit the file add
        # review marks and comments to the stored file in place, so the stored file is read again
        # and merged under the content lock if it changed since this request read it.
            try:
                async with locked_content(existing_file.stable_id):
                    stored_file = file_repo.get_file_by_stable_id(existing_file.stable_id) or existing_file
                    if merges_standoff and stored_file.id != existing_file.id:
                        stored_bytes = file_storage.read_file(stored_file.id, existing_file.file_type)
                        if stored_bytes is not None:
                            logger_inst.info(f"Stored file changed during the save, merging again: {existing_file.stable_id}")
                            xml_string = merge_foreign_standoff(stored_bytes.decode('utf-8'), unmerged_xml, user.get('username') or '')
                    xml_bytes = xml_string.encode('utf-8')
                    saved_hash, storage_path = file_storage.save_file(xml_bytes, existing_file.file_type, increment_ref=False)
                    file_size = len(xml_bytes)

                    # Only update if hash actually changed
                    if saved_hash != stored_file.id:
                        logger_inst.debug(f"Content changed: {stored_file.id[:8]} -> {saved_hash[:8]}")

                        # No need to transfer lock - stable_id never changes!

                        # Update database (FileRepository handles reference counting automatically)
                        file_repo.update_file(
                            stored_file.id,
                            FileUpdate(
                                id=saved_hash,  # Update hash if content changed
                                label=label,  # Update label from edition title
                                status=tei_status,  # Update status from last revision
                                last_revision=last_revision,  # Update timestamp from last revision
                                file_size=file_size,
                                file_metadata={}  # Could extract more metadata from XML
                            ),
                            stable_id=existing_file.stable_id,
                        )
                    else:
                        logger_inst.debug(f"Content unchanged: {stored_file.id[:8]}")
                        # Just update metadata without changing ID
                        file_repo.update_file(
                            stored_file.id,
                            FileUpdate(
                                label=label,  # Still update label even if content unchanged
                                status=tei_status,  # Update status from last revision
                                last_revision=last_revision,  # Update timestamp from last revision
                                file_size=file_size,
                                file_metadata={}
                            ),
                            stable_id=existing_file.stable_id,
                        )
            except ContentLockTimeout:
                raise HTTPException(status_code=503, detail="The file is being changed by another request. Try again.")

        # Whether the save changed what the file list shows: other sessions only need to reload it then
            metadata_changed = not lock_was_held or label != existing_file.label or tei_status != existing_file.status

        # Update PDF metadata from TEI (only for gold standard files)
            if existing_file.is_gold_standard and tei_metadata:
                pdf_file = file_repo.get_pdf_for_document(doc_id)
                if pdf_file:
                    from ..lib.utils.tei_utils import update_pdf_metadata_from_tei
                    metadata_changed |= update_pdf_metadata_from_tei(
                        pdf_file,
                        tei_metadata,
                        file_repo,
                        logger_inst,
                        doc_collections=doc_collections
                    )

            # Notify other sessions about file update
            broadcast_to_other_sessions(
                sse_service=sse_service,
                session_manager=session_manager,
                current_session_id=session_id,
                event_type="fileDataChanged",
                data={
                    "reason": "file_saved",
                    "stable_id": existing_file.stable_id,
                    "metadata_changed": metadata_changed
                },
                logger=logger_inst
            )

            await emit_document_saved(existing_file.stable_id, doc_id, user)
            return SaveFileResponse(status="saved", file_id=existing_file.stable_id)

        elif request.new_version or (not existing_file and existing_gold and existing_gold.variant == variant):
        # Create new version
            if not _user_has_role(user, 'annotator') and not _user_has_role(user, 'reviewer'):
                raise HTTPException(
                    status_code=403,
                    detail="Only annotators or reviewers can create version files"
                )

            result = await create_tei_version(
                xml_string=xml_string,
                doc_id=doc_id,
                variant=variant,
                label=label,
                status=tei_status,
                last_revision=last_revision,
                parent_stable_id=source_file.stable_id if source_file and source_file.doc_id == doc_id else None,
                # A copy keeps the text of its source, so it stays attached to the source's PDF
                pdf_stable_id=source_file.pdf_stable_id if source_file and source_file.doc_id == doc_id else None,
                user=user,
                session_id=session_id,
                base_url=f"{http_request.url.scheme}://{http_request.url.netloc}",
                db_dir=settings.db_dir,
                file_repo=file_repo,
                file_storage=file_storage,
                sse_service=sse_service,
                session_manager=session_manager,
                logger_inst=logger_inst,
            )
            return SaveFileResponse(status="new", file_id=result.file.stable_id, warnings=result.warnings)

        else:
        # Create new gold standard file
            if not _user_has_role(user, 'reviewer'):
                raise HTTPException(
                    status_code=403,
                    detail="Only reviewers can create new gold standard files"
                )

            logger_inst.info(f"Creating new gold standard for doc_id={doc_id}, variant={variant}")

        # Get PDF file to inherit collections
            pdf_file = file_repo.get_pdf_for_document(doc_id)
            doc_collections = pdf_file.doc_collections if pdf_file else []

        # Validate collection access before creating new gold standard (may assign "_inbox" if empty)
            doc_collections = _validate_collection_access(user, doc_collections, settings.db_dir, logger_inst)

        # Emit document.save event before saving
            from ..lib.sse.event_bus import get_event_bus
            # Build base URL from request
            base_url = f"{http_request.url.scheme}://{http_request.url.netloc}"
            # Get PDF stable_id (pdf_file already retrieved above for collections)
            pdf_stable_id = pdf_file.stable_id if pdf_file else ""
            await get_event_bus().emit("document.save",
                file_id=None,  # Will be set after creation
                doc_id=doc_id,
                pdf_stable_id=pdf_stable_id,
                xml_content=xml_string,
                label=label,
                status=tei_status,
                collections=doc_collections,
                is_gold=True,
                version=None,
                variant=variant,
                base_url=base_url
            )

        # Save to storage
            xml_bytes = xml_string.encode('utf-8')
            saved_hash, storage_path = file_storage.save_file(xml_bytes, 'tei', increment_ref=False)
            file_size = len(xml_bytes)

        # Insert new gold standard first to get stable_id
            filename = f"{file_id}.{variant}.tei.xml" if variant else f"{file_id}.tei.xml"
            created_file = file_repo.insert_file(FileCreate(
                id=saved_hash,
                # stable_id will be auto-generated by insert_file (short, permanent ID)
                filename=filename,
                doc_id=doc_id,
                file_type='tei',
                label=label,  # Use extracted edition title
                status=tei_status,  # Status from last revision
                last_revision=last_revision,  # Timestamp from last revision
                variant=variant,
                version=None,  # Gold files have no version
                is_gold_standard=True,
                doc_collections=doc_collections,
                doc_metadata={},
                file_metadata={},
                file_size=file_size,
                created_by=user.get('username')  # Track file creator for access control
            ))

        # Now acquire lock using stable_id
            if not acquire_lock(created_file.stable_id, session_id, settings.db_dir, logger_inst):
                raise HTTPException(status_code=423, detail="Failed to acquire lock")

            # Set default permissions for new file (granular mode only)
            set_default_permissions_for_new_file(created_file.stable_id, user.get('username'))

        # Update PDF metadata from TEI (for new gold standard)
            if pdf_file and tei_metadata:
                from ..lib.utils.tei_utils import update_pdf_metadata_from_tei
                update_pdf_metadata_from_tei(
                    pdf_file,
                    tei_metadata,
                    file_repo,
                    logger_inst,
                    doc_collections=doc_collections
                )

            # Notify other sessions about new gold standard
            broadcast_to_other_sessions(
                sse_service=sse_service,
                session_manager=session_manager,
                current_session_id=session_id,
                event_type="fileDataChanged",
                data={
                    "reason": "file_created",
                    "stable_id": created_file.stable_id
                },
                logger=logger_inst
            )

            await emit_document_saved(created_file.stable_id, doc_id, user)
            status = "new_gold"
            return SaveFileResponse(status=status, file_id=created_file.stable_id)

    except HTTPException:
        # Re-raise HTTP exceptions
        raise
    except Exception as e:
        # Log and convert other exceptions
        logger_inst.error(f"Save API error: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Save failed: {str(e)}")
