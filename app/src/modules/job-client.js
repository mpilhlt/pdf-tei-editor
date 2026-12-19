/**
 * Client of the job queue (`/api/v1/jobs`): submit, wait for, cancel and drive jobs.
 *
 * Has no plugin imports; everything it needs is passed to the constructor. See
 * docs/code-assistant/jobs.md for the concepts.
 *
 * @import { ApiClientV1, Job, JobErrorInfo, JobEvent, JobListFilter, JobProgress, JobSubmitRequest, JobTypeInfo } from './api-client-v1.js'
 */

import { t, hasTranslation, translateServerMessage } from './i18n.js'

const HOLDER_KEY = 'job-holder'
const HEARTBEAT_INTERVAL = 10000
const MAX_RECONNECT_DELAY = 30000

/** Rejection of {@link JobClient#wait} for a job that failed or expired */
export class JobFailedError extends Error {
  /**
   * @param {string} message
   * @param {number} [status] - HTTP-like status of the job's error
   */
  constructor(message, status = 500) {
    super(message)
    this.name = 'JobFailedError'
    this.status = status
  }
}

/** Rejection of {@link JobClient#wait} for a cancelled job; thrown in a client job body to stop it */
export class JobCancelledError extends Error {
  /** @param {string} [message] */
  constructor(message = t('common:job.cancelled')) {
    super(message)
    this.name = 'JobCancelledError'
  }
}

/** Rejection of a client job run whose lease this tab lost and could not take back */
export class JobLeaseLostError extends Error {
  /** @param {string} reason - Why the job could not be claimed again */
  constructor(reason) {
    super(t('common:job.lease_lost', { reason }))
    this.name = 'JobLeaseLostError'
  }
}

/**
 * Whether an API error is a 409 Conflict (e.g. a lease that is no longer held)
 * @param {unknown} error
 * @returns {boolean}
 */
function isConflict(error) {
  return typeof error === 'object' && error !== null && /** @type {{statusCode?: number}} */ (error).statusCode === 409
}

/**
 * Runs `fn` every `ms` milliseconds; returns a function that stops it. The default uses
 * `setInterval`; the jobs plugin passes one driven by a Web Worker, whose timers are not throttled
 * in hidden tabs.
 * @typedef {(fn: () => void, ms: number) => () => void} Ticker
 */

/** @type {Ticker} */
const intervalTicker = (fn, ms) => {
  const id = setInterval(fn, ms)
  return () => clearInterval(id)
}

/**
 * @typedef {Object} JobRun
 * @property {Job} job - The claimed job, with its saved steps
 * @property {<T>(key: string, fn: () => Promise<T>) => Promise<T>} step - Return the saved result of the step, or run `fn` and save its result
 * @property {(progress: Partial<JobProgress>) => Promise<void>} report - Report progress; throws {@link JobCancelledError} if a cancel was requested
 */

/**
 * A source of job events that the client uses instead of opening an EventSource of its own, e.g.
 * the `job` events of the editor's SSE stream.
 * @typedef {Object} JobEventFeed
 * @property {(listener: (event: JobEvent) => void) => () => void} subscribe - Returns a function that removes the listener
 * @property {() => boolean} connected - Whether events arrive; while false, {@link JobClient#wait} polls
 */

/**
 * @typedef {Object} JobClientOptions
 * @property {ApiClientV1} api
 * @property {Pick<Storage, 'getItem' | 'setItem'>} sessionStorage
 * @property {JobEventFeed} [feed] - Source of the events; without it, the client opens `eventsUrl` with `eventSourceFactory`
 * @property {(url: string) => EventSource} [eventSourceFactory] - Required without `feed`
 * @property {string|(() => Promise<string>)} [eventsUrl] - URL of the job event stream, or a function that returns a new one for every connection; required without `feed`. A browser `EventSource` cannot send the session header, so in the frontend pass `() => client.getJobEventsUrl({ mine: 'true' })`, whose URLs carry a single-use stream token
 * @property {number} [pollInterval] - Milliseconds between polls while the stream is in error (default 2000)
 * @property {number} [safetyPollInterval] - Milliseconds between polls of a waited job while the stream seems fine, in case events were missed anyway (default 30000)
 * @property {number} [reconnectBase] - First reconnect delay in milliseconds, doubled up to 30 s (default 1000)
 * @property {Ticker} [ticker] - Drives the heartbeats of client jobs (default: `setInterval`)
 */

export class JobClient {
  #api
  /** @type {JobEventFeed|null} */
  #feed
  #eventSourceFactory
  #sessionStorage
  #eventsUrl
  #pollInterval
  #safetyPollInterval
  /** @type {Set<() => void>} Functions that fetch the state of a waited job again */
  #pendingWaits = new Set()
  #reconnectBase
  /** @type {Ticker} */
  #ticker
  /** @type {Set<(event: JobEvent) => void>} */
  #listeners = new Set()
  /** @type {EventSource|null} */
  #source = null
  /** @type {ReturnType<typeof setTimeout>|null} */
  #reconnectTimer = null
  #reconnectDelay
  #streamInError = false
  /** @type {string|null} */
  #lastEventId = null
  /** Set while `eventsUrl` is being resolved */
  #opening = false
  /** @type {Promise<JobTypeInfo[]>|null} */
  #types = null

  /** @param {JobClientOptions} options */
  constructor({ api, feed, eventSourceFactory, sessionStorage, eventsUrl, pollInterval = 2000, safetyPollInterval = 30000, reconnectBase = 1000, ticker = intervalTicker }) {
    if (!feed && (!eventSourceFactory || !eventsUrl)) throw new Error('JobClient needs a feed, or an eventSourceFactory and an eventsUrl')
    this.#api = api
    this.#feed = feed ?? null
    this.#eventSourceFactory = eventSourceFactory
    this.#sessionStorage = sessionStorage
    this.#eventsUrl = eventsUrl
    this.#pollInterval = pollInterval
    this.#safetyPollInterval = safetyPollInterval
    this.#reconnectBase = reconnectBase
    this.#reconnectDelay = reconnectBase
    this.#ticker = ticker
  }

  /**
   * Submit a job.
   * @param {string} type
   * @param {*} params
   * @param {{resources?: string[], inputHash?: string, idempotencyKey?: string}} [options]
   * @returns {Promise<Job>}
   */
  async submit(type, params, { resources, inputHash, idempotencyKey } = {}) {
    /** @type {JobSubmitRequest} */
    const body = { type, params }
    if (resources) body.resources = resources
    if (inputHash) body.input_hash = inputHash
    return this.#api.jobsSubmit(body, { idempotencyKey })
  }

  /**
   * @param {string} jobId
   * @returns {Promise<Job>}
   */
  async get(jobId) {
    return this.#api.jobsGet(jobId)
  }

  /**
   * @param {JobListFilter} [filter]
   * @returns {Promise<Job[]>}
   */
  async list(filter) {
    return this.#api.jobsList(filter)
  }

  /**
   * Request cancellation of a job.
   * @param {string} jobId
   * @returns {Promise<void>}
   */
  async cancel(jobId) {
    await this.#api.jobsCancel(jobId)
  }

  /**
   * The registered job types (cached).
   * @returns {Promise<JobTypeInfo[]>}
   */
  async types() {
    if (!this.#types) {
      this.#types = this.#api.jobsTypes().catch((error) => {
        this.#types = null
        throw error
      })
    }
    return this.#types
  }

  /**
   * Listen to the job events of the user. With a feed, the listener is added to it. Otherwise all
   * listeners share one EventSource, which is opened for the first listener and closed after the
   * last one is removed.
   * @param {(event: JobEvent) => void} listener
   * @returns {() => void} Function that removes the listener
   */
  subscribe(listener) {
    if (this.#feed) return this.#feed.subscribe(listener)
    this.#listeners.add(listener)
    if (!this.#source && !this.#opening && this.#reconnectTimer === null) this.#open()
    return () => {
      this.#listeners.delete(listener)
      if (this.#listeners.size === 0) this.#close()
    }
  }

  /**
   * Whether events may be missed, so that {@link JobClient#wait} must poll.
   * @returns {boolean}
   */
  #inError() {
    return this.#feed ? !this.#feed.connected() : this.#streamInError
  }

  /** Open the EventSource, resuming after the last event seen. */
  #open() {
    const eventsUrl = /** @type {string|(() => Promise<string>)} */ (this.#eventsUrl)
    if (typeof eventsUrl === 'string') {
      this.#connect(eventsUrl)
      return
    }
    this.#opening = true
    eventsUrl().then(
      (url) => {
        this.#opening = false
        if (!this.#source && this.#listeners.size > 0) this.#connect(url)
      },
      () => {
        this.#opening = false
        this.#streamInError = true
        if (this.#listeners.size > 0) this.#scheduleReconnect()
      }
    )
  }

  /**
   * Open the EventSource at a URL.
   * @param {string} eventsUrl
   */
  #connect(eventsUrl) {
    let url = eventsUrl
    if (this.#lastEventId !== null) {
      url += `${url.includes('?') ? '&' : '?'}last_event_id=${encodeURIComponent(this.#lastEventId)}`
    }
    const source = /** @type {(url: string) => EventSource} */ (this.#eventSourceFactory)(url)
    this.#source = source
    source.addEventListener('job', (message) => {
      this.#streamInError = false
      this.#reconnectDelay = this.#reconnectBase
      /** @type {JobEvent} */
      let event
      try {
        event = JSON.parse(message.data)
      } catch {
        return
      }
      const id = message.lastEventId || (event.id !== null && event.id !== undefined ? String(event.id) : '')
      if (id) this.#lastEventId = id
      for (const listener of [...this.#listeners]) listener(event)
    })
    source.onopen = () => {
      this.#streamInError = false
    }
    source.onerror = () => {
      this.#streamInError = true
      source.close()
      if (this.#source !== source) return
      this.#source = null
      this.#scheduleReconnect()
    }
  }

  /** Open the stream again after a delay that doubles with each failure, up to 30 s. */
  #scheduleReconnect() {
    const delay = this.#reconnectDelay
    this.#reconnectDelay = Math.min(delay * 2, MAX_RECONNECT_DELAY)
    this.#reconnectTimer = setTimeout(() => {
      this.#reconnectTimer = null
      if (this.#listeners.size > 0) this.#open()
    }, delay)
  }

  /** Close the EventSource and cancel a pending reconnect. */
  #close() {
    if (this.#reconnectTimer !== null) {
      clearTimeout(this.#reconnectTimer)
      this.#reconnectTimer = null
    }
    this.#source?.close()
    this.#source = null
    this.#streamInError = false
    this.#reconnectDelay = this.#reconnectBase
  }

  /**
   * Fetch the state of every waited job again, e.g. after a reconnection of the feed or when the
   * server reports lost events, since {@link JobClient#wait} would otherwise miss a final state
   * that was sent in the gap.
   */
  recheck() {
    for (const refetch of [...this.#pendingWaits]) refetch()
  }

  /**
   * Wait until a job is finished. Aborting the signal only stops waiting; the job keeps running.
   * Rejects {@link JobFailedError} with status 404 if the job is deleted while it is waited for.
   * @param {string} jobId
   * @param {{signal?: AbortSignal}} [options]
   * @returns {Promise<unknown>} The result of the job
   */
  wait(jobId, { signal } = {}) {
    return new Promise((resolve, reject) => {
      let settled = false
      /** @type {(() => void)|null} */
      let unsubscribe = null
      /** @type {ReturnType<typeof setInterval>|null} */
      let pollTimer = null
      /** @type {ReturnType<typeof setInterval>|null} */
      let safetyTimer = null

      // a failed refetch is retried with the next poll, except for a job that no longer exists
      const refetch = () => {
        this.get(jobId).then(check, (error) => {
          if (/** @type {{statusCode?: number}} */ (error)?.statusCode === 404) fail(new JobFailedError(`The job ${jobId} no longer exists`, 404))
        })
      }
      const cleanup = () => {
        settled = true
        unsubscribe?.()
        if (pollTimer !== null) clearInterval(pollTimer)
        if (safetyTimer !== null) clearInterval(safetyTimer)
        this.#pendingWaits.delete(refetch)
        signal?.removeEventListener('abort', onAbort)
      }
      /** @param {Pick<Job, 'status'|'result'|'error'>} state */
      const check = (state) => {
        if (settled) return
        switch (state.status) {
          case 'done':
            cleanup()
            resolve(state.result)
            break
          case 'error':
          case 'expired':
            cleanup()
            reject(new JobFailedError(jobErrorMessage(state.error) ?? `The job ${state.status === 'expired' ? 'expired' : 'failed'}`, state.error?.status ?? 500))
            break
          case 'cancelled':
            cleanup()
            reject(new JobCancelledError())
            break
        }
      }
      /** @param {unknown} error */
      const fail = (error) => {
        if (settled) return
        cleanup()
        reject(error)
      }
      const onAbort = () => fail(new DOMException(t('common:job.wait_aborted'), 'AbortError'))

      if (signal?.aborted) return onAbort()
      signal?.addEventListener('abort', onAbort)
      // subscribe before the first get() so that no event is missed
      unsubscribe = this.subscribe((event) => {
        if (event.job_id === jobId) check(event)
      })
      this.get(jobId).then(check, fail)
      this.#pendingWaits.add(refetch)
      pollTimer = setInterval(() => {
        if (this.#inError()) refetch()
      }, this.#pollInterval)
      // events can be missed although the stream seems fine (e.g. a stream that another page of
      // the session took over), so a waited job is also polled now and then
      safetyTimer = setInterval(refetch, this.#safetyPollInterval)
    })
  }

  /**
   * The id of this browser tab as lease holder of client jobs, created once per tab and kept
   * across reloads (session storage).
   * @returns {string}
   */
  get holder() {
    return this.#holder()
  }

  /**
   * The id of this browser tab as lease holder of client jobs, created once per tab.
   * @returns {string}
   */
  #holder() {
    let holder = this.#sessionStorage.getItem(HOLDER_KEY)
    if (!holder) {
      holder = crypto.randomUUID()
      this.#sessionStorage.setItem(HOLDER_KEY, holder)
    }
    return holder
  }

  /**
   * Run a client job: submit it (or resume `jobId`), claim it, keep its lease with heartbeats and
   * finish it with the result of `body`. Steps saved by an earlier run are not run again.
   *
   * If the lease expired meanwhile (the server answers 409, e.g. because a hidden tab's heartbeats
   * were delayed and the job became `interrupted`), the job is claimed again with the same holder
   * and the call is repeated. If that fails too (the job expired, finished or another tab took
   * it), the run fails with {@link JobLeaseLostError}.
   * @template T
   * @param {string} type
   * @param {*} params
   * @param {(run: JobRun) => Promise<T>} body - Throw {@link JobCancelledError} to finish the job as cancelled
   * @param {{resources?: string[], inputHash?: string, jobId?: string}} [options]
   * @returns {Promise<T>}
   */
  async runClientJob(type, params, body, { resources, inputHash, jobId } = {}) {
    const holder = this.#holder()
    const submitted = jobId ? { id: jobId } : await this.submit(type, params, { resources, inputHash })
    const job = await this.#api.jobsClaim(submitted.id, { holder })
    const steps = { ...(job.steps ?? {}) }
    let cancelRequested = false
    /** @type {JobLeaseLostError|null} */
    let lost = null

    /**
     * Call `fn`; if the lease was lost, claim the job again and call it once more.
     * @template R
     * @param {() => Promise<R>} fn
     * @returns {Promise<R>}
     */
    const withLease = async (fn) => {
      if (lost) throw lost
      try {
        return await fn()
      } catch (error) {
        if (!isConflict(error)) throw error
        try {
          await this.#api.jobsClaim(job.id, { holder })
        } catch (claimError) {
          lost = new JobLeaseLostError(claimError instanceof Error ? claimError.message : String(claimError))
          throw lost
        }
        return await fn()
      }
    }

    const stopHeartbeat = this.#ticker(async () => {
      if (lost) return
      try {
        const current = await withLease(() => this.#api.jobsHeartbeat(job.id, { holder }))
        if (current?.cancel_requested) cancelRequested = true
      } catch {
        // a failed heartbeat is retried; the lease expires only after several missed ones, and a
        // lost lease is reported by the next call of the body
      }
    }, HEARTBEAT_INTERVAL)

    /** @type {JobRun} */
    const run = {
      job,
      step: async (key, fn) => {
        if (key in steps) return steps[key].result
        if (lost) throw lost
        const result = await fn()
        await withLease(() => this.#api.jobsSaveStep(job.id, key, { holder, result }))
        steps[key] = { result, at: new Date().toISOString() }
        return result
      },
      report: async (progress) => {
        const current = await withLease(() => this.#api.jobsReport(job.id, { holder, progress }))
        if (current?.cancel_requested || cancelRequested) throw new JobCancelledError()
      }
    }

    try {
      let result
      try {
        result = await body(run)
      } catch (error) {
        if (error instanceof JobCancelledError) {
          await withLease(() => this.#api.jobsFinish(job.id, { holder, cancelled: true })).catch(() => {})
        } else {
          const message = error instanceof Error ? error.message : String(error)
          await withLease(() => this.#api.jobsFinish(job.id, { holder, error: { message, status: 500 } })).catch(() => {})
        }
        throw error
      }
      await withLease(() => this.#api.jobsFinish(job.id, { holder, result }))
      return result
    } finally {
      stopHeartbeat()
    }
  }
}

/**
 * Describe the state of an unfinished job for the user, with the progress and the estimated
 * remaining time of the current phase if the job reports them.
 * @param {Job} job
 * @param {string} [heading] - What the job does; prefixed as "heading: ..."
 * @returns {string} E.g. "Recognizing text, pages 12 of 71, about 2 minutes left"
 */
export function formatJobProgress(job, heading = '') {
  if (job.status === 'queued') {
    return t('common:job.queued')
  }
  const progress = job.progress
  if (!progress || (!progress.phase && !progress.total)) {
    return t('common:job.may_take_a_while', { heading: heading || t('common:job.working') })
  }
  let message = jobPhase(progress)
  if (progress.total) {
    const counts = t('common:job.counts', { done: progress.done ?? 0, total: progress.total })
    if (progress.unit) message += `${message ? ', ' : ''}${jobUnit(progress.unit)} ${counts}`
    else message += message ? ` (${counts})` : counts
  }
  const eta = progress.eta_seconds
  if (typeof eta === 'number' && eta > 0) {
    if (eta < 60) {
      message += `, ${t('common:job.eta_under_a_minute')}`
    } else {
      const minutes = Math.round(eta / 60)
      message += `, ${t('common:job.eta_minutes', { count: minutes })}`
    }
  }
  return heading ? `${heading}: ${message}` : message
}

/**
 * The phase of a job's progress in the active locale: the text of its code, else its plain `phase`.
 * @param {JobProgress} progress
 * @returns {string}
 */
export function jobPhase(progress) {
  const detail = progress.phase_detail
  if (detail?.code) return translateServerMessage({ code: detail.code, params: detail.params, message: progress.phase ?? '' })
  return progress.phase ?? ''
}

/**
 * The name of the units of a job's progress in the active locale (`common:job.units.<unit>`), else the unit as it is.
 * @param {string} unit - E.g. 'pages'
 * @returns {string}
 */
function jobUnit(unit) {
  const key = `common:job.units.${unit}`
  return hasTranslation(key) ? t(key) : unit
}

/**
 * The message of a job or event in the active locale: the text of its message code, else its
 * plain `message`.
 * @param {Pick<Job, 'message'|'message_detail'>} job
 * @returns {string|null}
 */
export function jobMessage(job) {
  const detail = job.message_detail
  if (detail?.code) return translateServerMessage({ code: detail.code, params: detail.params, message: job.message ?? '' })
  return job.message ?? null
}

/**
 * The message of a job error in the active locale: the text of its code, else its `message`.
 * @param {JobErrorInfo|null|undefined} error
 * @returns {string|null} Null without an error
 */
export function jobErrorMessage(error) {
  if (!error) return null
  if (error.code) return translateServerMessage({ code: error.code, params: error.params ?? {}, message: error.message })
  return error.message
}
