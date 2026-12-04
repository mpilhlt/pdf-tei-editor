"""
Unit tests for the pluggable git-forge adapter registry.

@testCovers fastapi_app/lib/core/git_forge_adapters.py
"""

import os
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch
from urllib.parse import urlencode

import requests

from fastapi_app.lib.core.git_forge_adapters import (
    BaseGitForgeAdapter,
    ForgeRateLimitError,
    GitForgeAdapterRegistry,
    GitHubAdapter,
    GitLabAdapter,
)
from fastapi_app.lib.core.url_cache import BRANCH_HEAD_TTL_SECONDS, UrlCache, get_cache_info


# API requests must not depend on a GITHUB_TOKEN of the environment running the tests
_env_without_token = patch.dict(os.environ, {k: v for k, v in os.environ.items() if k != "GITHUB_TOKEN"}, clear=True)


def setUpModule():
    _env_without_token.start()


def tearDownModule():
    _env_without_token.stop()


class _AlwaysMatchesAdapter(BaseGitForgeAdapter):
    def matches(self, url: str) -> bool:
        return True

    def to_raw_url(self, url: str) -> str:
        return "raw:" + url

    def resolve_ref_to_sha(self, url: str, cache) -> str:
        return "sha:" + url

    def strip_ref(self, url: str) -> str:
        return "stripped:" + url

    def is_sha_pinned(self, url: str) -> bool:
        return False

    def build_propose_change_url(self, url: str, text: str, cache):
        return None

    def parse_repo_path(self, url: str):
        return None


class _NeverMatchesAdapter(BaseGitForgeAdapter):
    def matches(self, url: str) -> bool:
        return False

    def to_raw_url(self, url: str) -> str:
        raise AssertionError("should not be called")

    def resolve_ref_to_sha(self, url: str, cache) -> str:
        raise AssertionError("should not be called")

    def strip_ref(self, url: str) -> str:
        raise AssertionError("should not be called")

    def is_sha_pinned(self, url: str) -> bool:
        raise AssertionError("should not be called")

    def build_propose_change_url(self, url: str, text: str, cache):
        raise AssertionError("should not be called")

    def parse_repo_path(self, url: str):
        raise AssertionError("should not be called")


class TestOptionalHistoryMethods(unittest.TestCase):
    def test_adapter_without_history_methods_instantiates_and_raises_not_implemented(self):
        adapter = _AlwaysMatchesAdapter()
        with self.assertRaises(NotImplementedError):
            adapter.list_file_commits("https://x", MagicMock())
        with self.assertRaises(NotImplementedError):
            adapter.url_at_commit("https://x", "a" * 40)


class TestGitForgeAdapterRegistry(unittest.TestCase):
    def test_returns_none_when_no_adapter_registered(self):
        registry = GitForgeAdapterRegistry()
        self.assertIsNone(registry.get_adapter_for("https://example.com/x"))

    def test_returns_first_matching_adapter(self):
        registry = GitForgeAdapterRegistry()
        never = _NeverMatchesAdapter()
        always = _AlwaysMatchesAdapter()
        registry.register(never)
        registry.register(always)
        self.assertIs(registry.get_adapter_for("https://example.com/x"), always)

    def test_returns_none_when_nothing_matches(self):
        registry = GitForgeAdapterRegistry()
        registry.register(_NeverMatchesAdapter())
        self.assertIsNone(registry.get_adapter_for("https://example.com/x"))

    def test_get_instance_is_a_singleton(self):
        self.assertIs(GitForgeAdapterRegistry.get_instance(), GitForgeAdapterRegistry.get_instance())

    def test_get_instance_has_builtin_github_and_gitlab_adapters(self):
        adapter_types = [type(a) for a in GitForgeAdapterRegistry.get_instance()._adapters]
        self.assertIn(GitHubAdapter, adapter_types)
        self.assertIn(GitLabAdapter, adapter_types)


class TestGitForgeAdapterRegistryAllAdapters(unittest.TestCase):
    def test_all_adapters_returns_every_registered_adapter_in_order(self):
        registry = GitForgeAdapterRegistry()
        never = _NeverMatchesAdapter()
        always = _AlwaysMatchesAdapter()
        registry.register(never)
        registry.register(always)
        self.assertEqual(registry.all_adapters(), [never, always])


class TestGitHubAdapter(unittest.TestCase):
    def setUp(self):
        self.adapter = GitHubAdapter()

    def test_matches_github_blob_url(self):
        self.assertTrue(self.adapter.matches("https://github.com/mpilhlt/fossil/blob/main/docs/guidelines.md"))

    def test_does_not_match_non_github_url(self):
        self.assertFalse(self.adapter.matches("https://gitlab.com/mpilhlt/fossil/-/blob/main/docs/guidelines.md"))

    def test_does_not_match_github_non_blob_url(self):
        self.assertFalse(self.adapter.matches("https://github.com/mpilhlt/fossil"))

    def test_to_raw_url(self):
        raw = self.adapter.to_raw_url("https://github.com/mpilhlt/fossil/blob/main/docs/guidelines.md")
        self.assertEqual(raw, "https://raw.githubusercontent.com/mpilhlt/fossil/main/docs/guidelines.md")

    def test_resolve_ref_to_sha_returns_unchanged_when_already_a_sha(self):
        cache = MagicMock()
        sha = "a" * 40
        url = f"https://github.com/mpilhlt/fossil/blob/{sha}/docs/guidelines.md#L1-L5"
        self.assertEqual(self.adapter.resolve_ref_to_sha(url, cache), url)
        cache.get_text.assert_not_called()

    @patch("fastapi_app.lib.core.git_forge_adapters.requests.get")
    def test_resolve_ref_to_sha_resolves_branch_via_api(self, mock_get):
        cache = MagicMock()
        cache.get_text.return_value = None
        mock_response = MagicMock()
        mock_response.json.return_value = {"sha": "b" * 40}
        mock_get.return_value = mock_response

        url = "https://github.com/mpilhlt/fossil/blob/main/docs/guidelines.md#L1-L5"
        resolved = self.adapter.resolve_ref_to_sha(url, cache)

        mock_get.assert_called_once_with(
            "https://api.github.com/repos/mpilhlt/fossil/commits/main",
            params=None,
            headers={"Accept": "application/vnd.github+json"},
            timeout=10,
        )
        self.assertEqual(resolved, f"https://github.com/mpilhlt/fossil/blob/{'b' * 40}/docs/guidelines.md#L1-L5")
        cache.set_text.assert_called_once_with(
            "https://api.github.com/repos/mpilhlt/fossil/commits/main", "b" * 40
        )

    @patch("fastapi_app.lib.core.git_forge_adapters.requests.get")
    def test_resolve_ref_to_sha_uses_cache_when_available(self, mock_get):
        cache = MagicMock()
        cache.get_text.return_value = "c" * 40

        url = "https://github.com/mpilhlt/fossil/blob/main/docs/guidelines.md"
        resolved = self.adapter.resolve_ref_to_sha(url, cache)

        mock_get.assert_not_called()
        self.assertEqual(resolved, f"https://github.com/mpilhlt/fossil/blob/{'c' * 40}/docs/guidelines.md")

    @patch("fastapi_app.lib.core.git_forge_adapters.requests.get")
    def test_resolve_ref_to_sha_resolves_a_branch_head_older_than_the_branch_head_ttl_anew(self, mock_get):
        # A branch head cached before an upstream merge must not outlive
        # BRANCH_HEAD_TTL_SECONDS, though the cache's own TTL is longer
        with tempfile.TemporaryDirectory() as tmp:
            cache = UrlCache(Path(tmp), ttl_seconds=3600)
            api_url = "https://api.github.com/repos/mpilhlt/fossil/commits/main"
            cache.set_text(api_url, "c" * 40)
            cache_file = get_cache_info(api_url, Path(tmp))[1]
            old = time.time() - BRANCH_HEAD_TTL_SECONDS - 10
            os.utime(cache_file, (old, old))
            mock_get.return_value.json.return_value = {"sha": "d" * 40}

            resolved = self.adapter.resolve_ref_to_sha("https://github.com/mpilhlt/fossil/blob/main/docs/guidelines.md", cache)

        mock_get.assert_called_once()
        self.assertEqual(resolved, f"https://github.com/mpilhlt/fossil/blob/{'d' * 40}/docs/guidelines.md")


class TestGitLabAdapter(unittest.TestCase):
    def setUp(self):
        self.adapter = GitLabAdapter()

    def test_matches_gitlab_com_blob_url(self):
        self.assertTrue(self.adapter.matches("https://gitlab.com/group/project/-/blob/main/docs/guide.md"))

    def test_matches_self_hosted_gitlab_blob_url(self):
        self.assertTrue(self.adapter.matches("https://gitlab.example.org/group/sub/project/-/blob/main/docs/guide.md"))

    def test_does_not_match_github_url(self):
        self.assertFalse(self.adapter.matches("https://github.com/mpilhlt/fossil/blob/main/docs/guidelines.md"))

    def test_to_raw_url(self):
        raw = self.adapter.to_raw_url("https://gitlab.com/group/project/-/blob/main/docs/guide.md")
        self.assertEqual(raw, "https://gitlab.com/group/project/-/raw/main/docs/guide.md")

    def test_to_raw_url_preserves_nested_group_path(self):
        raw = self.adapter.to_raw_url("https://gitlab.com/group/subgroup/project/-/blob/main/docs/guide.md")
        self.assertEqual(raw, "https://gitlab.com/group/subgroup/project/-/raw/main/docs/guide.md")

    def test_resolve_ref_to_sha_returns_unchanged_when_already_a_sha(self):
        cache = MagicMock()
        sha = "a" * 40
        url = f"https://gitlab.com/group/project/-/blob/{sha}/docs/guide.md#L1-5"
        self.assertEqual(self.adapter.resolve_ref_to_sha(url, cache), url)
        cache.get_text.assert_not_called()

    @patch("fastapi_app.lib.core.git_forge_adapters.requests.get")
    def test_resolve_ref_to_sha_resolves_branch_via_api(self, mock_get):
        cache = MagicMock()
        cache.get_text.return_value = None
        mock_response = MagicMock()
        mock_response.json.return_value = {"id": "b" * 40}
        mock_get.return_value = mock_response

        url = "https://gitlab.com/group/project/-/blob/main/docs/guide.md#L1-5"
        resolved = self.adapter.resolve_ref_to_sha(url, cache)

        mock_get.assert_called_once_with(
            "https://gitlab.com/api/v4/projects/group%2Fproject/repository/commits/main",
            params=None,
            headers=None,
            timeout=10,
        )
        self.assertEqual(resolved, f"https://gitlab.com/group/project/-/blob/{'b' * 40}/docs/guide.md#L1-5")
        cache.set_text.assert_called_once_with(
            "https://gitlab.com/api/v4/projects/group%2Fproject/repository/commits/main", "b" * 40
        )


class TestGitHubAdapterStripRef(unittest.TestCase):
    def setUp(self):
        self.adapter = GitHubAdapter()

    def test_sha_and_branch_urls_normalize_to_the_same_key(self):
        sha_url = "https://github.com/mpilhlt/pdf-tei-editor/blob/abc123def456/rules.md"
        branch_url = "https://github.com/mpilhlt/pdf-tei-editor/blob/main/rules.md"
        self.assertEqual(self.adapter.strip_ref(sha_url), self.adapter.strip_ref(branch_url))

    def test_strip_ref_keeps_owner_repo_and_path(self):
        url = "https://github.com/mpilhlt/pdf-tei-editor/blob/main/docs/rules.md"
        stripped = self.adapter.strip_ref(url)
        self.assertIn("mpilhlt/pdf-tei-editor", stripped)
        self.assertIn("docs/rules.md", stripped)
        self.assertNotIn("/main/", stripped)


class TestGitLabAdapterStripRef(unittest.TestCase):
    def setUp(self):
        self.adapter = GitLabAdapter()

    def test_sha_and_branch_urls_normalize_to_the_same_key(self):
        sha_url = "https://gitlab.com/group/project/-/blob/abc123/rules.md"
        branch_url = "https://gitlab.com/group/project/-/blob/main/rules.md"
        self.assertEqual(self.adapter.strip_ref(sha_url), self.adapter.strip_ref(branch_url))


class TestGitHubAdapterIsShaPinned(unittest.TestCase):
    def setUp(self):
        self.adapter = GitHubAdapter()

    def test_branch_ref_is_not_pinned(self):
        url = "https://github.com/mpilhlt/fossil/blob/main/docs/guidelines.md"
        self.assertFalse(self.adapter.is_sha_pinned(url))

    def test_sha_ref_is_pinned(self):
        url = f"https://github.com/mpilhlt/fossil/blob/{'a' * 40}/docs/guidelines.md"
        self.assertTrue(self.adapter.is_sha_pinned(url))

    def test_fragment_is_ignored(self):
        url = f"https://github.com/mpilhlt/fossil/blob/{'a' * 40}/docs/guidelines.md#L1-L5"
        self.assertTrue(self.adapter.is_sha_pinned(url))


class TestGitLabAdapterIsShaPinned(unittest.TestCase):
    def setUp(self):
        self.adapter = GitLabAdapter()

    def test_branch_ref_is_not_pinned(self):
        url = "https://gitlab.com/group/project/-/blob/main/docs/guidelines.md"
        self.assertFalse(self.adapter.is_sha_pinned(url))

    def test_sha_ref_is_pinned(self):
        url = f"https://gitlab.com/group/project/-/blob/{'b' * 40}/docs/guidelines.md"
        self.assertTrue(self.adapter.is_sha_pinned(url))


class TestGitHubAdapterBuildProposeChangeUrl(unittest.TestCase):
    def setUp(self):
        self.adapter = GitHubAdapter()
        self.cache = MagicMock()

    def test_builds_prefilled_url_from_blob_url_with_branch_ref(self):
        url = "https://github.com/mpilhlt/fossil/blob/main/docs/guidelines.md"
        target = self.adapter.build_propose_change_url(url, "new content", self.cache)
        expected_query = urlencode({"value": "new content"})
        self.assertEqual(target.url, f"https://github.com/mpilhlt/fossil/edit/main/docs/guidelines.md?{expected_query}")
        self.assertTrue(target.content_prefilled)
        self.cache.get_text.assert_not_called()

    def test_builds_prefilled_url_from_raw_url(self):
        url = "https://raw.githubusercontent.com/mpilhlt/fossil/main/docs/guidelines.md"
        target = self.adapter.build_propose_change_url(url, "new content", self.cache)
        expected_query = urlencode({"value": "new content"})
        self.assertEqual(target.url, f"https://github.com/mpilhlt/fossil/edit/main/docs/guidelines.md?{expected_query}")
        self.assertTrue(target.content_prefilled)

    @patch("fastapi_app.lib.core.git_forge_adapters.requests.get")
    def test_resolves_sha_pinned_ref_to_default_branch_via_api(self, mock_get):
        self.cache.get_text.return_value = None
        mock_response = MagicMock()
        mock_response.json.return_value = {"default_branch": "main"}
        mock_get.return_value = mock_response

        url = f"https://github.com/mpilhlt/fossil/blob/{'a' * 40}/docs/guidelines.md"
        target = self.adapter.build_propose_change_url(url, "text", self.cache)

        mock_get.assert_called_once_with(
            "https://api.github.com/repos/mpilhlt/fossil",
            params=None,
            headers={"Accept": "application/vnd.github+json"},
            timeout=10,
        )
        self.assertIn("/edit/main/docs/guidelines.md?", target.url)
        self.cache.set_text.assert_called_once_with(
            "https://api.github.com/repos/mpilhlt/fossil/_default_branch", "main"
        )

    @patch("fastapi_app.lib.core.git_forge_adapters.requests.get")
    def test_uses_cached_default_branch(self, mock_get):
        self.cache.get_text.return_value = "develop"
        url = f"https://github.com/mpilhlt/fossil/blob/{'a' * 40}/docs/guidelines.md"
        target = self.adapter.build_propose_change_url(url, "text", self.cache)
        mock_get.assert_not_called()
        self.assertIn("/edit/develop/docs/guidelines.md?", target.url)

    def test_falls_back_to_unprefilled_when_url_too_long(self):
        url = "https://github.com/mpilhlt/fossil/blob/main/docs/guidelines.md"
        huge_text = "x" * 8000
        target = self.adapter.build_propose_change_url(url, huge_text, self.cache)
        self.assertFalse(target.content_prefilled)
        self.assertEqual(target.url, "https://github.com/mpilhlt/fossil/edit/main/docs/guidelines.md")

    def test_returns_none_for_unrecognized_host(self):
        target = self.adapter.build_propose_change_url("https://example.com/docs/guidelines.md", "text", self.cache)
        self.assertIsNone(target)


class TestGitLabAdapterBuildProposeChangeUrl(unittest.TestCase):
    def setUp(self):
        self.adapter = GitLabAdapter()
        self.cache = MagicMock()

    def test_builds_edit_url_from_blob_url(self):
        url = "https://gitlab.com/group/project/-/blob/main/docs/guide.md"
        target = self.adapter.build_propose_change_url(url, "new content", self.cache)
        self.assertEqual(target.url, "https://gitlab.com/group/project/-/edit/main/docs/guide.md")
        self.assertFalse(target.content_prefilled)

    def test_builds_edit_url_from_raw_url(self):
        url = "https://gitlab.com/group/project/-/raw/main/docs/guide.md"
        target = self.adapter.build_propose_change_url(url, "new content", self.cache)
        self.assertEqual(target.url, "https://gitlab.com/group/project/-/edit/main/docs/guide.md")
        self.assertFalse(target.content_prefilled)

    @patch("fastapi_app.lib.core.git_forge_adapters.requests.get")
    def test_resolves_sha_pinned_ref_to_default_branch_via_api(self, mock_get):
        self.cache.get_text.return_value = None
        mock_response = MagicMock()
        mock_response.json.return_value = {"default_branch": "main"}
        mock_get.return_value = mock_response

        url = f"https://gitlab.com/group/project/-/blob/{'b' * 40}/docs/guide.md"
        target = self.adapter.build_propose_change_url(url, "text", self.cache)

        mock_get.assert_called_once_with("https://gitlab.com/api/v4/projects/group%2Fproject", params=None, headers=None, timeout=10)
        self.assertEqual(target.url, "https://gitlab.com/group/project/-/edit/main/docs/guide.md")
        self.cache.set_text.assert_called_once_with(
            "https://gitlab.com/api/v4/projects/group%2Fproject/_default_branch", "main"
        )

    def test_returns_none_for_unrecognized_host(self):
        target = self.adapter.build_propose_change_url("https://example.com/docs/guide.md", "text", self.cache)
        self.assertIsNone(target)


class TestGitHubAdapterParseRepoPath(unittest.TestCase):
    def setUp(self):
        self.adapter = GitHubAdapter()

    def test_parses_blob_url(self):
        self.assertEqual(
            self.adapter.parse_repo_path("https://github.com/mpilhlt/fossil/blob/main/docs/guide.md"),
            ("mpilhlt/fossil", "docs/guide.md"),
        )

    def test_parses_raw_url(self):
        self.assertEqual(
            self.adapter.parse_repo_path("https://raw.githubusercontent.com/mpilhlt/fossil/main/docs/guide.md"),
            ("mpilhlt/fossil", "docs/guide.md"),
        )

    def test_same_repo_id_regardless_of_ref(self):
        blob_id, _ = self.adapter.parse_repo_path("https://github.com/mpilhlt/fossil/blob/main/a.md")
        raw_id, _ = self.adapter.parse_repo_path(f"https://raw.githubusercontent.com/mpilhlt/fossil/{'a' * 40}/b.md")
        self.assertEqual(blob_id, raw_id)

    def test_returns_none_for_unrecognized_host(self):
        self.assertIsNone(self.adapter.parse_repo_path("https://example.com/docs/guide.md"))


class TestGitLabAdapterParseRepoPath(unittest.TestCase):
    def setUp(self):
        self.adapter = GitLabAdapter()

    def test_parses_blob_url(self):
        self.assertEqual(
            self.adapter.parse_repo_path("https://gitlab.com/group/project/-/blob/main/docs/guide.md"),
            ("https://gitlab.com/group/project", "docs/guide.md"),
        )

    def test_parses_raw_url(self):
        self.assertEqual(
            self.adapter.parse_repo_path("https://gitlab.com/group/project/-/raw/main/docs/guide.md"),
            ("https://gitlab.com/group/project", "docs/guide.md"),
        )

    def test_returns_none_for_unrecognized_host(self):
        self.assertIsNone(self.adapter.parse_repo_path("https://example.com/docs/guide.md"))


class TestDefaultBranchCacheKeyDoesNotCollideWithCommitsCache(unittest.TestCase):
    """
    Regression test: a prior resolve_ref_to_sha() call caches its result under
    "{api_url}/commits/{ref}" (GitHub) or "{api_url}/repository/commits/{ref}"
    (GitLab), which makes cache_root/.../{repo} a directory. _default_branch()
    must not reuse that same path as its own cache file, or writing it raises
    IsADirectoryError.
    """

    @patch("fastapi_app.lib.core.git_forge_adapters.requests.get")
    def test_github(self, mock_get):
        with tempfile.TemporaryDirectory() as tmp:
            cache = UrlCache(Path(tmp))
            adapter = GitHubAdapter()

            commits_response = MagicMock()
            commits_response.json.return_value = {"sha": "a" * 40}
            mock_get.return_value = commits_response
            adapter.resolve_ref_to_sha(
                "https://github.com/mpilhlt/fossil/blob/main/docs/guidelines.md", cache
            )

            branch_response = MagicMock()
            branch_response.json.return_value = {"default_branch": "main"}
            mock_get.return_value = branch_response
            target = adapter.build_propose_change_url(
                f"https://github.com/mpilhlt/fossil/blob/{'b' * 40}/docs/guidelines.md",
                "text",
                cache,
            )

            self.assertIn("/edit/main/docs/guidelines.md?", target.url)

    @patch("fastapi_app.lib.core.git_forge_adapters.requests.get")
    def test_gitlab(self, mock_get):
        with tempfile.TemporaryDirectory() as tmp:
            cache = UrlCache(Path(tmp))
            adapter = GitLabAdapter()

            commits_response = MagicMock()
            commits_response.json.return_value = {"id": "a" * 40}
            mock_get.return_value = commits_response
            adapter.resolve_ref_to_sha(
                "https://gitlab.com/group/project/-/blob/main/docs/guide.md", cache
            )

            branch_response = MagicMock()
            branch_response.json.return_value = {"default_branch": "main"}
            mock_get.return_value = branch_response
            target = adapter.build_propose_change_url(
                f"https://gitlab.com/group/project/-/blob/{'b' * 40}/docs/guide.md",
                "text",
                cache,
            )

            self.assertEqual(target.url, "https://gitlab.com/group/project/-/edit/main/docs/guide.md")


def _json_response(payload):
    response = MagicMock()
    response.status_code = 200
    response.headers = {}
    response.json.return_value = payload
    return response


def _rate_limited_response(status_code=429, headers=None):
    response = MagicMock()
    response.status_code = status_code
    response.headers = headers if headers is not None else {}
    response.raise_for_status.side_effect = requests.HTTPError(f"{status_code} Client Error")
    return response


def _age(cache_root, key, seconds):
    """Backdate the cache entry of `key` by `seconds`."""
    cache_file = get_cache_info(key, cache_root)[1]
    old = time.time() - seconds
    os.utime(cache_file, (old, old))


class TestForgeRateLimits(unittest.TestCase):
    def setUp(self):
        self.adapter = GitHubAdapter()
        self.url = "https://github.com/mpilhlt/fossil/blob/main/docs/guide.md"
        self.head_key = "https://api.github.com/repos/mpilhlt/fossil/commits/main"

    @patch("fastapi_app.lib.core.git_forge_adapters.requests.get")
    def test_rate_limit_falls_back_to_last_known_sha(self, mock_get):
        with tempfile.TemporaryDirectory() as tmp:
            cache = UrlCache(Path(tmp))
            cache.set_text(self.head_key, "c" * 40)
            _age(Path(tmp), self.head_key, BRANCH_HEAD_TTL_SECONDS + 10)
            mock_get.return_value = _rate_limited_response()
            with self.assertLogs("fastapi_app.lib.core.git_forge_adapters", "WARNING"):
                resolved = self.adapter.resolve_ref_to_sha(self.url, cache)
        self.assertEqual(resolved, f"https://github.com/mpilhlt/fossil/blob/{'c' * 40}/docs/guide.md")

    @patch("fastapi_app.lib.core.git_forge_adapters.requests.get")
    def test_rate_limit_without_known_sha_raises(self, mock_get):
        mock_get.return_value = _rate_limited_response()
        with tempfile.TemporaryDirectory() as tmp, self.assertLogs("fastapi_app.lib.core.git_forge_adapters", "WARNING"):
            with self.assertRaises(ForgeRateLimitError):
                self.adapter.resolve_ref_to_sha(self.url, UrlCache(Path(tmp)))

    @patch("fastapi_app.lib.core.git_forge_adapters.requests.get")
    def test_no_requests_until_retry_after_has_passed(self, mock_get):
        mock_get.return_value = _rate_limited_response(headers={"Retry-After": "300"})
        with tempfile.TemporaryDirectory() as tmp, self.assertLogs("fastapi_app.lib.core.git_forge_adapters", "WARNING"):
            cache = UrlCache(Path(tmp))
            for _ in range(3):
                with self.assertRaises(ForgeRateLimitError):
                    self.adapter.resolve_ref_to_sha(self.url, cache)
            # another worker sees the same pause through the cache directory
            with self.assertRaises(ForgeRateLimitError):
                GitHubAdapter().resolve_ref_to_sha(self.url, UrlCache(Path(tmp)))
            paused_until = float(cache.get_text("https://api.github.com/_rate_limited_until", ignore_ttl=True))
        self.assertEqual(mock_get.call_count, 1)
        self.assertAlmostEqual(paused_until, time.time() + 300, delta=5)

    @patch("fastapi_app.lib.core.git_forge_adapters.requests.get")
    def test_requests_resume_after_the_pause(self, mock_get):
        with tempfile.TemporaryDirectory() as tmp:
            cache = UrlCache(Path(tmp))
            cache.set_text("https://api.github.com/_rate_limited_until", str(time.time() - 1))
            mock_get.return_value = _json_response({"sha": "d" * 40})
            resolved = self.adapter.resolve_ref_to_sha(self.url, cache)
        self.assertEqual(resolved, f"https://github.com/mpilhlt/fossil/blob/{'d' * 40}/docs/guide.md")

    @patch("fastapi_app.lib.core.git_forge_adapters.requests.get")
    def test_github_403_with_no_remaining_requests_pauses_until_reset(self, mock_get):
        reset = time.time() + 1200
        mock_get.return_value = _rate_limited_response(403, {"X-RateLimit-Remaining": "0", "X-RateLimit-Reset": str(int(reset))})
        with tempfile.TemporaryDirectory() as tmp, self.assertLogs("fastapi_app.lib.core.git_forge_adapters", "WARNING"):
            cache = UrlCache(Path(tmp))
            with self.assertRaises(ForgeRateLimitError):
                self.adapter.resolve_ref_to_sha(self.url, cache)
            paused_until = float(cache.get_text("https://api.github.com/_rate_limited_until", ignore_ttl=True))
        self.assertAlmostEqual(paused_until, reset, delta=5)

    @patch("fastapi_app.lib.core.git_forge_adapters.requests.get")
    def test_other_403_is_a_plain_http_error(self, mock_get):
        mock_get.return_value = _rate_limited_response(403, {"X-RateLimit-Remaining": "42"})
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(requests.HTTPError) as ctx:
                self.adapter.resolve_ref_to_sha(self.url, UrlCache(Path(tmp)))
        self.assertNotIsInstance(ctx.exception, ForgeRateLimitError)

    @patch.dict(os.environ, {"GITHUB_TOKEN": "secret-token"})
    @patch("fastapi_app.lib.core.git_forge_adapters.requests.get")
    def test_github_token_is_sent_when_configured(self, mock_get):
        mock_get.return_value = _json_response({"sha": "d" * 40})
        with tempfile.TemporaryDirectory() as tmp:
            self.adapter.resolve_ref_to_sha(self.url, UrlCache(Path(tmp)))
        self.assertEqual(mock_get.call_args.kwargs["headers"]["Authorization"], "Bearer secret-token")

    @patch("fastapi_app.lib.core.git_forge_adapters.requests.get")
    def test_no_authorization_header_without_token(self, mock_get):
        mock_get.return_value = _json_response({"sha": "d" * 40})
        with tempfile.TemporaryDirectory() as tmp:
            self.adapter.resolve_ref_to_sha(self.url, UrlCache(Path(tmp)))
        self.assertNotIn("Authorization", mock_get.call_args.kwargs["headers"])


class TestGitHubAdapterFileHistory(unittest.TestCase):
    def setUp(self):
        self.adapter = GitHubAdapter()
        self.sha_url = f"https://github.com/mpilhlt/fossil/blob/{'b' * 40}/docs/guide.md"

    @patch("fastapi_app.lib.core.git_forge_adapters.requests.get")
    def test_lists_commits_at_branch_head_newest_first_and_caches(self, mock_get):
        mock_get.side_effect = [
            _json_response({"sha": "a" * 40}),
            _json_response([{"sha": "1" * 40}, {"sha": "2" * 40}]),
        ]
        with tempfile.TemporaryDirectory() as tmp:
            cache = UrlCache(Path(tmp))
            url = "https://github.com/mpilhlt/fossil/blob/main/docs/guide.md#L1"
            self.assertEqual(self.adapter.list_file_commits(url, cache, limit=7), ["1" * 40, "2" * 40])
            self.assertEqual(self.adapter.list_file_commits(url, cache, limit=7), ["1" * 40, "2" * 40])
        self.assertEqual(mock_get.call_count, 2)
        args, kwargs = mock_get.call_args
        self.assertEqual(args[0], "https://api.github.com/repos/mpilhlt/fossil/commits")
        self.assertEqual(kwargs["params"], {"path": "docs/guide.md", "sha": "a" * 40, "per_page": 7})
        self.assertEqual(kwargs["timeout"], 10)

    @patch("fastapi_app.lib.core.git_forge_adapters.requests.get")
    def test_listing_is_refetched_only_after_the_branch_moved(self, mock_get):
        with tempfile.TemporaryDirectory() as tmp:
            cache = UrlCache(Path(tmp))
            head_key = "https://api.github.com/repos/mpilhlt/fossil/commits/main"
            url = "https://github.com/mpilhlt/fossil/blob/main/docs/guide.md"
            mock_get.side_effect = [_json_response({"sha": "a" * 40}), _json_response([{"sha": "1" * 40}])]
            self.adapter.list_file_commits(url, cache)

            # the branch head expired but did not move: only the head is looked up
            _age(Path(tmp), head_key, BRANCH_HEAD_TTL_SECONDS + 10)
            mock_get.side_effect = [_json_response({"sha": "a" * 40})]
            self.assertEqual(self.adapter.list_file_commits(url, cache), ["1" * 40])

            # the branch moved: the listing is fetched at the new head
            _age(Path(tmp), head_key, BRANCH_HEAD_TTL_SECONDS + 10)
            mock_get.side_effect = [_json_response({"sha": "b" * 40}), _json_response([{"sha": "2" * 40}, {"sha": "1" * 40}])]
            self.assertEqual(self.adapter.list_file_commits(url, cache), ["2" * 40, "1" * 40])
        self.assertEqual(mock_get.call_count, 5)

    @patch("fastapi_app.lib.core.git_forge_adapters.requests.get")
    def test_sha_pinned_url_lists_from_default_branch(self, mock_get):
        mock_get.side_effect = [
            _json_response({"default_branch": "trunk"}),
            _json_response({"sha": "c" * 40}),
            _json_response([{"sha": "3" * 40}]),
        ]
        with tempfile.TemporaryDirectory() as tmp:
            result = self.adapter.list_file_commits(self.sha_url, UrlCache(Path(tmp)))
        self.assertEqual(result, ["3" * 40])
        self.assertEqual(mock_get.call_args_list[1].args[0], "https://api.github.com/repos/mpilhlt/fossil/commits/trunk")
        self.assertEqual(mock_get.call_args.kwargs["params"]["sha"], "c" * 40)

    def test_url_at_commit_branch_url(self):
        self.assertEqual(
            self.adapter.url_at_commit("https://github.com/mpilhlt/fossil/blob/main/docs/guide.md", "c" * 40),
            f"https://github.com/mpilhlt/fossil/blob/{'c' * 40}/docs/guide.md",
        )

    def test_url_at_commit_sha_url_keeps_fragment(self):
        self.assertEqual(
            self.adapter.url_at_commit(self.sha_url + "#L1-L5", "c" * 40),
            f"https://github.com/mpilhlt/fossil/blob/{'c' * 40}/docs/guide.md#L1-L5",
        )


class TestGitLabAdapterFileHistory(unittest.TestCase):
    def setUp(self):
        self.adapter = GitLabAdapter()
        self.sha_url = f"https://gitlab.com/group/project/-/blob/{'b' * 40}/docs/guide.md"

    @patch("fastapi_app.lib.core.git_forge_adapters.requests.get")
    def test_lists_commits_at_branch_head_newest_first_and_caches(self, mock_get):
        mock_get.side_effect = [
            _json_response({"id": "a" * 40}),
            _json_response([{"id": "1" * 40}, {"id": "2" * 40}]),
        ]
        with tempfile.TemporaryDirectory() as tmp:
            cache = UrlCache(Path(tmp))
            url = "https://gitlab.com/group/project/-/blob/main/docs/guide.md#L1"
            self.assertEqual(self.adapter.list_file_commits(url, cache, limit=7), ["1" * 40, "2" * 40])
            self.assertEqual(self.adapter.list_file_commits(url, cache, limit=7), ["1" * 40, "2" * 40])
        self.assertEqual(mock_get.call_count, 2)
        args, kwargs = mock_get.call_args
        self.assertEqual(args[0], "https://gitlab.com/api/v4/projects/group%2Fproject/repository/commits")
        self.assertEqual(kwargs["params"], {"path": "docs/guide.md", "ref_name": "a" * 40, "per_page": 7})
        self.assertEqual(kwargs["timeout"], 10)

    @patch("fastapi_app.lib.core.git_forge_adapters.requests.get")
    def test_sha_pinned_url_lists_from_default_branch(self, mock_get):
        mock_get.side_effect = [
            _json_response({"default_branch": "trunk"}),
            _json_response({"id": "c" * 40}),
            _json_response([{"id": "3" * 40}]),
        ]
        with tempfile.TemporaryDirectory() as tmp:
            result = self.adapter.list_file_commits(self.sha_url, UrlCache(Path(tmp)))
        self.assertEqual(result, ["3" * 40])
        self.assertEqual(mock_get.call_args_list[1].args[0], "https://gitlab.com/api/v4/projects/group%2Fproject/repository/commits/trunk")
        self.assertEqual(mock_get.call_args.kwargs["params"]["ref_name"], "c" * 40)

    @patch("fastapi_app.lib.core.git_forge_adapters.requests.get")
    def test_drops_non_sha_ids_before_caching_and_returning(self, mock_get):
        mock_get.side_effect = [
            _json_response({"id": "a" * 40}),
            _json_response([{"id": "1" * 40}, {"id": "../../evil"}, {"id": "ABC"}, {"id": 42}, {"id": "2" * 40}]),
        ]
        with tempfile.TemporaryDirectory() as tmp:
            cache = UrlCache(Path(tmp))
            url = "https://gitlab.example/group/project/-/blob/main/docs/guide.md"
            self.assertEqual(self.adapter.list_file_commits(url, cache), ["1" * 40, "2" * 40])
            self.assertEqual(self.adapter.list_file_commits(url, cache), ["1" * 40, "2" * 40])

    def test_drops_non_sha_ids_from_cached_listing(self):
        with tempfile.TemporaryDirectory() as tmp:
            cache = UrlCache(Path(tmp))
            cache.set_text("https://gitlab.com/api/v4/projects/group%2Fproject/repository/commits/main", "a" * 40)
            cache.set_text(
                f"https://gitlab.com/api/v4/projects/group%2Fproject/_file_commits/{'a' * 40}/docs/guide.md",
                '["' + "1" * 40 + '", "not-a-sha"]',
            )
            url = "https://gitlab.com/group/project/-/blob/main/docs/guide.md"
            self.assertEqual(self.adapter.list_file_commits(url, cache), ["1" * 40])

    def test_url_at_commit_branch_url(self):
        self.assertEqual(
            self.adapter.url_at_commit("https://gitlab.com/group/project/-/blob/main/docs/guide.md", "c" * 40),
            f"https://gitlab.com/group/project/-/blob/{'c' * 40}/docs/guide.md",
        )

    def test_url_at_commit_sha_url_keeps_fragment(self):
        self.assertEqual(
            self.adapter.url_at_commit(self.sha_url + "#L1-L5", "c" * 40),
            f"https://gitlab.com/group/project/-/blob/{'c' * 40}/docs/guide.md#L1-L5",
        )


class TestUrlAtDefaultBranch(unittest.TestCase):
    @patch("fastapi_app.lib.core.git_forge_adapters.requests.get")
    def test_github_sha_url_keeps_fragment(self, mock_get):
        mock_get.return_value = _json_response({"default_branch": "trunk"})
        url = f"https://github.com/mpilhlt/fossil/blob/{'b' * 40}/docs/guide.md#data-correction"
        adapter = GitHubAdapter()
        with tempfile.TemporaryDirectory() as tmp:
            cache = UrlCache(Path(tmp))
            self.assertEqual(
                adapter.url_at_default_branch(url, cache),
                "https://github.com/mpilhlt/fossil/blob/trunk/docs/guide.md#data-correction",
            )
            self.assertEqual(adapter.default_branch(url, cache), "trunk")
        self.assertEqual(mock_get.call_count, 1)
        self.assertEqual(mock_get.call_args.args[0], "https://api.github.com/repos/mpilhlt/fossil")

    @patch("fastapi_app.lib.core.git_forge_adapters.requests.get")
    def test_gitlab_sha_url_keeps_fragment(self, mock_get):
        mock_get.return_value = _json_response({"default_branch": "trunk"})
        url = f"https://gitlab.com/group/project/-/blob/{'b' * 40}/docs/guide.md#L1-5"
        adapter = GitLabAdapter()
        with tempfile.TemporaryDirectory() as tmp:
            cache = UrlCache(Path(tmp))
            self.assertEqual(
                adapter.url_at_default_branch(url, cache),
                "https://gitlab.com/group/project/-/blob/trunk/docs/guide.md#L1-5",
            )
            self.assertEqual(adapter.default_branch(url, cache), "trunk")
        self.assertEqual(mock_get.call_count, 1)
        self.assertEqual(mock_get.call_args.args[0], "https://gitlab.com/api/v4/projects/group%2Fproject")

    def test_adapter_without_support_raises_not_implemented(self):
        adapter = _AlwaysMatchesAdapter()
        with self.assertRaises(NotImplementedError):
            adapter.url_at_default_branch("https://x", MagicMock())
        with self.assertRaises(NotImplementedError):
            adapter.default_branch("https://x", MagicMock())
