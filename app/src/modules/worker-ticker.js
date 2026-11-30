/**
 * A {@link Ticker} driven by a dedicated Web Worker. Browsers throttle the timers of hidden tabs
 * and minimized windows (Chrome to one wake-up per minute, Firefox by a time budget), which delays
 * `setInterval` callbacks beyond the lease of a client job. Timers inside a worker are not subject
 * to that throttling, and the messages it posts reach the page promptly. Falls back to
 * `setInterval` where workers are unavailable.
 *
 * @import { Ticker } from './job-client.js'
 */

const WORKER_SOURCE = `
let id = null
self.onmessage = (event) => {
  if (id !== null) clearInterval(id)
  id = event.data > 0 ? setInterval(() => self.postMessage(0), event.data) : null
}
`

/** @type {string|null} */
let workerUrl = null

/** @type {Ticker} */
export const workerTicker = (fn, ms) => {
  /** @type {Worker} */
  let worker
  try {
    workerUrl ??= URL.createObjectURL(new Blob([WORKER_SOURCE], { type: 'text/javascript' }))
    worker = new Worker(workerUrl)
  } catch {
    const id = setInterval(fn, ms)
    return () => clearInterval(id)
  }
  worker.onmessage = () => fn()
  worker.postMessage(ms)
  return () => worker.terminate()
}
