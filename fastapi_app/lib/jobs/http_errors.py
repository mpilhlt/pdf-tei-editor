"""HTTP errors of the job queue's errors (`JobQueueError`), with their message codes."""

from __future__ import annotations

from fastapi import HTTPException
from fastapi_jobqueue.errors import JobQueueError


def job_http_error(error: JobQueueError) -> HTTPException:
    """
    The HTTPException of a job queue error. An error with a message code (the job queue's own, or
    one of `EditorJobHooks`) gets the detail `{code, params, message}`, which the browser
    translates, like the job API with `structured_errors` (see `fastapi_app/lib/jobs/manager.py`).
    """
    if error.code:
        return HTTPException(status_code=error.status_code, detail={"code": error.code, "params": error.params, "message": error.message})
    return HTTPException(status_code=error.status_code, detail=error.message)
