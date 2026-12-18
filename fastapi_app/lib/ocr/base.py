"""
Base class for OCR engines.

An OCR engine reads a PDF and writes a copy whose text layer has been
(re-)created by text recognition. The page geometry must stay the same, so that
coordinates of existing annotations remain valid.

Engines can optionally recognize the words on a page image (see
OcrEngine.recognize_words), which the text layer check uses to find text layers
whose text does not match the page or sits in the wrong place.
"""

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal, Optional, Required, TypedDict

from fastapi_app.lib.i18n.messages import ParamValue, UserMessage, user_message

OcrOptionValue = str | bool | int

OcrMethod = Literal["skip", "redo", "force", "vectorize"]
"""
How the text layer was (re-)created:

- skip: only pages without text were recognized
- redo: an existing OCR layer was replaced
- force: all pages were rasterized and recognized
- vectorize: the existing text was converted to outlines (keeping vector graphics) and the pages were recognized
"""


class OcrOption(TypedDict, total=False):
    """
    Description of an engine parameter, rendered as a form field by the OCR dialog.

    Keys:
        type: "string" (a select box if `options` is given, otherwise a text field),
            "boolean" (a checkbox) or "integer" (a number field)
        label: Field label
        description: Help text
        options: Allowed values for a "string" option
        default: Default value
    """

    type: Required[Literal["string", "boolean", "integer"]]
    label: str
    description: str
    options: list[str]
    default: OcrOptionValue


@dataclass(frozen=True)
class OcrWord:
    """
    A word recognized on a page image.

    Coordinates are fractions of the image width and height (0-1), with the origin at the top
    left corner.
    """

    text: str
    left: float
    top: float
    right: float
    bottom: float
    confidence: float = 1.0
    """Recognition confidence (0-1)."""


@dataclass
class OcrResult:
    """Result of OcrEngine.recognize()."""

    message: Optional[str] = None
    """Message for the user, e.g. which method was used; in English if `message_parts` is given."""

    message_parts: list[UserMessage] = field(default_factory=list)
    """The message as sentences that the browser translates (`fastapi_app/lib/i18n/messages.py`)."""

    method: Optional[OcrMethod] = None
    """The method actually used, if the engine distinguishes methods."""

    fallback_reason: Optional[str] = None
    """Why the engine fell back from the preferred method, if it did."""

    models: Optional[list[str]] = None
    """The recognition models used, if the engine reports them (e.g. Tesseract's `deu`, `best/deu`)."""


def ocr_result(
    parts: list[UserMessage],
    method: Optional[OcrMethod] = None,
    fallback_reason: Optional[str] = None,
    models: Optional[list[str]] = None,
) -> OcrResult:
    """An OcrResult whose message consists of the sentences `parts`."""
    message = " ".join(part.message for part in parts) or None
    return OcrResult(message=message, message_parts=parts, method=method, fallback_reason=fallback_reason, models=models)


class OcrUserError(ValueError):
    """
    An error of the request (e.g. an option that does not fit the PDF), with a message code that
    the browser translates. The OCR job fails with this code (status 400).
    """

    status_code = 400

    def __init__(self, code: str, **params: ParamValue):
        message = user_message(code, params)
        super().__init__(message.message)
        self.code = code
        self.params = params


class OcrEngine(ABC):
    """Base class for OCR engines registered with the OcrEngineRegistry."""

    id: str = ""
    """Unique identifier of the engine."""

    name: str = ""
    """Human-readable name."""

    description: str = ""
    """Short description of the engine."""

    i18n_prefix: str = ""
    """
    Prefix of the catalog keys that translate the engine's name, description and options, e.g.
    ``plugin.ocrmypdf:engine``: ``<prefix>.name``, ``<prefix>.description``,
    ``<prefix>.options.<option>.label``, ``.description`` and ``.values.<value>`` (the label of a
    value of a choice). Empty: the texts are shown as they are.
    """

    def get_options(self) -> dict[str, OcrOption]:
        """
        Return the parameters the engine accepts, apart from the languages.

        Returns:
            Parameter descriptions keyed by parameter name
        """
        return {}

    @abstractmethod
    def is_available(self) -> bool:
        """Return whether the engine can run in this environment."""

    @abstractmethod
    def get_languages(self) -> list[str]:
        """
        Return the languages the engine can recognize.

        Returns:
            Normalized language codes (see fastapi_app.lib.ocr.languages)
        """

    def get_default_languages(self) -> list[str]:
        """Return the languages used when the caller specifies none."""
        return ["en"] if "en" in self.get_languages() else self.get_languages()[:1]

    def supports_word_recognition(self) -> bool:
        """Return whether recognize_words() is implemented."""
        return False

    def recognize_words(self, image_path: Path, languages: list[str]) -> list[OcrWord]:
        """
        Recognize the words on a page image, with their positions.

        Called in a worker thread, so it may block. Only called if supports_word_recognition()
        returns True.

        Args:
            image_path: A PNG image of a page
            languages: Normalized language codes, all supported by the engine

        Returns:
            The recognized words in reading order
        """
        raise NotImplementedError(f"{self.name} does not support word recognition")

    @abstractmethod
    def recognize(
        self,
        input_path: Path,
        output_path: Path,
        languages: list[str],
        options: dict[str, OcrOptionValue],
        rebuild: bool = False,
    ) -> Optional[str | OcrResult]:
        """
        Apply OCR to a PDF and write the result to a new file.

        Called in a worker thread, so it may block.

        Args:
            input_path: The PDF to process
            output_path: Where to write the processed PDF
            languages: Normalized language codes, all supported by the engine
            options: Parameter values, validated against get_options()
            rebuild: True if the user explicitly asked to recreate the text layer. Engines that
                choose a method automatically should then replace a digital text layer even if
                it looks fine, since the automatic check cannot find all problems.

        Returns:
            An optional message for the user (e.g. which pages were skipped), or an OcrResult
        """
