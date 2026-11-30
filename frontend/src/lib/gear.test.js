import { describe, expect, it } from 'vitest'
import { saveGear, gearKey, gearEq, cleanWeights } from './gear.js'
import { musclesOf, MUSCLES } from './muscles.js'
import { GEAR_MUSCLES, validateGear } from '../../../api/coach/core/gear.js'

const PROPOSAL = {
  summary: 'A plate-loaded shoulder press.',
  confidence: 'medium',
  machine: { name: 'Shoulder press', brand: 'Arsenal', model: 'Reloaded', kind: 'plate-loaded' },
  variants: [
    { grip: 'neutral', label: 'Arsenal shoulder press, neutral grip', bp: 'shoulders', weights: { 'front-delts': 1, triceps: 0.6, 'side-delts': 0.4 }, why: 'Elbows forward.' },
    { grip: 'overhand', label: 'Arsenal shoulder press, overhand grip', bp: 'shoulders', weights: { 'front-delts': 1, 'side-delts': 0.7, triceps: 0.4 }, why: 'Elbows out.' },
  ],
  sources: [{ url: 'https://www.reddit.com/r/weightroom/x', title: 'thread' }, { url: 'javascript:alert(1)' }],
}
let n = 0
const id = () => 'g' + (++n)

describe('saveGear', () => {
  it('makes one exercise per kept grip, with the shares as its muscle weights', () => {
    const S = { customEx: [] }
    const r = saveGear(S, PROPOSAL, [{ grip: 'neutral' }, { grip: 'overhand' }], { id, now: 1 })
    expect(r.created).toHaveLength(2)
    const [neutral, overhand] = S.customEx
    expect(neutral.muscleWeights).toEqual({ 'front-delts': 1, triceps: 0.6, 'side-delts': 0.4 })
    expect(musclesOf(neutral).triceps).toBe(0.6)
    expect(musclesOf(overhand)['side-delts']).toBe(0.7)
    expect(neutral.primaries).toEqual(['front-delts'])
    expect(overhand.primaries).toEqual(['front-delts', 'side-delts'])
    expect(neutral.tg).toBe('front-delts')
    expect(neutral.eq).toBe('leverage machine')
    expect(neutral.custom).toBe(true)
  })

  it('keeps only web links as sources, and the confidence', () => {
    const S = { customEx: [] }
    saveGear(S, PROPOSAL, [{ grip: 'neutral' }], { id, now: 1 })
    expect(S.customEx[0].gear.sources).toEqual([{ url: 'https://www.reddit.com/r/weightroom/x', title: 'thread' }])
    expect(S.customEx[0].gear.confidence).toBe('medium')
  })

  it('takes the name and shares the lifter edited', () => {
    const S = { customEx: [] }
    saveGear(S, PROPOSAL, [{ grip: 'neutral', name: '아스날 숄더 프레스 뉴트럴', weights: { 'front-delts': 0.8, triceps: 0.8 } }], { id, now: 1 })
    expect(S.customEx[0].n).toBe('아스날 숄더 프레스 뉴트럴')
    expect(S.customEx[0].muscleWeights).toEqual({ 'front-delts': 1, triceps: 1 })
  })

  it('updates the same grip of the same machine instead of adding a second one', () => {
    const S = { customEx: [] }
    saveGear(S, PROPOSAL, [{ grip: 'neutral' }], { id, now: 1 })
    const first = S.customEx[0].id
    const r = saveGear(S, PROPOSAL, [{ grip: 'Neutral', weights: { 'front-delts': 1, triceps: 0.8 } }], { id, now: 2 })
    expect(r.updated).toEqual([first])
    expect(S.customEx).toHaveLength(1)
    expect(S.customEx[0].muscleWeights.triceps).toBe(0.8)
  })

  it('skips a grip the answer does not have, or one left with no muscle', () => {
    const S = { customEx: [] }
    const r = saveGear(S, PROPOSAL, [{ grip: 'wide' }, { grip: 'neutral', weights: { nose: 1 } }], { id, now: 1 })
    expect(r.created).toEqual([])
  })
})

describe('helpers', () => {
  it('key a grip by brand and model', () => {
    expect(gearKey({ brand: 'Arsenal', model: 'X', name: 'press' }, 'Neutral')).toBe('arsenal|x#neutral')
    expect(gearKey({ name: 'Seated leg press' }, '')).toBe('seated leg press#')
  })
  it('file a cable machine under cable', () => {
    expect(gearEq('cable')).toBe('cable')
    expect(gearEq('plate-loaded')).toBe('leverage machine')
  })
  it('scale weights so the strongest is 1', () => {
    expect(cleanWeights({ chest: 0.5, triceps: 0.25, foo: 1 })).toEqual({ chest: 1, triceps: 0.5 })
  })
})

describe('the Coach side', () => {
  it('knows the same muscles as the body map', () => {
    expect(GEAR_MUSCLES).toEqual(MUSCLES)
  })
  it('turns an answer into weights the app saves', () => {
    const r = validateGear({ candidates: [{
      summary: 's', confidence: 'high', machine: { name: 'Leg press', kind: 'selectorized' },
      variants: [{ grip: 'feet high', bp: 'upper legs', muscles: [{ muscle: 'gluteal', weight: 0.9 }, { muscle: 'quadriceps', weight: 0.6 }], why: 'w' }]
    }] }, { name: 'Leg press', grips: ['feet high'] })
    expect(r.ok).toBe(true)
    const S = { customEx: [] }
    saveGear(S, r.proposal.candidates[0], [{ grip: 'feet high' }], { id, now: 1 })
    expect(S.customEx[0].muscleWeights).toEqual({ gluteal: 1, quadriceps: 0.65 })
  })
})
