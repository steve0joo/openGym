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
  machine: { name: 'Shoulder press', brand: 'Arsenal', kind: 'plate-loaded', image: 'https://example.com/press.jpg' },
  request: { name: 'Shoulder press', brand: 'Arsenal', grips: ['neutral', 'overhand'] },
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

  it('asks first whether it is the right machine, with its photo', () => {
    mocks.pending = proposal()
    render(<GearSheet close={() => {}} />)
    expect(host.querySelector('.gear-photo img').getAttribute('src')).toBe('https://example.com/press.jpg')
    expect(host.textContent).toContain('Is this the machine you meant?')
    expect(host.querySelector('.gear-var')).toBeNull()
    expect(button('Save')).toBeUndefined()
  })

  it('shows a placeholder when there is no photo, or it fails to load', () => {
    mocks.pending = { ...proposal(), machine: { name: 'Press' } }
    render(<GearSheet close={() => {}} />)
    expect(host.querySelector('.gear-photo-ph')).not.toBeNull()
    mocks.pending = proposal()
    render(<GearSheet close={() => {}} key="b" />)
    act(() => { host.querySelector('.gear-photo img').dispatchEvent(new Event('error')) })
    expect(host.querySelector('.gear-photo-ph')).not.toBeNull()
  })

  it('goes back to the form, filled in, when it is not the right machine', () => {
    mocks.pending = proposal()
    render(<GearSheet close={() => {}} />)
    click(button('Not this one'))
    expect(api.resolvePending).toHaveBeenCalledWith({ dismissed: true })
    const [name, brand, , grips] = host.querySelectorAll('input')
    expect(name.value).toBe('Shoulder press')
    expect(brand.value).toBe('Arsenal')
    expect(grips.value).toBe('neutral, overhand')
    expect(host.textContent).toContain('Add the model name on the frame')
  })

  it('shows the grips as muscle bars, and saves the shares as changed', () => {
    mocks.pending = proposal()
    const close = vi.fn(), onSaved = vi.fn()
    render(<GearSheet close={close} onSaved={onSaved} />)
    click(button('Yes, that’s it'))
    expect(host.querySelectorAll('.gear-var')).toHaveLength(2)
    expect(host.querySelectorAll('.gear-var')[0].querySelectorAll('.gear-mu')).toHaveLength(2)
    // The reasons and sources stay folded.
    expect(host.querySelector('details.gear-more').open).toBe(false)
    expect(host.querySelector('a[href="https://www.reddit.com/r/weightroom/a"]')).not.toBeNull()
    // Triceps on the neutral grip: from .5 to .75.
    click(host.querySelectorAll('.gear-edit')[0])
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
    click(button('Yes, that’s it'))
    host.querySelectorAll('.gear-var-hd input[type=checkbox], .gear-var-hd [role=checkbox], .gear-var-hd button:first-child').forEach(c => click(c))
    expect(button('Save').disabled).toBe(true)
  })
})
