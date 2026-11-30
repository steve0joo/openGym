// "Research a machine" (the `gear` job, api/coach/core/gear.js): name the machine in your gym, its
// brand and model if you know them, and the grips you use. The Coach looks it up (lifters on
// Reddit, trainers and coaches, the maker's page) and answers which muscles each grip loads.
//
// One name often covers different machines (a plate-loaded pec deck and one on a stack), and they
// do not work the same muscles. So the answer opens as a short list: each machine the Coach found
// with a large photo (or a placeholder), its name, brand and model, and a few tags that tell them
// apart. "This is it" opens that one: the photo again, one line, and a card per grip with muscle
// bars; the reasons, setup tips and sources stay folded. "The machine I mean isn't here" goes back
// to the form with what was typed, so a model name can be added and the search run again.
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
import { publicUrl } from '../lib/api.js'
import { watchGear, sheetOpened } from '../lib/gear-watch.js'
import { Sources } from './CoachActions.jsx'
import Icon from './Icon.jsx'
import { Button, Check, Segmented, TextField } from './ui.jsx'
import '../coach.css'

const SHARES = [0, 0.25, 0.5, 0.75, 1]
const nearest = w => SHARES.reduce((a, b) => (Math.abs(b - w) < Math.abs(a - w) ? b : a), 0)
const CONFIDENCE = { high: () => t('Sure'), medium: () => t('Fairly sure'), low: () => t('Not sure') }
const muscleName = m => t(MUSCLE_NAME[m] || m)
const byWeight = weights => inMuscleOrder(Object.keys(weights || {})).sort((a, b) => (weights[b] || 0) - (weights[a] || 0))

// Where to look at a machine when there is no photo to show: its product page when the Coach
// found one, otherwise an image search for its brand, model and name. Opened only on a tap, so
// nothing about the machine leaves the app unless the lifter asks.
export const lookUrl = m => {
  if (m?.page) return m.page
  const q = [m?.brand, m?.model, m?.name].filter(Boolean).join(' ').trim()
  return q ? 'https://www.google.com/search?tbm=isch&q=' + encodeURIComponent(q) : null
}

/** The machine as a picture: the photo the Coach found, or, when there is none or it fails, a
 *  short band that opens the product page or a photo search. */
// The photos to try, best first: the one this server fetched from the product page
// (api/coach/gear-photos.js), then the address the Coach gave, which a maker's site often refuses.
export const photoSources = m => [
  typeof m?.photo === 'string' && /^\/api\/coach\/gear\/photo\/[0-9a-f]{64}$/.test(m.photo) ? publicUrl(m.photo) : null,
  m?.image || null
].filter(Boolean)

function GearPhoto({ m, className = 'gear-pic' }) {
  const list = photoSources(m)
  const key = list.join(' ')
  const [tried, setTried] = useState(0)
  useEffect(() => { setTried(0) }, [key])
  const src = list[tried]
  const href = lookUrl(m)
  if (src) {
    const img = <img key={src} src={src} alt={m?.name || ''} loading="lazy" referrerPolicy="no-referrer" onError={() => setTried(i => i + 1)} />
    // A photo can be the wrong one (a shop's logo, another model): a tap opens the page it came
    // from, or a photo search, so the lifter can see the machine for themselves.
    return href
      ? <a className={className} href={href} target="_blank" rel="noopener noreferrer" aria-label={t('See more photos')}>{img}<span className="gear-pic-go"><Icon name="link" /></span></a>
      : <div className={className}>{img}</div>
  }
  const inner = <><Icon name="machine" /><span>{m?.page ? t('See it on the product page') : t('Search for photos')}</span>{href && <Icon name="link" />}</>
  return href
    ? <a className={className + ' ph'} href={href} target="_blank" rel="noopener noreferrer"><span className="gear-ph">{inner}</span></a>
    : <div className={className + ' ph'}><span className="gear-ph"><Icon name="machine" /></span></div>
}

/** The machine's name, as a link to where its photos are. */
const MachineName = ({ m, className }) => {
  const href = lookUrl(m)
  return href
    ? <a className={className + ' gear-name-link'} href={href} target="_blank" rel="noopener noreferrer">{m?.name}</a>
    : <span className={className}>{m?.name}</span>
}

/** A share as four bars, read at a glance. */
const Bars = ({ w }) => <span className="gear-bars" aria-hidden="true">
  {[1, 2, 3, 4].map(i => <i key={i} className={w * 4 >= i - 0.01 ? 'on' : ''} />)}
</span>

// The answer's machines. An answer from before the candidate list (one machine at its top level)
// reads as a list of one.
export const candidatesOf = p => (Array.isArray(p?.candidates) ? p.candidates
  : p?.machine ? [{ machine: p.machine, summary: p.summary, confidence: p.confidence, tags: [], variants: p.variants || [], cautions: p.cautions || [] }] : [])
const subOf = m => [m?.brand, m?.model].filter(Boolean).join(' · ')

/** The answer: the machines that go by this name, then the one picked in detail. */
export function GearProposal({ p, onDone, onWrong }) {
  const list = candidatesOf(p)
  const [pick, setPick] = useState(null)
  const finish = first => { try { onDone?.(first) } catch { /* the sheet may be gone */ } }
  const dismiss = () => { resolvePending({ dismissed: true }).catch(() => {}); finish(null) }
  const wrong = () => {
    resolvePending({ dismissed: true }).catch(() => {})
    if (onWrong) onWrong(p.request || { name: list[0]?.machine?.name || '' }); else finish(null)
  }
  if (pick != null && list[pick]) {
    return <GearMachine key={pick} p={p} c={list[pick]} onBack={list.length > 1 ? () => setPick(null) : null} onDone={finish} onDismiss={dismiss} />
  }
  const asked = p.request?.name || list[0]?.machine?.name || ''
  return <div className="pcard gear-card">
    <div className="pcard-eyebrow">{t('Machine research')}</div>
    <h2 className="gear-h">{t('Machines named “{0}”', asked)}</h2>
    <p className="gear-lead">{t('The same name can mean different machines that work different muscles. Pick the one in your gym.')}</p>
    {list.map((c, i) => <div key={i} className="gear-cand">
      <GearPhoto m={c.machine} />
      <div className="gear-cand-b">
        <MachineName m={c.machine} className="gear-cand-n" />
        {!!subOf(c.machine) && <div className="gear-sub">{subOf(c.machine)}</div>}
        {(c.tags || []).length > 0 && <div className="gear-tags">
          {c.tags.map((tg, j) => <span key={j} className="gear-tag"><b>{tg.key}</b>{tg.value}</span>)}
        </div>}
        <Button className="gear-this" icon="check" onClick={() => setPick(i)}>{t('This is it')}</Button>
      </div>
    </div>)}
    <Button variant="ghost" className="gear-none" onClick={wrong}>{t('The machine I mean isn’t here')}</Button>
  </div>
}

const CONF_LABEL = c => (CONFIDENCE[c] || CONFIDENCE.low)()

/** One machine, picked: its photo large, one line, and a compact card per grip. */
function GearMachine({ p, c, onBack, onDone, onDismiss }) {
  const update = useStore(s => s.update)
  const toast = useUI(s => s.toast)
  const variants = c.variants || []
  const m = c.machine || {}
  const [editing, setEditing] = useState(null)   // the grip whose shares are open
  const [keep, setKeep] = useState(() => new Set(variants.map(v => v.grip)))
  const [names, setNames] = useState(() => Object.fromEntries(variants.map(v => [v.grip, v.label || ''])))
  // The Coach's own shares until one is changed: the buttons show the nearest step, and a share
  // nobody touched is saved as the Coach gave it, not rounded to that step.
  const [shares, setShares] = useState(() => Object.fromEntries(variants.map(v => [v.grip, { ...(v.weights || {}) }])))
  const toggle = g => setKeep(s => { const n = new Set(s); n.has(g) ? n.delete(g) : n.add(g); return n })
  const setShare = (g, mu, w) => setShares(s => ({ ...s, [g]: { ...s[g], [mu]: w } }))
  const kept = variants.filter(v => keep.has(v.grip) && Object.values(shares[v.grip] || {}).some(w => w > 0))

  const save = () => {
    if (!kept.length) { onDismiss(); return }
    let made = { created: [], updated: [] }
    update(s => { made = saveGear(s, { ...c, sources: p.sources }, kept.map(v => ({ grip: v.grip, name: names[v.grip], weights: shares[v.grip] }))) })
    const ids = [...made.created, ...made.updated]
    resolvePending({ accepted: ids, rejected: variants.filter(v => !keep.has(v.grip)).map(v => v.grip) }).catch(() => {})
    toast(made.created.length ? t('Added to your exercises') : t('Saved'))
    onDone(EXIDX[ids[0]] || null)
  }

  return <div className="pcard gear-card">
    <div className="pcard-eyebrow">{t('Machine research')}</div>
    <h2 className="gear-h"><MachineName m={m} className="" /></h2>
    {!!subOf(m) && <div className="gear-sub">{subOf(m)}</div>}
    <GearPhoto m={m} className="gear-hero" />
    <div className="gear-meta">
      <span className={'gear-conf ' + (c.confidence || 'low')}>{CONF_LABEL(c.confidence)}</span>
      {onBack && <button type="button" className="gear-link" onClick={onBack}>{t('See the other candidates')}</button>}
      {m.page && <a className="gear-link" href={m.page} target="_blank" rel="noopener noreferrer">{t('Open the product page')}</a>}
    </div>
    {!!c.summary && <p className="gear-lead">{c.summary}</p>}
    <div className="gear-sec">{t('Muscles by grip')}</div>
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
        {!!v.why && <details className="gear-more gear-why"><summary>{t('Why')}</summary><p>{v.why}</p></details>}
      </div>
    })}
    <div className="gear-folds">
      {(c.cautions || []).length > 0 && <details className="gear-more">
        <summary>{t('Setup tips')} · {c.cautions.length}</summary>
        {c.cautions.map((x, i) => <p key={i}>{x}</p>)}
      </details>}
      {(p.sources || []).length > 0 && <details className="gear-more">
        <summary>{t('Sources')} · {p.sources.length}</summary>
        <Sources list={p.sources} />
      </details>}
    </div>
    <div className="gear-ft">
      <Button variant="primary" icon="check" onClick={save} disabled={!kept.length}>{t('Save')}</Button>
      <Button variant="ghost" onClick={onDismiss}>{t('Not now')}</Button>
    </div>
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
  // While this sheet is up it shows the outcome itself; once it is closed, the watch's toast does.
  useEffect(() => sheetOpened(), [])

  const send = async () => {
    if (!name.trim() || busy) return
    setBusy(true); setError(null)
    try {
      const list = grips.split(/[,،、;\n]/).map(s => s.trim()).filter(Boolean)
      const request = { name: name.trim(), brand: brand.trim(), model: model.trim(), grips: list, note: note.trim() }
      const r = await requestGear(request)
      setAgain(false)
      setSent(r?.job?.id || 'started')
      watchGear(r?.job?.id || null, request)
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
        <p className="small dim">{t('Looking the machine up…')} {t('You can close this and keep using the app. We’ll let you know when it’s ready.')}</p>
        <Button onClick={close}>{t('Keep using the app')}</Button>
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
