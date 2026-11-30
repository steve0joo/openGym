// @vitest-environment happy-dom
// The popup after machine research ends elsewhere: results or later, or why it failed and a retry.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ gearSheet: vi.fn() }))
vi.mock('../lib/coach-api.js', () => ({ jobErrorText: c => 'error ' + c }))
vi.mock('./GearSheet.jsx', () => ({ gearSheet: mocks.gearSheet }))
vi.mock('../coach.css', () => ({}))
const { default: GearDone } = await import('./GearDone.jsx')

let host, root
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); mocks.gearSheet.mockClear() })
afterEach(() => { act(() => root.unmount()); host.remove() })
const render = el => act(() => root.render(el))
const button = text => [...host.querySelectorAll('button')].find(b => b.textContent === text)
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 0)) })

describe('GearDone', () => {
  it('ready: names the machine and opens the results', async () => {
    const close = vi.fn()
    render(<GearDone ok name="Pec deck fly" close={close} />)
    expect(host.textContent).toContain('Machine research is ready')
    expect(host.textContent).toContain('Pec deck fly')
    act(() => button('See the results').click())
    await settle()
    expect(close).toHaveBeenCalled()
    expect(mocks.gearSheet).toHaveBeenCalledWith('')
  })

  it('ready: Later only closes', () => {
    const close = vi.fn()
    render(<GearDone ok name="x" close={close} />)
    act(() => button('Later').click())
    expect(close).toHaveBeenCalled()
    expect(mocks.gearSheet).not.toHaveBeenCalled()
  })

  it('failed: says why and tries again with the same machine', async () => {
    const request = { name: 'Leg press', brand: 'Newtech' }
    render(<GearDone ok={false} name="Leg press" errorClass="timeout" request={request} close={() => {}} />)
    expect(host.textContent).toContain('Machine research didn’t finish')
    expect(host.textContent).toContain('error timeout')
    act(() => button('Try again').click())
    await settle()
    expect(mocks.gearSheet).toHaveBeenCalledWith(request)
  })
})
