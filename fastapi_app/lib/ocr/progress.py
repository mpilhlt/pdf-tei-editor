"""
Progress reports of OCR runs.

An engine calls `report_progress()` while `OcrEngine.recognize()` runs. The caller of
`recognize()` receives the reports by running it inside `progress_reporter()`. The reporter is
kept in a context variable, which `asyncio.to_thread()` passes on to the worker thread, so the
signature of `recognize()` does not change and engines that do not report progress need no
change. Reports from other threads than the one running `recognize()` are not received.

The OCR jobs (`fastapi_app/lib/ocr/job_types.py`) pass the job's `ctx.report_threadsafe` and
`ctx.check_cancelled`. A run is cancelled through its progress reports: once the job is
cancelled, the next report raises `JobCancelled`, which stops the engine at the point where it
reports. Engines that do not report progress run to the end; the caller checks for a cancel again
afterwards. Code on the event loop that awaits a long call between two reports (e.g. a request
to an LLM) awaits it through `await_cancellable()`, which stops waiting once the run is cancelled.
"""

import asyncio
import time
from collections.abc import Awaitable, Callable, Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Optional, Protocol, TypeVar

from fastapi_app.lib.i18n.messages import UserMessage

_T = TypeVar("_T")

CANCEL_POLL_INTERVAL = 1.0
"""Seconds between the checks for a cancel while `await_cancellable()` waits."""


class ProgressReport(Protocol):
    """
    Receives a progress report; the signature of `JobContext.report_threadsafe`. A phase with a
    message code also gets `phase_code` and `phase_params`, which the browser translates.
    """

    def __call__(self, *, phase: str, done: Optional[int], total: Optional[int], unit: Optional[str], eta_seconds: Optional[int], **phase_detail: object) -> None: ...


Phase = str | UserMessage
"""A phase of a run: plain text, or a message with a code (a `UserMessage`), which the browser translates."""


CancelCheck = Callable[[], None]
"""Raises (e.g. `JobCancelled`) if the run was cancelled; `JobContext.check_cancelled`."""


_reporter: ContextVar[Optional["ProgressTracker"]] = ContextVar("ocr_progress_reporter", default=None)


class ProgressTracker:
    """Passes progress reports on with an estimate of the remaining time."""

    def __init__(self, report: ProgressReport, clock: Callable[[], float] = time.monotonic, check_cancelled: Optional[CancelCheck] = None):
        self._report = report
        self._clock = clock
        self._check_cancelled = check_cancelled
        self._phase = ""
        self._phase_started = 0.0

    def report(self, phase: Phase, done: Optional[int] = None, total: Optional[int] = None, unit: Optional[str] = None) -> None:
        """
        Report the current phase of the run and, if known, how much of it is done.

        The remaining time of a phase is extrapolated from the time it took to do the units
        done so far.

        Raises:
            JobCancelled: (from `check_cancelled`) if the run was cancelled
        """
        self.check_cancelled()
        now = self._clock()
        text = phase.message if isinstance(phase, UserMessage) else phase
        if text != self._phase:
            self._phase, self._phase_started = text, now
        eta: Optional[int] = None
        if done and total and total > done:
            eta = round((now - self._phase_started) / done * (total - done))
        elif done and total:
            eta = 0
        if isinstance(phase, UserMessage):
            self._report(phase=text, done=done, total=total, unit=unit, eta_seconds=eta, phase_code=phase.code, phase_params=phase.params)
        else:
            self._report(phase=text, done=done, total=total, unit=unit, eta_seconds=eta)

    def check_cancelled(self) -> None:
        """
        Raises:
            JobCancelled: (from `check_cancelled`) if the run was cancelled
        """
        if self._check_cancelled is not None:
            self._check_cancelled()


@contextmanager
def progress_reporter(report: ProgressReport, check_cancelled: Optional[CancelCheck] = None) -> Iterator[ProgressTracker]:
    """
    Receive the progress reports of code run inside this context.

    Args:
        report: Receives the reports, e.g. `ctx.report_threadsafe` of a job
        check_cancelled: Raises if the run was cancelled, e.g. `ctx.check_cancelled`; it is called
            before each report
    """
    tracker = ProgressTracker(report, check_cancelled=check_cancelled)
    token = _reporter.set(tracker)
    try:
        yield tracker
    finally:
        _reporter.reset(token)


def report_progress(phase: Phase, done: Optional[int] = None, total: Optional[int] = None, unit: Optional[str] = None) -> None:
    """
    Report the progress of an OCR run, if the caller receives progress reports.

    Args:
        phase: What the engine is doing, for the user: a message with a code (a `UserMessage`
            of a key ``plugin.<id>:phases.<phase>``), or plain text
        done: Units of the phase done so far, if the phase is counted
        total: Units of the phase in total
        unit: The unit, e.g. "page"

    Raises:
        JobCancelled: if the run was cancelled
    """
    tracker = _reporter.get()
    if tracker is not None:
        tracker.report(phase, done, total, unit)


async def await_cancellable(awaitable: Awaitable[_T], poll_interval: Optional[float] = None) -> _T:
    """
    Await `awaitable`, checking every `poll_interval` seconds (default `CANCEL_POLL_INTERVAL`)
    whether the run was cancelled.

    Without a progress reporter that checks for a cancel, `awaitable` is simply awaited.

    Raises:
        JobCancelled: (from `check_cancelled`) if the run was cancelled meanwhile; `awaitable`
            is cancelled then
    """
    tracker = _reporter.get()
    if tracker is None or tracker._check_cancelled is None:
        return await awaitable
    task = asyncio.ensure_future(awaitable)
    try:
        while True:
            done, _ = await asyncio.wait({task}, timeout=CANCEL_POLL_INTERVAL if poll_interval is None else poll_interval)
            if done:
                return task.result()
            tracker.check_cancelled()
    finally:
        if not task.done():
            task.cancel()
