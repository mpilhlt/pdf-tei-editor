"""Moved to `inference_kit.base`, a library that Bibliograph uses too. This name stays for plugins and is the same module."""

import sys

from inference_kit import base
from inference_kit.base import *  # noqa: F401, F403 - for type checkers, which do not see the next line

sys.modules[__name__] = base
