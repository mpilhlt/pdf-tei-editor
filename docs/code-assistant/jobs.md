# Long-Running Jobs

Long-running work (text recognition, LLM passes, extraction, backups) runs as a **job** on [fastapi-jobqueue](https://github.com/cboulanger/fastapi-jobqueue). Its README documents the library: statuses, leases, steps, the REST API and the event streams. This page covers what the editor adds in `fastapi_app/lib/jobs/`. Design and decisions: issue #961.

## When to Use a Job

Use a job when a request can take longer than a reverse proxy waits for a response (about a minute), when the user should see progress or be able to cancel, or when the work should survive a page reload. A job is not needed for work that finishes within a few seconds.

- **Server job**: a handler runs in one of the workers. Progress, cancel and the result go through the job.
- **Client job**: the browser drives the work step by step (e.g. a sequence of requests of a frontend plugin); the job records the steps so that a reload can resume them.

## The Manager

`fastapi_app/main.py` creates the manager of each worker at module level, mounts its routes under `/api/v1/jobs` and runs it in the app's lifespan after the plugins are initialized, so that every job type is registered before the worker claims queued jobs. All workers share the store `data/db/jobs.db`. Finished jobs are kept for 1 hour (`retention=3600`), interrupted ones can be resumed for 15 minutes (`resume_window=900`).

```python
from fastapi_app.lib.jobs import get_job_manager

job = await get_job_manager().submit("my-plugin.import", {"collection": "c1"}, owner=user["username"], resources=[f"file:{stable_id}"])
```

`get_job_manager()` is also a FastAPI dependency. Everything below is importable from `fastapi_app.lib.jobs`.

## Registering a Job Type

Server jobs register their handler with the `job_type` decorator, at import time of the module (a plugin's `plugin.py` or `routes.py`). Names are namespaced by plugin. Registering a name again replaces the type and its handler (jobs that already run keep theirs), so a plugin that is initialized again at runtime can register its types again.

```python
from pydantic import BaseModel
from fastapi_jobqueue import JobContext
from fastapi_app.lib.jobs import job_type, job_user


class ImportParams(BaseModel):
    collection: str


@job_type("my-plugin.import", title="Import documents", roles=["admin"], params_model=ImportParams, max_concurrent=1)
async def run_import(ctx: JobContext, params: ImportParams) -> dict:
    user = job_user(ctx.job)  # the owner's user dict; PermissionError if the user was deleted
    for i, item in enumerate(items, 1):
        if not ctx.has_step(item.id):
            await ctx.save_step(item.id, await import_item(item, user))
        await ctx.report(done=i, total=len(items), unit="documents", phase="Importing")
    return {"imported": len(items)}
```

- `title` is shown in the jobs list (`GET /api/v1/jobs/types` returns `JobTypeInfo` with `name`, `title`, `driver`, `roles`).
- `roles`: a user needs one of them to submit the type through the REST API (403 otherwise); `None` allows all users. Server code that calls `submit()` directly is not checked.
- `max_concurrent` limits the active jobs of the type across all workers; further jobs wait as `queued`.
- `resumable=True` runs the handler again after a worker restart, with the steps saved so far; steps must therefore be idempotent. Without it, an interrupted job fails. Save a step right after the handler stores a result (a new file version, an output file), so that a resumed run does not store it twice; see [Worker Restarts](#worker-restarts).
- Client jobs: `register_client_type("my-plugin.review", title="Review", roles=None, resume_window=600)`.

### The Handler

- `await ctx.report(done=, total=, unit=, phase=, message=)` updates the progress; omitted fields keep their value, except that a new phase starts without the counts of the previous one, so a phase reported without `done`/`total` is shown as indeterminate. Writes are coalesced to one per second, a new phase or message is written at once.
- `ctx.report()`, `ctx.save_step()` and `ctx.check_cancelled()` raise `JobCancelled` when the user cancelled the job. It is a `BaseException`, so `except Exception` blocks do not swallow it; never catch it with `except BaseException` without re-raising.
- Blocking work belongs in `asyncio.to_thread()`; from the thread, report with `ctx.report_threadsafe(...)` and check `ctx.check_cancelled()`.
- An awaited call that can take long between two reports (e.g. a request to an LLM) does not see a cancel until it returns. Inside an OCR `progress_reporter()`, await it through `await_cancellable()` (`fastapi_app/lib/ocr/progress.py`), which checks for a cancel every second and then cancels the call; the LLM correction pass does so for each window.
- A message for users is reported with a code: `await ctx.report(message_code="plugin.<id>:<key>", message_params={...})` (or a core key without `:`, see [Server messages](i18n.md#server-messages)). The job manager renders the English `message` from the catalogs (`render_job_message()` in `fastapi_app/lib/jobs/manager.py`), and the `jobs` and `jobs-admin` plugins show the code in the user's locale (`jobMessage()`, `jobErrorMessage()` in `app/src/modules/job-client.js`). A plain `message=` has no translation.
- The phase of the progress works the same way (fastapi-jobqueue 0.4): `await ctx.report(phase_code="plugin.<id>:phases.<phase>", phase_params={...})` sets `progress.phase` to the English text and `progress.phase_detail` to the code; `formatJobProgress()` shows it in the user's locale, and the unit (`unit="pages"`) as `common:job.units.<unit>` where the catalog has it. Code that reports through a callback passes a `UserMessage` as the phase: `report_progress(user_message(...), done, total, unit)` in an OCR engine (`fastapi_app/lib/ocr/progress.py`), the label of `thread_callbacks()` (`fastapi_app/lib/jobs/adapters.py`), and the phase of `RequestJob.report()`. A plain `phase=` has no translation.
- Errors of the job API: the job manager runs with `structured_errors=True`, so an error with a message code (those of the job queue, `server:jobqueue.errors.*`, and those of `EditorJobHooks`, `server:jobs.errors.*`) has the detail `{code, params, message}`, which the client translates. Code that turns a `JobQueueError` into an `HTTPException` uses `job_http_error()` (`fastapi_app/lib/jobs/http_errors.py`), which keeps the code.
- An exception fails the job with its message (status 500, or the exception's integer `status_code`); an exception with a string `code` attribute (and a `params` mapping) gives the error that message code. The result must be JSON-serializable.

## Job Types of the Editor

| Type | Driver | Defined in | Notes |
| --- | --- | --- | --- |
| `ocr` | server | `fastapi_app/lib/ocr/job_types.py` | Text recognition; `max_concurrent=1`, resumable, takes the OCR engine lock |
| `ocr.llm-correction` | server | `fastapi_app/lib/ocr/job_types.py` | LLM correction of a text layer; resumable |
| `ocr.text-corrections` | client | `fastapi_app/lib/ocr/job_types.py` | Written through a route inside `run_request_job` |
| `ocr.llm-review` | client | `fastapi_app/lib/ocr/job_types.py` | One step per page window, resumed through `jobs.resume` |
| `extract` | server | `fastapi_app/lib/extraction/job_types.py` | Extraction, including the `ocr` step; resumable |
| `backup-restore.backup` | server | `fastapi_app/plugins/backup_restore/plugin.py` | Resumable (starts over); see below |
| `test.progress` | server | `fastapi_app/lib/jobs/core_types.py` | For E2E tests of the job UI |

The type names are constants in the modules above (`OCR_JOB_TYPE`, `LLM_CORRECTION_JOB_TYPE`, `TEXT_CORRECTIONS_JOB_TYPE`, `LLM_REVIEW_JOB_TYPE`, `EXTRACT_JOB_TYPE`, `BACKUP_JOB_TYPE`).

### Example: the Backup Job

`POST /api/plugins/backup-restore/backup` (roles `admin` or `backup`) submits `backup-restore.backup` (`max_concurrent=1`) and returns the job (202). The handler writes the ZIP to `job_output_dir(job.id)`; the result is `{download, filename, size, sha256}`. The plugin serves status, cancel and the file under `/api/plugins/backup-restore/backup/{job_id}` (`/cancel`, `/file`) instead of `/api/v1/jobs`, since the plugin session cookie covers `/api/plugins/`, so the file streams to disk through a navigation. These routes accept only backup jobs of the user (admins: all).

## Resources and Locks

A job lists the files it works on as resources `file:<stable_id>`. `EditorJobHooks` maps them to the editor's file locks (`fastapi_app/lib/core/locking.py`) under the holder id `job:<job id>`:

- On submit, it first checks each resource (`check_file_resources`): the id must name an existing file (400 otherwise; also for ids with the prefix `local:`, such as the OCR engine lock, which jobs cannot take through their resources), and the job's owner must be allowed to edit it (`check_file_access(file, user, "edit")`, 403 otherwise). This applies to every submit, also to server code that calls `submit()` directly; `submit_ocr_job` and `submit_extract_job` turn these errors into `HTTPException`s with the same status. Tests that mock the file repository patch `fastapi_app.lib.jobs.hooks._file_repository` (and `hooks.check_file_access`).
- Then it locks each file; if one is locked by a user or another job, it gives back the locks already taken and the submit fails with 409 (`ResourceBusy`).
- The locks of an active job are refreshed with its lease (every few seconds). Jobs that wait (`queued`, e.g. behind `max_concurrent`, or `interrupted`) have no lease; the lock refresher (`job_lock_refresher`, started with the manager in the app lifespan) refreshes their locks every 30 s. So the locks do not become stale before the job finishes, expires or is deleted, when they are released.
- If another holder took a file's lock anyway (e.g. after a server pause made it stale), the next renewal of an active job finds it and cancels the job, so that the handler does not write a document someone else edits.
- A user who opens a locked file sees "This document is locked while a background job runs on it." (registered with `register_lock_holder("job:", code="locks.job")`).
- The user's own editing lock also blocks the job; release it before submitting a job on the open document, or let the job work on a new version.
- Input check: a job submitted with `input_hash=files_input_hash(resources)` (sha256 over the current content hashes of its files) is not resumed if a file changed in the meantime. Jobs without `file:` resources are never refused this way; a client job checks for changes on the client.

### The OCR Engine Lock

Only one OCR engine run happens at a time on the server, whichever job runs it (the `ocr` job, the `ocr` step of the `extract` job). `max_concurrent` limits one job type only, and a per-process semaphore does not reach the other uvicorn workers, so `recognize_for_job()` runs the engine inside `ocr_engine_lock(ctx)` (`fastapi_app/lib/ocr/job_types.py`). It takes the lock `OCR_ENGINE_LOCK_ID` (`local:ocr-engine`) in the file lock table under the holder `job:<job id>`:

- A busy engine means waiting, never 409. The job retries every `OCR_ENGINE_POLL_INTERVAL` (1 s), reports the phase `OCR_ENGINE_WAIT_PHASE` ("Waiting for another text recognition to finish") and can be cancelled while it waits; it then ends `cancelled` without running the engine.
- While the engine runs, the lock is renewed every `OCR_ENGINE_RENEW_INTERVAL` (30 s, well below `LOCK_TIMEOUT_SECONDS`). It is released when the run ends, also after a cancel or an error. The lock of a worker that died becomes stale and is taken over.
- OCRmyPDF waits for all queued pages when its executor loop ends with an exception other than `KeyboardInterrupt` or an `Exception`, and `JobCancelled` is neither. `FootnoteMarkerExecutor` (`fastapi_app/plugins/ocrmypdf/ocrmypdf_plugin.py`) therefore turns a cancel raised in a page's progress report into a `KeyboardInterrupt`, on which OCRmyPDF drops the queued pages, and raises the `JobCancelled` again afterwards; only the pages already being recognized finish.
- The engine runs in a thread through the `OcrEngineRun` that `ocr_engine_lock()` yields (`await run_engine(engine.recognize, ...)`), not through a bare `asyncio.to_thread()`, and its progress reporter checks for a cancel with `run_engine.check_cancelled`. A thread cannot be stopped from outside: if the job's task is cancelled while the engine runs (worker stop, lost lease, deletion of an active job), `OcrEngineRun.stop()` makes the engine's next progress report raise `JobCancelled`, and the lock is kept and renewed until the thread returns, at most `OCR_ENGINE_STOP_TIMEOUT` (30 min), so that no second engine run starts meanwhile. An engine that reports progress per page therefore lets a stopping worker exit after the current page. A cancel through the progress reports ends the thread first and does not wait.
- Ids with the prefix `LOCAL_LOCK_PREFIX` (`local:`, `fastapi_app/lib/core/locking.py`) lock resources of this instance, not files: `get_all_active_locks()` leaves them out, so neither the file list nor the lock sync with other instances (webdav-sync) sees them, and acquiring them ignores the locks of remote instances.

## Worker Restarts

Plugin upgrades ("Apply plugin changes", "Upgrade installed") and data restores restart the worker processes (`fastapi_app/lib/core/worker_recycle.py`). A stopping worker cancels its running server jobs and releases their leases; the maintenance of the next worker queues a resumable job again (at most `MAX_ATTEMPTS` times) and fails any other one with "The job was interrupted: its worker restarted or stopped responding." Client jobs that a browser tab drives are claimed again by the tab; a client job that a route runs (`run_request_job`, lease holder prefix `REQUEST_HOLDER_PREFIX`) fails with its request.

The editor's server job types are resumable. Their handlers save a step once they stored a result, and skip the work of a saved step when they run again:

| Step | Saved by | Holds |
| --- | --- | --- |
| `ocr:stored` (`OCR_STORED_STEP`) | `ocr`, `extract` with OCR | `OcrStoredStep`: the PDF with the OCR result and the engine's report; the engine is not run again |
| `ocr:llm-correction` (`OCR_LLM_STEP`) | `ocr`, `extract` with OCR and LLM correction | `LlmCorrectionStep`: the corrected PDF and the outcome of the pass |
| `llm-correction:stored` (`LLM_CORRECTION_STEP`) | `ocr.llm-correction` | `LlmCorrectionStep` |
| `extract` | `extract` | The extraction response |

These steps are saved with `_save_stored_step()`, which ignores a requested cancel (`ctx.save_step()` raises `JobCancelled`), since the result is stored already. Work that is cut off before its step is saved runs again from the start: OCRmyPDF cannot continue a file, so a recognition starts over; the backup removes the partial ZIP from its output directory and starts over.

`GET /api/v1/plugins/admin/restart/jobs` (admins) lists the running jobs that a restart interrupts, with `resumes` for each (`jobs_interrupted_by_restart()`, `fastapi_app/lib/jobs/restart.py`): active server jobs and client jobs run by a route, those that fail first. The plugin manager dialog lists them in the confirmation of "Apply plugin changes" and "Upgrade all".

## Files a Job Produces

A job writes downloadable output to `job_output_dir(job_id)` (`data/jobs/<job id>`, created on demand; not in `data/tmp`, which the garbage collection empties) and returns their URLs, made with `job_file_url(job_id, name)` (`/api/v1/jobs/{job_id}/files/{name}`). The route serves a file to the users who may view the job and 404 otherwise. The directory is removed when the job is deleted, by the user or after the retention time.

## Jobs Driven by a Request

A route that needs the user's session (e.g. OCR text corrections) cannot run as a server job. The client registers a client type (`register_client_type`), submits a job of it, and passes the job id to the route. The route runs its work inside `run_request_job`:

```python
async with run_request_job(job_id, principal) as job:  # principal: Depends(current_principal)
    await job.report(done=1, total=10, phase="Correcting")  # raises RequestJobCancelled after a cancel
    await asyncio.to_thread(work, *thread_callbacks(job.report_threadsafe, job.check_cancelled))
    job.set_result({"pages": 10})
```

- It claims the job (holder `request:<uuid>`; 404 if it does not exist or is not visible, 409 if it cannot be claimed), renews the lease every `lease_ttl / 3` and records a requested cancel.
- Normal exit finishes the job `done` with the result; `RequestJobCancelled` finishes it `cancelled` and is re-raised; any other exception finishes it `error` with `{"message", "status"}` (the exception's `status_code`, else 500) and is re-raised.
- `check_cancelled()` is sync and thread-safe; `report_threadsafe(**fields)` writes on the event loop without waiting.
- Backstop: `cancel_unclaimed_client_jobs()` (`fastapi_app/lib/jobs/hooks.py`, run in the loop of `job_lock_refresher` every 30 s) cancels every job with driver `client` that is still `queued` more than `UNCLAIMED_CLIENT_JOB_MAX_AGE` (300 s) after its creation. Without it, a job whose client vanished before claiming it (browser closed, failed cancel) would stay `queued` forever, since only finished jobs expire, and show a widget on every login. Server jobs and claimed client jobs are not touched. A job whose cancel fails is logged and skipped; the others are still cancelled.
- A client that cannot pass the request (e.g. a validation error before the route runs) leaves the job `queued` without a lease, and it does not expire by itself: the client must cancel it (`jobs.cancel`, which finishes a queued job at once and leaves a finished one as it is). The `text-corrections` plugin (`app/src/plugins/text-corrections/plugin.js`) does so for every failed request. It also calls `jobs.wait(id).catch(() => {})`, since the `jobs` plugin notifies the error of a job that this tab does not wait for, and the caller already reports the error of the route.
- `thread_callbacks(report, check_cancelled)` returns `(progress_callback(current, total, label), cancellation_check() -> bool)` for code with such callbacks (e.g. `update_tei_metadata`, whose label is the `UserMessage` `metadata.update.progress`). It also works with `ctx.report_threadsafe` / `ctx.check_cancelled` of a server job.

## Event Delivery to the Browser

A browser tab receives job events through the editor's SSE stream (`/api/v1/sse/subscribe`), not through a stream of its own: browsers allow only six connections per host on HTTP/1.1, and every tab already holds one for the SSE stream. `job_sse_bridge()` (`fastapi_app/lib/jobs/sse_bridge.py`, in the app lifespan next to `job_lock_refresher`) subscribes in each worker to the manager's event bus and sends each event as SSE event `job` to the sessions whose SSE stream this worker serves and whose user may see the job (the owner, admins, everyone for visibility `users`; the rule of `JobManager.can_view`). The data is the event JSON of `/api/v1/jobs/events` plus the job's `owner`. If the bridge's queue overflows, it drops events and sends `jobsResync` to all sessions, which then list the jobs again.

`/api/v1/jobs/events` and `/api/v1/jobs/{job_id}/events` remain for the CLI and other clients.

## Frontend: `JobClient`

`app/src/modules/job-client.js` has no plugin imports. It gets its events either from a `feed` (`{subscribe(listener) -> unsubscribe, connected() -> boolean}`), which the `jobs` plugin passes, or, without a feed, from an EventSource of its own: `{ api, sessionStorage, eventSourceFactory, eventsUrl }` (`eventsUrl` = a URL, or a function that returns a new one for each connection, such as `() => client.getJobEventsUrl({ mine: 'true' })`, whose URLs carry a single-use stream token). `api` is the `ApiClientV1`, whose `jobs*` methods mirror `/api/v1/jobs` (`jobsSubmit` takes an `idempotencyKey` option, sent as `Idempotency-Key` through the `headers` argument of `callApi`).

- `submit(type, params, {resources, inputHash, idempotencyKey})`, `get`, `list`, `cancel`, `types()` (cached).
- `subscribe(listener)`: adds the listener to the feed; without a feed, one shared EventSource (event `job`), opened for the first listener, closed after the last. After an error it reconnects with `last_event_id` after 1, 2, 4 ... max 30 s.
- `wait(jobId, {signal})`: resolves `job.result`; rejects `JobFailedError` (`.status`, `.message`) for `error`/`expired` and `JobCancelledError` for `cancelled`. It polls every 2 s while the stream (or feed) is in error, and every 30 s in any case, since events can be missed although the stream seems fine. Aborting the signal only stops waiting. If a refetch returns 404 (the job was deleted), it rejects `JobFailedError` with status 404 and stops polling; other refetch errors are retried with the next poll.
- `recheck()`: fetches the state of every waited job again; call it when events may have been missed (the `jobs` plugin does after a reconnection and on `jobsResync`).
- `runClientJob(type, params, body, {resources, inputHash, jobId})`: submits (or resumes `jobId`), claims with the tab's holder (`sessionStorage['job-holder']`), heartbeats every 10 s and calls `body({job, step, report})`. `step(key, fn)` returns a saved result instead of running `fn`; `report(progress)` throws `JobCancelledError` after a cancel request, which finishes the job as cancelled. Other errors finish it `error` with status 500. When a call answers 409 (the lease lapsed, the job is `interrupted`), the job is claimed again with the same holder and the call repeated; if that claim fails (expired, finished, taken by another tab), the run fails with `JobLeaseLostError`. The heartbeat runs on the `ticker` option (default `setInterval`); the `jobs` plugin passes `workerTicker` (`app/src/modules/worker-ticker.js`), a Web Worker timer, because browsers throttle the timers of hidden tabs and minimized windows (Chrome to one per minute, Firefox by a time budget) beyond the 30 s lease.
- `formatJobProgress(job, heading?)`: "Recognizing text, pages 12 of 71, about 2 minutes left".
- `holder`: the tab's lease holder id.

## Frontend: the `jobs` Plugin

`app/src/plugins/jobs/plugin.js` (`getDependency('jobs')`, `window.jobs` in tests) builds the `JobClient` after login, with the `job` events of the `sse` plugin as its feed (it opens no EventSource; `wait()` polls while the SSE stream is not open), rebuilds it when the session changes and drops it on logout. Use it instead of constructing a `JobClient`:

- `client` (the `JobClient`; throws before login), `submit(type, params, options)`, `wait(jobId, {signal})`, `cancel(jobId)`, `runClientJob(type, params, body, options)`.
- **Widgets**: every unfinished job of the user (`queued`, `active`, `interrupted`) is shown (not the jobs of other users, whose events admins also receive) as a progress widget with id `job-<job id>`, the type's title, `formatJobProgress(job)` (or `job.message` when the job reports no progress) and `progress.value` (null: indeterminate). The cancel button cancels the job; the widget shows "Cancelling…" until the job is finished. A job submitted with `data.minimized === true` starts minimized. Callers must not show widgets of their own for jobs: the plugin already does, in every tab of the user.
- **Errors**: a failed or expired job is reported in an error dialog (`dialog.error()`, not a toast, since the widget disappears) unless this tab waits for it with `wait()` or runs it with `runClientJob()`; then the caller reports the error, also in a dialog for long jobs such as the OCR review. Finished and cancelled jobs only remove their widget.
- **Missed events**: after login, after each (re)connection of the SSE stream and on `jobsResync`, the plugin lists the unfinished jobs (`list({mine: true, status: [...]})`) fetches the jobs of widgets that are no longer listed (`get`; a 404 removes the widget), and passes the states through the feed, so that widgets and pending `wait()` calls see them; `client.recheck()` covers waited jobs of other users. A final state is handled once, whether it arrives as an event or a fetched state.
- **Reload**: the list re-creates the widgets. Then the plugin lists the resumable client jobs (`list({mine: true, resumable: true})`) and decides with `resumeAction()` (`app/src/plugins/jobs/job-tab-channel.js`): interrupted jobs whose lease holder is this tab are resumed without asking, interrupted jobs of other tabs after the user confirmed (otherwise cancelled); active jobs that another tab holds are left alone. Jobs of a type without a `jobs.resume` contribution are cancelled.
- **Duplicated tabs**: the holder id lives in session storage, which "Duplicate tab" copies. The tabs coordinate over the BroadcastChannel `pte-jobs` (`JobTabChannel`): a tab marks the jobs it runs with `runClientJob()` and answers pings for them and for its holder id. After login, a tab whose holder id another live tab answers for stores a fresh one (`ensureOwnHolder()`), and an `active` job of its own holder is resumed only if no live tab answers within 500 ms (`isDriven()`); after a plain reload no tab answers, so the job resumes as before.

```javascript
/**
 * @import { JobResumeContribution } from '../jobs/plugin.js'
 */
import ep from '../../extension-points.js'

class MyPlugin extends Plugin {
  static extensionPoints = [ep.jobs.resume];

  /**
   * Extension point handler for `ep.jobs.resume`.
   * Called by JobsPlugin after login to resume interrupted client jobs.
   * Delegates to {@link MyPlugin#getResumeContribution}.
   * @returns {JobResumeContribution}
   */
  [ep.jobs.resume]() { return this.getResumeContribution() }

  /**
   * Describes how jobs of type `my-plugin.review` are resumed.
   * @returns {JobResumeContribution}
   */
  getResumeContribution() {
    return { type: 'my-plugin.review', resume: async (job) => { await this.#review(job.params, job.id) } }
  }

  /**
   * Runs the review; with a `jobId`, resumes that job and skips the saved steps.
   * @param {Record<string, unknown>} params - Job parameters
   * @param {string} [jobId] - Id of an interrupted job to resume
   * @returns {Promise<unknown>} The job result
   */
  async #review(params, jobId) {
    return this.getDependency('jobs').runClientJob('my-plugin.review', params, async ({ step, report }) => {
      // ...
    }, { jobId })
  }
}
```

The E2E tests in `app/src/plugins/jobs/tests/e2e/jobs-progress.spec.js` use the core type `test.progress`. `ProgressBar` and the `progress*` SSE events (`app/src/plugins/progress/plugin.js`, test routes in `fastapi_app/routers/sse.py`) still exist for plugins outside this repository; they are deprecated for new code, which uses jobs.

## Frontend: the `jobs-admin` Plugin

`app/src/plugins/jobs-admin/plugin.js` adds the admin-only menu entry "Jobs" (Admin menu, section System) and a dialog with a table of the jobs of all users (type title from `jobsTypes()`, owner, status, `formatJobProgress`, created, updated). Filters: status (unfinished or all) and type. Rows have Cancel (unfinished) or Delete (finished); "Cancel all unfinished" asks for confirmation and calls `jobsCancelAll`. The dialog does not use the SSE feed: while open it calls `jobsList()` every 5 s, and the timer stops when it closes. The timer starts only if the dialog is still open after the first refresh; on logout or loss of the admin role the plugin stops it and closes the dialog. Admins get every user's jobs from `jobsList()` unless `mine` is set. Privacy and cancel rights are enforced by the library routes and covered in `tests/unit/fastapi/test_jobs_infrastructure.py` (jobs of others are 404 for non-admins; shared jobs are visible but 403 for cancel and delete; cancelling a finished job returns it unchanged). E2E: `app/src/plugins/jobs-admin/tests/e2e/jobs-admin.spec.js`.

## Testing

```python
from fastapi_jobqueue import MemoryJobStore
from fastapi_app.lib.jobs import create_job_manager, set_job_manager
from fastapi_app.lib.jobs.routes import include_job_routes

manager = create_job_manager(MemoryJobStore())  # registers all known job types
set_job_manager(manager)
app = FastAPI(lifespan=manager.lifespan)  # add job_lock_refresher(interval=...) to test waiting jobs' locks
api_v1 = APIRouter(prefix="/api/v1")
include_job_routes(api_v1)
app.include_router(api_v1)
with TestClient(app) as client:  # the context runs the lifespan, which starts the manager
    ...
```

Use `client.portal.call(manager.cancel, job_id)` to call async manager methods from the test. `tests/unit/fastapi/test_jobs_infrastructure.py` is the reference. The core job type `test.progress` (params `steps`, `delay_ms`, `fail`) is meant for E2E tests of the job UI. With `phase`, `unit`, `result` and `cancel_result` (a cancel then ends the job `done` with that result) it stands in for jobs that the E2E environment cannot run; `tests/e2e/tests/helpers/ocr-job-helper.js` answers the OCR routes with such jobs.
