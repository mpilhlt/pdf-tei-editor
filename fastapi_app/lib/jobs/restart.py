"""
The jobs that a restart of the worker processes interrupts (plugin upgrades, data restores).

When a worker stops, its running server jobs release their leases: a resumable job is queued
again and resumed by another worker, any other one fails. A client job that a route runs
(`run_request_job`) fails with its request. Client jobs that a browser tab drives are not
affected, since the tab claims them again.
"""

from __future__ import annotations

from fastapi_jobqueue import JobManager
from pydantic import BaseModel

from .registry import get_job_type_info
from .request_job import REQUEST_HOLDER_PREFIX


class RestartJobInfo(BaseModel):
    """A running job that a restart of the worker processes interrupts."""

    id: str
    type: str
    title: str
    owner: str
    resumes: bool
    """Whether the job is resumed after the restart; otherwise it fails."""


async def jobs_interrupted_by_restart(manager: JobManager) -> list[RestartJobInfo]:
    """The running jobs that a restart of the worker processes interrupts, those that fail first."""
    interrupted: list[RestartJobInfo] = []
    for job in await manager.list(statuses=("active",)):
        if job.driver == "server":
            job_type = manager.types.get(job.type)
            resumes = job_type is not None and job_type.resumable
        elif job.lease is not None and job.lease.holder.startswith(REQUEST_HOLDER_PREFIX):
            resumes = False
        else:
            continue
        info = get_job_type_info(job.type)
        interrupted.append(RestartJobInfo(id=job.id, type=job.type, title=info.title if info else job.type, owner=job.owner, resumes=resumes))
    interrupted.sort(key=lambda j: j.resumes)
    return interrupted
