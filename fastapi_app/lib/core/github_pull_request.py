"""
Opening GitHub pull requests with the user's own token (#1261, C5): several changed files in one
commit, a fork when the user cannot push, and updating the branch of an earlier proposal.

Used by the document rules (``fastapi_app/lib/doc_rules/github_pull_request.py``) and, through the
plugin API, by the translation plugin. The token belongs to the secret service ``github``; it is never
logged or put into error messages.
"""

import logging
import re
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, Literal
from urllib.parse import quote, unquote

import requests

from fastapi_app.lib.secrets import register_secret_service

logger = logging.getLogger(__name__)

GITHUB_SECRET_SERVICE: str = "github"

_API = "https://api.github.com"
_TIMEOUT = 15
_FORK_POLL_INTERVAL = 1
_TOKEN_REJECTED = 'GitHub rejected the token. Update it under "GitHub" in your API keys.'
_ACCEPT_JSON = "application/vnd.github+json"
# The contents API answers with the file itself, without the base64 JSON envelope
_ACCEPT_RAW = "application/vnd.github.raw+json"
_REPO_ID_RE = re.compile(r"^([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+)$")

PullRequestState = Literal["open", "merged", "closed"]


class GitHubError(Exception):
    """
    A GitHub request failed. `status_code` is the HTTP status a route returns (422, 409 or 502),
    `message` the text shown to the user, which never contains the token. `github_status` is the
    status GitHub answered with, if any.
    """

    def __init__(self, status_code: int, message: str, github_status: int | None = None):
        super().__init__(message)
        self.status_code = status_code
        self.message = message
        self.github_status = github_status

    def __str__(self) -> str:
        return self.message


@dataclass(frozen=True)
class ChangedFile:
    """A file of a pull request: its path in the repository and its whole new text."""
    path: str
    text: str


@dataclass(frozen=True)
class PullRequestResult:
    """
    The pull request: its web URL and number, the branch, the fork's full name if it was opened from
    a fork, and whether an existing branch (and its open pull request) was updated.
    """
    url: str
    number: int
    branch: str
    fork: str | None
    updated: bool = False


def register_github_secret_service() -> None:
    """Register the `github` secret service, whose token opens pull requests (document rules, translations)."""
    register_secret_service(
        GITHUB_SECRET_SERVICE,
        "GitHub",
        "Personal access token used to open pull requests with document rule changes and translations. Use a classic token with the public_repo scope (repo if the repository is private); it also lets the editor fork the repository when you have no push access. A fine-grained token only works with push access, and needs read and write access to Contents and Pull requests on the repository.",
        "https://github.com/settings/tokens/new?scopes=public_repo&description=PDF-TEI%20Editor",
        i18n_prefix=f"server:secrets.services.{GITHUB_SECRET_SERVICE}",
    )


def _send(method: str, path: str, token: str | None, json: dict[str, Any] | None = None, accept: str = _ACCEPT_JSON) -> requests.Response:
    """
    The answer of the GitHub REST API to `method path` (path from the API root), with `token` if
    given. Logs the method, path and status only.

    Raises:
        GitHubError: 422 if GitHub rejects the token (401), else 502 with GitHub's message, with any
            occurrence of the token removed.
    """
    headers = {"Accept": accept, "X-GitHub-Api-Version": "2022-11-28"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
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


def _request(method: str, path: str, token: str | None, json: dict[str, Any] | None = None) -> Any:
    """The JSON GitHub answers to `method path` (an empty dict for a body that is not JSON); see _send() for the errors."""
    response = _send(method, path, token, json)
    try:
        return response.json()
    except ValueError:
        return {}


def _object(value: Any) -> dict[str, Any]:
    return value if isinstance(value, dict) else {}


def check_repo_id(repo_id: str) -> None:
    """Raises GitHubError (422) unless `repo_id` is a plain `owner/repo`, so that it cannot address another API path."""
    match = _REPO_ID_RE.match(repo_id)
    if match is None or any(segment in (".", "..") for segment in match.groups()):
        raise GitHubError(422, f"The GitHub token has no access to {repo_id}.")


def branch_head(token: str | None, repo_id: str, branch: str) -> str:
    """The commit SHA of `branch` in `repo_id`."""
    check_repo_id(repo_id)
    return str(_object(_object(_request("GET", f"/repos/{repo_id}/git/ref/heads/{quote(branch)}", token)).get("object")).get("sha"))


def default_branch(token: str | None, repo_id: str) -> str:
    """The default branch of `repo_id`."""
    check_repo_id(repo_id)
    return str(_object(_request("GET", f"/repos/{repo_id}", token)).get("default_branch") or "main")


def read_file(token: str | None, repo_id: str, ref: str, path: str) -> str | None:
    """
    The text of the file at `path` in `repo_id` at `ref` (branch or commit), None if it does not exist.

    Raises:
        GitHubError: 502 for other failures or a file that is not UTF-8
    """
    check_repo_id(repo_id)
    try:
        response = _send("GET", f"/repos/{repo_id}/contents/{quote(unquote(path))}?ref={quote(ref)}", token, accept=_ACCEPT_RAW)
    except GitHubError as e:
        if e.github_status == 404:
            return None
        raise
    failure: str | None = None
    text = ""
    try:
        text = response.content.decode("utf-8")
    except UnicodeDecodeError as e:
        failure = type(e).__name__
    if failure is not None:
        raise GitHubError(502, f"GitHub request failed: {failure}")
    return text


def pull_request_state(token: str | None, repo_id: str, number: int) -> PullRequestState:
    """Whether a pull request is open, merged or closed without merge."""
    check_repo_id(repo_id)
    pull = _object(_request("GET", f"/repos/{repo_id}/pulls/{int(number)}", token))
    if pull.get("merged") or pull.get("merged_at"):
        return "merged"
    return "open" if pull.get("state") == "open" else "closed"


def _fork(token: str, repo_id: str, base_branch: str, fork_wait_seconds: float) -> tuple[str, str]:
    """
    (full name, owner) of the token owner's fork of `repo_id`, created or reused, once its
    `base_branch` ref answers.

    Raises:
        GitHubError: 502 if the fork is not ready after `fork_wait_seconds`; 422 if GitHub answers
            with a fork name that is not `owner/repo`.
    """
    fork = _object(_request("POST", f"/repos/{repo_id}/forks", token, {"default_branch_only": True}))
    full_name = str(fork.get("full_name") or "")
    check_repo_id(full_name)
    owner = str(_object(fork.get("owner")).get("login") or full_name.split("/")[0])
    deadline = time.monotonic() + fork_wait_seconds
    while True:
        try:
            branch_head(token, full_name, base_branch)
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


def _existing_branch_head(token: str, repo_id: str, branch: str) -> str | None:
    try:
        return branch_head(token, repo_id, branch)
    except GitHubError as e:
        if e.github_status == 404:
            return None
        raise


def _open_pull(token: str, repo_id: str, head: str) -> dict[str, Any] | None:
    """The open pull request of `head` (`owner:branch`) in `repo_id`, if there is one."""
    pulls = _request("GET", f"/repos/{repo_id}/pulls?state=open&head={quote(head)}", token)
    return _object(pulls[0]) if isinstance(pulls, list) and pulls else None


def open_pull_request(
    token: str,
    repo_id: str,
    base_branch: str,
    files: list[ChangedFile],
    title: str,
    body: str,
    branch: str,
    *,
    update_existing: bool = False,
    check_base: Callable[[str], None] | None = None,
    fork_wait_seconds: float = 10.0,
) -> PullRequestResult:
    """
    Commit `files` on top of the head of `base_branch` of `repo_id` (`owner/repo`) on `branch` and
    open a pull request with `title` and `body` against `base_branch`. Without push access, the branch
    is created in the token owner's fork; its parent is still the upstream head commit.

    With `update_existing`, an existing `branch` (of an earlier proposal) gets a merge commit with the
    branch head and the base head as parents and the files on top of the base head, so the pull request
    shows exactly the new texts without a force push; its open pull request is updated with the title
    and body, or a new one is opened. Without it, an existing branch is an error (GitHub answers 422).
    If a new pull request cannot be opened, a new branch is deleted again (best effort).

    Args:
        check_base: Called with the base head commit before anything is written; raises GitHubError
            (e.g. 409 when the files changed upstream since a preview)

    Raises:
        GitHubError: see the class
    """
    check_repo_id(repo_id)
    try:
        repo = _object(_request("GET", f"/repos/{repo_id}", token))
    except GitHubError as e:
        if e.github_status in (403, 404):
            raise GitHubError(422, f"The GitHub token has no access to {repo_id}.") from None
        raise
    can_push = bool(_object(repo.get("permissions")).get("push"))
    base_sha = branch_head(token, repo_id, base_branch)
    base_tree = str(_object(_object(_request("GET", f"/repos/{repo_id}/git/commits/{base_sha}", token)).get("tree")).get("sha"))
    if check_base is not None:
        check_base(base_sha)

    fork: str | None = None
    head = f"{repo_id.split('/')[0]}:{branch}"
    target = repo_id
    if not can_push:
        fork, fork_owner = _fork(token, repo_id, base_branch, fork_wait_seconds)
        target = fork
        head = f"{fork_owner}:{branch}"

    existing = _existing_branch_head(token, target, branch) if update_existing else None
    tree = _object(_request("POST", f"/repos/{target}/git/trees", token, {
        "base_tree": base_tree,
        "tree": [{"path": unquote(file.path), "mode": "100644", "type": "blob", "content": file.text} for file in files],
    }))
    parents = [existing, base_sha] if existing else [base_sha]
    commit = _object(_request("POST", f"/repos/{target}/git/commits", token, {"message": f"{title}\n\n{body}", "tree": tree["sha"], "parents": parents}))
    if existing:
        _request("PATCH", f"/repos/{target}/git/refs/heads/{quote(branch)}", token, {"sha": commit["sha"], "force": False})
        pull = _open_pull(token, repo_id, head)
        if pull is not None:
            _request("PATCH", f"/repos/{repo_id}/pulls/{int(pull['number'])}", token, {"title": title, "body": body})
            return PullRequestResult(url=str(pull["html_url"]), number=int(pull["number"]), branch=branch, fork=fork, updated=True)
    else:
        _request("POST", f"/repos/{target}/git/refs", token, {"ref": f"refs/heads/{branch}", "sha": commit["sha"]})
    try:
        pull = _object(_request("POST", f"/repos/{repo_id}/pulls", token, {
            "title": title,
            "body": body,
            "head": head if fork else branch,
            "base": base_branch,
            "maintainer_can_modify": True,
        }))
    except GitHubError:
        if not existing:
            _delete_branch(token, target, branch)
        raise
    return PullRequestResult(url=str(pull["html_url"]), number=int(pull["number"]), branch=branch, fork=fork, updated=bool(existing))
