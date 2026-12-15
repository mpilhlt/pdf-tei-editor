"""
Review marks and comments in files the user cannot edit (see docs/user-manual/editing-workflow.md).

Reviewing and commenting only need view access and a role, not ownership or the file lock:
reviewers set review marks and comment, annotators comment, in any file that is not frozen. The
server writes the user's contribution into the stored file in place (same stable_id, no new
version, no revision change); only the standOff and the respStmts change.

- `PUT /files/{stable_id}/standoff`: the editor of a read-only document sends its text; the
  server takes the user's own review annotation and comments from it (`standoff_merge.py`). Review
  marks refer to units of the text, so the request is refused with 409 (`document_text_changed`)
  if the text of the editor differs from the stored text, e.g. because an annotator saved changes
  that the editor has not followed yet.
- `POST /files/{stable_id}/comments/{thread_id}/replies`: a reply from the Messages dialog.
- `POST /files/{stable_id}/people`: a reviewer gives a user a responsibility (People dialog); only
  the respStmts change.

A session that has the file open for editing merges new replies (`commentReplyAdded`) and persons
(`documentPersonAdded`) into its editor, and saving over the file keeps the other users' contributions (see
`files_save.py`). Every read-modify-write of the stored file, here and in `files_save.py`, holds the
content lock (`lib/core/content_lock.py`).
"""

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import APIRouter, Depends, HTTPException
from lxml import etree

from ..lib.core.dependencies import (
    get_auth_manager,
    get_file_repository,
    get_file_storage,
    get_session_id,
    get_session_manager,
    get_sse_service,
    require_authenticated_user,
)
from ..lib.core.content_lock import ContentLockTimeout, locked_content
from ..lib.core.sessions import SessionManager
from ..lib.messages.comment_edit import ThreadNotFoundError, _element_span, add_person_role, add_reply
from ..lib.messages.standoff_merge import apply_contribution, comment_list, review_annotation
from ..lib.messages.standoff_reader import COMMENT_LIST_TYPE, UnitComment, find_standoff_list, read_comments
from ..lib.models import FileMetadata, FileUpdate
from ..lib.models.models_messages import PersonAddRequest, PersonAddResponse, ReplyRequest, ReplyResponse, StandOffSaveRequest, StandOffSaveResponse
from ..lib.permissions.access_control import check_file_access
from ..lib.repository.file_repository import FileRepository
from ..lib.sse.event_bus import get_event_bus
from ..lib.sse.sse_service import SSEService
from ..lib.sse.sse_utils import broadcast_to_other_sessions
from ..lib.storage.file_storage import FileStorage
from ..lib.utils.auth import AuthManager
from ..lib.utils.revision_hash import text_fingerprint
from ..lib.utils.xml_utils import parse_untrusted_xml

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/files", tags=["files"])

# `detail.code` of the 409 response when the editor's text is not the stored text
TEXT_CHANGED_CODE = "document_text_changed"

REPLY_ROLES = ("annotator", "reviewer", "admin", "*")
REVIEW_ROLES = ("reviewer", "admin", "*")

# Responsibilities in the People dialog: `resp` text and the user role a person needs for it (as
# `PERSON_ROLES` in app/src/plugins/document-people/document-people.js); commenting needs no particular role
PERSON_ROLES: dict[str, tuple[str, str | None]] = {
    "annotator": ("Annotator", "annotator"),
    "reviewer": ("Reviewer", "reviewer"),
    "commenter": ("Commenter", None),
}


@asynccontextmanager
async def _locked(stable_id: str) -> AsyncIterator[None]:
    """Serializes the read-modify-write of one file's content, also with saves and across workers."""
    try:
        async with locked_content(stable_id):
            yield
    except ContentLockTimeout:
        raise HTTPException(status_code=503, detail="The file is being changed by another request. Try again.")


def _has_role(user: dict, roles: tuple[str, ...]) -> bool:
    return any(role in (user.get("roles") or []) for role in roles)


def _writable_file(stable_id: str, user: dict, file_repo: FileRepository) -> FileMetadata:
    """The TEI file a user may contribute to, or an HTTP error."""
    file = file_repo.get_file_by_stable_id(stable_id)
    if file is None or file.file_type != "tei":
        raise HTTPException(status_code=404, detail="File not found")
    if not check_file_access(file, user, "read"):
        raise HTTPException(status_code=403, detail="Access denied")
    if file_repo.is_frozen(stable_id):
        raise HTTPException(status_code=409, detail="This version is superseded by a newer version and cannot be changed.")
    return file


def _store(file: FileMetadata, xml: str, file_repo: FileRepository, file_storage: FileStorage) -> None:
    xml_bytes = xml.encode("utf-8")
    saved_hash, _ = file_storage.save_file(xml_bytes, "tei", increment_ref=False)
    if saved_hash != file.id:
        file_repo.update_file(file.id, FileUpdate(id=saved_hash, file_size=len(xml_bytes)))


def _new_replies(before: str, after: str) -> list[tuple[str, str, str]]:
    """Replies in `after` that `before` lacks, as (thread id, comment id, annotation markup)."""
    def comments(xml: str) -> list[UnitComment]:
        return read_comments(find_standoff_list(parse_untrusted_xml(xml), COMMENT_LIST_TYPE))

    known = {c.id for c in comments(before)}
    found: list[tuple[str, str, str]] = []
    for comment in comments(after):
        if comment.reply_to and comment.id not in known:
            start, end = _element_span(after, "annotation", comment.id)
            found.append((comment.reply_to, comment.id, after[start:end]))
    return found


@router.put("/{stable_id}/standoff", response_model=StandOffSaveResponse)
async def save_standoff_contribution(
    stable_id: str,
    request: StandOffSaveRequest,
    user: dict = Depends(require_authenticated_user),
    session_id: str | None = Depends(get_session_id),
    file_repo: FileRepository = Depends(get_file_repository),
    file_storage: FileStorage = Depends(get_file_storage),
    sse_service: SSEService = Depends(get_sse_service),
    session_manager: SessionManager = Depends(get_session_manager),
) -> StandOffSaveResponse:
    """Saves the user's review marks and comments from the text of their editor into a TEI file."""
    reviews = _has_role(user, REVIEW_ROLES)
    comments = _has_role(user, REPLY_ROLES)
    if not reviews and not comments:
        raise HTTPException(status_code=403, detail="Only annotators and reviewers can review or comment")
    username = user["username"]
    async with _locked(stable_id):
        file = _writable_file(stable_id, user, file_repo)
        content = file_storage.read_file(file.id, "tei")
        if content is None:
            raise HTTPException(status_code=404, detail="File content not found")
        stored = content.decode("utf-8")
        try:
            if text_fingerprint(request.xml_string) != text_fingerprint(stored):
                raise HTTPException(status_code=409, detail={
                    "code": TEXT_CHANGED_CODE,
                    "message": "The text of the document was changed by another user. Reload it and repeat your review marks or comments.",
                })
            merged = apply_contribution(stored, request.xml_string, username, user.get("fullname") or username, reviews=reviews, comments=comments)
        except etree.XMLSyntaxError as e:
            raise HTTPException(status_code=400, detail=f"The XML is not well-formed: {e}")
        if merged == stored:
            return StandOffSaveResponse(stable_id=stable_id, status="unchanged")
        _store(file, merged, file_repo, file_storage)
        replies = _new_replies(stored, merged)
        review = review_annotation(merged, username)
        review_changed = review != review_annotation(stored, username)
        comments_xml = comment_list(merged)
        comments_changed = comments_xml != comment_list(stored)

    events: list[tuple[str, dict]] = [("fileDataChanged", {"reason": "standoff", "stable_id": stable_id})]
    if review_changed:
        # editors that have the file open take the marks over without reloading it
        events.append(("reviewMarksChanged", {
            "stable_id": stable_id, "reviewer": username, "reviewer_name": user.get("fullname") or username,
            "annotation_xml": review,
        }))
    events += [
        ("commentReplyAdded", {
            "stable_id": stable_id, "thread_id": thread_id, "comment_id": comment_id, "annotation_xml": markup,
            "author": username, "author_name": user.get("fullname") or username,
        })
        for thread_id, comment_id, markup in replies
    ]
    if comments_changed:
        # editors that have the file open take the user's comments over without reloading it; after
        # the replies, which they announce
        events.append(("commentsChanged", {
            "stable_id": stable_id, "author": username, "author_name": user.get("fullname") or username,
            "list_xml": comments_xml,
        }))
    for event_type, data in events:
        broadcast_to_other_sessions(
            sse_service=sse_service, session_manager=session_manager, current_session_id=session_id or "",
            event_type=event_type, data=data, logger=logger,
        )
    await get_event_bus().emit("document.saved", stable_id=stable_id, doc_id=file.doc_id, username=username)
    return StandOffSaveResponse(stable_id=stable_id, status="saved")


@router.post("/{stable_id}/comments/{thread_id}/replies", response_model=ReplyResponse)
async def add_comment_reply(
    stable_id: str,
    thread_id: str,
    request: ReplyRequest,
    user: dict = Depends(require_authenticated_user),
    session_id: str | None = Depends(get_session_id),
    file_repo: FileRepository = Depends(get_file_repository),
    file_storage: FileStorage = Depends(get_file_storage),
    sse_service: SSEService = Depends(get_sse_service),
    session_manager: SessionManager = Depends(get_session_manager),
) -> ReplyResponse:
    """Adds a reply to a comment thread of a TEI file."""
    if not _has_role(user, REPLY_ROLES):
        raise HTTPException(status_code=403, detail="Only annotators and reviewers can reply to comments")
    username = user["username"]
    async with _locked(stable_id):
        file = _writable_file(stable_id, user, file_repo)
        content = file_storage.read_file(file.id, "tei")
        if content is None:
            raise HTTPException(status_code=404, detail="File content not found")
        try:
            result = add_reply(content.decode("utf-8"), thread_id, username, user.get("fullname") or username, request.text.strip())
        except ThreadNotFoundError:
            raise HTTPException(status_code=404, detail="Comment thread not found")
        _store(file, result.xml, file_repo, file_storage)

    for event_type, data in (
        ("fileDataChanged", {"reason": "comment_reply", "stable_id": stable_id}),
        ("commentReplyAdded", {
            "stable_id": stable_id, "thread_id": thread_id, "comment_id": result.comment_id,
            "annotation_xml": result.annotation_xml, "author": username, "author_name": user.get("fullname") or username,
        }),
    ):
        broadcast_to_other_sessions(
            sse_service=sse_service, session_manager=session_manager, current_session_id=session_id or "",
            event_type=event_type, data=data, logger=logger,
        )
    await get_event_bus().emit("document.saved", stable_id=stable_id, doc_id=file.doc_id, username=username)
    return ReplyResponse(stable_id=stable_id, thread_id=thread_id, comment_id=result.comment_id, annotation_xml=result.annotation_xml)


@router.post("/{stable_id}/people", response_model=PersonAddResponse)
async def add_person(
    stable_id: str,
    request: PersonAddRequest,
    user: dict = Depends(require_authenticated_user),
    session_id: str | None = Depends(get_session_id),
    file_repo: FileRepository = Depends(get_file_repository),
    file_storage: FileStorage = Depends(get_file_storage),
    auth_manager: AuthManager = Depends(get_auth_manager),
    sse_service: SSEService = Depends(get_sse_service),
    session_manager: SessionManager = Depends(get_session_manager),
) -> PersonAddResponse:
    """Gives a user a responsibility in a TEI file that the reviewer may view but not edit."""
    if not _has_role(user, REVIEW_ROLES):
        raise HTTPException(status_code=403, detail="Only reviewers can add people to a document")
    person = auth_manager.get_user_by_username(request.username)
    if person is None:
        raise HTTPException(status_code=404, detail="User not found")
    resp, required_role = PERSON_ROLES[request.role]
    if required_role and not _has_role(person, (required_role, "*")):
        raise HTTPException(status_code=400, detail=f"The user does not have the role required to be {resp.lower()}")
    fullname = person.get("fullname") or request.username
    async with _locked(stable_id):
        file = _writable_file(stable_id, user, file_repo)
        content = file_storage.read_file(file.id, "tei")
        if content is None:
            raise HTTPException(status_code=404, detail="File content not found")
        stored = content.decode("utf-8")
        try:
            changed = add_person_role(stored, request.username, fullname, resp)
        except (ValueError, etree.XMLSyntaxError) as e:
            raise HTTPException(status_code=400, detail=f"The person cannot be added: {e}")
        if changed is None:
            return PersonAddResponse(stable_id=stable_id, status="unchanged", xml_string=stored)
        _store(file, changed, file_repo, file_storage)

    for event_type, data in (
        ("fileDataChanged", {"reason": "people", "stable_id": stable_id}),
        # editors that have the file open take the person over without reloading it
        ("documentPersonAdded", {"stable_id": stable_id, "username": request.username, "fullname": fullname, "role": request.role}),
    ):
        broadcast_to_other_sessions(
            sse_service=sse_service, session_manager=session_manager, current_session_id=session_id or "",
            event_type=event_type, data=data, logger=logger,
        )
    await get_event_bus().emit("document.saved", stable_id=stable_id, doc_id=file.doc_id, username=user["username"])
    return PersonAddResponse(stable_id=stable_id, status="added", xml_string=changed)
