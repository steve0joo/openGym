// A machine the Coach researched (the `gear` job, api/coach/core/gear.js), saved as exercises of
// your own: one per grip, each with the muscle shares the lifter accepted.
//
// Why one exercise per grip and not a grip on each set: everything that reads muscles (the body
// map, recovery, the week's balance, the Coach) already reads an exercise's `muscleWeights`. A
// grip on the set would have taught every one of them a new field. This way none of them changes,
// and a neutral-grip press and an overhand one keep histories of their own, as they should.
//
// Saving the same machine again (a re-research, a correction) updates the exercise that grip
// already has, found by its `gear` key, instead of adding a second one beside it.

import { MUSCLES, MUSCLE_MODEL, inMuscleOrder } from './muscles.js'
import { uid } from './format.js'

const PRIMARY_AT = 0.7   // a share this high is a primary muscle on the exercise's tags
const clip = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '')
const low = s => String(s || '').trim().toLowerCase()

/** The identity of one grip of one machine: brand, model or name, and grip. */
export function gearKey(machine, grip) {
  const m = machine || {}
  const what = [low(m.brand), low(m.model) || low(m.name)].filter(Boolean).join('|')
  return what + '#' + low(grip)
}

/** The equipment an exercise of this machine is filed under. */
export function gearEq(kind) {
  const k = low(kind)
  if (/cable|pulley/.test(k)) return 'cable'
  if (/smith/.test(k)) return 'smith machine'
  if (/sled/.test(k)) return 'sled machine'
  return 'leverage machine'
}

/** Weights cleaned to the map's muscles, 0 to 1, the strongest at 1. Empty when nothing is left. */
export function cleanWeights(weights) {
  const out = {}
  for (const [k, v] of Object.entries(weights || {})) {
    const w = Number(v)
    if (MUSCLES.includes(k) && w > 0 && w <= 1) out[k] = w
  }
  const top = Math.max(0, ...Object.values(out))
  if (!(top > 0)) return {}
  return Object.fromEntries(Object.entries(out).map(([k, w]) => [k, Math.round((w / top) * 100) / 100]))
}

/**
 * Apply the variants the lifter kept to `S.customEx`, in place (call it inside `update`).
 * `picks` is `[{ grip, name?, weights? }]`: the grip of a variant, and the name and weights as the
 * lifter left them on the card (each falls back to the Coach's). Returns `{ created, updated }`, ids.
 */
export function saveGear(S, proposal, picks, { id, now = Date.now() } = {}) {
  const made = { created: [], updated: [] }
  if (!S || !proposal || !Array.isArray(proposal.variants)) return made
  if (!Array.isArray(S.customEx)) S.customEx = []
  const machine = proposal.machine || {}
  const sources = (Array.isArray(proposal.sources) ? proposal.sources : [])
    .filter(s => /^https?:\/\//i.test(s?.url || ''))
    .slice(0, 8)
    .map(s => ({ url: String(s.url).slice(0, 500), ...(s.title ? { title: clip(s.title, 200) } : {}) }))
  for (const pick of picks || []) {
    const v = proposal.variants.find(x => low(x.grip) === low(pick?.grip))
    if (!v) continue
    const weights = cleanWeights(pick.weights || v.weights)
    if (!Object.keys(weights).length) continue
    const name = clip(pick.name, 100) || clip(v.label, 100) || clip(machine.name, 100)
    if (!name) continue
    const ordered = inMuscleOrder(Object.keys(weights))
    const primaries = ordered.filter(m => weights[m] >= PRIMARY_AT)
    const secondaries = ordered.filter(m => weights[m] < PRIMARY_AT)
    const tg = Object.entries(weights).sort((a, b) => b[1] - a[1])[0][0]
    const key = gearKey(machine, v.grip)
    const gear = {
      key,
      name: clip(machine.name, 120),
      ...(machine.brand ? { brand: clip(machine.brand, 120) } : {}),
      ...(machine.model ? { model: clip(machine.model, 120) } : {}),
      grip: clip(v.grip, 60),
      confidence: ['high', 'medium', 'low'].includes(proposal.confidence) ? proposal.confidence : 'low',
      ...(sources.length ? { sources } : {}),
      at: now
    }
    const fields = {
      n: name, bp: v.bp || 'full body', tg, sm: secondaries, primaries, secondaries,
      muscleGroups: [...primaries, ...secondaries], muscleWeights: weights,
      eq: gearEq(machine.kind), mv: MUSCLE_MODEL, gear,
      desc: clip(v.why, 1000)
    }
    const existing = S.customEx.find(c => c?.gear?.key === key)
    if (existing) {
      Object.assign(existing, fields)
      made.updated.push(existing.id)
    } else {
      const cid = id ? id() : 'c' + uid()
      S.customEx.push({ id: cid, custom: true, ...fields })
      made.created.push(cid)
    }
  }
  return made
}
