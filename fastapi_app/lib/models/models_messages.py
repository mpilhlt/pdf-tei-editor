"""
Pydantic models of the messages API (`/api/v1/messages`) and of the comment reply endpoint.
"""

from typing import Annotated, Literal

from pydantic import BaseModel, Field


class MessageItem(BaseModel):
    """A review mark, comment, review request or direct message addressed to the current user."""

    key: str
    kind: Literal["review", "comment", "mention", "review-request", "direct"]
    reason: Literal["owner", "mention", "thread-author", "thread-mention", "reviewer", "direct"]
    doc_id: str
    stable_id: str
    doc_label: str
    author: str
    author_name: str | None = None
    text: str
    excerpt: str | None = None
    thread_id: str | None = None
    fingerprint: str | None = None
    settled: bool
    settled_note: str | None = None
    read: bool
    created_at: str


class MessageListResponse(BaseModel):
    """A page of messages, newest first."""

    items: list[MessageItem]
    total: int
    unread: int


class MessageCountResponse(BaseModel):
    """The number of unread messages."""

    unread: int


class MarkReadRequest(BaseModel):
    """Messages to mark as read or unread."""

    keys: Annotated[list[str], Field(max_length=1000)]
    read: bool = True


class DeleteMessagesRequest(BaseModel):
    """Messages to delete from the current user's list."""

    keys: Annotated[list[str], Field(max_length=1000)]


class DirectMessageRequest(BaseModel):
    """A short message to a user about a document, which is not stored in the document."""

    stable_id: Annotated[str, Field(min_length=1, description="The file the message is about")]
    recipient: Annotated[str, Field(min_length=1, description="User name of the recipient")]
    text: Annotated[str, Field(min_length=1, max_length=500)]


class DirectMessageResponse(BaseModel):
    """The sent direct message."""

    key: str


class RebuildResponse(BaseModel):
    """Result of rebuilding the message index."""

    files: int


class ReplyRequest(BaseModel):
    """A reply to a comment thread."""

    text: Annotated[str, Field(min_length=1, max_length=10000)]


class ReplyResponse(BaseModel):
    """The added reply."""

    stable_id: str
    thread_id: str
    comment_id: str
    annotation_xml: str


class StandOffSaveRequest(BaseModel):
    """The text of the editor of a user who adds review marks or comments to a file they cannot edit."""

    xml_string: Annotated[str, Field(min_length=1)]


class StandOffSaveResponse(BaseModel):
    """Result of saving review marks and comments."""

    stable_id: str
    status: Literal["saved", "unchanged"]


class PersonAddRequest(BaseModel):
    """A user to give a responsibility in a file (People dialog)."""

    username: Annotated[str, Field(min_length=1)]
    role: Literal["annotator", "reviewer", "commenter"]


class PersonAddResponse(BaseModel):
    """Result of adding a person to a file, with the stored text of the file."""

    stable_id: str
    status: Literal["added", "unchanged"]
    xml_string: str
