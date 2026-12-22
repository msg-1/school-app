import { Phone } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { api, ApiError, clock, clockOf, day, phoneText } from '../api'
import { Confirm, Page, Problem, useEvery, useLoad, useMe, useSave, useToast } from '../ui'
import { useChild } from './Parent'
import { RIDES } from './Transport'

const WAYS = [['morning', 'Morning'], ['evening', 'Evening']] as const
const change = (r: any) => (r.is_cancelled ? 'No bus today' : r.delay_minutes ? `About ${r.delay_minutes} minutes late today` : '')

/** Every bus for the office, and only their own bus for a driver or attendant. */
export function Buses() {
  const { data, error, reload } = useLoad<any[]>('/trips')
  const { me } = useMe()
  const s = useSave()
  const go = useNavigate()
  useEvery(reload)
  const mine = me.access.transport === 'own'
  return (
    <Page title={mine ? 'My bus' : 'Buses today'} note={mine ? 'Choose morning or evening to start.' : 'Where each bus is on its route.'}>
      <Problem error={s.error ?? error} />
      {!data && !error && <p className="wait">Loading…</p>}
      {data && !data.length && <div className="empty"><p>{mine ? 'You are not on a bus today. Ask the office if this is wrong.' : 'No routes yet. Add them in Transport.'}</p></div>}
      {data?.map((r) => (
        <section key={r.id}><h2>{r.name}</h2>
          <p>{[r.vehicle ?? 'No bus yet', r.plate, r.driver && `Driver ${r.driver}`, r.attendant && `Attendant ${r.attendant}`].filter(Boolean).join(', ')}</p>
          {(change(r) || r.note) && <p className="notice">{[change(r), r.note].filter(Boolean).join('. ')}</p>}
          <ul className="ways">{WAYS.map(([way, label]) => {
            const t = r.trips.find((x: any) => x.direction === way)
            return <li key={way}><span><b>{label}</b><small className="under">{!t ? (r[`${way}_at`] ? `Usually sets out at ${clockOf(r[`${way}_at`])}` : 'Not started') : t.endedAt ? `Ended at ${clock(t.endedAt)}` : `On the way. ${t.last ? `Last stop ${t.last}, ` : ''}${t.reached} of ${r.stops} stops`}</small></span>
              {t ? <Link className={t.endedAt ? 'button' : 'button main'} to={`/bus/${t.id}`}>{t.endedAt ? 'See trip' : 'Open trip'}</Link>
                : r.can_run && !r.is_cancelled && <button className={mine ? 'main' : ''} disabled={s.busy || !r.stops} onClick={() => s.run(async () => go(`/bus/${(await api('POST', '/trips', { routeId: r.id, direction: way })).id}`))}>Start {way} trip</button>}</li>
          })}</ul>
        </section>
      ))}
    </Page>
  )
}

const SHARING = {
  wait: 'Finding where this phone is…',
  on: 'Stops are marked by themselves. Keep this page open and the phone unlocked.',
  vague: 'This phone does not know exactly where it is right now. Tap Reached at each stop.',
  denied: 'Location is off. Allow it for this page in the browser, or tap Reached at each stop.',
  none: 'This phone cannot share its location here. Tap Reached at each stop.',
  offline: 'No internet right now. Marking goes on when it is back.',
}

/** Sends this phone's place every 10 seconds while a trip runs, and keeps the screen on. Returns the latest place for a tap. */
function useSharing(trip: string, on: boolean, onReached: (names: string[]) => void, onOver: () => void) {
  const [state, setState] = useState<keyof typeof SHARING>('wait')
  const fix = useRef<GeolocationPosition>(undefined)
  const calls = useRef({ onReached, onOver })
  calls.current = { onReached, onOver }
  useEffect(() => {
    if (!on) return
    // Browsers share a place only over https.
    if (!navigator.geolocation || !isSecureContext) return setState('none')
    let sent = 0
    let busy = false
    const send = async () => {
      const p = fix.current
      if (!p || busy || p.timestamp === sent) return
      busy = true
      try {
        const r = await api('POST', `/trips/${trip}/position`, place(p))
        sent = p.timestamp
        setState(p.coords.accuracy > 100 ? 'vague' : 'on')
        if (r.reached.length) calls.current.onReached(r.reached)
      } catch (e) {
        if ((e as ApiError).status === 0) setState('offline')
        else calls.current.onOver()
      } finally {
        busy = false
      }
    }
    const watch = navigator.geolocation.watchPosition((p) => { const first = !fix.current; fix.current = p; if (first) void send() }, (e) => { if (e.code === e.PERMISSION_DENIED) setState('denied'); else if (!fix.current) setState('vague') }, { enableHighAccuracy: true, maximumAge: 5000 })
    const timer = setInterval(send, 10_000)
    let lock: WakeLockSentinel | undefined
    const stayOn = () => { if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').then((l) => { lock = l }, () => {}) }
    stayOn()
    document.addEventListener('visibilitychange', stayOn)
    return () => { navigator.geolocation.clearWatch(watch); clearInterval(timer); document.removeEventListener('visibilitychange', stayOn); void lock?.release(); fix.current = undefined }
  }, [trip, on])
  // A place from a minute ago may be the stop before.
  return { state, now: () => (fix.current && Date.now() - fix.current.timestamp < 30_000 ? place(fix.current) : {}) }
}
const place = (p: GeolocationPosition) => ({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy })

export function Trip() {
  const { id } = useParams()
  const { me } = useMe()
  const { data: t, error, reload } = useLoad(`/trips/${id}`)
  const [share, setShare] = useState<boolean>()
  const [ending, setEnding] = useState(false)
  const s = useSave()
  const toast = useToast()
  useEvery(reload)
  const running = !!t && !t.endedAt && t.canRun
  // An admin looking from the office must not mark stops with the office's place.
  const sharing = running && (share ?? t.isCrew)
  const { state, now } = useSharing(id!, sharing, (names) => { toast(`Reached ${names.join(' and ')}`); void reload() }, reload)
  if (!t) return <Page title="Bus trip"><Problem error={error} />{!error && <p className="wait">Loading…</p>}</Page>
  const next = t.stops.findIndex((x: any, i: number) => !x.reachedAt && !t.stops.slice(i).some((y: any) => y.reachedAt))
  const left = t.stops.filter((x: any) => !x.reachedAt).length
  const act = (work: () => Promise<unknown>) => s.run(async () => { await work(); await reload() })
  return (
    <Page title={`${t.route}, ${t.direction}`} note={[t.vehicle, `Started at ${clock(t.startedAt)}`, t.endedAt && `Ended at ${clock(t.endedAt)}`].filter(Boolean).join('. ')} action={me.school!.phone && <a className="button" href={`tel:${me.school!.phone}`}><Phone />Call school</a>}>
      {running && (sharing ? <p className="notice" role="status">{SHARING[state]}</p> : <p className="notice">Stops are marked from the driver’s phone. On the bus yourself? <button className="quiet" onClick={() => setShare(true)}>Use this phone’s location</button></p>)}
      {running && t.stops.some((x: any) => !x.hasPlace) && <p className="hint">Tap Reached when the bus stands at each stop. The app saves the place, and marks that stop by itself next time.</p>}
      <Problem error={s.error ?? error} />
      <ol className="run">{t.stops.map((x: any, i: number) => (
        <li key={x.id} className={x.reachedAt ? 'done' : i === next ? 'next' : ''}>
          <div><h3>{x.name}</h3><small>{x.reachedAt ? (x.how === 'passed' ? 'Passed' : `Reached at ${clock(x.reachedAt)}`) : x.eta ? `About ${clock(x.eta)}` : x.usual ? `Usually ${clockOf(x.usual)}` : ''}</small></div>
          {running && (x.reachedAt ? <button disabled={s.busy} aria-label={`Undo ${x.name}`} onClick={() => act(() => api('DELETE', `/trips/${id}/stops/${x.id}`))}>Undo</button>
            : <button className={i === next ? 'main' : ''} disabled={s.busy} aria-label={`Reached ${x.name}`} onClick={() => act(() => api('POST', `/trips/${id}/stops/${x.id}`, now()))}>Reached</button>)}
          <ul>{x.riders.map((c: any) => (
            <li key={c.id}><span>{c.name}<small className="under">{c.section}</small></span>{c.on_leave && <em className="mark">On leave</em>}{c.missed && <em className="mark">Missed</em>}
              {running && <span className="ask">{c.phone && <a className="button" href={`tel:${c.phone}`} aria-label={`Call ${c.name}’s parent`}><Phone />Call</a>}<button disabled={s.busy} aria-pressed={c.missed} aria-label={`${c.name} missed the bus`} onClick={() => act(() => api('PUT', `/trips/${id}/missed/${c.id}`, { missed: !c.missed }))}>{c.missed ? 'Undo missed' : 'Missed'}</button></span>}</li>
          ))}</ul>
        </li>
      ))}</ol>
      {running && <div className="stick page"><span>{left ? `${left} ${left === 1 ? 'stop' : 'stops'} left` : 'All stops reached'}</span><button className="main" onClick={() => setEnding(true)}>End trip</button></div>}
      {t.endedAt && t.canRun && <button className="after" disabled={s.busy} onClick={() => act(() => api('POST', '/trips', { routeId: t.routeId, direction: t.direction }))}>Ended by mistake? Go on with this trip</button>}
      {ending && <Confirm title="End this trip?" action="End trip" danger={left > 0} onClose={() => setEnding(false)} onYes={async () => { await api('POST', `/trips/${id}/end`); setEnding(false); toast('Trip ended'); await reload() }}>{left ? `${left} ${left === 1 ? 'stop is' : 'stops are'} not marked yet. ` : ''}Parents stop seeing the bus once the trip ends.</Confirm>}
    </Page>
  )
}

export function ChildBus() {
  const { me } = useMe()
  const { child, picker } = useChild()
  const { data, error, reload } = useLoad(`/my/${child.id}/bus`)
  useEvery(reload)
  const b = data?.bus
  return (
    <Page title="My bus" note={child.name}>
      {picker}<Problem error={error} />
      {!data && !error && <p className="wait">Loading…</p>}
      {data && !b && <div className="empty"><p>{child.name} does not use the school bus. To start, ask the school office.</p></div>}
      {b && <>
        {b.from && <p className="notice">Starts on {day(b.from)}.</p>}
        {(b.isCancelled || b.delayMinutes > 0 || b.note) && <p className="notice">{[change({ is_cancelled: b.isCancelled, delay_minutes: b.delayMinutes }), b.note].filter(Boolean).join('. ')}</p>}
        <p>{b.route}, stop <b>{b.stop}</b>. {RIDES[b.mode]}.</p>
        <p>{[b.vehicle, b.plate, b.driver && `Driver ${b.driver}`].filter(Boolean).join(', ')}</p>
        <p className="actions after">{b.driverPhone && <a className="button" href={`tel:${b.driverPhone}`}><Phone />Call driver</a>}{me.school!.phone && <a className="button" href={`tel:${me.school!.phone}`}><Phone />Call school</a>}</p>
        {!b.from && b.trips.map((t: any) => <Way key={t.direction} t={t} stop={b.stop} off={b.isCancelled} />)}
        <p className="hint after">This page updates by itself. School office: {phoneText(me.school!.phone)}</p>
      </>}
    </Page>
  )
}

function Way({ t, stop, off }: { t: any; stop: string; off: boolean }) {
  const mine = t.stops.find((s: any) => s.isMine)
  const running = t.startedAt && !t.endedAt
  const last = t.stops.findLast((s: any) => s.reachedAt)
  const news = off && !t.startedAt ? 'No bus today'
    : mine?.reachedAt ? `Reached ${stop} at ${clock(mine.reachedAt)}`
    : running && mine?.eta ? `Reaches ${stop} at about ${clock(mine.eta)}`
    : running ? 'On the way'
    : t.endedAt ? `Ended at ${clock(t.endedAt)}`
    : `Not started${t.usual ? `. Usually at ${stop} at ${clockOf(t.usual)}` : ''}`
  return (
    <section><h2>{t.direction === 'morning' ? 'Morning' : 'Evening'}</h2>
      <p className="news" role="status">{news}</p>
      {t.missed && <p className="notice">The driver marked that your child did not get on.</p>}
      {running && <p className="faint">{last ? `Last stop: ${last.name}, ${clock(last.reachedAt)}` : `Started at ${clock(t.startedAt)}`}</p>}
      {running && <ol className="track">{t.stops.map((s: any, i: number) => <li key={i} className={`${s.reachedAt ? 'done' : ''}${s.isMine ? ' mine' : ''}`}><span>{s.name}{s.isMine && <small className="under">Your stop</small>}</span><span>{s.reachedAt ? clock(s.reachedAt) : s.eta ? `about ${clock(s.eta)}` : ''}</span></li>)}</ol>}
    </section>
  )
}
