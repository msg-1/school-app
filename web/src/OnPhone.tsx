import { Smartphone, X } from 'lucide-react'
import { useEffect, useState } from 'react'

// Chrome on Android tells once that the app can be added, often before the page is drawn. An iPhone never does.
type Ask = Event & { prompt: () => Promise<unknown> }
let ask: Ask | undefined
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); ask = e as Ask; dispatchEvent(new Event('can-add')) })

/** Opened from its own icon, so there is nothing left to add. */
export const isOnPhone = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
/** The page with the code and the steps, in the language last chosen on the website. */
export const INSTALL = '/site/install.html'
const KEY = 'on-phone'
const closed = () => { try { return localStorage.getItem(KEY) === 'no' } catch { return false } }

/** On a phone, until it is added or closed. */
export function OnPhone() {
  const [show, setShow] = useState(() => matchMedia('(pointer: coarse) and (max-width: 60rem)').matches && !isOnPhone() && !closed())
  const [can, setCan] = useState(!!ask)
  const hide = () => { setShow(false); try { localStorage.setItem(KEY, 'no') } catch { /* It then shows again next time. */ } }
  useEffect(() => {
    const now = () => setCan(true)
    addEventListener('can-add', now)
    addEventListener('appinstalled', hide)
    return () => { removeEventListener('can-add', now); removeEventListener('appinstalled', hide) }
  }, [])
  if (!show) return null
  return (
    <div role="region" className="on-phone" aria-label="Add AdyaSetu to this phone">
      <Smartphone aria-hidden /><p>Open AdyaSetu from its own icon, like an app.</p>
      {can ? <button className="main" onClick={async () => { const a = ask; ask = undefined; setCan(false); await a?.prompt() }}>Add to home screen</button> : <a className="button main" href={`${INSTALL}#/`}>Show me how</a>}
      <button className="icon" aria-label="Close" onClick={hide}><X /></button>
    </div>
  )
}
