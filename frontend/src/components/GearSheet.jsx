// "Research a machine" (the `gear` job, api/coach/core/gear.js): name the machine in your gym, its
// brand and model if you know them, and the grips you use. The Coach looks it up (lifters on
// Reddit, trainers and coaches, the maker's page) and answers which muscles each grip loads.
//
// The answer is read on a phone between sets, so it leads with the one question that matters
// first: is this the machine you meant? A photo (or a placeholder when the Coach found none),
// the name and one line. Only after "Yes, that's it" come the grips, each a few muscle bars; the
// reasons, setup tips and sources stay folded until asked for. "Not this one" goes back to the
// form with what was typed, so a model name or a detail can be added and the search run again.
//
// Only what you save becomes an exercise of your own (lib/gear.js). Same door as every Coach job
// (lib/coach-api.js); only the machine goes along, never training data.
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
const muscleName = m => t(MUSCLE_NAME[m] || m)
const byWeight = weights => inMuscleOrder(Object.keys(weights || {})).sort((a, b) => (weights[b] || 0) - (weights[a] || 0))

/** The machine as a picture: the photo the Coach found, or a placeholder when there is none or it fails. */
function GearPhoto({ src, alt }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => { setFailed(false) }, [src])
  return <div className="gear-photo">
    {src && !failed
      ? <img src={src} alt={alt} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      : <div className="gear-photo-ph" aria-hidden="true"><Icon name="machine" /></div>}
  </div>
}

/** A share as four bars, read at a glance. */
const Bars = ({ w }) => <span className="gear-bars" aria-hidden="true">
  {[1, 2, 3, 4].map(i => <i key={i} className={w * 4 >= i - 0.01 ? 'on' : ''} />)}
</span>

/** The answer: is it this machine, then one compact card per grip. */
export function GearProposal({ p, onDone, onWrong }) {
  const update = useStore(s => s.update)
  const toast = useUI(s => s.toast)
  const variants = p.variants || []
  const m = p.machine || {}
  const [sure, setSure] = useState(false)
  const [editing, setEditing] = useState(null)   // the grip whose shares are open
  const [keep, setKeep] = useState(() => new Set(variants.map(v => v.grip)))
  const [names, setNames] = useState(() => Object.fromEntries(variants.map(v => [v.grip, v.label || ''])))
  // The Coach's own shares until one is changed: the buttons show the nearest step, and a share
  // nobody touched is saved as the Coach gave it, not rounded to that step.
  const [shares, setShares] = useState(() => Object.fromEntries(variants.map(v => [v.grip, { ...(v.weights || {}) }])))
  const toggle = g => setKeep(s => { const n = new Set(s); n.has(g) ? n.delete(g) : n.add(g); return n })
  const setShare = (g, mu, w) => setShares(s => ({ ...s, [g]: { ...s[g], [mu]: w } }))
  const kept = variants.filter(v => keep.has(v.grip) && Object.values(shares[v.grip] || {}).some(w => w > 0))
  const title = [m.brand, m.model || m.name].filter(Boolean).join(' ') || m.name || ''

  const finish = first => { try { onDone?.(first) } catch { /* the sheet may be gone */ } }
  const save = () => {
    if (!kept.length) { dismiss(); return }
    let made = { created: [], updated: [] }
    update(s => { made = saveGear(s, p, kept.map(v => ({ grip: v.grip, name: names[v.grip], weights: shares[v.grip] }))) })
    const ids = [...made.created, ...made.updated]
    resolvePending({ accepted: ids, rejected: variants.filter(v => !keep.has(v.grip)).map(v => v.grip) }).catch(() => {})
    toast(made.created.length ? t('Added to your exercises') : t('Saved'))
    finish(EXIDX[ids[0]] || null)
  }
  const dismiss = () => { resolvePending({ dismissed: true }).catch(() => {}); finish(null) }
  const wrong = () => {
    resolvePending({ dismissed: true }).catch(() => {})
    if (onWrong) onWrong(p.request || { name: m.name || '' }); else finish(null)
  }

  return <div className="pcard gear-card">
    <div className="gear-id">
      <GearPhoto src={m.image} alt={title} />
      <div className="grow">
        <div className="pcard-eyebrow">{t('Machine research')}</div>
        <h2 className="gear-title">{title}</h2>
        <span className={'gear-conf ' + (p.confidence || 'low')}>{(CONFIDENCE[p.confidence] || CONFIDENCE.low)()}</span>
      </div>
    </div>
    {!!p.summary && <p className="gear-sum">{p.summary}</p>}
    {m.page && <a className="gear-page small" href={m.page} target="_blank" rel="noopener noreferrer">{t('Open the product page')} <Icon name="chevronRight" /></a>}

    {!sure
      ? <div className="gear-ask">
        <div className="gear-ask-q">{t('Is this the machine you meant?')}</div>
        <div className="gear-ask-b">
          <Button variant="primary" icon="check" onClick={() => setSure(true)}>{t('Yes, that’s it')}</Button>
          <Button onClick={wrong}>{t('Not this one')}</Button>
        </div>
      </div>
      : <>
        {variants.map(v => {
          const w = shares[v.grip] || {}
          const open = editing === v.grip
          return <div key={v.grip} className={'gear-var' + (keep.has(v.grip) ? '' : ' off')}>
            <div className="gear-var-hd">
              <Check checked={keep.has(v.grip)} onChange={() => toggle(v.grip)} label={names[v.grip] || v.grip} />
              {open
                ? <TextField className="gear-name" value={names[v.grip] || ''} maxLength={100} aria-label={t('Exercise name')}
                  onChange={e => setNames(n => ({ ...n, [v.grip]: e.target.value }))} />
                : <div className="gear-var-t">{names[v.grip] || v.grip}</div>}
              <button type="button" className="gear-edit" aria-pressed={open} aria-label={t('Edit')}
                onClick={() => setEditing(open ? null : v.grip)}><Icon name={open ? 'check' : 'pencil'} /></button>
            </div>
            {open
              ? byWeight(w).map(mu => <div key={mu} className="gear-share">
                <span className="gear-share-n">{muscleName(mu)}</span>
                <Segmented className="gear-seg" value={nearest(w[mu])} onChange={x => setShare(v.grip, mu, x)}
                  options={SHARES.map(x => ({ value: x, label: x === 0 ? '0' : String(x).replace(/^0/, '') }))} />
              </div>)
              : <div className="gear-muscles">
                {byWeight(w).filter(mu => w[mu] > 0).map(mu => <span key={mu} className="gear-mu"><span>{muscleName(mu)}</span><Bars w={w[mu]} /></span>)}
              </div>}
            {!!v.why && <details className="gear-more"><summary>{t('Why')}</summary><p>{v.why}</p></details>}
          </div>
        })}
        {(p.cautions || []).length > 0 && <details className="gear-more gear-tips">
          <summary>{t('Setup tips')} · {p.cautions.length}</summary>
          {p.cautions.map((c, i) => <p key={i}>{c}</p>)}
        </details>}
        {(p.sources || []).length > 0 && <details className="gear-more">
          <summary>{t('Sources')} · {p.sources.length}</summary>
          <Sources list={p.sources} />
        </details>}
        <div className="pcard-ft">
          <Button variant="primary" icon="check" onClick={save} disabled={!kept.length}>{t('Save')}</Button>
          <Button onClick={dismiss}>{t('Not now')}</Button>
        </div>
      </>}
  </div>
}

const asRequest = v => (typeof v === 'string' ? { name: v } : (v && typeof v === 'object' ? v : {}))

/** The sheet: the machine, the wait, the answer. */
export default function GearSheet({ initial = '', onSaved, close }) {
  const start = asRequest(initial)
  const { job, pending, last, lastError, refresh } = useCoachStatus(true)
  const [name, setName] = useState(start.name || '')
  const [brand, setBrand] = useState(start.brand || '')
  const [model, setModel] = useState(start.model || '')
  const [grips, setGrips] = useState((start.grips || []).join(', '))
  const [note, setNote] = useState(start.note || '')
  const [again, setAgain] = useState(false)       // back from "Not this one"
  const [sent, setSent] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const mine = pending?.kind === 'gear' && !again ? pending : null
  const ended = sent && !job && !mine && last?.id && last.id === sent
  useEffect(() => { if (sent && !job) refresh() }, [sent, !!job])

  const send = async () => {
    if (!name.trim() || busy) return
    setBusy(true); setError(null)
    try {
      const list = grips.split(/[,،、;\n]/).map(s => s.trim()).filter(Boolean)
      const r = await requestGear({ name: name.trim(), brand: brand.trim(), model: model.trim(), grips: list, note: note.trim() })
      setAgain(false)
      setSent(r?.job?.id || 'started')
      refresh()
    } catch (e) {
      if (!isDeclined(e)) setError(e?.data?.code ? jobErrorText(e.data.code) : (e?.message || t('Something went wrong on the server.')))
    } finally { setBusy(false) }
  }
  const retry = req => {
    const r = asRequest(req)
    setName(r.name || name); setBrand(r.brand || ''); setModel(r.model || ''); setGrips((r.grips || []).join(', ')); setNote(r.note || '')
    setSent(null); setAgain(true)
  }

  if (mine) return <div className="workout-coach"><GearProposal p={mine} onWrong={retry} onDone={ex => { close(); if (ex) onSaved?.(ex) }} /></div>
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
          <p className="small dim" style={{ margin: '6px 0 10px' }}>{again
            ? t('Add the model name on the frame or what makes it different, then search again.')
            : t('The Coach looks the machine up and says which muscles each grip works. Only what you tell it here is sent, not your training.')}</p>
          <TextField value={name} maxLength={120} placeholder={t('What is it? (e.g. seated chest press)')} onChange={e => setName(e.target.value)} />
          <div style={{ height: 8 }} />
          <TextField value={brand} maxLength={120} placeholder={t('Brand (optional)')} onChange={e => setBrand(e.target.value)} />
          <div style={{ height: 8 }} />
          <TextField value={model} maxLength={120} placeholder={t('Model (optional)')} onChange={e => setModel(e.target.value)} autoFocus={again} />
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

/** Opens the sheet, filled in with `initial`: a name (the picker's search) or a whole earlier request. */
export function gearSheet(initial = '', onSaved = null) {
  useUI.getState().openSheet(close => <GearSheet initial={initial} onSaved={onSaved} close={close} />)
}
