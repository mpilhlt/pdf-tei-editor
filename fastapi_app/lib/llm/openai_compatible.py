"""Moved to `inference_kit.openai_compatible`, a library that Bibliograph uses too. This name stays for plugins and is the same module."""

import sys

from inference_kit import openai_compatible
from inference_kit.openai_compatible import *  # noqa: F401, F403 - for type checkers, which do not see the next line

sys.modules[__name__] = openai_compatible
