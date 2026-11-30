// "Research a machine" (the `gear` job, api/coach/core/gear.js): name the machine in your gym, its
// brand and model if you know them, and the grips you use. The Coach looks it up (lifters on
// Reddit, trainers and coaches, the maker's page) and answers which muscles each grip loads, how
// sure it is and what it read. You change any share that does not match how it feels to you, and
// only what you save becomes an exercise of your own (lib/gear.js). Nothing else is touched.
//
// Same door as every Coach job (lib/coach-api.js): the data-sharing question, the polling, the
// failures in the app's voice. Only the machine goes along, never training data.
import { useEffect, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { t } from '../lib/i18n.js'
import { EXIDX } from '../lib/exercises.js'
import { MUSCLE_NAME, inMuscleOrder } from '../lib/muscles.js'
import { saveGear } from '../lib/gear.js'
import { useCoachStatus, requestGear, resolvePending, jobErrorText, isDeclined } from '../lib/coach-api.js'
import { Sources } from './CoachActions.jsx'
import Icon from './Icon.jsx'
import { Button, Check, Segmented, TextField } from './ui.jsx'
import '../coach.css'

const SHARES = [0, 0.25, 0.5, 0.75, 1]
const nearest = w => SHARES.reduce((a, b) => (Math.abs(b - w) < Math.abs(a - w) ? b : a), 0)
const CONFIDENCE = { high: () => t('Sure'), medium: () => t('Fairly sure'), low: () => t('Not sure') }

/** The answer: one card per grip, shares you can change, and what the Coach read. */
export function GearProposal({ p, onDone }) {
  const update = useStore(s => s.update)
  const toast = useUI(s => s.toast)
  const variants = p.variants || []
  const [keep, setKeep] = useState(() => new Set(variants.map(v => v.grip)))
  const [names, setNames] = useState(() => Object.fromEntries(variants.map(v => [v.grip, v.label || ''])))
  const [shares, setShares] = useState(() => Object.fromEntries(variants.map(v => [v.grip,
    // The Coach's own shares until one is changed: the buttons show the nearest step, and a
    // share nobody touched is saved as the Coach gave it, not rounded to that step.
    { ...(v.weights || {}) }])))
  const toggle = g => setKeep(s => { const n = new Set(s); n.has(g) ? n.delete(g) : n.add(g); return n })
  const setShare = (g, m, w) => setShares(s => ({ ...s, [g]: { ...s[g], [m]: w } }))
  const kept = variants.filter(v => keep.has(v.grip) && Object.values(shares[v.grip] || {}).some(w => w > 0))

  const finish = first => { try { onDone?.(first) } catch { /* the sheet may be gone */ } }
  const save = () => {
    if (!kept.length) { dismiss(); return }
    let made = { created: [], updated: [] }
    update(s => {
      made = saveGear(s, p, kept.map(v => ({ grip: v.grip, name: names[v.grip], weights: shares[v.grip] })))
    })
    const ids = [...made.created, ...made.updated]
    resolvePending({ accepted: ids, rejected: variants.filter(v => !keep.has(v.grip)).map(v => v.grip) }).catch(() => {})
    toast(made.created.length ? t('Added to your exercises') : t('Saved'))
    finish(EXIDX[ids[0]] || null)
  }
  const dismiss = () => {
    resolvePending({ dismissed: true }).catch(() => {})
    finish(null)
  }
  const m = p.machine || {}

  return <div className="pcard gear-card">
    <div className="pcard-hd">
      <div className="pcard-eyebrow">{t('Machine research')} · {(CONFIDENCE[p.confidence] || CONFIDENCE.low)()}</div>
      <h2 className="pcard-h">{[m.brand, m.model || m.name].filter(Boolean).join(' ') || m.name}</h2>
      {!!p.summary && <p className="pcard-sum">{p.summary}</p>}
    </div>
    {variants.map(v => <div key={v.grip} className="pcard-chg">
      <div className="grow">
        <TextField value={names[v.grip] || ''} maxLength={100} aria-label={t('Exercise name')}
          onChange={e => setNames(n => ({ ...n, [v.grip]: e.target.value }))} />
        {!!v.why && <div className="pcard-chg-w">{v.why}</div>}
        {inMuscleOrder(Object.keys(shares[v.grip] || {})).map(mu => <div key={mu} className="gear-share">
          <span className="gear-share-n">{t(MUSCLE_NAME[mu] || mu)}</span>
          <Segmented className="gear-seg" value={nearest(shares[v.grip][mu])} onChange={w => setShare(v.grip, mu, w)}
            options={SHARES.map(w => ({ value: w, label: w === 0 ? '0' : String(w).replace(/^0/, '') }))} />
        </div>)}
      </div>
      <Check checked={keep.has(v.grip)} onChange={() => toggle(v.grip)} label={names[v.grip] || v.grip} />
    </div>)}
    {(p.cautions || []).map((c, i) => <div key={i} className="pcard-note">{c}</div>)}
    <Sources list={p.sources} />
    <div className="pcard-note">{t('1 is the muscle doing the most work. Change any share that does not match how the machine feels to you.')}</div>
    <div className="pcard-ft">
      <Button variant="primary" icon="check" onClick={save} disabled={!kept.length}>
        {t('Save')}
      </Button>
      <Button onClick={dismiss}>{t('Not now')}</Button>
    </div>
  </div>
}

/** The sheet: the machine, the wait, the answer. */
export default function GearSheet({ name: startName = '', onSaved, close }) {
  const { job, pending, last, lastError, refresh } = useCoachStatus(true)
  const [name, setName] = useState(startName)
  const [brand, setBrand] = useState('')
  const [model, setModel] = useState('')
  const [grips, setGrips] = useState('')
  const [note, setNote] = useState('')
  const [sent, setSent] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const mine = pending?.kind === 'gear' ? pending : null
  const ended = sent && !job && !mine && last?.id && last.id === sent
  useEffect(() => { if (sent && !job) refresh() }, [sent, !!job])

  const send = async () => {
    if (!name.trim() || busy) return
    setBusy(true); setError(null)
    try {
      const list = grips.split(/[,،、;\n]/).map(s => s.trim()).filter(Boolean)
      const r = await requestGear({ name: name.trim(), brand: brand.trim(), model: model.trim(), grips: list, note: note.trim() })
      setSent(r?.job?.id || 'started')
      refresh()
    } catch (e) {
      if (!isDeclined(e)) setError(e?.data?.code ? jobErrorText(e.data.code) : (e?.message || t('Something went wrong on the server.')))
    } finally { setBusy(false) }
  }

  if (mine) return <div className="workout-coach"><GearProposal p={mine} onDone={ex => { close(); if (ex) onSaved?.(ex) }} /></div>
  return <div className="workout-coach">
    <div className="pcard-eyebrow"><Icon name="sparkles" /> {t('Research a machine')}</div>
    {job || (sent && !ended)
      ? <div className="adapt-wait" role="status">
        <div className="bub typing"><i /><i /><i /></div>
        <p className="small dim">{t('Looking the machine up…')} {t('The answer waits here and in the Coach.')}</p>
      </div>
      : ended
        ? <div className="adapt-ended">
          <p className="pcard-sum">{jobErrorText(last.errorClass, lastError?.detail)}</p>
          <Button onClick={close}>{t('Done')}</Button>
        </div>
        : <>
          <p className="small dim" style={{ margin: '6px 0 10px' }}>{t('The Coach looks the machine up and says which muscles each grip works. Only what you tell it here is sent, not your training.')}</p>
          <TextField value={name} maxLength={120} placeholder={t('What is it? (e.g. seated chest press)')} onChange={e => setName(e.target.value)} />
          <div style={{ height: 8 }} />
          <TextField value={brand} maxLength={120} placeholder={t('Brand (optional)')} onChange={e => setBrand(e.target.value)} />
          <div style={{ height: 8 }} />
          <TextField value={model} maxLength={120} placeholder={t('Model (optional)')} onChange={e => setModel(e.target.value)} />
          <div style={{ height: 8 }} />
          <TextField value={grips} maxLength={300} placeholder={t('Grips you use, separated by commas (optional)')} onChange={e => setGrips(e.target.value)} />
          <div style={{ height: 8 }} />
          <TextField value={note} maxLength={400} placeholder={t('Anything else about it? (optional)')} onChange={e => setNote(e.target.value)} />
          {error && <p className="small" style={{ color: 'var(--red)' }}>{error}</p>}
          <div className="pcard-ft" style={{ paddingInline: 0 }}>
            <Button variant="primary" icon="sparkles" onClick={send} disabled={!name.trim() || busy}>{t('Research it')}</Button>
            <Button onClick={close}>{t('Cancel')}</Button>
          </div>
        </>}
  </div>
}

/** Opens the sheet, `name` filled in (what was typed in the picker's search). */
export function gearSheet(name = '', onSaved = null) {
  useUI.getState().openSheet(close => <GearSheet name={name} onSaved={onSaved} close={close} />)
}
