"""
Tests for fastapi_app/lib/core/github_pull_request.py beyond the document rules: updating the branch of
an earlier proposal, reading files, the state of a pull request. The fake GitHub API is the one of the
document rules tests.

@testCovers fastapi_app/lib/core/github_pull_request.py
"""

import unittest
from unittest.mock import patch

from fastapi_app.lib.core.github_pull_request import (
    ChangedFile,
    GitHubError,
    PullRequestResult,
    default_branch,
    open_pull_request,
    pull_request_state,
    read_file,
)
from tests.unit.fastapi.test_doc_rules_github_pull_request import API, BASE_SHA, BRANCH, MODULE, REPO, TOKEN, FakeGitHub, _contents

FILES = [ChangedFile("locales/fr.json", '{"a": "b"}\n')]
PULL = "https://github.com/owner/repo/pull/9"


class UpdateExistingTest(unittest.TestCase):

    def _open(self, fake: FakeGitHub) -> PullRequestResult:
        with patch(f"{MODULE}.requests.request", side_effect=fake):
            return open_pull_request(TOKEN, REPO, "main", FILES, "Title 2", "Body 2", BRANCH, update_existing=True)

    def test_new_branch_when_none_exists(self):
        fake = FakeGitHub(push=True)
        fake.target_routes(REPO)
        result = self._open(fake)
        self.assertEqual(result, PullRequestResult(url="https://github.com/owner/repo/pull/7", number=7, branch=BRANCH, fork=None, updated=False))
        self.assertEqual(fake.body("POST", f"/repos/{REPO}/git/commits")["parents"], [BASE_SHA])

    def test_existing_branch_gets_a_merge_commit_and_its_pull_request_is_updated(self):
        fake = FakeGitHub(push=True)
        fake.route("GET", f"/repos/{REPO}/git/ref/heads/{BRANCH}", 200, {"object": {"sha": "old-head"}})
        fake.route("POST", f"/repos/{REPO}/git/trees", 201, {"sha": "tree-sha"})
        fake.route("POST", f"/repos/{REPO}/git/commits", 201, {"sha": "merge-sha"})
        fake.route("PATCH", f"/repos/{REPO}/git/refs/heads/{BRANCH}", 200, {})
        fake.calls.clear()
        head = f"owner%3A{BRANCH}"
        fake.routes[("GET", f"/repos/{REPO}/pulls?state=open&head={head}")] = []
        fake.route("GET", f"/repos/{REPO}/pulls?state=open&head={head}", 200, [{"number": 9, "html_url": PULL}])  # type: ignore[arg-type]
        fake.route("PATCH", f"/repos/{REPO}/pulls/9", 200, {})
        result = self._open(fake)
        self.assertEqual(result, PullRequestResult(url=PULL, number=9, branch=BRANCH, fork=None, updated=True))
        self.assertEqual(fake.body("POST", f"/repos/{REPO}/git/commits")["parents"], ["old-head", BASE_SHA])
        self.assertEqual(fake.body("PATCH", f"/repos/{REPO}/git/refs/heads/{BRANCH}"), {"sha": "merge-sha", "force": False})
        self.assertEqual(fake.body("PATCH", f"/repos/{REPO}/pulls/9"), {"title": "Title 2", "body": "Body 2"})
        self.assertNotIn(("POST", f"/repos/{REPO}/pulls"), [(m, p) for m, p, _ in fake.calls])

    def test_check_base_stops_before_writing(self):
        fake = FakeGitHub(push=True)
        fake.target_routes(REPO)

        def refuse(base_sha: str) -> None:
            raise GitHubError(409, "changed")

        with patch(f"{MODULE}.requests.request", side_effect=fake), self.assertRaises(GitHubError):
            open_pull_request(TOKEN, REPO, "main", FILES, "T", "B", BRANCH, check_base=refuse)
        self.assertFalse([call for call in fake.calls if call[0] == "POST"])


class ReadTest(unittest.TestCase):

    def test_read_file_default_branch_and_state(self):
        fake = FakeGitHub()
        fake.route("GET", f"/repos/{REPO}/contents/locales/fr.json?ref=devel", 200, _contents("{}\n"))
        fake.set_route("GET", f"/repos/{REPO}", 200, {"default_branch": "main"})
        fake.route("GET", f"/repos/{REPO}/pulls/3", 200, {"state": "closed", "merged": True})
        fake.route("GET", f"/repos/{REPO}/pulls/4", 200, {"state": "closed", "merged": False})
        fake.route("GET", f"/repos/{REPO}/pulls/5", 200, {"state": "open"})
        with patch(f"{MODULE}.requests.request", side_effect=fake):
            self.assertEqual(read_file(TOKEN, REPO, "devel", "locales/fr.json"), "{}\n")
            self.assertIsNone(read_file(None, REPO, "devel", "locales/xx.json"))
            self.assertEqual(default_branch(None, REPO), "main")
            self.assertEqual([pull_request_state(None, REPO, n) for n in (3, 4, 5)], ["merged", "closed", "open"])
        # without a token, no Authorization header is sent
        self.assertNotIn("Authorization", fake.kwargs[1]["headers"])
        self.assertTrue(API)


if __name__ == "__main__":
    unittest.main()
