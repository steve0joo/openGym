// @vitest-environment happy-dom
// Machine research in the background: the watch says when the job ends, unless the sheet is
// already showing it, and opens the answer from its toast.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ status: null, toast: vi.fn(), gearSheet: vi.fn() }))
vi.mock('./coach-api.js', () => ({
  coachStatus: vi.fn(async () => mocks.status),
  jobErrorText: c => 'error ' + c
}))
vi.mock('../store/useUI.js', () => ({ useUI: { getState: () => ({ toast: mocks.toast }) } }))
vi.mock('../components/GearSheet.jsx', () => ({ gearSheet: mocks.gearSheet }))

const { verdict, watchGear, resumeGearWatch, sheetOpened, _forTests } = await import('./gear-watch.js')

describe('verdict', () => {
  it('waits while the job runs, or while no answer came', () => {
    expect(verdict({ job: { id: 'j1' } }, 'j1')).toBe('wait')
    expect(verdict(null, 'j1')).toBe('wait')
  })
  it('is ready when the research waits as the proposal', () => {
    expect(verdict({ job: null, pending: { id: 'j1', kind: 'gear' } }, 'j1')).toBe('ready')
  })
  it('failed when the job ended without an answer', () => {
    expect(verdict({ job: null, pending: null, last: { id: 'j1', outcome: 'failed', errorClass: 'timeout' } }, 'j1')).toBe('failed')
  })
  it('gone when the answer was already dealt with, or the job is nowhere', () => {
    expect(verdict({ job: null, pending: null, last: { id: 'j1', outcome: 'ready' } }, 'j1')).toBe('gone')
    expect(verdict({ job: null, pending: null, last: null }, 'j1')).toBe('gone')
  })
})

describe('the watch', () => {
  beforeEach(() => { vi.useFakeTimers(); mocks.toast.mockClear(); mocks.gearSheet.mockClear(); sessionStorage.clear() })
  afterEach(() => { _forTests.stop(); vi.useRealTimers() })

  it('raises a toast with Open when the answer is ready, and Open brings the sheet back', async () => {
    mocks.status = { job: { id: 'j1' } }
    watchGear('j1')
    await vi.advanceTimersByTimeAsync(4100)
    expect(mocks.toast).not.toHaveBeenCalled()
    mocks.status = { job: null, pending: { id: 'j1', kind: 'gear' } }
    await vi.advanceTimersByTimeAsync(4100)
    expect(mocks.toast).toHaveBeenCalledTimes(1)
    const [msg, opts] = mocks.toast.mock.calls[0]
    expect(msg).toBe('Machine research is ready.')
    expect(opts.action).toBe('Open')
    await opts.onAction()
    expect(mocks.gearSheet).toHaveBeenCalled()
    expect(sessionStorage.getItem('gear_watch_v1')).toBeNull()
  })

  it('says why when the research failed', async () => {
    mocks.status = { job: null, pending: null, last: { id: 'j2', outcome: 'failed', errorClass: 'timeout' } }
    watchGear('j2')
    await vi.advanceTimersByTimeAsync(4100)
    expect(mocks.toast.mock.calls[0][0]).toBe('Machine research didn’t finish. error timeout')
  })

  it('stays quiet while the sheet is open and showing it', async () => {
    const closed = sheetOpened()
    mocks.status = { job: null, pending: { id: 'j3', kind: 'gear' } }
    watchGear('j3')
    await vi.advanceTimersByTimeAsync(4100)
    expect(mocks.toast).not.toHaveBeenCalled()
    closed(); closed()   // twice is once
    expect(_forTests.state().sheets).toBe(0)
  })

  it('picks a watch up again after a reload', async () => {
    sessionStorage.setItem('gear_watch_v1', JSON.stringify({ id: 'j4', at: Date.now() }))
    mocks.status = { job: null, pending: { id: 'j4', kind: 'gear' } }
    resumeGearWatch()
    await vi.advanceTimersByTimeAsync(600)
    expect(mocks.toast).toHaveBeenCalledTimes(1)
  })

  it('drops a stale watch instead of resuming it', async () => {
    sessionStorage.setItem('gear_watch_v1', JSON.stringify({ id: 'j5', at: Date.now() - 60 * 60 * 1000 }))
    resumeGearWatch()
    expect(_forTests.state().watching).toBeNull()
    expect(sessionStorage.getItem('gear_watch_v1')).toBeNull()
  })
})
