"""
OCR engine registry, OCR jobs and corrections of the text layer.

The engine interface, the normalized language codes, the progress reports and the checks of the
text layer are in the package `ocr-kit` of pte-plugins, which other applications use too. See
registry.py for registration.
"""

from ocr_kit.base import OcrEngine, OcrMethod, OcrOption, OcrOptionValue, OcrResult, OcrUserError, OcrWord, ocr_result

from .registry import OcrEngineRegistry

__all__ = ["OcrEngine", "OcrMethod", "OcrOption", "OcrOptionValue", "OcrResult", "OcrUserError", "OcrWord", "OcrEngineRegistry", "ocr_result"]
