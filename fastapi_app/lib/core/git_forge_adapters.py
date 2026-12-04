"""
Pluggable registry of git-forge URL adapters (GitHub, GitLab, ...).

Each adapter recognizes one forge's blob-URL shape and knows how to turn it
into a raw-fetchable URL and how to resolve a branch/tag ref to the current
commit SHA, so annotation-rules links (see annotation_rules_utils.py) can be
permalink-pinned and fetched as raw text regardless of which forge hosts
them. See docs/superpowers/specs/2026-09-22-editorial-decl-annotation-rules-design.md
(Part D) for the rationale. Modeled on the existing ExtractorRegistry pattern
(fastapi_app/lib/extraction/registry.py).

Adding a new forge: implement BaseGitForgeAdapter and register an instance
in _register_builtin_adapters() below (or, for an institution-specific host,
call GitForgeAdapterRegistry.get_instance().register(...) from anywhere,
e.g. a plugin's initialize()).
"""

import json
import logging
import os
import re
import time
from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Callable
from urllib.parse import quote, urlencode, urlsplit

import requests

from fastapi_app.lib.core.url_cache import BRANCH_HEAD_TTL_SECONDS, UrlCache

logger = logging.getLogger(__name__)

_SHA_RE = re.compile(r'^[0-9a-f]{40}$')


def _full_shas(values: "list[object]") -> "list[str]":
    """Keep only full 40-hex commit SHAs, so foreign listing values never reach URLs or cache keys."""
    return [value for value in values if isinstance(value, str) and _SHA_RE.match(value)]

# How long to stop sending requests to a forge API that answered with a rate
# limit but named no reset time, and the longest pause any answer can impose.
_RATE_LIMIT_DEFAULT_PAUSE_SECONDS = 60
_RATE_LIMIT_MAX_PAUSE_SECONDS = 3600

# Environment variable with an optional GitHub token for api.github.com
# requests: 5000 instead of 60 requests per hour (shared with the plugin
# manager, see plugin_install_policy.py).
GITHUB_TOKEN_ENV_VAR = "GITHUB_TOKEN"


class ForgeRateLimitError(requests.HTTPError):
    """A forge API answered with a rate limit, or is still paused after one; no request was retried."""


def _rate_limit_key(api_url: str) -> str:
    """Cache key under which the end of a rate-limit pause for `api_url`'s host is stored, shared by all workers."""
    parts = urlsplit(api_url)
    return f"{parts.scheme}://{parts.netloc}/_rate_limited_until"


def _rate_limit_pause_seconds(response: requests.Response) -> float:
    """Seconds to wait after a rate-limited `response`, from Retry-After or X-RateLimit-Reset/RateLimit-Reset (epoch seconds)."""
    pause: float = _RATE_LIMIT_DEFAULT_PAUSE_SECONDS
    retry_after = response.headers.get("Retry-After")
    reset = response.headers.get("X-RateLimit-Reset") or response.headers.get("RateLimit-Reset")
    try:
        if retry_after is not None:
            pause = float(retry_after)
        elif reset is not None:
            pause = float(reset) - time.time()
    except ValueError:
        pass
    return min(max(pause, 1.0), _RATE_LIMIT_MAX_PAUSE_SECONDS)


def _is_rate_limited(response: requests.Response) -> bool:
    """True for a 429, or a 403 whose remaining-requests header is 0 (GitHub's primary rate limit)."""
    if response.status_code == 429:
        return True
    remaining = response.headers.get("X-RateLimit-Remaining") or response.headers.get("RateLimit-Remaining")
    return response.status_code == 403 and remaining == "0"


def _forge_get(
    api_url: str,
    cache: UrlCache,
    headers: "dict[str, str] | None" = None,
    params: "dict[str, str | int] | None" = None,
) -> requests.Response:
    """
    GET a forge API URL. After a rate-limited answer, no request is sent to
    that host until the pause it names (Retry-After or the rate-limit reset)
    has passed; the pause is stored in `cache`, so all workers keep it.
    Raises ForgeRateLimitError while paused or on a rate-limited answer,
    requests.RequestException on any other failure.
    """
    key = _rate_limit_key(api_url)
    paused_until = cache.get_text(key, ignore_ttl=True)
    try:
        if paused_until is not None and float(paused_until) > time.time():
            raise ForgeRateLimitError(
                f"{urlsplit(api_url).netloc} rate limit reached, no requests until {time.strftime('%H:%M:%S', time.localtime(float(paused_until)))}"
            )
    except (TypeError, ValueError):
        pass
    response = requests.get(api_url, params=params, headers=headers, timeout=10)
    if _is_rate_limited(response):
        until = time.time() + _rate_limit_pause_seconds(response)
        cache.set_text(key, str(until))
        message = f"{urlsplit(api_url).netloc} rate limit reached (HTTP {response.status_code}), no requests until {time.strftime('%H:%M:%S', time.localtime(until))}"
        logger.warning(message)
        raise ForgeRateLimitError(message, response=response)
    response.raise_for_status()
    return response


def _cached_or_fetched(cache: UrlCache, key: str, fetch: "Callable[[], str]", max_age_seconds: "int | None" = None) -> str:
    """
    The cached text for `key` if it is younger than `max_age_seconds` (the
    cache's TTL if None), else `fetch()`'s result, which is cached. If
    `fetch()` fails with a requests error (rate limit, network, HTTP
    error), the last cached value is returned regardless of its age, and
    the error is raised only if there is none.
    """
    value = cache.get_text(key, max_age_seconds=max_age_seconds)
    if value is not None:
        return value
    try:
        value = fetch()
    except requests.RequestException as e:
        stale = cache.get_text(key, ignore_ttl=True)
        if stale is None:
            raise
        logger.debug(f"Using the last known value of {key}: {e}")
        return stale
    cache.set_text(key, value)
    return value


# Conservative margin under common browser/proxy URL-length limits (~8KB) -
# see BaseGitForgeAdapter.build_propose_change_url()'s docstring.
_MAX_PROPOSE_URL_LENGTH = 7600


@dataclass(frozen=True)
class ProposeChangeTarget:
    """Where build_propose_change_url() sends the visitor, and whether `text` made it into the URL itself."""

    url: str
    content_prefilled: bool


class BaseGitForgeAdapter(ABC):
    """One recognized git-forge URL shape (GitHub, GitLab, ...)."""

    @abstractmethod
    def matches(self, url: str) -> bool:
        """True if this adapter recognizes the URL's host/path shape."""

    @abstractmethod
    def to_raw_url(self, url: str) -> str:
        """Transform a blob/view URL (fragment already stripped) into a directly-fetchable raw-text URL."""

    @abstractmethod
    def resolve_ref_to_sha(self, url: str, cache: UrlCache) -> str:
        """Return `url` with its branch/tag ref replaced by the current commit SHA, fragment preserved."""

    @abstractmethod
    def strip_ref(self, url: str) -> str:
        """
        Return `url` (fragment removed) with its branch/tag/SHA ref segment
        replaced by a fixed placeholder, so two URLs to the same file
        differing only in ref normalize to the same string. Assumes no real
        branch/tag is itself named the same as the placeholder.
        """

    @abstractmethod
    def is_sha_pinned(self, url: str) -> bool:
        """True if `url`'s ref segment is already a 40-character commit SHA (immutable content)."""

    @abstractmethod
    def build_propose_change_url(self, url: str, text: str, cache: UrlCache) -> "ProposeChangeTarget | None":
        """
        Build a URL that lets the visitor's own forge session propose `text`
        as the new content of the file `url` points to (blob or raw form,
        any ref - branch, tag, or commit SHA). Returns None if `url`'s
        owner/repo/ref/path can't be parsed. A SHA-pinned ref is resolved to
        the repo's default branch via one `cache`-backed, unauthenticated API
        call, mirroring resolve_ref_to_sha().
        """

    @abstractmethod
    def parse_repo_path(self, url: str) -> "tuple[str, str] | None":
        """
        Parse `url` (blob or raw form, any ref) into (repo_id, path), where
        repo_id identifies the repository independent of ref/branch/commit -
        two URLs to the same repo at different refs share the same repo_id,
        so callers can tell "same repo, different path" apart from "a
        genuinely different, external URL" without caring which ref either
        one is pinned to. Returns None if `url` isn't a shape this adapter
        recognizes.
        """

    def list_file_commits(self, url: str, cache: UrlCache, limit: int = 20) -> "list[str]":
        """
        Return the full SHAs of the commits that touched the file `url`
        points to, newest first, on the URL's ref if that is a branch, else
        (SHA-pinned URL) on the repo's default branch. Cached for at most
        BRANCH_HEAD_TTL_SECONDS, since the branch moves. Raises on HTTP
        errors; callers handle them. Optional: the default raises
        NotImplementedError.
        """
        raise NotImplementedError(f"{type(self).__name__} does not support listing file commits")

    def url_at_commit(self, url: str, sha: str) -> str:
        """Return the blob URL `url` with its ref replaced by `sha`, fragment preserved. Optional: the default raises NotImplementedError."""
        raise NotImplementedError(f"{type(self).__name__} does not support commit URLs")

    def default_branch(self, url: str, cache: UrlCache) -> str:
        """Return the default branch name of the repository `url` points into, via one `cache`-backed API call. Optional: the default raises NotImplementedError."""
        raise NotImplementedError(f"{type(self).__name__} does not support default branches")

    def url_at_default_branch(self, url: str, cache: UrlCache) -> str:
        """Return the blob URL `url` with its ref replaced by the repository's default branch, fragment preserved. Optional: the default raises NotImplementedError."""
        raise NotImplementedError(f"{type(self).__name__} does not support default-branch URLs")


class GitHubAdapter(BaseGitForgeAdapter):
    """Adapter for github.com blob URLs."""

    _BLOB_RE = re.compile(r'^/(?P<owner>[^/]+)/(?P<repo>[^/]+)/blob/(?P<ref>[^/]+)/(?P<path>.+)$')

    @staticmethod
    def _headers() -> "dict[str, str]":
        """API request headers, with the GITHUB_TOKEN environment variable as bearer token if set."""
        headers = {"Accept": "application/vnd.github+json"}
        token = os.getenv(GITHUB_TOKEN_ENV_VAR)
        if token:
            headers["Authorization"] = f"Bearer {token}"
        return headers

    def _branch_head(self, owner: str, repo: str, ref: str, cache: UrlCache) -> str:
        """The commit SHA `ref` points to, cached for BRANCH_HEAD_TTL_SECONDS; the last known SHA if the API fails."""
        api_url = f"https://api.github.com/repos/{owner}/{repo}/commits/{ref}"
        return _cached_or_fetched(
            cache,
            api_url,
            lambda: _forge_get(api_url, cache, headers=self._headers()).json()["sha"],
            max_age_seconds=BRANCH_HEAD_TTL_SECONDS,
        )

    def matches(self, url: str) -> bool:
        parts = urlsplit(url)
        return parts.hostname == "github.com" and "/blob/" in parts.path

    def _parse(self, base_url: str) -> "re.Match[str]":
        parts = urlsplit(base_url)
        match = self._BLOB_RE.match(parts.path)
        if not match:
            raise ValueError(f"Not a recognized GitHub blob URL: {base_url}")
        return match

    def to_raw_url(self, url: str) -> str:
        m = self._parse(url)
        return (
            f"https://raw.githubusercontent.com/{m['owner']}/{m['repo']}/"
            f"{m['ref']}/{m['path']}"
        )

    def resolve_ref_to_sha(self, url: str, cache: UrlCache) -> str:
        base_url, _, fragment = url.partition("#")
        m = self._parse(base_url)
        ref = m['ref']
        if _SHA_RE.match(ref):
            return url
        sha = self._branch_head(m['owner'], m['repo'], ref, cache)
        resolved = f"https://github.com/{m['owner']}/{m['repo']}/blob/{sha}/{m['path']}"
        return f"{resolved}#{fragment}" if fragment else resolved

    def strip_ref(self, url: str) -> str:
        base_url, _, _ = url.partition("#")
        m = self._parse(base_url)
        return f"https://github.com/{m['owner']}/{m['repo']}/blob/_/{m['path']}"

    def is_sha_pinned(self, url: str) -> bool:
        base_url, _, _ = url.partition("#")
        m = self._parse(base_url)
        return bool(_SHA_RE.match(m['ref']))

    _RAW_RE = re.compile(r'^/(?P<owner>[^/]+)/(?P<repo>[^/]+)/(?P<ref>[^/]+)/(?P<path>.+)$')

    def _parse_any(self, base_url: str) -> "re.Match[str]":
        """Parse either a github.com blob URL or a raw.githubusercontent.com URL into the same named groups."""
        parts = urlsplit(base_url)
        if parts.hostname == "github.com" and "/blob/" in parts.path:
            return self._parse(base_url)
        if parts.hostname == "raw.githubusercontent.com":
            match = self._RAW_RE.match(parts.path)
            if not match:
                raise ValueError(f"Not a recognized raw.githubusercontent.com URL: {base_url}")
            return match
        raise ValueError(f"Not a recognized GitHub URL: {base_url}")

    def _default_branch(self, owner: str, repo: str, cache: UrlCache) -> str:
        api_url = f"https://api.github.com/repos/{owner}/{repo}"
        # Cached under a key distinct from api_url itself: resolve_ref_to_sha()
        # caches "{api_url}/commits/{ref}", which would make cache_root/.../{repo}
        # a directory - colliding with the file get_cache_info() would derive
        # for api_url here (same path, one segment shorter).
        cache_key = f"{api_url}/_default_branch"
        return _cached_or_fetched(
            cache, cache_key, lambda: _forge_get(api_url, cache, headers=self._headers()).json()["default_branch"]
        )

    def build_propose_change_url(self, url: str, text: str, cache: UrlCache) -> "ProposeChangeTarget | None":
        base_url, _, _ = url.partition("#")
        try:
            m = self._parse_any(base_url)
        except ValueError:
            return None
        owner, repo, ref, path = m['owner'], m['repo'], m['ref'], m['path']
        branch = ref if not _SHA_RE.match(ref) else self._default_branch(owner, repo, cache)

        # /edit/, not /new/: this feature always targets a resource that
        # already exists upstream (an override is layered on top of one).
        # /new/{branch}?filename={existing path} looks like it would work -
        # GitHub happily prefills the editor with `value` either way - but
        # it performs a create-blob operation on commit, which GitHub
        # rejects with "A file with the same name already exists" for a
        # path that's already there. /edit/{branch}/{path} is the route
        # GitHub's own UI uses for editing an existing file and correctly
        # performs an update instead.
        edit_url = f"https://github.com/{owner}/{repo}/edit/{branch}/{path}"
        prefilled_url = f"{edit_url}?{urlencode({'value': text})}"
        if len(prefilled_url) <= _MAX_PROPOSE_URL_LENGTH:
            return ProposeChangeTarget(url=prefilled_url, content_prefilled=True)

        return ProposeChangeTarget(url=edit_url, content_prefilled=False)

    def parse_repo_path(self, url: str) -> "tuple[str, str] | None":
        base_url, _, _ = url.partition("#")
        try:
            m = self._parse_any(base_url)
        except ValueError:
            return None
        return f"{m['owner']}/{m['repo']}", m['path']

    def list_file_commits(self, url: str, cache: UrlCache, limit: int = 20) -> "list[str]":
        base_url, _, _ = url.partition("#")
        m = self._parse_any(base_url)
        owner, repo, ref, path = m['owner'], m['repo'], m['ref'], m['path']
        if _SHA_RE.match(ref):
            ref = self._default_branch(owner, repo, cache)
        head = self._branch_head(owner, repo, ref, cache)
        api_url = f"https://api.github.com/repos/{owner}/{repo}"
        # Keyed by the branch head, not the branch: a listing never changes
        # for a given head, so it is fetched again only after the branch
        # moved. Distinct from the "/commits/{ref}" and "/_default_branch"
        # keys above, so the cache path never doubles as both a file and a
        # directory.
        cache_key = f"{api_url}/_file_commits/{head}/{path}"
        cached = cache.get_text(cache_key, ignore_ttl=True)
        if cached is not None:
            return _full_shas(json.loads(cached))
        response = _forge_get(
            f"{api_url}/commits",
            cache,
            headers=self._headers(),
            params={"path": path, "sha": head, "per_page": limit},
        )
        shas = _full_shas([commit["sha"] for commit in response.json()])
        cache.set_text(cache_key, json.dumps(shas))
        return shas

    def url_at_commit(self, url: str, sha: str) -> str:
        base_url, _, fragment = url.partition("#")
        m = self._parse(base_url)
        resolved = f"https://github.com/{m['owner']}/{m['repo']}/blob/{sha}/{m['path']}"
        return f"{resolved}#{fragment}" if fragment else resolved

    def default_branch(self, url: str, cache: UrlCache) -> str:
        m = self._parse_any(url.partition("#")[0])
        return self._default_branch(m['owner'], m['repo'], cache)

    def url_at_default_branch(self, url: str, cache: UrlCache) -> str:
        return self.url_at_commit(url, self.default_branch(url, cache))


class GitLabAdapter(BaseGitForgeAdapter):
    """Adapter for GitLab blob URLs (gitlab.com and self-hosted instances)."""

    _MARKER = "/-/blob/"

    def matches(self, url: str) -> bool:
        return self._MARKER in urlsplit(url).path

    def _split(self, base_url: str) -> "tuple[str, str, str, str]":
        """Returns (origin, project_path, ref, file_path)."""
        parts = urlsplit(base_url)
        project_path, _, rest = parts.path.partition(self._MARKER)
        ref, _, file_path = rest.partition("/")
        origin = f"{parts.scheme}://{parts.netloc}"
        return origin, project_path.strip("/"), ref, file_path

    def _branch_head(self, origin: str, project_path: str, ref: str, cache: UrlCache) -> str:
        """The commit SHA `ref` points to, cached for BRANCH_HEAD_TTL_SECONDS; the last known SHA if the API fails."""
        encoded_project = quote(project_path, safe="")
        api_url = f"{origin}/api/v4/projects/{encoded_project}/repository/commits/{ref}"
        return _cached_or_fetched(
            cache, api_url, lambda: _forge_get(api_url, cache).json()["id"], max_age_seconds=BRANCH_HEAD_TTL_SECONDS
        )

    def to_raw_url(self, url: str) -> str:
        origin, project_path, ref, file_path = self._split(url)
        return f"{origin}/{project_path}/-/raw/{ref}/{file_path}"

    def resolve_ref_to_sha(self, url: str, cache: UrlCache) -> str:
        base_url, _, fragment = url.partition("#")
        origin, project_path, ref, file_path = self._split(base_url)
        if _SHA_RE.match(ref):
            return url
        sha = self._branch_head(origin, project_path, ref, cache)
        resolved = f"{origin}/{project_path}/-/blob/{sha}/{file_path}"
        return f"{resolved}#{fragment}" if fragment else resolved

    def strip_ref(self, url: str) -> str:
        base_url, _, _ = url.partition("#")
        origin, project_path, _ref, file_path = self._split(base_url)
        return f"{origin}/{project_path}/-/blob/_/{file_path}"

    def is_sha_pinned(self, url: str) -> bool:
        base_url, _, _ = url.partition("#")
        _origin, _project_path, ref, _file_path = self._split(base_url)
        return bool(_SHA_RE.match(ref))

    _RAW_MARKER = "/-/raw/"

    def _split_any(self, base_url: str) -> "tuple[str, str, str, str]":
        """Like _split(), but also recognizes a `/-/raw/` (rather than only `/-/blob/`) URL shape."""
        parts = urlsplit(base_url)
        for marker in (self._MARKER, self._RAW_MARKER):
            if marker in parts.path:
                project_path, _, rest = parts.path.partition(marker)
                ref, _, file_path = rest.partition("/")
                origin = f"{parts.scheme}://{parts.netloc}"
                return origin, project_path.strip("/"), ref, file_path
        raise ValueError(f"Not a recognized GitLab URL: {base_url}")

    def _default_branch(self, origin: str, project_path: str, cache: UrlCache) -> str:
        encoded_project = quote(project_path, safe="")
        api_url = f"{origin}/api/v4/projects/{encoded_project}"
        # Cached under a key distinct from api_url itself: resolve_ref_to_sha()
        # caches "{api_url}/repository/commits/{ref}", which would make
        # cache_root/.../{encoded_project} a directory - colliding with the
        # file get_cache_info() would derive for api_url here.
        cache_key = f"{api_url}/_default_branch"
        return _cached_or_fetched(cache, cache_key, lambda: _forge_get(api_url, cache).json()["default_branch"])

    def build_propose_change_url(self, url: str, text: str, cache: UrlCache) -> "ProposeChangeTarget | None":
        base_url, _, _ = url.partition("#")
        try:
            origin, project_path, ref, file_path = self._split_any(base_url)
        except ValueError:
            return None
        branch = ref if not _SHA_RE.match(ref) else self._default_branch(origin, project_path, cache)
        edit_url = f"{origin}/{project_path}/-/edit/{branch}/{file_path}"
        return ProposeChangeTarget(url=edit_url, content_prefilled=False)

    def parse_repo_path(self, url: str) -> "tuple[str, str] | None":
        base_url, _, _ = url.partition("#")
        try:
            origin, project_path, _ref, file_path = self._split_any(base_url)
        except ValueError:
            return None
        return f"{origin}/{project_path}", file_path

    def list_file_commits(self, url: str, cache: UrlCache, limit: int = 20) -> "list[str]":
        base_url, _, _ = url.partition("#")
        origin, project_path, ref, file_path = self._split_any(base_url)
        if _SHA_RE.match(ref):
            ref = self._default_branch(origin, project_path, cache)
        head = self._branch_head(origin, project_path, ref, cache)
        api_url = f"{origin}/api/v4/projects/{quote(project_path, safe='')}"
        # Keyed by the branch head, see GitHubAdapter.list_file_commits().
        # Distinct from the "/repository/commits/{ref}" and "/_default_branch"
        # keys above, so the cache path never doubles as both a file and a directory.
        cache_key = f"{api_url}/_file_commits/{head}/{file_path}"
        cached = cache.get_text(cache_key, ignore_ttl=True)
        if cached is not None:
            return _full_shas(json.loads(cached))
        response = _forge_get(
            f"{api_url}/repository/commits",
            cache,
            params={"path": file_path, "ref_name": head, "per_page": limit},
        )
        shas = _full_shas([commit["id"] for commit in response.json()])
        cache.set_text(cache_key, json.dumps(shas))
        return shas

    def url_at_commit(self, url: str, sha: str) -> str:
        base_url, _, fragment = url.partition("#")
        origin, project_path, _ref, file_path = self._split(base_url)
        resolved = f"{origin}/{project_path}/-/blob/{sha}/{file_path}"
        return f"{resolved}#{fragment}" if fragment else resolved

    def default_branch(self, url: str, cache: UrlCache) -> str:
        origin, project_path, _ref, _file_path = self._split_any(url.partition("#")[0])
        return self._default_branch(origin, project_path, cache)

    def url_at_default_branch(self, url: str, cache: UrlCache) -> str:
        return self.url_at_commit(url, self.default_branch(url, cache))


class GitForgeAdapterRegistry:
    """Registry of adapters, checked in registration order."""

    _instance: "GitForgeAdapterRegistry | None" = None

    def __init__(self):
        self._adapters: list[BaseGitForgeAdapter] = []

    @classmethod
    def get_instance(cls) -> "GitForgeAdapterRegistry":
        """Get the singleton registry instance, pre-populated with the built-in adapters."""
        if cls._instance is None:
            cls._instance = cls()
            _register_builtin_adapters(cls._instance)
        return cls._instance

    def register(self, adapter: BaseGitForgeAdapter) -> None:
        """Register an adapter. Called at module import for built-ins, or by a plugin for a custom one."""
        self._adapters.append(adapter)

    def get_adapter_for(self, url: str) -> "BaseGitForgeAdapter | None":
        """First registered adapter whose matches() returns True for `url`, else None."""
        for adapter in self._adapters:
            if adapter.matches(url):
                return adapter
        return None

    def all_adapters(self) -> "list[BaseGitForgeAdapter]":
        """Every registered adapter, in registration order - unlike get_adapter_for(), not filtered by matches()."""
        return list(self._adapters)


def _register_builtin_adapters(registry: GitForgeAdapterRegistry) -> None:
    registry.register(GitHubAdapter())
    registry.register(GitLabAdapter())
