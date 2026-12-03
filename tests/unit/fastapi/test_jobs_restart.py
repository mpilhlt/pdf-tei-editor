"""
Tests for the list of the jobs that a restart of the worker processes interrupts.

@testCovers fastapi_app/lib/jobs/restart.py
"""

import asyncio
import unittest
from unittest.mock import patch

from fastapi_jobqueue import JobContext, JobManager, MemoryJobStore

from fastapi_app.lib.jobs import JobTypeInfo, jobs_interrupted_by_restart
from fastapi_app.lib.jobs import restart as restart_module
from fastapi_app.lib.jobs.request_job import REQUEST_HOLDER_PREFIX


class TestJobsInterruptedByRestart(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.manager = JobManager(MemoryJobStore(), poll_interval=0.01)
        self.release = asyncio.Event()

        async def wait(ctx: JobContext, params: object) -> None:
            await self.release.wait()

        self.manager.handler("resumable", resumable=True)(wait)
        self.manager.handler("plain")(wait)
        self.manager.register_type("client", driver="client")
        titles = {"resumable": "Resumable job", "plain": "Plain job"}
        lookup = patch.object(restart_module, "get_job_type_info", lambda name: JobTypeInfo(name=name, title=titles[name], driver="server", roles=None) if name in titles else None)
        lookup.start()
        self.addCleanup(lookup.stop)
        await self.manager.start()
        self.addAsyncCleanup(self.manager.stop)
        self.addAsyncCleanup(self._release)

    async def _release(self) -> None:
        self.release.set()

    async def wait_active(self, count: int) -> None:
        for _ in range(500):
            if len(await self.manager.list(statuses=("active",))) >= count:
                return
            await asyncio.sleep(0.01)
        self.fail("The jobs did not start")

    async def test_lists_running_server_jobs_and_request_jobs_those_that_fail_first(self) -> None:
        resumable = await self.manager.submit("resumable", None, owner="alice")
        plain = await self.manager.submit("plain", None, owner="bob")
        request = await self.manager.submit("client", None, owner="carol")
        tab = await self.manager.submit("client", None, owner="dave")
        queued = await self.manager.submit("client", None, owner="erin")
        await self.manager.claim(request.id, f"{REQUEST_HOLDER_PREFIX}1")
        await self.manager.claim(tab.id, "tab-1")
        await self.wait_active(4)

        jobs = [j.model_dump() for j in await jobs_interrupted_by_restart(self.manager)]

        self.assertEqual(sorted(jobs[:2], key=lambda j: j["owner"]), [
            {"id": plain.id, "type": "plain", "title": "Plain job", "owner": "bob", "resumes": False},
            {"id": request.id, "type": "client", "title": "client", "owner": "carol", "resumes": False},
        ])
        self.assertEqual(jobs[2:], [{"id": resumable.id, "type": "resumable", "title": "Resumable job", "owner": "alice", "resumes": True}])
        # neither the job that a tab drives nor a queued job is interrupted
        self.assertNotIn(tab.id, [j["id"] for j in jobs])
        self.assertNotIn(queued.id, [j["id"] for j in jobs])

    async def test_no_running_jobs(self) -> None:
        self.assertEqual(await jobs_interrupted_by_restart(self.manager), [])
