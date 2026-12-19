"""
Opening a GitHub pull request of a document rules upstream proposal (#666, phase 4b).

The changed files of an UpstreamProposal (see upstream_proposal.py) are
committed in one commit on top of the default branch's head commit, on a new
branch, and proposed as a pull request against the default branch, with the
user's own GitHub token. Without push access to the repository, the branch is
created in the token owner's fork (created, or reused if it exists). The GitHub
requests are made by the generic helper in fastapi_app/lib/core/github_pull_request.py.
"""

from datetime import UTC, datetime

from fastapi_app.lib.core.github_pull_request import (
    GITHUB_SECRET_SERVICE,
    ChangedFile,
    GitHubError,
    PullRequestResult,
    read_file,
    register_github_secret_service,
)
from fastapi_app.lib.core.github_pull_request import open_pull_request as open_github_pull_request
from fastapi_app.lib.doc_rules.upstream_proposal import ProposedFile, includes_text, note_heading, one_line, patch_filename

__all__ = [
    "GITHUB_SECRET_SERVICE",
    "GitHubError",
    "PullRequestResult",
    "default_pull_request_text",
    "open_pull_request",
    "pull_request_branch_name",
    "register_github_secret_service",
]

_BRANCH_PREFIX = "pdf-tei-editor"
_PATCH_SUFFIX = "-rules.patch"
_CHANGED_UPSTREAM = "The guide changed upstream since the preview. Close and reopen the dialog to see the current changes."


def pull_request_branch_name(label: str, now: datetime) -> str:
    """`pdf-tei-editor/<slug>-<YYYYMMDD-HHMMSS>` in UTC; the slug is the one of patch_filename()."""
    filename = patch_filename(label)
    slug = filename.removesuffix(_PATCH_SUFFIX) if filename.endswith(_PATCH_SUFFIX) else "rules"
    return f"{_BRANCH_PREFIX}/{slug}-{now.astimezone(UTC).strftime('%Y%m%d-%H%M%S')}"


def default_pull_request_text(
    label: str,
    username: str,
    include_human: bool,
    include_machine: bool,
    in_sync: bool,
    upstream_changed: list[str],
    notes: list[tuple[str, str]] | None = None,
) -> tuple[str, str]:
    """
    The default (title, description) of the pull request of a proposal, see
    UpstreamProposal for `in_sync`, `upstream_changed` and `notes`. The
    description is also the body of the pull request's commit message; the
    notes, which usually give the motivation of the change, follow its first
    line, each under its note_heading().
    """
    title = f"Annotation rules update: {one_line(label)}"
    lines = [f"Proposed with the PDF-TEI-Editor by {one_line(username)}.", ""]
    for layer_name, note in notes or []:
        lines.extend([f"{note_heading(layer_name)}:", "", note.replace("\r\n", "\n"), ""])
    lines.append(f"Includes: {includes_text(include_human, include_machine)}.")
    if include_machine:
        lines.append("The sync marker of the machine rules is updated; the pair is in sync." if in_sync else "The machine rules are marked as outdated.")
    for path in upstream_changed:
        lines.append(f"Note: the section in {path} changed upstream since the proposer's version; this pull request replaces those changes.")
    return title, "\n".join(lines)


def _check_unchanged(token: str, repo_id: str, base_sha: str, files: list[ProposedFile]) -> None:
    """Raises GitHubError (409) if a file at `base_sha` is gone or differs from its `before` text, the previewed text."""
    for file in files:
        if read_file(token, repo_id, base_sha, file.path) != file.before:
            raise GitHubError(409, _CHANGED_UPSTREAM)


def open_pull_request(
    token: str,
    repo_id: str,
    base_branch: str,
    files: list[ProposedFile],
    title: str,
    body: str,
    branch: str,
    *,
    fork_wait_seconds: float = 10.0,
) -> PullRequestResult:
    """
    Commit the `after` texts of `files` on top of the head of `base_branch`
    of `repo_id` (`owner/repo`), on the new `branch`, and open a pull request
    with `title` and `body` against `base_branch`. Without push access, the
    branch is created in the token owner's fork; its parent is still the
    upstream head commit. Nothing is written if a file's text on
    `base_branch` differs from its `before` text. If the pull request cannot
    be opened, the new branch is deleted again (best effort).

    Raises:
        GitHubError: see the class; 409 if the files changed upstream.
    """
    return open_github_pull_request(
        token, repo_id, base_branch, [ChangedFile(file.path, file.after) for file in files], title, body, branch,
        check_base=lambda base_sha: _check_unchanged(token, repo_id, base_sha, files),
        fork_wait_seconds=fork_wait_seconds,
    )
