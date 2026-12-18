"""
OCR runs as jobs (see docs/code-assistant/jobs.md): the job types `ocr` (text recognition with an
optional LLM correction pass) and `ocr.llm-correction` (the correction pass alone on a stored PDF),
and the checks that `routers/ocr.py` also makes before it submits them.

Both job types hold the lock of their PDF (resource `file:<stable_id>`), so that no second run and
no text correction (#931) changes the PDF meanwhile. Only one `ocr` job runs at a time on the
server (`max_concurrent=1`); further jobs wait as `queued`. Since other job types run text
recognition too (the `ocr` step of `extract`), the engine run itself is guarded by a lock that all
workers share (`OCR_ENGINE_LOCK_ID` in the file lock table, see `ocr_engine_lock()`): a job that
finds the engine busy waits, reporting the phase `OCR_ENGINE_WAIT_PHASE`, and can be cancelled meanwhile.

A run is cancelled through the progress reports of the engine and of the correction pass (see
`progress.py`). Cancelling during text recognition leaves the PDF unchanged. The OCR result is
stored before the LLM correction pass starts, so cancelling the pass keeps it; the job then ends
`done` with `llm_correction_cancelled`.
"""

import asyncio
import tempfile
import threading
from collections.abc import AsyncIterator, Callable, Iterator
from contextlib import asynccontextmanager, contextmanager
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, ParamSpec, TypeVar

from fastapi import HTTPException
from fastapi_jobqueue import Job, JobContext, JobManager, ResourceBusy
from fastapi_jobqueue.errors import JobCancelled, JobQueueError
from pydantic import BaseModel, Field, ValidationError

from fastapi_app.config import get_settings
from fastapi_app.lib.core.dependencies import get_db, get_file_storage
from fastapi_app.lib.core.locking import LOCAL_LOCK_PREFIX, acquire_lock, release_lock
from fastapi_app.lib.jobs import get_job_manager, job_type, job_user, register_client_type
from fastapi_app.lib.i18n.messages import ParamValue, UserMessage, user_error, user_message
from fastapi_app.lib.jobs.hooks import job_lock_holder
from fastapi_app.lib.jobs.http_errors import job_http_error
from fastapi_app.lib.llm import LLMProvider, LLMProviderRegistry, inference_context
from fastapi_app.lib.llm.http_errors import llm_http_error
from fastapi_app.lib.llm.model_access import check_model_access
from fastapi_app.lib.models import FileMetadata, FileUpdate
from fastapi_app.lib.models.models_ocr import OcrLlmCorrection, OcrLlmCorrectionRequest, OcrRequest, OcrResponse
from fastapi_app.lib.ocr import llm_correction
from fastapi_app.lib.ocr.base import OcrEngine, OcrOptionValue, OcrResult, OcrUserError
from fastapi_app.lib.ocr.languages import normalize_ocr_language
from fastapi_app.lib.ocr.progress import ProgressReport, progress_reporter
from fastapi_app.lib.ocr.provenance import OCR_METADATA_KEY, TEXT_CORRECTIONS_METADATA_KEY
from fastapi_app.lib.ocr.registry import OcrEngineRegistry
from fastapi_app.lib.ocr.text_quality import analyze_text_layer
from fastapi_app.lib.permissions.access_control import check_file_access
from fastapi_app.lib.repository.file_repository import FileRepository
from fastapi_app.lib.secrets import MissingSecretError, secret_required_detail
from fastapi_app.lib.storage.file_storage import FileStorage
from fastapi_app.lib.utils.config_utils import get_config
from fastapi_app.lib.utils.logging_utils import get_logger

logger = get_logger(__name__)

OCR_JOB_TYPE = "ocr"
LLM_CORRECTION_JOB_TYPE = "ocr.llm-correction"
TEXT_CORRECTIONS_JOB_TYPE = "ocr.text-corrections"
LLM_REVIEW_JOB_TYPE = "ocr.llm-review"

OCR_BUSY_MESSAGE = "ocr.busy"
"""The response (409) to a job for a PDF whose lock another job or a user holds."""

OCR_ENGINE_LOCK_ID = f"{LOCAL_LOCK_PREFIX}ocr-engine"
"""Id of the lock (in the file lock table) that the job running the OCR engine holds, as `job:<job id>`."""

OCR_ENGINE_WAIT_PHASE = "ocr.phases.waiting_for_engine"
"""Message code of the phase that a job reports while it waits for the OCR engine lock."""

OCR_ENGINE_POLL_INTERVAL = 1.0
"""Seconds between the attempts to take the OCR engine lock."""

OCR_ENGINE_RENEW_INTERVAL = 30.0
"""Seconds between the renewals of the OCR engine lock while the engine runs; well below LOCK_TIMEOUT_SECONDS."""

OCR_ENGINE_STOP_TIMEOUT = 1800.0

OCR_STORED_STEP = "ocr:stored"
"""Step of a job that runs OCR, saved once the OCR result is stored (`OcrStoredStep`); a resumed run does not run the engine again."""

OCR_LLM_STEP = "ocr:llm-correction"
"""Step of a job that runs OCR with an LLM correction pass, saved once the pass ended and its result is stored (`LlmCorrectionStep`)."""

LLM_CORRECTION_STEP = "llm-correction:stored"
"""Step of the `ocr.llm-correction` job, saved once the pass ended and its result is stored (`LlmCorrectionStep`)."""
"""Seconds that a cancelled job keeps (and renews) the OCR engine lock while the engine thread, which cannot be stopped, still runs."""

_P = ParamSpec("_P")
_T = TypeVar("_T")


class OcrJobParams(OcrRequest):
    """Parameters of an `ocr` job: the request of `POST /api/v1/ocr`, with the checked languages and options."""


class OcrLlmCorrectionJobParams(OcrLlmCorrectionRequest):
    """Parameters of an `ocr.llm-correction` job: the request of `POST /api/v1/ocr/llm-correction`."""


class OcrJobError(Exception):
    """
    A failure of an OCR job, with the HTTP-like status that the job's error reports and, if the
    browser can translate it, its message code and parameters (see docs/code-assistant/jobs.md).
    """

    def __init__(self, message: str, status_code: int = 500, code: str | None = None, params: dict[str, ParamValue] | None = None):
        super().__init__(message)
        self.status_code = status_code
        if code is not None:
            self.code = code
            self.params = params or {}


@dataclass
class LlmCorrection:
    """The checked provider and model of an LLM correction pass."""

    provider: LLMProvider
    provider_id: str
    model_id: str


def _file_repository() -> FileRepository:
    """The file repository of the handlers, which run outside of a request."""
    return FileRepository(get_db())


def _file_storage() -> FileStorage:
    """The file storage of the handlers, which run outside of a request."""
    return get_file_storage()


# --- Checks, shared with the router ----------------------------------------------------------


def get_pdf(repo: FileRepository, stable_id: str, user: dict[str, Any], operation: str) -> FileMetadata:
    """
    Look up a PDF by stable_id and check the user's access.

    Raises:
        HTTPException: 404 if there is no such PDF, 403 if access is denied
    """
    file = repo.get_file_by_stable_id(stable_id)
    if file is None or file.file_type != "pdf":
        raise HTTPException(status_code=404, detail=f"PDF not found: {stable_id}")
    if not check_file_access(file, user, operation):
        raise HTTPException(status_code=403, detail="Access denied")
    return file


def pdf_path(storage: FileStorage, file: FileMetadata) -> Path:
    """Return the storage path of a PDF, raising 404 if the file is missing."""
    path = storage.get_file_path(file.id, "pdf")
    if path is None or not path.exists():
        raise HTTPException(status_code=404, detail=f"PDF content not found: {file.stable_id}")
    return path


def get_engine(engine_id: str) -> OcrEngine:
    """
    The available OCR engine of this id.

    Raises:
        HTTPException: 400 if the engine is unknown or not available
    """
    try:
        engine = OcrEngineRegistry.get_instance().get_engine(engine_id)
    except KeyError:
        raise HTTPException(status_code=400, detail=f"Unknown OCR engine: {engine_id}")
    if not engine.is_available():
        raise HTTPException(status_code=400, detail=f"OCR engine '{engine.name}' is not available")
    return engine


def validate_options(engine: OcrEngine, options: dict[str, OcrOptionValue]) -> dict[str, OcrOptionValue]:
    """
    Check option values against the engine's parameter descriptions and fill in defaults.

    Raises:
        HTTPException: 400 for unknown parameters or invalid values
    """
    specs = engine.get_options()
    unknown = set(options) - set(specs)
    if unknown:
        raise HTTPException(status_code=400, detail=f"Unknown OCR options: {', '.join(sorted(unknown))}")
    validated: dict[str, OcrOptionValue] = {}
    for key, spec in specs.items():
        value = options.get(key, spec.get("default"))
        if value is None:
            continue
        expected = spec["type"]
        if expected == "boolean" and not isinstance(value, bool):
            raise HTTPException(status_code=400, detail=f"OCR option '{key}' must be a boolean")
        if expected == "integer" and (isinstance(value, bool) or not isinstance(value, int)):
            raise HTTPException(status_code=400, detail=f"OCR option '{key}' must be an integer")
        if expected == "string":
            if not isinstance(value, str):
                raise HTTPException(status_code=400, detail=f"OCR option '{key}' must be a string")
            allowed = spec.get("options")
            if allowed and value not in allowed:
                raise HTTPException(status_code=400, detail=f"OCR option '{key}' must be one of: {', '.join(allowed)}")
        validated[key] = value
    return validated


def validate_languages(engine: OcrEngine, languages: list[str]) -> list[str]:
    """
    Normalize the requested languages and check that the engine supports them.

    Raises:
        HTTPException: 400 for invalid or unsupported languages
    """
    if not languages:
        return engine.get_default_languages()
    supported = set(engine.get_languages())
    normalized: list[str] = []
    for language in languages:
        code = normalize_ocr_language(language)
        if code is None:
            raise HTTPException(status_code=400, detail=f"Invalid language code: {language}")
        if code not in supported:
            raise HTTPException(status_code=400, detail=f"Language '{code}' is not supported by {engine.name}")
        if code not in normalized:
            normalized.append(code)
    return normalized


def llm_provider(provider_id: str, user: dict[str, Any]) -> LLMProvider:
    """
    The LLM provider for the user.

    Raises:
        HTTPException: 404 for an unknown provider, 428 if the provider needs a secret of the user
    """
    try:
        return LLMProviderRegistry.get_instance().get_provider_for_user(provider_id, user["username"])
    except KeyError as e:
        raise HTTPException(status_code=404, detail=str(e)) from e
    except MissingSecretError as e:
        raise HTTPException(status_code=428, detail=secret_required_detail(e)) from e


def check_llm_model(provider: LLMProvider, provider_id: str, model_id: str, user: dict[str, Any]) -> None:
    """
    Check that the user may use the model (may list the provider's models).

    Raises:
        HTTPException: 403 if the user may not use the model, 5xx if the provider fails
    """
    try:
        check_model_access(provider, model_id, user)
    except Exception as e:
        http_error = llm_http_error(e, provider_id)
        if http_error is None:
            raise
        raise http_error from e


def checked_llm_correction(provider_id: str, model_id: str, user: dict[str, Any]) -> LlmCorrection:
    """
    The provider and model of an LLM correction pass, after checking that the user may use them.

    Raises:
        HTTPException: 404 for an unknown provider, 428 if the provider needs a secret of the
            user, 403 if the user may not use the model
    """
    provider = llm_provider(provider_id, user)
    check_llm_model(provider, provider_id, model_id, user)
    return LlmCorrection(provider, provider_id, model_id)


async def submit_ocr_job(manager: JobManager, job_type_name: str, params: OcrJobParams | OcrLlmCorrectionJobParams, user: dict[str, Any]) -> Job:
    """
    Submit an OCR job of the user that holds the lock of its PDF.

    Raises:
        HTTPException: 409 if another job or a user holds the lock of the PDF, 403 if the user
            may not edit it
    """
    try:
        return await manager.submit(job_type_name, params, owner=user["username"], resources=[f"file:{params.stable_id}"])
    except ResourceBusy as e:
        logger.info(f"Refused {job_type_name} job for {params.stable_id}: {e}")
        raise user_error(409, OCR_BUSY_MESSAGE) from e
    except JobQueueError as e:
        # e.g. the user may not edit the file (see EditorJobHooks)
        raise job_http_error(e) from e


# --- The run ---------------------------------------------------------------------------------


@contextmanager
def _job_errors(failure: str) -> Iterator[None]:
    """Turn the HTTP errors of the checks into job errors with their status, and other exceptions into failures."""
    try:
        yield
    except (OcrJobError, OcrUserError):
        raise
    except HTTPException as e:
        detail = e.detail
        if isinstance(detail, dict) and isinstance(detail.get("code"), str):
            # a UserMessage (user_error()): keep its code for the browser
            raise OcrJobError(str(detail.get("message") or detail["code"]), e.status_code, detail["code"], detail.get("params") or {}) from e
        raise OcrJobError(str(detail), e.status_code) from e
    except Exception as e:
        raise OcrJobError(f"{failure}: {e}", 500) from e


def _uncancellable(ctx: JobContext) -> ProgressReport:
    """A progress reporter for the steps after the result is stored, which a cancel no longer stops."""
    def report(*, phase: str, done: int | None, total: int | None, unit: str | None, eta_seconds: int | None, **phase_detail: object) -> None:
        try:
            ctx.report_threadsafe(phase=phase, done=done, total=total, unit=unit, eta_seconds=eta_seconds, **phase_detail)
        except JobCancelled:
            pass
    return report


class OcrStoredStep(BaseModel):
    """The saved step `OCR_STORED_STEP`: the PDF that holds the OCR result and what the engine reported."""

    stable_id: str
    record: dict[str, str | list[str]]
    message: str | None = None
    message_parts: list[UserMessage] = Field(default_factory=list)
    method: str | None = None
    fallback_reason: str | None = None


class LlmCorrectionStep(BaseModel):
    """The saved steps `OCR_LLM_STEP` and `LLM_CORRECTION_STEP`: the PDF that holds the result of an LLM correction pass and its outcome."""

    stable_id: str
    message: str | None = None
    message_parts: list[UserMessage] = Field(default_factory=list)
    corrections: list[OcrLlmCorrection] = Field(default_factory=list)
    error: str | None = None
    cancelled: bool = False


_StepModel = TypeVar("_StepModel", bound=BaseModel)


def _saved_step(ctx: JobContext, key: str, model: type[_StepModel]) -> _StepModel | None:
    """The step `key` saved by an earlier run of the job (before a worker restart), or None if there is none or it cannot be read."""
    if not ctx.has_step(key):
        return None
    try:
        return model.model_validate(ctx.step(key))
    except ValidationError:
        logger.warning(f"Job {ctx.job_id}: the saved step {key} cannot be read; running it again")
        return None


async def _save_stored_step(ctx: JobContext, key: str, step: BaseModel) -> None:
    """
    Save the step that records a stored result, so that a run resumed after a worker restart does
    not store it again. Unlike `ctx.save_step()`, a requested cancel does not stop it, since the
    result is stored already. A failure is logged: the result is kept, only a resumed run would
    repeat the step.
    """
    try:
        await get_job_manager().save_step(ctx.job_id, key, step.model_dump(mode="json"))
    except Exception:
        logger.exception(f"Job {ctx.job_id}: could not save the step {key}")


def _llm_corrections(run: llm_correction.CorrectionRun) -> list[OcrLlmCorrection]:
    """The corrections of an LLM correction pass for the response."""
    return [OcrLlmCorrection(page=c.page, old=c.old, new=c.new, rationale=c.rationale) for c in run.corrections]


def _check_resource(ctx: JobContext, stable_id: str) -> None:
    """
    Raises:
        OcrJobError: 400 if the job does not hold the lock of its PDF (e.g. a job submitted through the job API without it)
    """
    if f"file:{stable_id}" not in ctx.job.resources:
        raise OcrJobError(f"The job must hold the resource file:{stable_id}", 400)


async def correct_with_llm(output_path: Path, llm: LlmCorrection, languages: list[str]) -> llm_correction.CorrectionRun:
    """Run the LLM correction pass on the OCR output in place; never raises an Exception, so that OCR cannot fail because of it."""
    config = get_config()
    min_similarity = float(config.get(llm_correction.MIN_LETTER_SIMILARITY_KEY, llm_correction.DEFAULT_MIN_LETTER_SIMILARITY))
    max_pages = int(config.get(llm_correction.MAX_PAGES_KEY, llm_correction.DEFAULT_MAX_PAGES))
    try:
        return await llm_correction.correct_text_layer(output_path, llm.provider, llm.model_id, languages, min_similarity, max_pages)
    except Exception as e:  # noqa: BLE001 - the OCR result is kept
        logger.exception(f"LLM correction with {llm.provider_id}/{llm.model_id} failed")
        return llm_correction.CorrectionRun(corrections=[], pages_reviewed=[], skipped=0, error=str(e))


def llm_correction_message(run: llm_correction.CorrectionRun, model_id: str) -> list[UserMessage]:
    """The sentences about the LLM correction pass appended to the message of the OCR run."""
    count = len(run.corrections)
    corrected = user_message("ocr.llm.corrected_with_images" if run.page_images else "ocr.llm.corrected", {"count": count, "model": model_id})
    parts: list[UserMessage] = []
    if run.error:
        parts = ([corrected] if count else []) + [user_message("ocr.llm.failed", {"error": run.error})]
    elif count:
        parts = [corrected]
    elif not run.pages_selected:
        parts = [user_message("ocr.llm.no_pages")]
    elif not run.pages_reviewed:
        # every selected page was skipped, beyond the limit or not in the text layer
        skipped = len(run.pages_selected) - len(run.pages_over_limit)
        parts = [user_message("ocr.llm.not_patchable", {"count": skipped})] if skipped else []
    elif not run.found:
        parts = [user_message("ocr.llm.no_errors", {"count": len(run.pages_reviewed)})]
    else:
        parts = [user_message("ocr.llm.dropped", {"count": run.found})]
    if run.pages_over_limit:
        parts.append(user_message("ocr.llm.over_limit", {"count": len(run.pages_over_limit), "max": run.max_pages}))
    return parts


def join_message(parts: list[UserMessage]) -> str | None:
    """The English text of a message that consists of the sentences `parts`."""
    return " ".join(part.message for part in parts) or None


def result_message_parts(result: OcrResult) -> list[UserMessage]:
    """The sentences of the message of an engine; a message without them is one sentence that is not translated."""
    if result.message_parts:
        return list(result.message_parts)
    return [user_message("ocr.engine_message", {"message": result.message})] if result.message else []


def _correction_record(run: llm_correction.CorrectionRun, llm: LlmCorrection, applied_at: str, applied_by: str, source: str) -> dict[str, str | list[dict[str, str | int]]]:
    """The record of the corrections of an LLM correction pass in the file metadata ("text_corrections")."""
    return {
        "applied_at": applied_at,
        "applied_by": applied_by,
        "source": source,
        "provider_id": llm.provider_id,
        "model_id": llm.model_id,
        "corrections": [{"page": c.page, "old": c.old, "new": c.new} for c in run.corrections],
    }


def _store_pdf(repo: FileRepository, storage: FileStorage, source: FileMetadata, content: bytes, file_metadata: dict[str, Any], user: dict[str, Any]) -> FileMetadata:
    """
    Store the result of changing the text layer of a PDF. PDFs are not changed (#944): new
    content becomes a new PDF of the document; if the content is the same, only the file metadata
    of the PDF is updated.

    Args:
        repo: File repository
        storage: File storage
        source: The PDF the result was made from
        content: The new content
        file_metadata: The file metadata of the result
        user: The user who made it

    Returns:
        The PDF that holds the result: a new one, or the source if the content is unchanged
    """
    new_hash, _ = storage.save_file(content, "pdf", increment_ref=False)
    if new_hash == source.id:
        updated = repo.update_file(source.id, FileUpdate(file_metadata=file_metadata), stable_id=source.stable_id)
        return updated
    return repo.create_pdf_version(source.stable_id, new_hash, len(content), file_metadata, created_by=str(user.get("username") or "") or None)


class OcrEngineRun:
    """
    Runs the blocking engine call of a job in a thread (see `ocr_engine_lock()`), and keeps the
    task that waits for the thread, so that the lock is held until the thread returned, even if
    the job's task is cancelled meanwhile. A thread cannot be stopped from outside: `stop()` makes
    `check_cancelled()`, which the engine's progress reports call, raise `JobCancelled`.
    """

    def __init__(self, check_cancelled: Callable[[], None]) -> None:
        """
        Args:
            check_cancelled: Raises `JobCancelled` if the job was cancelled (`ctx.check_cancelled`)
        """
        self.task: asyncio.Task[Any] | None = None
        self._check_cancelled = check_cancelled
        self._stop = threading.Event()

    def stop(self) -> None:
        """Stop the engine at its next progress report (the job's task was cancelled, e.g. since the worker stops)."""
        self._stop.set()

    def check_cancelled(self) -> None:
        """Raise `JobCancelled` if the job was cancelled or the run stopped. Safe to call from the engine's thread."""
        if self._stop.is_set():
            raise JobCancelled()
        self._check_cancelled()

    async def __call__(self, func: Callable[_P, _T], *args: _P.args, **kwargs: _P.kwargs) -> _T:
        """Run `func` in a thread (with the context of the caller, e.g. its progress reporter) and return its result."""
        task: asyncio.Task[_T] = asyncio.ensure_future(asyncio.to_thread(func, *args, **kwargs))
        # an exception of a run whose caller was cancelled is not retrieved otherwise
        task.add_done_callback(lambda t: t.cancelled() or t.exception())
        self.task = task
        # shielded: cancelling the job's task must not cancel the task that waits for the thread
        return await asyncio.shield(task)


@asynccontextmanager
async def ocr_engine_lock(ctx: JobContext) -> AsyncIterator[OcrEngineRun]:
    """
    Hold the OCR engine lock while the body runs, so that only one OCR engine run happens at a
    time on the server (across all workers and job types). While another job holds it, wait and
    report `OCR_ENGINE_WAIT_PHASE`; the lock is renewed while the body runs and released afterwards.
    A lock left behind by a worker that died becomes stale after `LOCK_TIMEOUT_SECONDS` and is taken over.

    The body runs the engine with the yielded `OcrEngineRun`, and its progress reporter checks for a
    cancel with `OcrEngineRun.check_cancelled`. If the job's task is cancelled while the engine
    thread runs (worker stop, lost lease, deletion of the active job), the run is stopped at the
    engine's next progress report; the lock is kept and renewed until the thread returns, at most
    `OCR_ENGINE_STOP_TIMEOUT` seconds. A cancel through the progress reports ends the thread first
    and does not wait.

    Raises:
        JobCancelled: if the job is cancelled while it waits
    """
    db_dir = get_settings().db_dir
    holder = job_lock_holder(ctx.job)
    waiting = False
    while not await asyncio.to_thread(acquire_lock, OCR_ENGINE_LOCK_ID, holder, db_dir, logger):
        if not waiting:
            logger.info(f"Job {ctx.job_id} waits for another text recognition to finish")
            waiting = True
        # raises JobCancelled after a cancel
        await ctx.report(phase_code=OCR_ENGINE_WAIT_PHASE, done=None, total=None, unit=None, eta_seconds=None)
        await asyncio.sleep(OCR_ENGINE_POLL_INTERVAL)

    async def renew() -> None:
        while True:
            await asyncio.sleep(OCR_ENGINE_RENEW_INTERVAL)
            try:
                if not await asyncio.to_thread(acquire_lock, OCR_ENGINE_LOCK_ID, holder, db_dir, logger):
                    logger.warning(f"Job {ctx.job_id} lost the OCR engine lock to another holder")
            except Exception:
                logger.exception(f"Could not renew the OCR engine lock of job {ctx.job_id}")

    renewal = asyncio.create_task(renew())
    run = OcrEngineRun(ctx.check_cancelled)
    try:
        yield run
    finally:
        try:
            if run.task is not None and not run.task.done():
                run.stop()
                logger.warning(f"Job {ctx.job_id} ended while the OCR engine still runs; stopping it at its next progress report and keeping the OCR engine lock until it returns")
                done, _ = await asyncio.wait({run.task}, timeout=OCR_ENGINE_STOP_TIMEOUT)
                if done:
                    logger.info(f"The OCR engine run of job {ctx.job_id} returned; releasing the OCR engine lock")
                else:
                    logger.error(f"The OCR engine run of job {ctx.job_id} did not return within {OCR_ENGINE_STOP_TIMEOUT:.0f} s; releasing the OCR engine lock anyway")
        finally:
            renewal.cancel()
            try:
                # synchronous, so that a cancelled task still releases the lock
                release_lock(OCR_ENGINE_LOCK_ID, holder, db_dir, logger)
            except Exception:
                logger.exception(f"Could not release the OCR engine lock of job {ctx.job_id}")


async def recognize_for_job(ctx: JobContext, params: OcrJobParams, user: dict[str, Any]) -> OcrResponse:
    """
    Apply OCR to a PDF and store the result as a new PDF of the document (#944); the versions
    attached to the PDF stay attached to it. The progress of the engine is reported to the job.

    The OCR result is stored before the LLM correction pass (`params.llm_correction`) starts, so
    that it is kept if the pass fails or is cancelled; the pass corrects the stored text layer and
    stores the result as a further PDF if it corrected anything.

    If the job is cancelled, OCR stops at the next progress report of the engine, or at the latest
    before its result is stored, and `JobCancelled` is raised. Once the OCR result is stored,
    cancelling stops only the LLM correction pass (`llm_correction_cancelled` in the response).

    Args:
        ctx: The context of the job that runs OCR (also of a job type other than `ocr`)
        params: The PDF, the engine and its parameters; checked again here
        user: The user the job runs for

    Raises:
        OcrJobError: if the PDF is gone, the parameters are invalid or the engine fails
        JobCancelled: if the job was cancelled before the OCR result was stored
    """
    with _job_errors("Text recognition failed"), inference_context(stable_id=params.stable_id, feature="ocr-correction"):
        return await _recognize(ctx, params, user)


async def _recognize(ctx: JobContext, params: OcrJobParams, user: dict[str, Any]) -> OcrResponse:
    """See recognize_for_job(); raises HTTPException for the errors of the checks."""
    repo, storage = _file_repository(), _file_storage()
    # look the PDF up again, since it may have changed while the job was queued
    file = get_pdf(repo, params.stable_id, user, "edit")
    engine = get_engine(params.engine)
    languages = validate_languages(engine, params.languages)
    options = validate_options(engine, params.options)
    llm: LlmCorrection | None = None
    if params.llm_correction and params.provider_id and params.model_id:
        llm = await asyncio.to_thread(checked_llm_correction, params.provider_id, params.model_id, user)
    record: dict[str, str | list[str]]
    method: str | None
    with tempfile.TemporaryDirectory(prefix="pte-ocr-") as tmp:
        output_path = Path(tmp) / "output.pdf"
        stored = _saved_step(ctx, OCR_STORED_STEP, OcrStoredStep)
        if stored is not None:
            # resumed after a restart: the OCR result was stored before, do not run the engine again
            result_pdf = get_pdf(repo, stored.stable_id, user, "edit")
            output_path.write_bytes(pdf_path(storage, result_pdf).read_bytes())
            record = stored.record
            message, method, fallback_reason = stored.message, stored.method, stored.fallback_reason
            message_parts = stored.message_parts or ([user_message("ocr.engine_message", {"message": message})] if message else [])
            file_metadata = dict(result_pdf.file_metadata)
            applied_at, applied_by = str(record.get("applied_at") or ""), str(record.get("applied_by") or "")
            logger.info(f"Job {ctx.job_id} resumed after its OCR result {result_pdf.stable_id} was stored; the engine is not run again")
        else:
            input_path = pdf_path(storage, file)
            async with ocr_engine_lock(ctx) as run_engine:
                with progress_reporter(ctx.report_threadsafe, run_engine.check_cancelled) as progress:
                    try:
                        # the run passes the progress reporter on to the worker thread (like to_thread)
                        outcome = await run_engine(engine.recognize, input_path, output_path, languages, options, params.rebuild)
                    except OcrUserError:
                        # the job fails with the error's message code (status 400)
                        progress.check_cancelled()
                        raise
                    except ValueError as e:
                        # an engine may turn the cancellation raised in its progress report into its own error
                        progress.check_cancelled()
                        raise HTTPException(status_code=400, detail=str(e))
                    except Exception as e:
                        progress.check_cancelled()
                        logger.error(f"OCR with {engine.id} failed for {file.stable_id}: {e}")
                        raise HTTPException(status_code=500, detail=f"Text recognition failed: {e}")
                    progress.check_cancelled()
            if not output_path.exists():
                raise HTTPException(status_code=500, detail="Text recognition produced no output")

            result = outcome if isinstance(outcome, OcrResult) else OcrResult(message=outcome)
            applied_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
            applied_by = str(user.get("username") or "")
            record = {
                "engine": engine.id,
                "languages": languages,
                "applied_at": applied_at,
                "applied_by": applied_by,
            }
            if result.method:
                record["method"] = result.method
            if result.fallback_reason:
                record["fallback_reason"] = result.fallback_reason
            if result.models:
                record["models"] = result.models
            file_metadata = {**file.file_metadata, OCR_METADATA_KEY: record}
            result_pdf = _store_pdf(repo, storage, file, output_path.read_bytes(), file_metadata, user)
            logger.info(f"Applied OCR ({engine.id}, {result.method or 'default method'}, {languages}) to {file.stable_id}: {file.id[:8]} -> {result_pdf.stable_id} ({result_pdf.id[:8]})")
            message, method, fallback_reason = result.message, result.method, result.fallback_reason
            message_parts = result_message_parts(result)
            await _save_stored_step(ctx, OCR_STORED_STEP, OcrStoredStep(stable_id=result_pdf.stable_id, record=record, message=message, message_parts=message_parts, method=method, fallback_reason=fallback_reason))

        llm_corrections: list[OcrLlmCorrection] = []
        llm_error: str | None = None
        correction_cancelled = False
        corrected = _saved_step(ctx, OCR_LLM_STEP, LlmCorrectionStep) if llm is not None else None
        if corrected is not None:
            # resumed after a restart: the LLM correction pass ended before, do not run it again
            if corrected.stable_id != result_pdf.stable_id:
                result_pdf = get_pdf(repo, corrected.stable_id, user, "edit")
                output_path.write_bytes(pdf_path(storage, result_pdf).read_bytes())
            message, llm_corrections, llm_error, correction_cancelled = corrected.message, corrected.corrections, corrected.error, corrected.cancelled
            message_parts = corrected.message_parts
        elif llm is not None:
            run: llm_correction.CorrectionRun | None = None
            try:
                with progress_reporter(ctx.report_threadsafe, ctx.check_cancelled):
                    run = await correct_with_llm(output_path, llm, languages)
            except JobCancelled:
                logger.info(f"LLM correction of {file.stable_id} was cancelled; the OCR result is kept")
                correction_cancelled = True
                note = [user_message("ocr.llm.cancelled", {"model": llm.model_id})]
            else:
                if run.corrections:
                    correction_record = _correction_record(run, llm, applied_at, applied_by, "llm-after-ocr")
                    previous = file.file_metadata.get(TEXT_CORRECTIONS_METADATA_KEY) or []
                    file_metadata = {**file_metadata, TEXT_CORRECTIONS_METADATA_KEY: [*previous, correction_record]}
                    result_pdf = _store_pdf(repo, storage, result_pdf, output_path.read_bytes(), file_metadata, user)
                note = llm_correction_message(run, llm.model_id)
                llm_corrections = _llm_corrections(run)
                llm_error = run.error
            message_parts = [*message_parts, *note]
            message = join_message(message_parts)
            await _save_stored_step(ctx, OCR_LLM_STEP, LlmCorrectionStep(stable_id=result_pdf.stable_id, message=message, message_parts=message_parts, corrections=llm_corrections, error=llm_error, cancelled=correction_cancelled))

        # the result is stored: cancelling no longer applies
        with progress_reporter(_uncancellable(ctx)) as progress:
            progress.report(user_message("ocr.phases.checking_text_layer"))
            quality = await asyncio.to_thread(analyze_text_layer, output_path)

    quality.ocr_applied = record
    return OcrResponse(
        stable_id=result_pdf.stable_id,
        source_stable_id=file.stable_id,
        changed=result_pdf.stable_id != file.stable_id,
        message=message,
        message_parts=message_parts,
        method=method,
        fallback_reason=fallback_reason,
        quality=quality,
        llm_corrections=llm_corrections,
        llm_correction_error=llm_error,
        llm_correction_cancelled=correction_cancelled,
    )


async def correct_for_job(ctx: JobContext, params: OcrLlmCorrectionJobParams, user: dict[str, Any]) -> OcrResponse:
    """
    Correct the OCR errors of the text layer of a stored PDF with an LLM and store the result as a
    new PDF of the document if anything was corrected (#944).

    Without `params.languages`, those of the last OCR run of the PDF are used.

    Raises:
        OcrJobError: if the PDF is gone or the provider or the model cannot be used
        JobCancelled: if the job was cancelled; the PDF is unchanged
    """
    with _job_errors("The correction failed"), inference_context(stable_id=params.stable_id, feature="ocr-correction"):
        return await _correct_stored_pdf(ctx, params, user)


async def _correct_stored_pdf(ctx: JobContext, params: OcrLlmCorrectionJobParams, user: dict[str, Any]) -> OcrResponse:
    """See correct_for_job(); raises HTTPException for the errors of the checks."""
    repo, storage = _file_repository(), _file_storage()
    file = get_pdf(repo, params.stable_id, user, "edit")
    llm = await asyncio.to_thread(checked_llm_correction, params.provider_id, params.model_id, user)
    languages = params.languages
    ocr_record = file.file_metadata.get(OCR_METADATA_KEY)
    if not languages and isinstance(ocr_record, dict):
        recorded = ocr_record.get("languages")
        languages = [str(lang) for lang in recorded] if isinstance(recorded, list) else []
    with tempfile.TemporaryDirectory(prefix="pte-ocr-") as tmp:
        work_path = Path(tmp) / "corrected.pdf"
        corrected = _saved_step(ctx, LLM_CORRECTION_STEP, LlmCorrectionStep)
        if corrected is not None:
            # resumed after a restart: the pass ended and its result was stored before, do not run it again
            result_pdf = get_pdf(repo, corrected.stable_id, user, "edit") if corrected.stable_id != file.stable_id else file
            work_path.write_bytes(pdf_path(storage, result_pdf).read_bytes())
            message, message_parts, llm_corrections, llm_error = corrected.message, corrected.message_parts, corrected.corrections, corrected.error
        else:
            work_path.write_bytes(pdf_path(storage, file).read_bytes())
            with progress_reporter(ctx.report_threadsafe, ctx.check_cancelled) as progress:
                run = await correct_with_llm(work_path, llm, languages)
                progress.check_cancelled()
            result_pdf = file
            if run.corrections:
                applied_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
                record = _correction_record(run, llm, applied_at, str(user.get("username") or ""), "llm-correction")
                previous = file.file_metadata.get(TEXT_CORRECTIONS_METADATA_KEY) or []
                file_metadata = {**file.file_metadata, TEXT_CORRECTIONS_METADATA_KEY: [*previous, record]}
                result_pdf = _store_pdf(repo, storage, file, work_path.read_bytes(), file_metadata, user)
                logger.info(f"Corrected {len(run.corrections)} OCR error(s) of {file.stable_id} with {llm.provider_id}/{llm.model_id}: {file.id[:8]} -> {result_pdf.stable_id} ({result_pdf.id[:8]})")
            message_parts, llm_corrections, llm_error = llm_correction_message(run, llm.model_id), _llm_corrections(run), run.error
            message = join_message(message_parts)
            await _save_stored_step(ctx, LLM_CORRECTION_STEP, LlmCorrectionStep(stable_id=result_pdf.stable_id, message=message, message_parts=message_parts, corrections=llm_corrections, error=llm_error, cancelled=False))
        # the result is stored: cancelling no longer applies
        with progress_reporter(_uncancellable(ctx)) as progress:
            progress.report(user_message("ocr.phases.checking_text_layer"))
            quality = await asyncio.to_thread(analyze_text_layer, work_path)
    if isinstance(ocr_record, dict):
        quality.ocr_applied = ocr_record
    return OcrResponse(
        stable_id=result_pdf.stable_id,
        source_stable_id=file.stable_id,
        changed=result_pdf.stable_id != file.stable_id,
        message=message,
        message_parts=message_parts,
        method=None,
        fallback_reason=None,
        quality=quality,
        llm_corrections=llm_corrections,
        llm_correction_error=llm_error,
        llm_correction_cancelled=False,
    )


# --- Job types -------------------------------------------------------------------------------


@job_type(OCR_JOB_TYPE, title="Text recognition", roles=None, params_model=OcrJobParams, max_concurrent=1, resumable=True)
async def run_ocr(ctx: JobContext, params: OcrJobParams) -> dict[str, Any]:
    """Apply OCR to the PDF (see recognize_for_job()); the result is the `OcrResponse`."""
    _check_resource(ctx, params.stable_id)
    result = await recognize_for_job(ctx, params, job_user(ctx.job))
    return result.model_dump(mode="json")


@job_type(LLM_CORRECTION_JOB_TYPE, title="OCR correction", roles=None, params_model=OcrLlmCorrectionJobParams, resumable=True)
async def run_llm_correction(ctx: JobContext, params: OcrLlmCorrectionJobParams) -> dict[str, Any]:
    """Correct the OCR errors of the stored PDF with an LLM (see correct_for_job()); the result is the `OcrResponse`."""
    _check_resource(ctx, params.stable_id)
    result = await correct_for_job(ctx, params, job_user(ctx.job))
    return result.model_dump(mode="json")


# The client job of previewing or writing text corrections (`routers/ocr.py`). The route needs the
# user's session, so the client submits the job (`params: {stable_id, mode: "preview" | "apply"}`, no
# resources: the user's own session holds the TEI lock) and passes its id to the route, which drives it.
register_client_type(TEXT_CORRECTIONS_JOB_TYPE, title="Writing text corrections")

# The client job of the OCR LLM review (`ocr-review.js`): the browser reviews the TEI document page
# window by page window through `POST /api/v1/ocr/llm-review` and saves the findings of each window
# as step `window-<index>`, so that a reload resumes after the saved windows. `params: {stable_id,
# xml_file_id, scope?, xpath?, provider_id, model_id}`; no resources, since a lock would keep the
# user from editing the document under review. The client checks for changes itself: it discards
# the job on resume if the content hash of the XML (`xml_file_id`) is no longer that of the editor.
register_client_type(LLM_REVIEW_JOB_TYPE, title="Finding OCR errors", resume_window=600)
