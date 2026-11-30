// @vitest-environment happy-dom
// "Research a machine": the machine goes out with its grips, and the answer comes back as one card
// per grip whose shares can be changed before they are saved as exercises of your own.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  const m = { S: null, pending: null, job: null, last: null, toast: vi.fn(), refresh: vi.fn() }
  m.store = () => ({ S: m.S, update: fn => { fn(m.S) } })
  m.ui = () => ({ toast: m.toast })
  return m
})
vi.mock('../store/useStore.js', () => {
  const useStore = sel => sel(mocks.store())
  useStore.getState = mocks.store
  return { useStore }
})
vi.mock('../store/useUI.js', () => {
  const useUI = sel => (sel ? sel(mocks.ui()) : mocks.ui())
  useUI.getState = mocks.ui
  return { useUI }
})
vi.mock('../lib/coach-api.js', () => ({
  useCoachStatus: () => ({ pending: mocks.pending, job: mocks.job, last: mocks.last, lastError: null, refresh: mocks.refresh }),
  requestGear: vi.fn(() => Promise.resolve({ job: { id: 'j1' } })),
  resolvePending: vi.fn(() => Promise.resolve({})),
  jobErrorText: c => 'error ' + c,
  isDeclined: e => e?.code === 'declined',
}))
vi.mock('../coach.css', () => ({}))

const api = await import('../lib/coach-api.js')
const { default: GearSheet } = await import('./GearSheet.jsx')

const proposal = () => ({
  id: 'p1', kind: 'gear', summary: 'A plate-loaded shoulder press.', confidence: 'medium',
  machine: { name: 'Shoulder press', brand: 'Arsenal', kind: 'plate-loaded' },
  variants: [
    { grip: 'neutral', label: 'Shoulder press, neutral', bp: 'shoulders', weights: { 'front-delts': 1, triceps: 0.5 }, why: 'Elbows forward.' },
    { grip: 'overhand', label: 'Shoulder press, overhand', bp: 'shoulders', weights: { 'front-delts': 1, 'side-delts': 0.6 }, why: 'Elbows out.' },
  ],
  sources: [{ url: 'https://www.reddit.com/r/weightroom/a', title: 'thread' }],
})

let root, host
const render = el => { act(() => root.render(el)) }
const click = el => act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
const type = (el, v) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v)
  el.dispatchEvent(new Event('input', { bubbles: true }))
})
const button = text => [...host.querySelectorAll('button')].find(b => b.textContent.includes(text))
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host)
  mocks.S = { customEx: [] }; mocks.pending = null; mocks.job = null; mocks.last = null
  vi.clearAllMocks()
})
afterEach(() => { act(() => root.unmount()); host.remove() })

describe('GearSheet', () => {
  it('sends the machine with its grips, split on commas', async () => {
    render(<GearSheet close={() => {}} />)
    const [name, brand, , grips] = host.querySelectorAll('input')
    type(name, 'Shoulder press'); type(brand, 'Arsenal'); type(grips, 'neutral, overhand')
    await act(async () => { button('Research it').dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(api.requestGear).toHaveBeenCalledWith({ name: 'Shoulder press', brand: 'Arsenal', model: '', grips: ['neutral', 'overhand'], note: '' })
  })

  it('shows one card per grip, and saves the shares as changed', () => {
    mocks.pending = proposal()
    const close = vi.fn(), onSaved = vi.fn()
    render(<GearSheet close={close} onSaved={onSaved} />)
    expect(host.textContent).toContain('Elbows forward.')
    expect(host.querySelector('a[href="https://www.reddit.com/r/weightroom/a"]')).not.toBeNull()
    // Triceps on the neutral grip: from .5 to .75.
    const tri = [...host.querySelectorAll('.gear-share')].find(r => r.textContent.includes('Triceps'))
    click([...tri.querySelectorAll('button')].find(b => b.textContent === '.75'))
    click(button('Save'))
    expect(mocks.S.customEx).toHaveLength(2)
    expect(mocks.S.customEx[0].muscleWeights).toEqual({ 'front-delts': 1, triceps: 0.75 })
    expect(mocks.S.customEx[1].muscleWeights).toEqual({ 'front-delts': 1, 'side-delts': 0.6 })
    expect(api.resolvePending).toHaveBeenCalled()
    expect(close).toHaveBeenCalled()
  })

  it('saves nothing when every grip is unticked', () => {
    mocks.pending = proposal()
    render(<GearSheet close={() => {}} />)
    host.querySelectorAll('.pcard-chg input[type=checkbox], .pcard-chg [role=checkbox]').forEach(c => click(c))
    expect(button('Save').disabled).toBe(true)
  })
})
