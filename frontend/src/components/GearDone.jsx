// The popup that says machine research ended while you were elsewhere in the app
// (lib/gear-watch.js). It stays until you answer it: a toast went by in a few seconds and was
// easy to miss on another screen. Ready → see the results (the research sheet, with the
// candidates) or later (they wait in the Coach too). Failed → why, and a way to try again.
import { t } from '../lib/i18n.js'
import { jobErrorText } from '../lib/coach-api.js'
import { useUI } from '../store/useUI.js'
import Icon from './Icon.jsx'
import { Button } from './ui.jsx'
import '../coach.css'

const openResearch = request => import('./GearSheet.jsx').then(m => m.gearSheet(request || '')).catch(() => {})

export default function GearDone({ ok, name, errorClass, request, close }) {
  const go = () => { close(); openResearch(ok ? '' : request) }
  return <div className="gear-done" role="alertdialog" aria-labelledby="gear-done-t">
    <div className={'gear-done-ic' + (ok ? '' : ' bad')}><Icon name={ok ? 'sparkles' : 'xmark'} /></div>
    <h3 id="gear-done-t">{ok ? t('Machine research is ready') : t('Machine research didn’t finish')}</h3>
    {!!name && <div className="gear-done-n">{name}</div>}
    <p className="muted">{ok ? t('Pick the machine in your gym, then save the grips you use.') : jobErrorText(errorClass)}</p>
    <Button variant="primary" onClick={go}>{ok ? t('See the results') : t('Try again')}</Button>
    <div style={{ height: 8 }} />
    <Button variant="ghost" className="dim" onClick={close}>{ok ? t('Later') : t('Close')}</Button>
  </div>
}

/** Raise the popup over whatever is on screen. */
export function gearDonePopup(props) {
  useUI.getState().openSheet(close => <GearDone {...props} close={close} />, { kind: 'center' })
}
