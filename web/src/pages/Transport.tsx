import { ArrowDown, ArrowUp, MapPinCheck, Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { api, clockOf, day, phoneText, shortDay, today } from '../api'
import { rupees, toPaise, typed } from '../money'
import { Alone, Confirm, Facts, Field, Form, Page, Problem, Select, Side, Split, Tabs, Text, useCan, useLoad, useSave, useToast } from '../ui'
import { Pager, useSettled } from './Students'

export const RIDES: Record<string, string> = { both: 'Both ways', pickup: 'Morning only', drop: 'Evening only' }
const TRIPS: Record<string, string> = { both: 'Morning and evening', morning: 'Morning only', evening: 'Evening only' }
type Crew = { id: string; name: string; roles: string[] }
const crewOptions = (crew: Crew[], role: string) => crew.filter((c) => c.roles.includes(role)).map((c) => ({ value: c.id, label: c.name }))
const most = (r: any) => Math.max(r.morning, r.evening)
/** Said when a bus is full. It does not stop anyone from being added. */
const fullText = (r: any) => (r.capacity && most(r) >= r.capacity ? (most(r) > r.capacity ? `${most(r) - r.capacity} more than its ${r.capacity} seats` : `Full: all ${r.capacity} seats taken`) : '')
/** The app knows where every stop is, so the driver's phone can mark them by itself. */
const isReady = (r: any) => r.stops > 0 && r.places === r.stops
const has = (find: string, ...words: (string | null | undefined)[]) => words.join(' ').toLowerCase().includes(find.trim().toLowerCase())

const TABS = [['routes', 'Routes'], ['vehicles', 'Vehicles'], ['students', 'Students'], ['changes', 'One-day changes']].map(([value, label]) => ({ value: value!, label: label! }))
const ADD: Record<string, string> = { routes: 'Add route', vehicles: 'Add vehicle', students: 'Put a student on a bus', changes: 'Add a change' }

export function Transport() {
  const { tab = 'routes', id } = useParams()
  const { data, error, reload } = useLoad('/transport')
  const can = useCan('transport')
  const go = useNavigate()
  const props = { id, data, error, reload, can }
  return (
    <Page title="Transport" note="Routes, vehicles, who rides and changes for a day." action={can && ADD[tab] && <Link className="button main" to={`/transport/${tab}/new`}><Plus />{ADD[tab]}</Link>}>
      <Tabs label="Part of transport" value={tab} onChange={(t) => go(`/transport/${t}`)} options={TABS} />
      {tab === 'vehicles' ? <Vehicles {...props} /> : tab === 'students' ? <Riders {...props} /> : tab === 'changes' ? <Changes {...props} /> : <Routes {...props} />}
    </Page>
  )
}
type Part = { id?: string; data: any; error: any; reload: () => Promise<void>; can: boolean }

// ---------------------------------------------------------------- routes

function Routes({ id, data, error, reload, can }: Part) {
  const [find, setFind] = useState('')
  const [show, setShow] = useState('')
  const go = useNavigate()
  return (
    <Split id={id} base="/transport/routes" all="All routes" error={error} reload={reload}
      rows={data?.routes.filter((r: any) => has(find, r.name, r.vehicle, r.driver) && (!show || (show === 'ready' ? isReady(r) : show === 'wait' ? !isReady(r) : !r.vehicle)))}
      filters={<><input type="search" aria-label="Find a route, bus or driver" placeholder="Route, bus or driver" value={find} onChange={(e) => setFind(e.target.value)} />
        <select aria-label="Show" value={show} onChange={(e) => setShow(e.target.value)}><option value="">All routes</option><option value="ready">GPS ready</option><option value="wait">Needs a first trip</option><option value="none">No bus yet</option></select></>}
      empty={data?.routes.length ? 'No route matches.' : 'No routes yet. Add a vehicle first, then a route and its stops.'}
      item={(r: any) => ({ title: r.name, note: `${r.vehicle ?? 'No bus yet'}, ${r.stops} ${r.stops === 1 ? 'stop' : 'stops'}`, mark: isReady(r) ? 'GPS ready' : 'Needs a first trip' })}>
      {id === 'new' ? data && can && <EditRoute frame={Alone} vehicles={data.vehicles} onClose={() => {}} onDone={(made) => go(`/transport/routes/${made}`)} /> : <RoutePage id={id!} can={can} />}
    </Split>
  )
}

function EditRoute({ r, vehicles, frame: Frame = Side, onClose, onDone }: { r?: any; vehicles: any[]; frame?: typeof Side; onClose: () => void; onDone: (id: string) => void }) {
  const [v, set] = useState({ name: r?.name ?? '', vehicleId: r?.vehicle_id ?? '', morningAt: r?.morning_at ?? '', eveningAt: r?.evening_at ?? '' })
  const s = useSave()
  const toast = useToast()
  const go = useNavigate()
  const body = { ...v, vehicleId: v.vehicleId || null }
  return (
    <Frame title={r ? 'Change route' : 'Add route'} onClose={onClose}>
      <Form busy={s.busy} error={s.error} save={r ? 'Save route' : 'Add route'} extra={r && <button type="button" onClick={() => s.run(async () => { await api('DELETE', `/transport/routes/${r.id}`); toast('Route removed'); go('/transport/routes') })}>Remove</button>}
        onSubmit={() => s.run(async () => { const saved = await (r ? api('PUT', `/transport/routes/${r.id}`, body) : api('POST', '/transport/routes', body)); toast('Route saved'); onDone(saved.id) })}>
        <Text label="Route name" help="Such as the area it serves." value={v.name} error={s.fields.name} onChange={(name) => set({ ...v, name })} />
        <Select label="Bus" blank="Choose later" value={v.vehicleId} error={s.fields.vehicleId} onChange={(vehicleId) => set({ ...v, vehicleId })} options={vehicles.map((x) => ({ value: x.id, label: `${x.name}${x.plate && `, ${x.plate}`}` }))} />
        <div className="pair">
          <Text label="Sets out in the morning" type="time" value={v.morningAt} error={s.fields.morningAt} onChange={(morningAt) => set({ ...v, morningAt })} />
          <Text label="Sets out in the evening" type="time" value={v.eveningAt} error={s.fields.eveningAt} onChange={(eveningAt) => set({ ...v, eveningAt })} />
        </div>
        <p className="hint">Leave the times empty if you like. The first trip fills them in.</p>
      </Form>
    </Frame>
  )
}

function RoutePage({ id, can }: { id: string; can: boolean }) {
  const { data: r, error, reload } = useLoad(`/transport/routes/${id}`)
  const [open, setOpen] = useState<'route' | { stop?: any; turn: number }>()
  const [gone, setGone] = useState<any>()
  const s = useSave()
  const toast = useToast()
  if (!r) return <><Problem error={error} />{!error && <p className="wait">Loading…</p>}</>
  const move = (i: number, by: number) => s.run(async () => {
    const ids = r.list.map((x: any) => x.id)
    ;[ids[i], ids[i + by]] = [ids[i + by], ids[i]]
    await api('PUT', `/transport/routes/${id}/order`, { ids })
    await reload()
  })
  const times = (x: any) => [x.morning_at && `${clockOf(x.morning_at)} in the morning`, x.evening_at && `${clockOf(x.evening_at)} in the evening`].filter(Boolean).join(', ') || 'Times not known yet'
  const ready = isReady(r)
  return (
    <Page title={r.name} note={[r.vehicle ?? 'No bus yet', r.driver].filter(Boolean).join(', ')} action={can && <button onClick={() => setOpen('route')}>Change route</button>}>
      <ul className="counts"><li><b>{r.morning}</b> in the morning</li><li><b>{r.evening}</b> in the evening</li>{r.capacity && <li><b>{r.capacity}</b> seats</li>}<li>{ready ? <span className="yes">GPS ready</span> : <em className="mark">Needs a first trip</em>}</li></ul>
      <p className="hint after">{ready ? 'The app knows where every stop is, so the driver’s phone marks them by itself.' : `The place of ${r.stops - r.places} of ${r.stops} ${r.stops === 1 ? 'stop' : 'stops'} is not known yet. On the first trip the driver taps Reached at each stop, and the app remembers it.`}</p>
      {fullText(r) && <p className="notice">{fullText(r)}. You can still add students.</p>}
      {r.days.length > 0 && <p className="notice">Changed on {[...new Set<string>(r.days.map((d: any) => d.date))].map(shortDay).join(', ')}. <Link to="/transport/changes">See one-day changes</Link></p>}
      <Problem error={s.error} />
      <section><h2>Stops, in morning order</h2>
        {can && <p><button className="main" onClick={() => setOpen({ turn: Date.now() })}><Plus />Add stop</button></p>}
        <ol className="stops after">{r.list.map((x: any, i: number) => (
          <li key={x.id}>
            <div><h3>{x.name} {x.has_place && <MapPinCheck aria-label="Place saved" />}</h3><small>{times(x)}</small><small>{rupees(x.monthly_paise)} a month both ways, {rupees(x.one_way_paise)} one way</small></div>
            {can && <p><button className="icon" aria-label={`Move ${x.name} up`} disabled={!i || s.busy} onClick={() => move(i, -1)}><ArrowUp /></button><button className="icon" aria-label={`Move ${x.name} down`} disabled={i === r.list.length - 1 || s.busy} onClick={() => move(i, 1)}><ArrowDown /></button><button className="icon" aria-label={`Change ${x.name}`} onClick={() => setOpen({ stop: x, turn: 0 })}><Pencil /></button><button className="icon" aria-label={`Delete ${x.name}`} onClick={() => setGone(x)}><Trash2 /></button></p>}
            <ul>{x.riders.map((c: any) => <li key={c.id + c.from}><Link to={`/transport/students/${c.id}`}>{c.name}</Link> <small>{[c.section, c.mode !== 'both' && RIDES[c.mode], c.from > today() && `from ${day(c.from)}`, c.to && `until ${day(c.to)}`].filter(Boolean).join(', ')}</small></li>)}</ul>
          </li>
        ))}</ol>
        {!r.list.length && <p className="faint">No stops yet. Add them in the order the bus reaches them in the morning.</p>}
        <p className="hint after">The evening runs the same stops backwards. Adding, moving or deleting a stop clears the usual times. The next trip fills them in.</p>
      </section>
      {open === 'route' && <EditRoute r={r} vehicles={r.vehicles} onClose={() => setOpen(undefined)} onDone={() => { setOpen(undefined); void reload() }} />}
      {typeof open === 'object' && <EditStop key={open.stop?.id ?? open.turn} route={r.id} s={open.stop} onClose={() => setOpen(undefined)} onDone={() => { setOpen(open.stop ? undefined : { turn: Date.now() }); void reload() }} />}
      {gone && <Confirm title={`Delete ${gone.name}?`} action="Delete stop" onClose={() => setGone(undefined)} onYes={async () => { await api('DELETE', `/transport/stops/${gone.id}`); toast('Stop deleted'); setGone(undefined); await reload() }}>This works only when no student uses the stop.</Confirm>}
    </Page>
  )
}

function EditStop({ route, s: old, onClose, onDone }: { route: string; s?: any; onClose: () => void; onDone: () => void }) {
  const [v, set] = useState({ name: old?.name ?? '', both: old ? typed(old.monthly_paise) || '0' : '', one: old ? typed(old.one_way_paise) || '0' : '', morningAt: old?.morning_at ?? '', eveningAt: old?.evening_at ?? '', forgetPlace: false })
  const s = useSave()
  const toast = useToast()
  const body = { name: v.name, monthlyPaise: toPaise(v.both), oneWayPaise: toPaise(v.one), morningAt: v.morningAt, eveningAt: v.eveningAt, forgetPlace: v.forgetPlace }
  return (
    <Side title={old ? `Change ${old.name}` : 'Add stop'} onClose={onClose}>
      <Form busy={s.busy} error={s.error} save={old ? 'Save stop' : 'Add stop'} onSubmit={() => s.run(async () => { await (old ? api('PUT', `/transport/stops/${old.id}`, body) : api('POST', `/transport/routes/${route}/stops`, body)); toast(old ? 'Stop saved' : `${v.name} added. Add the next one, or close.`); onDone() })}>
        <Text label="Stop name" value={v.name} error={s.fields.name} onChange={(name) => set({ ...v, name })} autoFocus />
        <Text label="Fee a month, both ways (₹)" inputMode="decimal" value={v.both} error={s.fields.monthlyPaise} onChange={(both) => set({ ...v, both })} />
        <Text label="Fee a month, one way (₹)" inputMode="decimal" value={v.one} error={s.fields.oneWayPaise} onChange={(one) => set({ ...v, one })} />
        {old?.riders.length > 0 && <p className="hint">A new fee applies from this month. Months that are paid, even in part, keep the old fee.</p>}
        {old && <>
          <Text label="Usual time, morning" type="time" value={v.morningAt} error={s.fields.morningAt} onChange={(morningAt) => set({ ...v, morningAt })} />
          <Text label="Usual time, evening" type="time" value={v.eveningAt} error={s.fields.eveningAt} onChange={(eveningAt) => set({ ...v, eveningAt })} />
          {old.has_place && <label className="switch"><input type="checkbox" checked={v.forgetPlace} onChange={(e) => set({ ...v, forgetPlace: e.target.checked })} /><span>Forget where this stop is<small>Use this when the stop has moved. The driver taps Reached there once to save the new place.</small></span></label>}
        </>}
      </Form>
    </Side>
  )
}

// ---------------------------------------------------------------- vehicles

const PAPERS = [['insuranceUntil', 'insurance_until', 'Insurance'], ['fitnessUntil', 'fitness_until', 'Fitness certificate'], ['pollutionUntil', 'pollution_until', 'Pollution certificate']] as const

function Vehicles({ id, data, error, reload, can }: Part) {
  const [find, setFind] = useState('')
  const [show, setShow] = useState('')
  const go = useNavigate()
  const v = data?.vehicles.find((x: any) => x.id === id)
  return (
    <Split id={id} base="/transport/vehicles" all="All vehicles" error={error} reload={reload}
      rows={data?.vehicles.filter((x: any) => has(find, x.name, x.plate, x.driver) && (!show || (show === 'driver' ? !x.driver : show === 'papers' ? x.papers_due : !x.routes)))}
      filters={<><input type="search" aria-label="Find a bus, number or driver" placeholder="Bus, number or driver" value={find} onChange={(e) => setFind(e.target.value)} />
        <select aria-label="Show" value={show} onChange={(e) => setShow(e.target.value)}><option value="">All vehicles</option><option value="driver">No driver</option><option value="route">Not on a route</option><option value="papers">Papers to renew</option></select></>}
      empty={data?.vehicles.length ? 'No vehicle matches.' : 'No vehicles yet. Add your first bus.'}
      item={(x: any) => ({ title: x.name, note: [x.plate, `${x.capacity} seats`, x.driver ?? 'No driver yet'].filter(Boolean).join(', '), mark: x.papers_due && 'Papers to renew' })}>
      {data && (id === 'new' || v) && <EditVehicle v={v} crew={data.crew} can={can} onDone={(made) => { void reload(); if (id === 'new') go(`/transport/vehicles/${made}`) }} />}
    </Split>
  )
}

function EditVehicle({ v: old, crew, can, onDone }: { v?: any; crew: Crew[]; can: boolean; onDone: (id: string) => void }) {
  const [v, set] = useState({ name: old?.name ?? '', plate: old?.plate ?? '', capacity: String(old?.capacity ?? ''), driverId: old?.driver_id ?? '', attendantId: old?.attendant_id ?? '', ...Object.fromEntries(PAPERS.map(([k, from]) => [k, old?.[from] ?? ''])) } as Record<string, string>)
  const s = useSave()
  const toast = useToast()
  const go = useNavigate()
  const box = (k: string, label: string, more = {}) => <Text label={label} value={v[k]!} error={s.fields[k]} onChange={(x) => set({ ...v, [k]: x })} {...more} />
  const soon = new Date(Date.parse(today()) + 30 * 86_400_000).toISOString().slice(0, 10)
  const facts = <Facts rows={[['Route', old?.routes ?? 'Not on a route'], ['Driver’s phone', old?.driver_phone && <a href={`tel:${old.driver_phone}`}>{phoneText(old.driver_phone)}</a>]]} />
  if (!can) return <Page title={old.name} note={old.plate}><Facts rows={[['Seats', old.capacity], ['Driver', old.driver], ['Attendant', old.attendant], ...PAPERS.map(([, from, label]) => [label, old[from] && day(old[from])] as [string, string])]} />{facts}</Page>
  return (
    <Page title={old?.name ?? 'Add vehicle'} note={old?.plate}>
      {old && facts}
      <div className="after"><Form busy={s.busy} error={s.error} save={old ? 'Save vehicle' : 'Add vehicle'} extra={old && <button type="button" onClick={() => s.run(async () => { await api('DELETE', `/transport/vehicles/${old.id}`); toast('Vehicle removed'); go('/transport/vehicles') })}>Remove</button>}
        onSubmit={() => s.run(async () => { const body = { ...v, capacity: Number(v.capacity), driverId: v.driverId || null, attendantId: v.attendantId || null }; const saved = await (old ? api('PUT', `/transport/vehicles/${old.id}`, body) : api('POST', '/transport/vehicles', body)); toast('Vehicle saved'); onDone(saved.id) })}>
        <div className="pair">{box('name', 'Bus number or name', { help: 'What everyone calls it, such as Bus 1.' })}{box('plate', 'Registration number')}{box('capacity', 'Seats for students', { inputMode: 'numeric' })}</div>
        <div className="pair">
          <Select label="Driver" blank="Nobody yet" value={v.driverId!} error={s.fields.driverId} onChange={(driverId) => set({ ...v, driverId })} options={crewOptions(crew, 'driver')} help="Add drivers in Staff, with the driver role." />
          <Select label="Attendant" blank="Nobody" value={v.attendantId!} error={s.fields.attendantId} onChange={(attendantId) => set({ ...v, attendantId })} options={crewOptions(crew, 'attendant')} />
        </div>
        <fieldset className="group"><legend>Papers valid until</legend>
          <div className="pair">{PAPERS.map(([k, from, label]) => <div key={k}>{box(k, label, { type: 'date' })}{old?.[from] && old[from] < soon && <p><em className="mark">{old[from] < today() ? 'Ended' : 'Ends'} {day(old[from])}</em></p>}</div>)}</div>
        </fieldset>
      </Form></div>
    </Page>
  )
}

// ---------------------------------------------------------------- students

function Riders({ id, data, error, reload, can }: Part) {
  const riders = useLoad<any[]>('/transport/riders')
  const [params] = useSearchParams()
  const [find, setFind] = useState('')
  const [route, setRoute] = useState(params.get('route') ?? '')
  const [mode, setMode] = useState('')
  const [page, setPage] = useState(1)
  const go = useNavigate()
  const found = riders.data?.filter((r) => has(find, r.name, r.admission_no, r.stop, r.drop_stop) && (!route || [r.route_id, r.drop_route_id].includes(route)) && (!mode || r.mode === mode))
  const ride = riders.data?.find((r) => r.student_id === id)
  const filter = (set: (v: string) => void) => (e: { target: { value: string } }) => { set(e.target.value); setPage(1) }
  return (
    <Split id={id} base="/transport/students" all="All students on buses" error={error ?? riders.error} reload={() => { void reload(); void riders.reload() }}
      rows={found?.slice((page - 1) * 50, page * 50).map((r) => ({ ...r, id: r.student_id, ride: r.id }))}
      filters={<><input type="search" aria-label="Find a student or stop" placeholder="Student or stop" value={find} onChange={filter(setFind)} />
        <select aria-label="Route" value={route} onChange={filter(setRoute)}><option value="">All routes</option>{data?.routes.map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
        <select aria-label="Which trips" value={mode} onChange={filter(setMode)}><option value="">Any trips</option>{Object.entries(RIDES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></>}
      empty={riders.data?.length ? 'Nobody matches.' : 'No student uses a bus yet.'}
      item={(r) => ({ title: r.name, note: `${r.route}, ${r.stop}${r.drop_stop ? ` and ${r.drop_stop}` : ''}`, mark: r.mode !== 'both' && RIDES[r.mode] })}
      more={found && <Pager page={page} size={50} total={found.length} onPage={setPage} />}>
      {data && riders.data && <Ride key={ride?.id ?? id} data={data} ride={ride} can={can} onDone={(student) => { void riders.reload(); go(student ? `/transport/students/${student}` : '/transport/students') }} />}
    </Split>
  )
}

/** Every stop under its route. */
function StopSelect({ label, blank, value, error, data, onChange }: { label: string; blank: string; value: string; error?: string; data: any; onChange: (v: string) => void }) {
  return <Field label={label} error={error}>{(p) => <select {...p} value={value} onChange={(e) => onChange(e.target.value)}><option value="">{blank}</option>{data.routes.map((r: any) => <optgroup key={r.id} label={r.name}>{data.stops.filter((x: any) => x.route_id === r.id).map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>)}</select>}</Field>
}

function Ride({ data, ride, can, onDone }: { data: any; ride?: any; can: boolean; onDone: (student?: string) => void }) {
  const [who, setWho] = useState<any>(ride && { id: ride.student_id, name: ride.name })
  const [find, setFind] = useState('')
  const words = useSettled(find)
  const search = useLoad<any[]>(!who && words ? `/transport/students?${new URLSearchParams({ find: words })}` : null)
  const [v, set] = useState({ stopId: ride?.stop_id ?? '', dropStopId: ride?.drop_stop_id ?? '', mode: ride?.mode ?? 'both', from: ride?.from_date > today() ? ride.from_date : today() })
  const [ending, setEnding] = useState(false)
  const s = useSave()
  const toast = useToast()
  const [stop, home] = [v.stopId, v.dropStopId].map((id) => data.stops.find((x: any) => x.id === id))
  const fee = stop && (v.mode !== 'both' ? stop.one_way_paise : Math.max(stop.monthly_paise, home?.monthly_paise ?? 0))
  const send = async (stopId: string | null) => { await api('PUT', `/transport/students/${who.id}`, { ...v, stopId, dropStopId: v.dropStopId || null }) }
  if (!who) return (
    <Page title="Put a student on a bus">
      <Text label="Which student?" type="search" placeholder="Name or admission number" value={find} onChange={setFind} autoFocus />
      <Problem error={search.error} />
      <ul className="pick">{search.data?.map((c) => <li key={c.id}><button onClick={() => setWho(c)}><b>{c.name}</b><small>{c.section ?? 'No section'}, {c.admission_no}{c.route && `. Now at ${c.stop}, ${c.route}`}</small></button></li>)}</ul>
      {search.data && !search.data.length && <p>Nobody matches. Try a shorter name.</p>}
    </Page>
  )
  return (
    <Page title={who.name} note={ride ? `${ride.section ?? 'No section'}, admission number ${ride.admission_no}` : undefined}>
      {ride && <Facts rows={[['Route', [ride.route, ride.drop_route !== ride.route && ride.drop_route].filter(Boolean).join(' in the morning, ')], ['Trips', RIDES[ride.mode]], ['Pickup stop', ride.mode !== 'drop' && ride.stop], ['Drop stop', ride.mode !== 'pickup' && (ride.drop_stop ?? ride.stop)], ['Uses the bus from', day(ride.from_date) + (ride.to_date ? ` until ${day(ride.to_date)}` : '')], ['Fee', `${rupees(ride.fee_paise)} a month`]].filter(([, x]) => x) as [string, string][]} />}
      {!ride && who.route && <p className="notice">Uses {who.stop} on {who.route} now. That ends the day before the new stop starts.</p>}
      {can && <section><h2>{ride ? 'Change' : 'Bus for this student'}</h2>
        <Form busy={s.busy} error={s.error} save={ride ? 'Save change' : 'Put on the bus'} disabled={!v.stopId} extra={ride && <button type="button" onClick={() => setEnding(true)}>Stop using the bus</button>} onSubmit={() => s.run(async () => { await send(v.stopId); toast('Saved. The fee is on their account'); onDone(who.id) })}>
          <div className="pair">
            <Select label="Trips" value={v.mode} onChange={(mode) => set({ ...v, mode })} options={Object.entries(RIDES).map(([value, label]) => ({ value, label }))} />
            <Text label={ride ? 'This change starts on' : 'Starts on'} type="date" value={v.from} error={s.fields.from} onChange={(from) => set({ ...v, from })} />
            <StopSelect label={v.mode === 'both' ? 'Pickup stop' : 'Stop'} blank="Choose" value={v.stopId} error={s.fields.stopId} data={data} onChange={(stopId) => set({ ...v, stopId })} />
            {v.mode === 'both' && <StopSelect label="Drop stop" blank="Same as pickup" value={v.dropStopId} error={s.fields.dropStopId} data={data} onChange={(dropStopId) => set({ ...v, dropStopId })} />}
          </div>
          {fee !== undefined && <p className="hint">{rupees(fee)} a month, until the school year ends.{home && home.id !== stop.id && ' With two stops, the dearer fee applies.'}</p>}
        </Form>
      </section>}
      {ending && <Confirm title={`Take ${who.name} off the bus?`} action="Stop using the bus" onClose={() => setEnding(false)} onYes={async () => { await send(null); toast(`${who.name} is off the bus`); setEnding(false); onDone() }}>The last day is the day before {day(v.from)}. Later months are not charged.</Confirm>}
    </Page>
  )
}

// ---------------------------------------------------------------- one-day changes

const changeText = (d: any) => (d.is_cancelled ? 'No bus' : [d.delay_minutes > 0 && `About ${d.delay_minutes} minutes late`, d.vehicle && `With ${d.vehicle}`, d.driver && `Driver ${d.driver}`, d.attendant && `Attendant ${d.attendant}`].filter(Boolean).join('. '))

/** The same change for the morning and the evening is shown as one. */
function together(days: any[]) {
  const same = (d: any) => [d.route_id, d.date, d.vehicle_id, d.driver_id, d.attendant_id, d.delay_minutes, d.is_cancelled, d.note].join('|')
  const rows: any[] = []
  for (const d of days) {
    const twin = rows.find((x) => same(x) === same(d))
    if (twin) Object.assign(twin, { trip: 'both', id: `${d.route_id}_${d.date}_both` })
    else rows.push({ ...d, trip: d.direction, id: `${d.route_id}_${d.date}_${d.direction}` })
  }
  return rows
}

function Changes({ id, data, error, reload, can }: Part) {
  const [route, setRoute] = useState('')
  const go = useNavigate()
  const rows = data && together(data.days)
  const d = rows?.find((x: any) => x.id === id)
  return (
    <Split id={id} base="/transport/changes" all="All changes" error={error} reload={reload} rows={rows?.filter((x: any) => !route || x.route_id === route)}
      filters={<select aria-label="Route" value={route} onChange={(e) => setRoute(e.target.value)}><option value="">All routes</option>{data?.routes.map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>}
      empty="No changes from today on. Every bus runs as usual."
      item={(x: any) => ({ title: x.route, note: `${shortDay(x.date)}${x.trip === 'both' ? '' : `, ${x.trip}`}. ${changeText(x)}`, mark: x.is_cancelled && 'No bus' })}>
      {data && (id === 'new' || d) && <OneDay key={id} data={data} d={d} can={can} onDone={() => { void reload(); go('/transport/changes') }} />}
    </Split>
  )
}

function OneDay({ data, d, can, onDone }: { data: any; d?: any; can: boolean; onDone: () => void }) {
  const [v, set] = useState({ routeId: d?.route_id ?? '', date: d?.date ?? today(), trip: d?.trip ?? 'both', off: !!d?.is_cancelled, delay: d?.delay_minutes ? String(d.delay_minutes) : '', vehicleId: d?.vehicle_id ?? '', driverId: d?.driver_id ?? '', attendantId: d?.attendant_id ?? '', note: d?.note ?? '' })
  const [back, setBack] = useState(false)
  const s = useSave()
  const toast = useToast()
  const usual = data.routes.find((r: any) => r.id === v.routeId)
  const body = { date: v.date, trip: v.trip, isCancelled: v.off, delayMinutes: v.off ? 0 : Number(v.delay || 0), vehicleId: (!v.off && v.vehicleId) || null, driverId: (!v.off && v.driverId) || null, attendantId: (!v.off && v.attendantId) || null, note: v.note }
  if (!can) return <Page title={d.route} note={shortDay(d.date)}><p>{TRIPS[d.trip]}. {changeText(d)}. {d.note}</p></Page>
  return (
    <Page title={d ? d.route : 'Add a change for one day'} note={d ? `${shortDay(d.date)}, ${TRIPS[d.trip]!.toLowerCase()}` : 'The day after, the route goes back to normal by itself.'} action={d && <button onClick={() => setBack(true)}>Back to normal</button>}>
      <Form busy={s.busy} error={s.error} disabled={!v.routeId} save="Save and tell parents" onSubmit={() => s.run(async () => { await api('PUT', `/transport/routes/${v.routeId}/day`, body); toast('Saved. Parents have been told'); onDone() })}>
        {!d && <div className="pair">
          <Select label="Route" blank="Choose a route" value={v.routeId} onChange={(routeId) => set({ ...v, routeId })} options={data.routes.map((r: any) => ({ value: r.id, label: r.name }))} />
          <Text label="Day" type="date" min={today()} value={v.date} error={s.fields.date} onChange={(date) => set({ ...v, date })} />
          <Select label="Trip" value={v.trip} onChange={(trip) => set({ ...v, trip })} options={Object.entries(TRIPS).map(([value, label]) => ({ value, label }))} />
        </div>}
        <label className="switch"><input type="checkbox" checked={v.off} onChange={(e) => set({ ...v, off: e.target.checked })} /><span><b>No bus</b><small>The bus does not run at all for this trip.</small></span></label>
        {!v.off && <div className="pair">
          <Text label="Late by (minutes)" inputMode="numeric" value={v.delay} error={s.fields.delayMinutes} onChange={(delay) => set({ ...v, delay })} />
          <Select label="Another bus" blank={usual?.vehicle ? `${usual.vehicle}, as usual` : 'As usual'} value={v.vehicleId} onChange={(vehicleId) => set({ ...v, vehicleId })} options={data.vehicles.filter((x: any) => x.id !== usual?.vehicle_id).map((x: any) => ({ value: x.id, label: x.name }))} />
          <Select label="Another driver" blank="The driver of the bus" value={v.driverId} error={s.fields.driverId} onChange={(driverId) => set({ ...v, driverId })} options={crewOptions(data.crew, 'driver')} />
          <Select label="Another attendant" blank="The attendant of the bus" value={v.attendantId} error={s.fields.attendantId} onChange={(attendantId) => set({ ...v, attendantId })} options={crewOptions(data.crew, 'attendant')} />
        </div>}
        <Text label="Reason, for parents to read" maxLength={150} value={v.note} error={s.fields.note} onChange={(note) => set({ ...v, note })} />
      </Form>
      {back && <Confirm title="Back to normal?" action="Back to normal" danger={false} onClose={() => setBack(false)} onYes={async () => { await api('DELETE', `/transport/routes/${d.route_id}/day/${d.date}?trip=${d.trip}`); toast('Parents have been told'); onDone() }}>On {shortDay(d.date)} the route runs as usual. Its parents get an alert.</Confirm>}
    </Page>
  )
}
