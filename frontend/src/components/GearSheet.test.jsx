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
vi.mock('../lib/api.js', () => ({ publicUrl: p => 'https://srv.example' + p }))

const api = await import('../lib/coach-api.js')
const { default: GearSheet } = await import('./GearSheet.jsx')

const cand = (m = {}, extra = {}) => ({
  machine: { name: 'Shoulder press', brand: 'Arsenal', model: 'R1', kind: 'plate-loaded', image: 'https://example.com/press.jpg', ...m },
  summary: 'A plate-loaded shoulder press.', confidence: 'medium',
  tags: [{ key: 'Loading', value: 'Plates' }, { key: 'Handles', value: 'Two' }],
  variants: [
    { grip: 'neutral', label: 'Shoulder press, neutral', bp: 'shoulders', weights: { 'front-delts': 1, triceps: 0.5 }, why: 'Elbows forward.' },
    { grip: 'overhand', label: 'Shoulder press, overhand', bp: 'shoulders', weights: { 'front-delts': 1, 'side-delts': 0.6 }, why: 'Elbows out.' },
  ],
  cautions: ['Seat at shoulder height.'],
  ...extra,
})
const proposal = (list = [cand()]) => ({
  id: 'p1', kind: 'gear', candidates: list,
  request: { name: 'Shoulder press', brand: 'Arsenal', grips: ['neutral', 'overhand'] },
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

  it('lists the machines of that name, each with its photo and what tells it apart', () => {
    mocks.pending = proposal([cand(), cand({ name: 'Shoulder press', kind: 'selectorized', image: undefined }, { tags: [{ key: 'Loading', value: 'Stack' }] })])
    render(<GearSheet close={() => {}} />)
    expect(host.querySelectorAll('.gear-cand')).toHaveLength(2)
    expect(host.querySelector('.gear-cand .gear-pic img').getAttribute('src')).toBe('https://example.com/press.jpg')
    expect(host.querySelectorAll('.gear-cand')[1].querySelector('.gear-pic.ph')).not.toBeNull()
    expect(host.textContent).toContain('Arsenal · R1')
    expect(host.textContent).toContain('Stack')
    expect(host.querySelector('.gear-var')).toBeNull()
  })

  it('without a photo, opens the product page, or a photo search when there is none', () => {
    mocks.pending = proposal([cand({ image: undefined, page: 'https://maker.example/press' }), cand({ image: undefined, brand: 'Newtech', model: 'NT-T-PFRD', name: 'Pec deck' })])
    render(<GearSheet close={() => {}} />)
    const [a, b] = host.querySelectorAll('a.gear-pic.ph')
    expect(a.getAttribute('href')).toBe('https://maker.example/press')
    expect(a.textContent).toContain('See it on the product page')
    expect(b.getAttribute('href')).toBe('https://www.google.com/search?tbm=isch&q=Newtech%20NT-T-PFRD%20Pec%20deck')
    expect(b.textContent).toContain('Search for photos')
    expect(a.getAttribute('target')).toBe('_blank')
  })

  it('falls back to that link when a photo fails to load', () => {
    mocks.pending = proposal()
    render(<GearSheet close={() => {}} />)
    act(() => { host.querySelector('.gear-pic img').dispatchEvent(new Event('error')) })
    expect(host.querySelector('a.gear-pic.ph')).not.toBeNull()
  })

  it('shows the photo this server fetched first, then the Coach\'s address, then the link', () => {
    const photo = '/api/coach/gear/photo/' + 'a'.repeat(64)
    mocks.pending = proposal([cand({ photo })])
    render(<GearSheet close={() => {}} />)
    const img = () => host.querySelector('.gear-pic img')
    expect(img().getAttribute('src')).toBe('https://srv.example' + photo)
    act(() => { img().dispatchEvent(new Event('error')) })
    expect(img().getAttribute('src')).toBe('https://example.com/press.jpg')
    act(() => { img().dispatchEvent(new Event('error')) })
    expect(host.querySelector('a.gear-pic.ph')).not.toBeNull()
  })

  it('opens the page with the machine\'s photos from the photo and the name', () => {
    mocks.pending = proposal([cand({ page: 'https://maker.example/press' }), cand({ name: 'Pec deck', brand: 'Newtech', model: 'NT-A-PFRD' })])
    render(<GearSheet close={() => {}} />)
    const pics = host.querySelectorAll('a.gear-pic')
    expect(pics[0].getAttribute('href')).toBe('https://maker.example/press')
    expect(pics[0].querySelector('img')).not.toBeNull()
    expect(pics[1].getAttribute('href')).toContain('google.com/search?tbm=isch&q=Newtech%20NT-A-PFRD%20Pec%20deck')
    const names = host.querySelectorAll('a.gear-name-link')
    expect(names[0].getAttribute('href')).toBe('https://maker.example/press')
    expect(names[1].textContent).toBe('Pec deck')
  })

  it('can be closed while the research runs, to keep using the app', () => {
    mocks.pending = null
    mocks.job = { id: 'j1', kind: 'gear' }
    const close = vi.fn()
    render(<GearSheet close={close} />)
    expect(host.textContent).toContain('keep using the app')
    click(button('Keep using the app'))
    expect(close).toHaveBeenCalled()
    mocks.job = null
  })

  it('takes no photo path that is not this server\'s', async () => {
    const { photoSources } = await import('./GearSheet.jsx')
    expect(photoSources({ photo: 'https://evil.example/x.jpg' })).toEqual([])
    expect(photoSources({ photo: '/api/coach/gear/photo/../../data' })).toEqual([])
  })

  it('goes back to the form, filled in, when the machine is not listed', () => {
    mocks.pending = proposal()
    render(<GearSheet close={() => {}} />)
    click(button('The machine I mean isn’t here'))
    expect(api.resolvePending).toHaveBeenCalledWith({ dismissed: true })
    const [name, brand, , grips] = host.querySelectorAll('input')
    expect(name.value).toBe('Shoulder press')
    expect(brand.value).toBe('Arsenal')
    expect(grips.value).toBe('neutral, overhand')
    expect(host.textContent).toContain('Add the model name on the frame')
  })

  it('opens the machine picked with a large photo, and can go back to the list', () => {
    mocks.pending = proposal([cand(), cand({ name: 'Other press' })])
    render(<GearSheet close={() => {}} />)
    click(host.querySelectorAll('.gear-this')[1])
    expect(host.querySelector('.gear-h').textContent).toBe('Other press')
    expect(host.querySelector('.gear-hero img')).not.toBeNull()
    click(button('See the other candidates'))
    expect(host.querySelectorAll('.gear-cand')).toHaveLength(2)
  })

  it('shows the grips as muscle bars, and saves the shares as changed', () => {
    mocks.pending = proposal()
    const close = vi.fn(), onSaved = vi.fn()
    render(<GearSheet close={close} onSaved={onSaved} />)
    click(button('This is it'))
    expect(button('See the other candidates')).toBeUndefined()
    expect(host.querySelectorAll('.gear-var')).toHaveLength(2)
    expect(host.querySelectorAll('.gear-var')[0].querySelectorAll('.gear-mu')).toHaveLength(2)
    expect(host.querySelector('details.gear-more').open).toBe(false)
    expect(host.querySelector('a[href="https://www.reddit.com/r/weightroom/a"]')).not.toBeNull()
    click(host.querySelectorAll('.gear-edit')[0])
    const tri = [...host.querySelectorAll('.gear-share')].find(r => r.textContent.includes('Triceps'))
    click([...tri.querySelectorAll('button')].find(b => b.textContent === '.75'))
    click(button('Save'))
    expect(mocks.S.customEx).toHaveLength(2)
    expect(mocks.S.customEx[0].muscleWeights).toEqual({ 'front-delts': 1, triceps: 0.75 })
    expect(mocks.S.customEx[1].muscleWeights).toEqual({ 'front-delts': 1, 'side-delts': 0.6 })
    expect(mocks.S.customEx[0].gear.sources[0].url).toBe('https://www.reddit.com/r/weightroom/a')
    expect(api.resolvePending).toHaveBeenCalled()
    expect(close).toHaveBeenCalled()
  })

  it('saves nothing when every grip is unticked', () => {
    mocks.pending = proposal()
    render(<GearSheet close={() => {}} />)
    click(button('This is it'))
    host.querySelectorAll('.gear-var-hd [role=checkbox]').forEach(c => click(c))
    expect(button('Save').disabled).toBe(true)
  })

  it('reads an answer from before the candidate list as one machine', () => {
    mocks.pending = { id: 'old', kind: 'gear', summary: 's', confidence: 'low', machine: { name: 'Old press' }, variants: cand().variants }
    render(<GearSheet close={() => {}} />)
    expect(host.querySelectorAll('.gear-cand')).toHaveLength(1)
    expect(host.textContent).toContain('Old press')
  })
})
