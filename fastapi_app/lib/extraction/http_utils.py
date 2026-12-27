"""Moved to `inference_kit.http_session`, a library that Bibliograph uses too. This name stays for plugins and is the same module."""

import sys

from inference_kit import http_session
from inference_kit.http_session import *  # noqa: F401, F403 - for type checkers, which do not see the next line

sys.modules[__name__] = http_session
