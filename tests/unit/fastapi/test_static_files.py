"""
Unit tests for LayeredStaticFiles: app/dist is served over app/public at one mount.

@testCovers fastapi_app/lib/utils/static_files.py
"""

import tempfile
import unittest
from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient

from fastapi_app.lib.utils.static_files import LayeredStaticFiles


class TestLayeredStaticFiles(unittest.TestCase):
    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.dist = self.root / "dist"
        self.public = self.root / "public"
        self.public.mkdir()
        (self.public / "index.html").write_text("index")
        (self.public / "shared.txt").write_text("public")

    def client(self) -> TestClient:
        app = FastAPI()
        app.mount("/", LayeredStaticFiles([self.dist, self.public], html=True), name="static")
        return TestClient(app)

    def test_serves_public_without_dist(self) -> None:
        client = self.client()
        self.assertEqual(client.get("/").text, "index")
        self.assertEqual(client.get("/shared.txt").text, "public")
        self.assertEqual(client.get("/missing.txt").status_code, 404)

    def test_dist_is_served_over_public(self) -> None:
        (self.dist / "third-party").mkdir(parents=True)
        (self.dist / "shared.txt").write_text("dist")
        (self.dist / "third-party" / "light.css").write_text("css")
        client = self.client()
        self.assertEqual(client.get("/shared.txt").text, "dist")
        self.assertEqual(client.get("/third-party/light.css").text, "css")
        self.assertEqual(client.get("/").text, "index")

    def test_paths_cannot_escape_the_directories(self) -> None:
        (self.root / "secret.txt").write_text("secret")
        self.assertEqual(self.client().get("/../secret.txt").status_code, 404)


if __name__ == "__main__":
    unittest.main()
