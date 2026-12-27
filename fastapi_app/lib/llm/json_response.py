"""Moved to `inference_kit.json_response`, a library that Bibliograph uses too. This name stays for plugins and is the same module."""

import sys

from inference_kit import json_response
from inference_kit.json_response import *  # noqa: F401, F403 - for type checkers, which do not see the next line

sys.modules[__name__] = json_response
