"""
Unit tests for mapping the errors of an LLM call to HTTP errors.

@testCovers fastapi_app/lib/llm/http_errors.py
@testCovers fastapi_app/routers/document_rules.py
"""

import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

import requests
from fastapi import HTTPException

from fastapi_app.lib.llm.base import LLMProviderError
from fastapi_app.lib.llm.http_errors import llm_http_error, rate_limit_http_error
from fastapi_app.lib.llm.json_response import UnusableResponseError
from fastapi_app.lib.llm.model_access import ModelAccessDenied
from fastapi_app.lib.llm.rate_limit import LLMRateLimitError
from fastapi_app.routers.document_rules import _llm_request_error

NOW = datetime(2026, 11, 9, 12, 0, 0, tzinfo=timezone.utc)


class TestRateLimitHttpError(unittest.TestCase):
    def test_429_with_retry_after(self):
        error = LLMRateLimitError("limited", available_at=NOW + timedelta(seconds=90))
        with patch("fastapi_app.lib.llm.http_errors.utc_now", return_value=NOW):
            result = rate_limit_http_error(error)
        self.assertEqual(result.status_code, 429)
        self.assertEqual(result.detail, "limited")
        self.assertEqual(result.headers, {"Retry-After": "90"})

    def test_partial_seconds_round_up(self):
        error = LLMRateLimitError("limited", available_at=NOW + timedelta(seconds=1, milliseconds=100))
        with patch("fastapi_app.lib.llm.http_errors.utc_now", return_value=NOW):
            self.assertEqual(rate_limit_http_error(error).headers, {"Retry-After": "2"})

    def test_unknown_time_has_no_header(self):
        self.assertIsNone(rate_limit_http_error(LLMRateLimitError("limited")).headers)


class TestLlmHttpError(unittest.TestCase):
    def test_model_access_denied(self):
        result = llm_http_error(ModelAccessDenied("no"), "p")
        assert result is not None
        self.assertEqual(result.status_code, 403)

    def test_unusable_response(self):
        result = llm_http_error(UnusableResponseError("x"), "p")
        assert result is not None
        self.assertEqual(result.status_code, 502)

    def test_rate_limit(self):
        result = llm_http_error(LLMRateLimitError("limit", available_at=datetime.now(timezone.utc)), "p")
        self.assertIsInstance(result, HTTPException)
        assert result is not None
        self.assertEqual(result.status_code, 429)

    def test_provider_error(self):
        with self.assertLogs("fastapi_app.lib.llm.http_errors", level="WARNING"):
            result = llm_http_error(LLMProviderError("boom"), "p")
        assert result is not None
        self.assertEqual(result.status_code, 502)
        self.assertEqual(result.detail, "LLM provider request failed: boom")

    def test_request_exception_uses_provider_message(self):
        response = requests.Response()
        response.status_code = 400
        response._content = b'{"error": {"message": "bad model"}}'
        with self.assertLogs("fastapi_app.lib.llm.http_errors", level="WARNING"):
            result = llm_http_error(requests.HTTPError("400", response=response), "p")
        assert result is not None
        self.assertEqual(result.status_code, 502)
        self.assertEqual(result.detail, "LLM provider request failed: bad model")

    def test_other_error_is_not_mapped(self):
        self.assertIsNone(llm_http_error(ValueError("x"), "p"))


class TestRequestErrorOfDocumentRules(unittest.TestCase):
    def test_rate_limit_is_429(self):
        with self.assertLogs("fastapi_app.routers.document_rules", level="WARNING"):
            self.assertEqual(_llm_request_error("p", LLMRateLimitError("limited")).status_code, 429)

    def test_other_errors_stay_502(self):
        with self.assertLogs("fastapi_app.routers.document_rules", level="WARNING"):
            self.assertEqual(_llm_request_error("p", LLMProviderError("failed")).status_code, 502)


class TestSharedModules(unittest.TestCase):
    """Plugins import the classes from the editor or from the library, and both must be the same."""

    def test_modules_are_those_of_the_library(self):
        import inference_kit.usage

        import fastapi_app.lib.llm.usage
        from fastapi_app.plugin_api import LLMProvider

        self.assertIs(fastapi_app.lib.llm.usage, inference_kit.usage)
        self.assertIs(LLMProvider, inference_kit.LLMProvider)


if __name__ == "__main__":
    unittest.main()
