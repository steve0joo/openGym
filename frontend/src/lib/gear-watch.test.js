// @vitest-environment happy-dom
// Machine research in the background: the watch raises the popup when the job ends, unless the
// research sheet is already showing it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ status: null, popup: vi.fn() }))
vi.mock('./coach-api.js', () => ({ coachStatus: vi.fn(async () => mocks.status) }))
vi.mock('../components/GearDone.jsx', () => ({ gearDonePopup: mocks.popup }))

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
  beforeEach(() => { vi.useFakeTimers(); mocks.popup.mockClear(); sessionStorage.clear() })
  afterEach(() => { _forTests.stop(); vi.useRealTimers() })

  it('raises the popup when the answer is ready, named after the machine', async () => {
    mocks.status = { job: { id: 'j1' } }
    watchGear('j1', { name: 'Pec deck' })
    await vi.advanceTimersByTimeAsync(4100)
    expect(mocks.popup).not.toHaveBeenCalled()
    mocks.status = { job: null, pending: { id: 'j1', kind: 'gear', request: { name: 'Pec deck fly' } } }
    await vi.advanceTimersByTimeAsync(4100)
    expect(mocks.popup).toHaveBeenCalledTimes(1)
    expect(mocks.popup).toHaveBeenCalledWith({ ok: true, name: 'Pec deck fly' })
    expect(sessionStorage.getItem('gear_watch_v1')).toBeNull()
    await vi.advanceTimersByTimeAsync(20000)
    expect(mocks.popup).toHaveBeenCalledTimes(1)   // once, then the watch is done
  })

  it('says why when the research failed, and keeps the machine for a retry', async () => {
    mocks.status = { job: null, pending: null, last: { id: 'j2', outcome: 'failed', errorClass: 'timeout' } }
    watchGear('j2', { name: 'Leg press', brand: 'Newtech' })
    await vi.advanceTimersByTimeAsync(4100)
    expect(mocks.popup).toHaveBeenCalledWith({ ok: false, name: 'Leg press', errorClass: 'timeout', request: { name: 'Leg press', brand: 'Newtech' } })
  })

  it('stays quiet while the sheet is open and showing it', async () => {
    const closed = sheetOpened()
    mocks.status = { job: null, pending: { id: 'j3', kind: 'gear' } }
    watchGear('j3')
    await vi.advanceTimersByTimeAsync(4100)
    expect(mocks.popup).not.toHaveBeenCalled()
    closed(); closed()   // twice is once
    expect(_forTests.state().sheets).toBe(0)
  })

  it('picks a watch up again after a reload', async () => {
    sessionStorage.setItem('gear_watch_v1', JSON.stringify({ id: 'j4', at: Date.now() }))
    mocks.status = { job: null, pending: { id: 'j4', kind: 'gear' } }
    resumeGearWatch()
    await vi.advanceTimersByTimeAsync(600)
    expect(mocks.popup).toHaveBeenCalledTimes(1)
  })

  it('drops a stale watch instead of resuming it', async () => {
    sessionStorage.setItem('gear_watch_v1', JSON.stringify({ id: 'j5', at: Date.now() - 60 * 60 * 1000 }))
    resumeGearWatch()
    expect(_forTests.state().watching).toBeNull()
    expect(sessionStorage.getItem('gear_watch_v1')).toBeNull()
  })
})
