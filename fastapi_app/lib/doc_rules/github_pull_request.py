"""
Opening a GitHub pull request of a document rules upstream proposal (#666, phase 4b).

The changed files of an UpstreamProposal (see upstream_proposal.py) are
committed in one commit on top of the default branch's head commit, on a new
branch, and proposed as a pull request against the default branch, with the
user's own GitHub token. Without push access to the repository, the branch is
created in the token owner's fork (created, or reused if it exists).
"""

import logging
import re
import time
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any
from urllib.parse import quote, unquote

import requests

from fastapi_app.lib.doc_rules.upstream_proposal import ProposedFile, includes_text, note_heading, one_line, patch_filename
from fastapi_app.lib.secrets import register_secret_service

logger = logging.getLogger(__name__)

GITHUB_SECRET_SERVICE: str = "github"

_API = "https://api.github.com"
_TIMEOUT = 15
_FORK_POLL_INTERVAL = 1
_BRANCH_PREFIX = "pdf-tei-editor"
_PATCH_SUFFIX = "-rules.patch"
_CHANGED_UPSTREAM = "The guide changed upstream since the preview. Close and reopen the dialog to see the current changes."
_TOKEN_REJECTED = 'GitHub rejected the token. Update it under "GitHub" in your API keys.'
_ACCEPT_JSON = "application/vnd.github+json"
# File contents as the raw body: no base64, and no 1 MB limit
_ACCEPT_RAW = "application/vnd.github.raw+json"
_REPO_ID_RE = re.compile(r"^([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+)$")


class GitHubError(Exception):
    """
    A pull request cannot be created. `status_code` is the HTTP status the
    route returns (422, 409 or 502), `message` the text shown to the user,
    which never contains the token. `github_status` is the status GitHub
    answered with, if any.
    """

    def __init__(self, status_code: int, message: str, github_status: int | None = None):
        super().__init__(message)
        self.status_code = status_code
        self.message = message
        self.github_status = github_status

    def __str__(self) -> str:
        return self.message


@dataclass(frozen=True)
class PullRequestResult:
    """The created pull request: its web URL and number, the branch, and the fork's full name if it was opened from a fork."""
    url: str
    number: int
    branch: str
    fork: str | None


def register_github_secret_service() -> None:
    """Register the `github` secret service, whose token opens pull requests of rule proposals."""
    register_secret_service(
        GITHUB_SECRET_SERVICE,
        "GitHub",
        "Personal access token used to open pull requests with document rule changes. Use a classic token with the public_repo scope (repo if the guide repository is private); it also lets the editor fork the repository when you have no push access. A fine-grained token only works with push access, and needs read and write access to Contents and Pull requests on the guide repository.",
        "https://github.com/settings/tokens/new?scopes=public_repo&description=PDF-TEI%20Editor%20document%20rules",
        i18n_prefix=f"server:secrets.services.{GITHUB_SECRET_SERVICE}",
    )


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


def _send(method: str, path: str, token: str, json: dict[str, Any] | None = None, accept: str = _ACCEPT_JSON) -> requests.Response:
    """
    The answer of the GitHub REST API to `method path` (path from the API
    root) with `token`. Logs the method, path and status only.

    Raises:
        GitHubError: 422 if GitHub rejects the token (401), else 502 with
            GitHub's message, with any occurrence of the token removed.
    """
    headers = {
        "Authorization": f"Bearer {token}",
        "Accept": accept,
        "X-GitHub-Api-Version": "2022-11-28",
    }
    failure: str | None = None
    try:
        response = requests.request(method, f"{_API}{path}", headers=headers, json=json, timeout=_TIMEOUT)
    except requests.RequestException as e:
        # The exception (and its text) may carry request details such as the headers; only its type is kept
        failure = type(e).__name__
    if failure is not None:
        # Raised outside the except block, so that the GitHubError has no __context__ referring to the request
        logger.warning(f"GitHub {method} {path} failed: {failure}")
        raise GitHubError(502, f"GitHub request failed: {failure}")
    logger.info(f"GitHub {method} {path} -> {response.status_code}")
    if response.status_code == 401:
        raise GitHubError(422, _TOKEN_REJECTED, 401)
    if response.status_code >= 400:
        try:
            body = response.json()
        except ValueError:
            body = {}
        message = str((body.get("message") if isinstance(body, dict) else None) or response.reason or "")
        if token:
            message = message.replace(token, "***")
        raise GitHubError(502, f"GitHub request failed ({response.status_code}): {message}", response.status_code)
    return response


def _request(method: str, path: str, token: str, json: dict[str, Any] | None = None) -> dict[str, Any]:
    """The JSON object GitHub answers to `method path` (an empty dict for any other body); see _send() for the errors."""
    response = _send(method, path, token, json)
    try:
        body = response.json()
    except ValueError:
        body = {}
    return body if isinstance(body, dict) else {}


def _check_repo_id(repo_id: str) -> None:
    """Raises GitHubError (422) unless `repo_id` is a plain `owner/repo`, so that it cannot address another API path."""
    match = _REPO_ID_RE.match(repo_id)
    if match is None or any(segment in (".", "..") for segment in match.groups()):
        raise GitHubError(422, f"The GitHub token has no access to {repo_id}.")


def _ref_sha(token: str, repo_id: str, branch: str) -> str:
    """The commit SHA of `branch` in `repo_id`."""
    return str(_request("GET", f"/repos/{repo_id}/git/ref/heads/{quote(branch)}", token)["object"]["sha"])


def _check_unchanged(token: str, repo_id: str, base_sha: str, files: list[ProposedFile]) -> None:
    """Raises GitHubError (409) if a file at `base_sha` is gone or differs from its `before` text, the previewed text."""
    for file in files:
        try:
            response = _send("GET", f"/repos/{repo_id}/contents/{quote(unquote(file.path))}?ref={base_sha}", token, accept=_ACCEPT_RAW)
        except GitHubError as e:
            if e.github_status == 404:
                raise GitHubError(409, _CHANGED_UPSTREAM) from None
            raise
        failure: str | None = None
        text = ""
        try:
            text = response.content.decode("utf-8")
        except UnicodeDecodeError as e:
            failure = type(e).__name__
        if failure is not None:
            raise GitHubError(502, f"GitHub request failed: {failure}")
        if text != file.before:
            raise GitHubError(409, _CHANGED_UPSTREAM)


def _fork(token: str, repo_id: str, base_branch: str, fork_wait_seconds: float) -> tuple[str, str]:
    """
    (full name, owner) of the token owner's fork of `repo_id`, created or
    reused, once its `base_branch` ref answers.

    Raises:
        GitHubError: 502 if the fork is not ready after `fork_wait_seconds`;
            422 if GitHub answers with a fork name that is not `owner/repo`.
    """
    fork = _request("POST", f"/repos/{repo_id}/forks", token, {"default_branch_only": True})
    full_name = str(fork.get("full_name") or "")
    _check_repo_id(full_name)
    owner = str((fork.get("owner") or {}).get("login") or full_name.split("/")[0])
    deadline = time.monotonic() + fork_wait_seconds
    while True:
        try:
            _ref_sha(token, full_name, base_branch)
            return full_name, owner
        except GitHubError as e:
            # A fork being created answers 404 (or 409 while still empty)
            if e.github_status not in (404, 409):
                raise
        if time.monotonic() >= deadline:
            raise GitHubError(502, f"GitHub did not finish creating the fork of {repo_id}. Try again in a minute.")
        time.sleep(_FORK_POLL_INTERVAL)


def _delete_branch(token: str, repo_id: str, branch: str) -> None:
    """Best-effort removal of `branch` from `repo_id`; errors are ignored (_send() logs method, path and status)."""
    try:
        _send("DELETE", f"/repos/{repo_id}/git/refs/heads/{quote(branch)}", token)
    except GitHubError:
        pass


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
    _check_repo_id(repo_id)
    try:
        repo = _request("GET", f"/repos/{repo_id}", token)
    except GitHubError as e:
        if e.github_status in (403, 404):
            raise GitHubError(422, f"The GitHub token has no access to {repo_id}.") from None
        raise
    can_push = bool((repo.get("permissions") or {}).get("push"))
    base_sha = _ref_sha(token, repo_id, base_branch)
    base_tree = str(_request("GET", f"/repos/{repo_id}/git/commits/{base_sha}", token)["tree"]["sha"])
    _check_unchanged(token, repo_id, base_sha, files)

    fork: str | None = None
    head = branch
    target = repo_id
    if not can_push:
        fork, fork_owner = _fork(token, repo_id, base_branch, fork_wait_seconds)
        target = fork
        head = f"{fork_owner}:{branch}"

    tree = _request("POST", f"/repos/{target}/git/trees", token, {
        "base_tree": base_tree,
        "tree": [{"path": unquote(file.path), "mode": "100644", "type": "blob", "content": file.after} for file in files],
    })
    commit = _request("POST", f"/repos/{target}/git/commits", token, {
        "message": f"{title}\n\n{body}",
        "tree": tree["sha"],
        "parents": [base_sha],
    })
    _request("POST", f"/repos/{target}/git/refs", token, {"ref": f"refs/heads/{branch}", "sha": commit["sha"]})
    try:
        pull = _request("POST", f"/repos/{repo_id}/pulls", token, {
            "title": title,
            "body": body,
            "head": head,
            "base": base_branch,
            "maintainer_can_modify": True,
        })
    except GitHubError:
        _delete_branch(token, target, branch)
        raise
    return PullRequestResult(url=str(pull["html_url"]), number=int(pull["number"]), branch=branch, fork=fork)
