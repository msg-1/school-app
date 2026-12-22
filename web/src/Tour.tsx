import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { Me } from './api'

/** One stop of the quick guide. `at` finds what it points to. A stop is left out when that is not on the screen. */
type Step = { at?: string; menu?: boolean; title: string; text: string; list?: string }
type Group = { label: string; about: string; items: { label: string }[] }

/** The stops for one person. The menu ones are made from their own menu, so nobody hears about pages they cannot open. */
export const tourFor = (me: Me, groups: Group[]): Step[] => [
  { title: `Welcome to ${me.school!.name}`, text: 'This quick guide shows you what is where. Choose Next to go on, or Skip to close it.' },
  { at: '.menu-button', title: 'Open the menu', text: 'On a phone, this button opens the menu.' },
  { at: 'aside', menu: true, title: 'The menu', text: 'Every page is here. You see only the pages that your work needs.' },
  ...(groups.length > 1 ? groups.map((g, i) => ({ at: `#menu > section:nth-of-type(${i + 1})`, menu: true, title: g.label, text: g.about, list: g.items.map((x) => x.label).join(', ') })) : []),
  { at: '.mini-button', title: 'More room', text: 'This button makes the menu small, so that big tables get more room. Choose it again to bring the names back.' },
  { at: '.stats', title: 'Your school today', text: 'The numbers that matter most. Choose a box to open its page.' },
  { at: '.quick', title: 'What to do next', text: 'This box tells you where to start. Close it when you do not need it.' },
  { at: 'section:has(> .tiles)', title: 'Quick actions', text: 'All your pages again, each with a line about what it is for.' },
  { at: 'main .child', title: 'Your child', text: 'Open attendance, the diary, fees and more from these buttons.' },
  { at: '.bell', title: 'Alerts', text: 'New messages for you show here, with how many you have not read.' },
  { at: '.help', title: 'User guide', text: 'Find extra information here. It explains every task step by step, and you can search it.' },
  { at: '.top > .me', title: 'Your account', text: 'Change your password or log out here. The user guide is here too, with extra information on every task.' },
  { at: '.tour-button', title: 'See this again', text: 'Choose Quick guide whenever you want to see these steps again, or to show someone around.' },
]

const key = (me: Me) => `tour-seen-${me.staffId ?? me.children[0]?.id}`
/** Storage can be switched off in a browser. The guide then never opens by itself, so it cannot come back on every visit. */
export const tourSeen = (me: Me) => { try { return localStorage.getItem(key(me)) === 'yes' } catch { return true } }
export const markTourSeen = (me: Me) => { try { localStorage.setItem(key(me), 'yes') } catch { /* see above */ } }

const GAP = 14
const EDGE = 8
const keep = (n: number, size: number, room: number) => Math.max(EDGE, Math.min(n, room - size - EDGE))
type Place = { left: number; top: number; spot?: { left: number; top: number; width: number; height: number } }

/** Dims the page, leaves one part bright, and explains it. `onMenu` opens the menu on a phone while a stop needs it. */
export function Tour({ steps, onMenu, onClose }: { steps: Step[]; onMenu: (open: boolean) => void; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const id = useId()
  const [n, setN] = useState(0)
  const [place, setPlace] = useState<Place>()
  const shown = steps.filter((s) => { const e = s.at && document.querySelector(s.at); return !s.at || (e && (s.menu || e.getClientRects().length > 0)) })
  const step = shown[Math.min(n, shown.length - 1)]!
  const last = n >= shown.length - 1

  useLayoutEffect(() => { if (!box.current!.open) box.current!.showModal() }, [])
  useEffect(() => {
    onMenu(!!step.menu)
    const part = step.at ? document.querySelector(step.at) : null
    let moved = false
    const put = () => {
      const [w, h, W, H] = [card.current!.offsetWidth, card.current!.offsetHeight, innerWidth, innerHeight]
      // On a phone the menu may still be opening. This runs again when it is there.
      if (part?.getClientRects().length && !moved) { moved = true; part.scrollIntoView({ block: step.menu ? 'nearest' : 'center' }) }
      const r = part?.getBoundingClientRect()
      if (!r?.width) return setPlace({ left: (W - w) / 2, top: (H - h) / 2 })
      const [left, top, right, bottom] = [Math.max(2, r.left - 5), Math.max(2, r.top - 5), Math.min(W - 2, r.right + 5), Math.min(H - 2, r.bottom + 5)]
      const spot = { left, top, width: right - left, height: bottom - top }
      if (right + GAP + w <= W - EDGE) return setPlace({ left: right + GAP, top: keep(top, h, H), spot })
      const across = keep(left + w > W - EDGE ? right - w : left, w, W)
      // Below if it fits, then above. When neither does, it covers the last corner of a long part.
      if (bottom + GAP + h <= H - EDGE) return setPlace({ left: across, top: bottom + GAP, spot })
      if (top - GAP - h >= EDGE) return setPlace({ left: across, top: top - GAP - h, spot })
      setPlace({ left: keep(right - w, w, W), top: H - h - EDGE, spot })
    }
    const sizes = new ResizeObserver(put)
    sizes.observe(document.body)
    if (part) sizes.observe(part)
    window.addEventListener('resize', put)
    window.addEventListener('scroll', put, true)
    return () => { sizes.disconnect(); window.removeEventListener('resize', put); window.removeEventListener('scroll', put, true) }
  }, [step.at])

  const go = (by: number) => setN(Math.max(0, Math.min(shown.length - 1, n + by)))
  return (
    <dialog ref={box} className="tour" aria-labelledby={id} onClose={onClose} onKeyDown={(e) => { if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(-1) }}>
      <div className="spot" style={place?.spot ?? { left: innerWidth / 2, top: innerHeight / 2, width: 0, height: 0 }} />
      <div ref={card} className="tour-card" style={place ? { left: place.left, top: place.top } : { visibility: 'hidden' }}>
        <div aria-live="polite">
          <small>{n + 1} of {shown.length}</small>
          <h2 id={id}>{step.title}</h2>
          <p>{step.text}</p>
          {step.list && <p><small>Here: {step.list}.</small></p>}
        </div>
        <footer>
          {!last && <button className="quiet" onClick={() => box.current!.close()}>Skip</button>}
          {n > 0 && <button onClick={() => go(-1)}>Back</button>}
          <button className="main" autoFocus onClick={() => (last ? box.current!.close() : go(1))}>{last ? 'Done' : 'Next'}</button>
        </footer>
      </div>
    </dialog>
  )
}
