// Machine research (the `gear` job) takes a while, often a minute or more with web search. The
// lifter does not have to wait on the sheet for it: this watches the job in the background and,
// when it ends, raises a popup (GearDone.jsx) that stays until it is answered. A ready answer
// offers the results; a failed one says why and offers to try again with the same machine.
// While the research sheet itself is open it shows the outcome, so no popup is raised then.
//
// The job id is kept in sessionStorage, so a reload in the middle picks the watch up again
// (App.jsx calls resumeGearWatch). A watch that sees nothing for longer than any job can run
// gives up quietly.
import { coachStatus } from './coach-api.js'

const KEY = 'gear_watch_v1'
const POLL_MS = 4000
const GIVE_UP_MS = 15 * 60 * 1000

let timer = null
let watching = null          // { id, at, request }
let sheets = 0               // research sheets open right now

const store = {
  get() { try { return JSON.parse(sessionStorage.getItem(KEY) || 'null') } catch { return null } },
  set(v) { try { v ? sessionStorage.setItem(KEY, JSON.stringify(v)) : sessionStorage.removeItem(KEY) } catch { /* private mode: the watch lives in memory only */ } }
}

/** The research sheet is on screen: it shows the outcome itself. Returns the matching "closed". */
export function sheetOpened() {
  sheets += 1
  let done = false
  return () => { if (!done) { done = true; sheets -= 1 } }
}

function stop() {
  clearTimeout(timer); timer = null
  watching = null
  store.set(null)
}

const popup = props => import('../components/GearDone.jsx').then(m => m.gearDonePopup(props)).catch(() => {})

/** What the watch does with one status answer: 'wait', 'ready', 'failed' or 'gone'. Pure, for the tests. */
export function verdict(s, id) {
  if (!s) return 'wait'                                    // no answer this time (offline): ask again
  if (s.job && (s.job.id === id || !id)) return 'wait'
  if (s.pending?.kind === 'gear' && (s.pending.id === id || !id)) return 'ready'
  if (s.last && s.last.id === id) return s.last.outcome === 'ready' ? 'gone' : 'failed'
  return s.job ? 'wait' : 'gone'
}

async function tick() {
  timer = null
  const w = watching
  if (!w) return
  if (Date.now() - w.at > GIVE_UP_MS) return stop()
  let s = null
  try { s = await coachStatus() } catch { s = null }
  if (watching !== w) return                               // a newer watch took over meanwhile
  const v = verdict(s, w.id)
  if (v === 'wait') { timer = setTimeout(tick, POLL_MS); return }
  stop()
  if (sheets > 0 || (v !== 'ready' && v !== 'failed')) return
  const request = w.request || null
  if (v === 'ready') return popup({ ok: true, name: s.pending.request?.name || request?.name || s.pending.candidates?.[0]?.machine?.name || '' })
  return popup({ ok: false, name: request?.name || '', errorClass: s.last.errorClass, request })
}

/** Start watching the research job `id` (as the server named it when it was queued), for `request`. */
export function watchGear(id, request = null, now = Date.now()) {
  clearTimeout(timer)
  watching = { id: typeof id === 'string' ? id : null, at: now, ...(request ? { request } : {}) }
  store.set(watching)
  timer = setTimeout(tick, POLL_MS)
}

/** Pick up a watch a reload interrupted. */
export function resumeGearWatch() {
  const w = store.get()
  if (!w || watching || Date.now() - (w.at || 0) > GIVE_UP_MS) { if (w && !watching) store.set(null); return }
  watching = w
  timer = setTimeout(tick, 500)
}

export const _forTests = { tick, stop, state: () => ({ watching, sheets }) }
