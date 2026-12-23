import { Phone } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { api, ApiError, clock, clockOf, day, phoneText } from '../api'
import { Beside, Confirm, Facts, Page, Problem, Search, type Sort, sorted, Split, useEvery, useLoad, useMe, useSave, useToast } from '../ui'
import { useChild } from './Parent'

const change = (r: { is_cancelled: boolean; delay_minutes: number }) => (r.is_cancelled ? 'No bus today' : r.delay_minutes ? `About ${r.delay_minutes} minutes late today` : '')
const nameOf = (way: string) => (way === 'morning' ? 'Morning' : 'Evening')
const running = (w: any) => w.trip && !w.trip.endedAt

/** Every bus for the office, and only their own bus for a driver or attendant. */
export function Buses() {
  const { id } = useParams()
  const { data, error, reload } = useLoad<any[]>('/trips')
  const [find, setFind] = useState('')
  const [show, setShow] = useState('')
  const [sort, setSort] = useState<Sort>('az')
  const { me } = useMe()
  useEvery(reload)
  const mine = me.access.transport === 'own'
  const r = data?.find((x) => x.id === id) ?? (mine && data?.length === 1 ? data[0] : undefined)
  const detail = r && <Bus r={r} reload={reload} />
  return (
    <Page title={mine ? 'My bus' : 'Buses today'} note={mine ? 'Choose morning or evening to start.' : 'Where each bus is on its route.'}>
      {mine && data && data.length < 2 ? <div className="pane"><Problem error={error} />{detail ? <Beside value>{detail}</Beside> : <div className="empty"><p>You are not on a bus today. Ask the office if this is wrong.</p></div>}</div> : (
        <Split id={id} base="/bus" all="All buses" error={error} reload={reload}
          rows={sorted(data?.filter((x) => `${x.name} ${x.ways.map((w: any) => `${w.vehicle} ${w.driver}`).join(' ')}`.toLowerCase().includes(find.trim().toLowerCase()) && (!show || (show === 'on' ? x.ways.some(running) : !x.ways.some((w: any) => w.trip)))), sort, (x) => x.name)}
          filters={<><Search label="Route, bus or driver" value={find} onChange={setFind} sorts={['az', 'za']} sort={sort} onSort={setSort} />
            <select aria-label="Show" value={show} onChange={(e) => setShow(e.target.value)}><option value="">All buses</option><option value="on">On the way now</option><option value="not">Not started today</option></select></>}
          empty={data?.length ? 'No bus matches.' : 'No routes yet. Add them in Transport.'}
          item={(x) => ({ title: x.name, note: x.ways[0].vehicle ?? 'No bus yet', mark: x.ways.some(running) ? 'On the way' : x.ways.every((w: any) => w.is_cancelled) && 'No bus today' })}>
          {detail}
        </Split>
      )}
    </Page>
  )
}

/** One route today: its bus and crew for each way, and the trip once it is opened. */
function Bus({ r, reload }: { r: any; reload: () => Promise<void> }) {
  const [params, setParams] = useSearchParams()
  const { me } = useMe()
  const s = useSave()
  const trip = params.get('trip')
  const open = (id?: string) => setParams((p) => { if (id) p.set('trip', id); else p.delete('trip'); return p })
  if (trip && r.ways.some((w: any) => w.trip?.id === trip)) return <><button className="quiet" onClick={() => open()}>Back to {r.name}</button><Trip key={trip} id={trip} /></>
  return (
    <Page title={r.name} note={`${r.stops} ${r.stops === 1 ? 'stop' : 'stops'}`} action={me.school!.phone && <a className="button" href={`tel:${me.school!.phone}`}><Phone />Call school</a>}>
      <Problem error={s.error} />
      <div className="pair ways">{r.ways.map((w: any) => (
        <section key={w.direction}><h2>{nameOf(w.direction)}</h2>
          <p className="news">{!w.trip ? (w.usual ? `Usually sets out at ${clockOf(w.usual)}` : 'Not started') : w.trip.endedAt ? `Ended at ${clock(w.trip.endedAt)}` : `On the way. ${w.trip.last ? `Last stop ${w.trip.last}, ` : ''}${w.trip.reached} of ${r.stops} stops`}</p>
          {(change(w) || w.note) && <p className="notice">{[change(w), w.note].filter(Boolean).join('. ')}</p>}
          <Facts rows={[['Bus', [w.vehicle ?? 'No bus yet', w.plate].filter(Boolean).join(', ')], ['Driver', w.driver && <>{w.driver}{w.driver_phone && !w.can_run && <> <a href={`tel:${w.driver_phone}`}>{phoneText(w.driver_phone)}</a></>}</>], ['Attendant', w.attendant ?? 'Nobody'], ['Students', `${w.riders}${w.capacity ? ` of ${w.capacity} seats` : ''}`]]} />
          <p className="actions after">{w.trip ? <button className={w.trip.endedAt ? '' : 'main'} onClick={() => open(w.trip.id)}>{w.trip.endedAt ? 'See trip' : 'Open trip'}</button>
            : w.can_run && !w.is_cancelled && <button className="main" disabled={s.busy || !r.stops} onClick={() => s.run(async () => { const t = await api('POST', '/trips', { routeId: r.id, direction: w.direction }); await reload(); open(t.id) })}>Start {w.direction} trip</button>}</p>
        </section>
      ))}</div>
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

function Trip({ id }: { id: string }) {
  const { me } = useMe()
  const { data: t, error, reload } = useLoad(`/trips/${id}`)
  const [share, setShare] = useState<boolean>()
  const [ending, setEnding] = useState(false)
  const s = useSave()
  const toast = useToast()
  const go = useNavigate()
  useEvery(reload)
  const running = !!t && !t.endedAt && t.canRun
  // An admin looking from the office must not mark stops with the office's place.
  const sharing = running && (share ?? t.isCrew)
  const { state, now } = useSharing(id, sharing, (names) => { toast(`Reached ${names.join(' and ')}`); void reload() }, reload)
  if (!t) return <Page title="Bus trip"><Problem error={error} />{!error && <p className="wait">Loading…</p>}</Page>
  const next = t.stops.findIndex((x: any, i: number) => !x.reachedAt && !t.stops.slice(i).some((y: any) => y.reachedAt))
  const left = t.stops.filter((x: any) => !x.reachedAt).length
  const act = (work: () => Promise<unknown>) => s.run(async () => { await work(); await reload() })
  return (
    <Page title={`${t.route}, ${t.direction}`} note={[t.vehicle, `Started at ${clock(t.startedAt)}`, t.endedAt && `Ended at ${clock(t.endedAt)}`].filter(Boolean).join('. ')} action={me.school!.phone && <a className="button" href={`tel:${me.school!.phone}`}><Phone />Call school</a>}>
      {t && change(t) && <p className="notice" role="status">{[change(t), t.note].filter(Boolean).join('. ')}</p>}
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
      {ending && <Confirm title="End this trip?" action="End trip" danger={left > 0} onClose={() => setEnding(false)} onYes={async () => { const { undone } = await api('POST', `/trips/${id}/end`); setEnding(false); toast(undone ? 'Start taken back' : 'Trip ended'); if (undone) go('/bus'); else await reload() }}>{left ? `${left} ${left === 1 ? 'stop is' : 'stops are'} not marked yet. ` : ''}Parents stop seeing the bus once the trip ends.</Confirm>}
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
    <Page title="My bus" note={child.name} action={me.school!.phone && <a className="button" href={`tel:${me.school!.phone}`}><Phone />Call school</a>}>
      {picker}<Problem error={error} />
      {!data && !error && <p className="wait">Loading…</p>}
      {data && !b && <div className="empty"><p>{me.isStudent ? 'You do' : `${child.name} does`} not use the school bus. To start, ask the school office.</p></div>}
      {b && <>
        {b.from && <p className="notice">Starts on {day(b.from)}.</p>}
        <div className="pair ways">{b.ways.map((w: any) => <Way key={w.direction} w={w} later={!!b.from} own={me.isStudent} />)}</div>
        <p className="hint after">This page updates by itself.</p>
      </>}
    </Page>
  )
}

function Way({ w, later, own }: { w: any; later: boolean; own: boolean }) {
  const mine = w.stops.find((s: any) => s.isMine)
  const running = w.startedAt && !w.endedAt
  const last = w.stops.findLast((s: any) => s.reachedAt)
  const news = w.isCancelled ? 'No bus today'
    : mine?.how === 'passed' ? `The bus has passed ${w.stop}`
    : mine?.reachedAt ? `Reached ${w.stop} at ${clock(mine.reachedAt)}`
    : running && mine?.eta ? `Reaches ${w.stop} at about ${clock(mine.eta)}`
    : running ? 'On the way'
    : w.endedAt ? `Ended at ${clock(w.endedAt)}`
    : `Not started${w.usual ? `. Usually at ${w.stop} at ${clockOf(w.usual)}` : ''}`
  const notes = [change({ is_cancelled: w.isCancelled, delay_minutes: w.delayMinutes }), w.note].filter(Boolean)
  return (
    <section><h2>{nameOf(w.direction)}</h2>
      {!later && <p className="news" role="status">{news}</p>}
      {notes.length > 0 && <p className="notice">{notes.join('. ')}</p>}
      <p>{w.route}, stop <b>{w.stop}</b>.</p>
      <p>{[w.vehicle, w.plate, w.driver && `Driver ${w.driver}`].filter(Boolean).join(', ')}</p>
      {w.driverPhone && <p className="after"><a className="button" href={`tel:${w.driverPhone}`}><Phone />Call driver</a></p>}
      {w.missed && <p className="notice">The driver marked that {own ? 'you' : 'your child'} did not get on.</p>}
      {running && <p className="faint after">{last ? `Last stop: ${last.name}, ${clock(last.reachedAt)}` : `Started at ${clock(w.startedAt)}`}</p>}
      {running && <ol className="track">{w.stops.map((s: any, i: number) => <li key={i} className={`${s.reachedAt ? 'done' : ''}${s.isMine ? ' mine' : ''}`}><span>{s.name}{s.isMine && <small className="under">Your stop</small>}</span><span>{s.reachedAt ? clock(s.reachedAt) : s.eta ? `about ${clock(s.eta)}` : ''}</span></li>)}</ol>}
    </section>
  )
}
