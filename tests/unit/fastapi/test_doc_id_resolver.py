"""
Unit tests for DOI <-> filename encoding in DocIdResolver.

@testCovers fastapi_app/lib/utils/doc_id_resolver.py
"""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent.parent.parent))

from fastapi_app.lib.utils.doc_id_resolver import DocIdResolver


class TestDocIdResolverEncoding(unittest.TestCase):

    def setUp(self):
        self.resolver = DocIdResolver()

    def test_modern_doi_round_trip(self):
        doi = "10.5771/2699-1284-2024-3-149"
        encoded = self.resolver.encode_doi_to_filename(doi)
        self.assertEqual(encoded, "10.5771__2699-1284-2024-3-149")
        self.assertEqual(self.resolver.decode_filename_to_doi(encoded + ".pdf"), doi)

    def test_legacy_doi_round_trip(self):
        doi = "10.1234/old:doi<x>"
        encoded = self.resolver.encode_doi_to_filename(doi)
        self.assertEqual(encoded, "10.1234__old$2$doi$6$x$7$")
        self.assertEqual(self.resolver.decode_filename_to_doi(encoded), doi)

    def test_dollar_slash_encoding_is_not_decoded(self):
        # "$1$" for "/" is not an encoding: such names are custom ids
        self.assertEqual(self.resolver.decode_filename_to_doi("10.5771$1$xxx.pdf"), "10.5771$1$xxx")

    def test_custom_id_unchanged(self):
        self.assertEqual(self.resolver.decode_filename_to_doi("my-paper.pdf"), "my-paper")
        self.assertIsNone(self.resolver.extract_doi_from_filename("my-paper.pdf"))


if __name__ == "__main__":
    unittest.main()
