import { ArrowDown, ArrowLeftRight, ArrowRight, ArrowUp, Pencil, Trash2 } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { api, clockOf, day, monthName, phoneText, shortDay, today } from '../api'
import { rupees, toPaise, typed } from '../money'
import { Closing, Confirm, Facts, Field, Form, Page, Problem, Select, Split, Tabs, Text, useCan, useLoad, useSave, useToast } from '../ui'
import { Pager, useSettled } from './Students'

const RIDES: Record<string, string> = { both: 'Both ways', pickup: 'Pickup only', drop: 'Drop only' }
const RUNS: Record<string, string> = { both: 'Round trip', morning: 'Morning only', evening: 'Evening only' }
const TRIPS: Record<string, string> = { both: 'Both trips', morning: 'Morning', evening: 'Evening' }
const listOf = (names: Record<string, string>) => Object.entries(names).map(([value, label]) => ({ value, label }))
type Crew = { id: string; name: string; phone: string | null; roles: string[] }
const crewOptions = (crew: Crew[], role: string) => crew.filter((c) => c.roles.includes(role)).map((c) => ({ value: c.id, label: c.name }))
const most = (r: any) => Math.max(r.morning, r.evening)
/** Said when a bus is full. It does not stop anyone from being added. */
const fullText = (r: any) => (r?.capacity && most(r) >= r.capacity ? (most(r) > r.capacity ? `${most(r) - r.capacity} more than its ${r.capacity} seats` : `Full: all ${r.capacity} seats taken`) : '')
/** The app knows where every stop is, so the driver's phone can mark them by itself. */
const isReady = (r: any) => r.stops > 0 && r.places === r.stops
const goes = (r: any, way: string) => r.runs === 'both' || r.runs === way
const has = (find: string, ...words: (string | null | undefined)[]) => words.join(' ').toLowerCase().includes(find.trim().toLowerCase())

const TABS = [['routes', 'Routes'], ['vehicles', 'Vehicles'], ['students', 'Students'], ['changes', 'One-day changes']].map(([value, label]) => ({ value: value!, label: label! }))

export function Transport() {
  const { tab = 'routes', id } = useParams()
  const { data, error, reload } = useLoad('/transport')
  const can = useCan('transport')
  const go = useNavigate()
  const props = { id, data, error, reload, can }
  return (
    <Page title="Transport" note="Routes, vehicles, who rides and changes for a day.">
      <Tabs label="Part of transport" value={tab} onChange={(t) => go(`/transport/${t}`)} options={TABS} />
      {tab === 'vehicles' ? <Vehicles {...props} /> : tab === 'students' ? <Riders {...props} /> : tab === 'changes' ? <Changes {...props} /> : <Routes {...props} />}
    </Page>
  )
}
type Part = { id?: string; data: any; error: any; reload: () => Promise<void>; can: boolean }

/** What the form above a list is changing. Nothing means that it adds. A new key empties the form. */
function useEntry() {
  const [entry, set] = useState<{ id?: string; turn: number }>({ turn: 0 })
  return { id: entry.id, key: `${entry.id}/${entry.turn}`, edit: (id: string) => set({ id, turn: entry.turn + 1 }), close: () => set({ turn: entry.turn + 1 }) }
}
const Entry = ({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) => <section className="entry"><h2>{title}</h2><Closing value={onClose}>{children}</Closing></section>

/** To and fro for a round trip, one arrow for one way. */
const Ways = ({ both, label }: { both: boolean; label: string }) => <span className="ways-icon" title={label}>{both ? <ArrowLeftRight aria-label={label} /> : <ArrowRight aria-label={label} />}</span>
const Tools = ({ name, onEdit, onDelete }: { name: string; onEdit: () => void; onDelete: () => void }) => <>
  <button className="icon" title="Edit" aria-label={`Edit ${name}`} onClick={onEdit}><Pencil /></button>
  <button className="icon" title="Delete" aria-label={`Delete ${name}`} onClick={onDelete}><Trash2 /></button>
</>
const Search = ({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) => <input type="search" aria-label={label} placeholder={label} value={value} onChange={(e) => onChange(e.target.value)} />
/** A short list needs no search. */
const MANY = 8

// ---------------------------------------------------------------- routes

function Routes({ id, data, error, reload, can }: Part) {
  const [find, setFind] = useState('')
  const [gone, setGone] = useState<any>()
  const e = useEntry()
  const go = useNavigate()
  const toast = useToast()
  return <>
    <Split id={id} base="/transport/routes" all="All routes" error={error} reload={reload}
      form={can && data && <EditRoute key={e.key} r={data.routes.find((r: any) => r.id === e.id)} data={data} onClose={e.close} onDone={(made) => { e.close(); void reload(); if (made) go(`/transport/routes/${made}`) }} />}
      filters={data?.routes.length > MANY && <Search label="Find a route, bus or driver" value={find} onChange={setFind} />}
      rows={data?.routes.filter((r: any) => has(find, r.name, r.vehicle, r.driver))}
      empty={data?.routes.length ? 'No route matches.' : 'No routes yet. Add the vehicle first, then its route here.'}
      item={(r: any) => ({ title: r.name, note: `${r.vehicle ?? 'No vehicle yet'}, ${isReady(r) ? 'GPS ready' : 'GPS after the first trip'}`, tools: <>
        <Ways both={r.runs === 'both'} label={RUNS[r.runs]!} />
        {can && <Tools name={r.name} onEdit={() => e.edit(r.id)} onDelete={() => setGone(r)} />}
      </> })}>
      <RoutePage id={id!} can={can} />
    </Split>
    {gone && <Confirm title={`Delete ${gone.name}?`} action="Delete route" onClose={() => setGone(undefined)} onYes={async () => { await api('DELETE', `/transport/routes/${gone.id}`); toast('Route deleted'); setGone(undefined); if (e.id === gone.id) e.close(); if (id === gone.id) go('/transport/routes') }}>Its stops go too. A route that students use, or that has past trips, cannot be deleted.</Confirm>}
  </>
}

function EditRoute({ r, data, onClose, onDone }: { r?: any; data: any; onClose: () => void; onDone: (made?: string) => void }) {
  const [v, set] = useState({ name: r?.name ?? '', vehicleId: r?.vehicle_id ?? '', runs: r?.runs ?? 'both', morningAt: r?.morning_at ?? '', eveningAt: r?.evening_at ?? '' })
  const [part, setPart] = useState<'route' | 'day'>('route')
  const s = useSave()
  const toast = useToast()
  const body = { ...v, vehicleId: v.vehicleId || null, morningAt: goes(v, 'morning') ? v.morningAt : '', eveningAt: goes(v, 'evening') ? v.eveningAt : '' }
  return (
    <Entry title={r ? `Edit ${r.name}` : 'Add route'} onClose={onClose}>
      {r && <Tabs label="What to change" value={part} onChange={setPart} options={[{ value: 'route', label: 'Every day' }, { value: 'day', label: 'One day only' }]} />}
      {part === 'day' ? <OneDay data={data} route={r.id} onDone={() => onDone()} /> : (
        <Form busy={s.busy} error={s.error} save={r ? 'Save route' : 'Add route'} onSubmit={() => s.run(async () => { const saved = await (r ? api('PUT', `/transport/routes/${r.id}`, body) : api('POST', '/transport/routes', body)); toast(r ? 'Route saved' : 'Route added. Now add its stops.'); onDone(r ? undefined : saved.id) })}>
          <Text label="Route name" placeholder="Such as the area it serves" value={v.name} error={s.fields.name} onChange={(name) => set({ ...v, name })} autoFocus={!!r} />
          <div className="pair">
            <Select label="Vehicle" blank="Choose later" value={v.vehicleId} error={s.fields.vehicleId} onChange={(vehicleId) => set({ ...v, vehicleId })} options={data.vehicles.map((x: any) => ({ value: x.id, label: `${x.name}${x.plate && `, ${x.plate}`}` }))} />
            <Select label="Runs" value={v.runs} onChange={(runs) => set({ ...v, runs })} options={listOf(RUNS)} />
            {goes(v, 'morning') && <Text label="Morning start" type="time" value={v.morningAt} error={s.fields.morningAt} onChange={(morningAt) => set({ ...v, morningAt })} />}
            {goes(v, 'evening') && <Text label="Evening start" type="time" value={v.eveningAt} error={s.fields.eveningAt} onChange={(eveningAt) => set({ ...v, eveningAt })} />}
          </div>
          <p className="hint">Leave the times empty if you like. The first trip fills them in.</p>
        </Form>
      )}
    </Entry>
  )
}

function RoutePage({ id, can }: { id: string; can: boolean }) {
  const { data: r, error, reload } = useLoad(`/transport/routes/${id}`)
  const [gone, setGone] = useState<any>()
  const e = useEntry()
  const s = useSave()
  const toast = useToast()
  if (!r) return <><Problem error={error} />{!error && <p className="wait">Loading…</p>}</>
  const move = (i: number, by: number) => s.run(async () => {
    const ids = r.list.map((x: any) => x.id)
    ;[ids[i], ids[i + by]] = [ids[i + by], ids[i]]
    await api('PUT', `/transport/routes/${id}/order`, { ids })
    await reload()
  })
  const ready = isReady(r)
  const facts = (x: any) => [
    goes(r, 'morning') && `Pickup ${x.morning_at ? clockOf(x.morning_at) : 'time not known yet'}`,
    goes(r, 'evening') && `Drop ${x.evening_at ? clockOf(x.evening_at) : 'time not known yet'}`,
    x.lat === null ? 'Place not known yet' : `Place ${x.lat.toFixed(5)}, ${x.lng.toFixed(5)}`,
    `Radius ${x.radius_m ?? r.radius} m`,
  ].filter(Boolean)
  return (
    <Page title={r.name} note={[RUNS[r.runs], r.vehicle ?? 'No vehicle yet', r.driver].filter(Boolean).join(', ')}>
      <ul className="counts">{goes(r, 'morning') && <li><b>{r.morning}</b> in the morning</li>}{goes(r, 'evening') && <li><b>{r.evening}</b> in the evening</li>}{r.capacity && <li><b>{r.capacity}</b> seats</li>}<li>{ready ? <span className="yes">GPS ready</span> : <em className="mark">GPS after the first trip</em>}</li></ul>
      {!ready && r.stops > 0 && <p className="hint after">The place of {r.stops - r.places} of {r.stops} {r.stops === 1 ? 'stop' : 'stops'} is not known yet. The driver’s phone saves it on the first trip, or you can type it here.</p>}
      {fullText(r) && <p className="notice">{fullText(r)}. You can still add students.</p>}
      {r.days.length > 0 && <p className="notice">Changed on {[...new Set<string>(r.days.map((d: any) => d.date))].map(shortDay).join(', ')}. <Link to="/transport/changes">See one-day changes</Link></p>}
      {can && <EditStop key={e.key} r={r} s={r.list.find((x: any) => x.id === e.id)} onClose={e.close} onDone={() => { e.close(); void reload() }} />}
      <Problem error={s.error} />
      <section><h2>Stops, in morning order</h2>
        <ol className="stops">{r.list.map((x: any, i: number) => (
          <li key={x.id}>
            <div><h3>{x.name}</h3><small className="spread">{facts(x).map((f) => <span key={f as string}>{f}</span>)}</small></div>
            {can && <p><button className="icon" aria-label={`Move ${x.name} up`} disabled={!i || s.busy} onClick={() => move(i, -1)}><ArrowUp /></button><button className="icon" aria-label={`Move ${x.name} down`} disabled={i === r.list.length - 1 || s.busy} onClick={() => move(i, 1)}><ArrowDown /></button><Tools name={x.name} onEdit={() => e.edit(x.id)} onDelete={() => setGone(x)} /></p>}
          </li>
        ))}</ol>
        {!r.list.length && <p className="faint">No stops yet. Add them in the order the bus reaches them in the morning.</p>}
        <p className="hint after">{r.runs === 'both' && 'The evening runs the same stops backwards. '}Adding, moving or deleting a stop clears the usual times. The next trip fills them in.</p>
      </section>
      {gone && <Confirm title={`Delete ${gone.name}?`} action="Delete stop" onClose={() => setGone(undefined)} onYes={async () => { await api('DELETE', `/transport/stops/${gone.id}`); toast('Stop deleted'); setGone(undefined); if (e.id === gone.id) e.close(); await reload() }}>This works only when no student uses the stop.</Confirm>}
    </Page>
  )
}

function EditStop({ r, s: old, onClose, onDone }: { r: any; s?: any; onClose: () => void; onDone: () => void }) {
  const saved = old && old.lat !== null ? `${old.lat}, ${old.lng}` : ''
  const [v, set] = useState({ name: old?.name ?? '', both: old ? typed(old.monthly_paise) || '0' : '', one: old ? typed(old.one_way_paise) || '0' : '', morningAt: old?.morning_at ?? '', eveningAt: old?.evening_at ?? '', place: saved, radius: String(old?.radius_m ?? '') })
  const s = useSave()
  const toast = useToast()
  // The place is sent only when it was typed, so a place that a driver saves meanwhile is kept.
  const body = { name: v.name, monthlyPaise: toPaise(v.both), oneWayPaise: toPaise(v.one), morningAt: v.morningAt, eveningAt: v.eveningAt, radiusM: v.radius ? Number(v.radius) : null, ...(v.place !== saved && { place: v.place }) }
  return (
    <Entry title={old ? `Edit ${old.name}` : 'Add stop'} onClose={onClose}>
      <Form busy={s.busy} error={s.error} save={old ? 'Save stop' : 'Add stop'} onSubmit={() => s.run(async () => { await (old ? api('PUT', `/transport/stops/${old.id}`, body) : api('POST', `/transport/routes/${r.id}/stops`, body)); toast(old ? 'Stop saved' : `${v.name} added`); onDone() })}>
        <div className="pair">
          <Text label="Stop name" value={v.name} error={s.fields.name} onChange={(name) => set({ ...v, name })} autoFocus={!!old} />
          <Text label="Monthly fee (₹)" help="Pickup and drop." inputMode="decimal" value={v.both} error={s.fields.monthlyPaise} onChange={(both) => set({ ...v, both })} />
          <Text label="One way fee (₹)" help="A month of pickup or drop alone." inputMode="decimal" value={v.one} error={s.fields.oneWayPaise} onChange={(one) => set({ ...v, one })} />
        </div>
        <details open={!!old || ['place', 'radiusM', 'morningAt', 'eveningAt'].some((k) => s.fields[k])}><summary>Times, place and radius</summary>
          <div className="pair">
            {goes(r, 'morning') && <Text label="Pickup time" type="time" value={v.morningAt} error={s.fields.morningAt} onChange={(morningAt) => set({ ...v, morningAt })} />}
            {goes(r, 'evening') && <Text label="Drop time" type="time" value={v.eveningAt} error={s.fields.eveningAt} onChange={(eveningAt) => set({ ...v, eveningAt })} />}
            <Text label="Latitude, longitude" placeholder="17.4401, 78.3489" help="Copy both from Google Maps. Leave it empty and the first trip saves it." value={v.place} error={s.fields.place} onChange={(place) => set({ ...v, place })} />
            <Text label="Radius (metres)" placeholder={String(r.radius)} help="How near the bus must come to count as reached." inputMode="numeric" value={v.radius} error={s.fields.radiusM} onChange={(radius) => set({ ...v, radius })} />
          </div>
        </details>
        {old && <p className="hint">A new fee applies from this month. Months that are paid, even in part, keep the old fee.</p>}
      </Form>
    </Entry>
  )
}

// ---------------------------------------------------------------- vehicles

const PAPERS = [['insuranceUntil', 'insurance_until', 'Insurance'], ['fitnessUntil', 'fitness_until', 'Fitness certificate'], ['pollutionUntil', 'pollution_until', 'Pollution certificate']] as const

function Vehicles({ id, data, error, reload, can }: Part) {
  const [find, setFind] = useState('')
  const [gone, setGone] = useState<any>()
  const e = useEntry()
  const go = useNavigate()
  const toast = useToast()
  const v = data?.vehicles.find((x: any) => x.id === id)
  const soon = new Date(Date.parse(today()) + 30 * 86_400_000).toISOString().slice(0, 10)
  return <>
    <Split id={id} base="/transport/vehicles" all="All vehicles" error={error} reload={reload}
      form={can && data && <EditVehicle key={e.key} v={data.vehicles.find((x: any) => x.id === e.id)} crew={data.crew} onClose={e.close} onDone={() => { e.close(); void reload() }} />}
      filters={data?.vehicles.length > MANY && <Search label="Find a bus, number or driver" value={find} onChange={setFind} />}
      rows={data?.vehicles.filter((x: any) => has(find, x.name, x.plate, x.driver))}
      empty={data?.vehicles.length ? 'No vehicle matches.' : 'No vehicles yet. Add your first bus here.'}
      item={(x: any) => ({ title: x.name, note: [x.plate, `${x.capacity} seats`, x.driver ?? 'No driver yet'].filter(Boolean).join(', '), mark: x.papers_due && 'Papers to renew', tools: can && <Tools name={x.name} onEdit={() => e.edit(x.id)} onDelete={() => setGone(x)} /> })}>
      {v && <Page title={v.name} note={v.plate}>
        <Facts rows={[['Route', v.routes ?? 'Not on a route'], ['Seats for students', v.capacity], ['Driver', v.driver], ['Driver’s phone', v.driver_phone && <a href={`tel:${v.driver_phone}`}>{phoneText(v.driver_phone)}</a>], ['Attendant', v.attendant],
          ...PAPERS.map(([, from, label]) => [`${label} until`, v[from] && (v[from] < soon ? <em className="mark">{v[from] < today() ? 'Ended' : 'Ends'} {day(v[from])}</em> : day(v[from]))] as [string, ReactNode])]} />
      </Page>}
    </Split>
    {gone && <Confirm title={`Delete ${gone.name}?`} action="Delete vehicle" onClose={() => setGone(undefined)} onYes={async () => { await api('DELETE', `/transport/vehicles/${gone.id}`); toast('Vehicle deleted'); setGone(undefined); if (e.id === gone.id) e.close(); if (id === gone.id) go('/transport/vehicles') }}>A vehicle on a route cannot be deleted. Give the route another one first.</Confirm>}
  </>
}

function EditVehicle({ v: old, crew, onClose, onDone }: { v?: any; crew: Crew[]; onClose: () => void; onDone: () => void }) {
  const [v, set] = useState({ name: old?.name ?? '', plate: old?.plate ?? '', capacity: String(old?.capacity ?? ''), driverId: old?.driver_id ?? '', attendantId: old?.attendant_id ?? '', ...Object.fromEntries(PAPERS.map(([k, from]) => [k, old?.[from] ?? ''])) } as Record<string, string>)
  const s = useSave()
  const toast = useToast()
  const box = (k: string, label: string, more = {}) => <Text label={label} value={v[k]!} error={s.fields[k]} onChange={(x) => set({ ...v, [k]: x })} {...more} />
  const phone = crew.find((c) => c.id === v.driverId)?.phone
  const body = { ...v, capacity: Number(v.capacity), driverId: v.driverId || null, attendantId: v.attendantId || null }
  return (
    <Entry title={old ? `Edit ${old.name}` : 'Add vehicle'} onClose={onClose}>
      <Form busy={s.busy} error={s.error} save={old ? 'Save vehicle' : 'Add vehicle'} onSubmit={() => s.run(async () => { await (old ? api('PUT', `/transport/vehicles/${old.id}`, body) : api('POST', '/transport/vehicles', body)); toast(old ? 'Vehicle saved' : `${v.name} added`); onDone() })}>
        <div className="pair">
          {box('name', 'Bus number', { placeholder: 'Bus 1', autoFocus: !!old })}
          {box('plate', 'Registration number', { placeholder: 'TS09 AB 1234' })}
          {box('capacity', 'Capacity (seats)', { inputMode: 'numeric' })}
          <Select label="Driver" blank="Nobody yet" value={v.driverId!} error={s.fields.driverId} onChange={(driverId) => set({ ...v, driverId })} options={crewOptions(crew, 'driver')} />
          <Text label="Driver’s phone" value={phone ? phoneText(phone) : ''} onChange={() => {}} disabled />
          <Select label="Attendant" blank="Nobody" value={v.attendantId!} error={s.fields.attendantId} onChange={(attendantId) => set({ ...v, attendantId })} options={crewOptions(crew, 'attendant')} />
        </div>
        <p className="hint">Drivers, attendants and their phone numbers come from Staff.</p>
        <details open={PAPERS.some(([k]) => v[k] || s.fields[k])}><summary>Papers valid until</summary><div className="pair">{PAPERS.map(([k, , label]) => <div key={k}>{box(k, label, { type: 'date' })}</div>)}</div></details>
      </Form>
    </Entry>
  )
}

// ---------------------------------------------------------------- students

/** This month starts today, and a later one on its first day. */
const startOf = (month: string) => (month === today().slice(0, 7) ? today() : `${month}-01`)
/** This month and the next eleven. */
function MonthSelect({ label, value, error, onChange }: { label: string; value: string; error?: string; onChange: (v: string) => void }) {
  const [y, m] = today().split('-').map(Number) as [number, number]
  return <Select label={label} value={value} error={error} onChange={onChange} options={Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(y, m - 1 + i)).toISOString().slice(0, 7)).map((x) => ({ value: x, label: monthName(x) }))} />
}

function Riders({ id, data, error, reload, can }: Part) {
  const riders = useLoad<any[]>('/transport/riders')
  const [find, setFind] = useState('')
  const [route, setRoute] = useState('')
  const [page, setPage] = useState(1)
  const [gone, setGone] = useState<any>()
  const [month, setMonth] = useState('')
  const e = useEntry()
  const go = useNavigate()
  const toast = useToast()
  const found = riders.data?.filter((r) => has(find, r.name, r.admission_no, r.stop, r.drop_stop) && (!route || [r.route_id, r.drop_route_id].includes(route)))
  const r = riders.data?.find((x) => x.id === id)
  const again = () => { void reload(); void riders.reload() }
  return <>
    <Split id={id} base="/transport/students" all="All students on buses" error={error ?? riders.error} reload={again}
      form={can && data && <EditRide key={e.key} data={data} ride={riders.data?.find((x) => x.id === e.id)} onClose={e.close} onDone={() => { e.close(); again(); if (e.id && e.id === id) go('/transport/students') }} />}
      filters={<>
        <Search label="Find a student or stop" value={find} onChange={(x) => { setFind(x); setPage(1) }} />
        <select aria-label="Show route" value={route} onChange={(x) => { setRoute(x.target.value); setPage(1) }}><option value="">All routes</option>{data?.routes.map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
      </>}
      rows={found?.slice((page - 1) * 50, page * 50)}
      empty={riders.data?.length ? 'Nobody matches.' : 'No student uses a bus yet.'}
      item={(x) => ({ title: x.name, note: `${x.route}, ${x.stop}${x.drop_stop ? ` and ${x.drop_stop}` : ''}`, tools: <>
        <Ways both={x.mode === 'both'} label={RIDES[x.mode]!} />
        {can && <Tools name={x.name} onEdit={() => e.edit(x.id)} onDelete={() => { setMonth(today().slice(0, 7)); setGone(x) }} />}
      </> })}
      more={found && <Pager page={page} size={50} total={found.length} onPage={setPage} />}>
      {r && <Page title={r.name} note={`${r.section ?? 'No section'}, admission number ${r.admission_no}`}>
        <Facts rows={[['Route', [r.route, r.drop_route !== r.route && r.drop_route].filter(Boolean).join(' in the morning, ')], ['Trip mode', RIDES[r.mode]], ['Pickup stop', r.mode !== 'drop' && r.stop], ['Drop stop', r.mode !== 'pickup' && (r.drop_stop ?? r.stop)], ['Uses the bus from', day(r.from_date) + (r.to_date ? ` until ${day(r.to_date)}` : '')], ['Fee', `${rupees(r.fee_paise)} a month`]].filter(([, x]) => x) as [string, string][]} />
      </Page>}
    </Split>
    {gone && <Confirm title={`Take ${gone.name} off the bus?`} action="Take off the bus" onClose={() => setGone(undefined)} onYes={async () => { await api('PUT', `/transport/students/${gone.student_id}`, { stopId: null, from: startOf(month) }); toast(`${gone.name} is off the bus`); setGone(undefined); if (e.id === gone.id) e.close(); if (id === gone.id) go('/transport/students') }}>
      <MonthSelect label="No bus from" value={month} onChange={setMonth} />
      Later months are not charged. What was already paid stays on their account.</Confirm>}
  </>
}

function EditRide({ data, ride, onClose, onDone }: { data: any; ride?: any; onClose: () => void; onDone: () => void }) {
  const [who, setWho] = useState<any>(ride && { id: ride.student_id, name: ride.name })
  const [find, setFind] = useState('')
  const words = useSettled(find)
  const search = useLoad<any[]>(!who && words ? `/transport/students?${new URLSearchParams({ find: words })}` : null)
  const [v, set] = useState({ mode: ride?.mode ?? 'both', routeId: ride?.route_id ?? '', stopId: ride?.stop_id ?? '', dropStopId: ride?.drop_stop_id ?? '', month: (ride?.from_date > today() ? ride.from_date : today()).slice(0, 7) })
  const s = useSave()
  const toast = useToast()
  const first = v.mode === 'drop' ? 'evening' : 'morning'
  const routes = data.routes.filter((r: any) => goes(r, first) || r.id === v.routeId)
  const route = data.routes.find((r: any) => r.id === v.routeId)
  const stopsOf = (r: string) => data.stops.filter((x: any) => x.route_id === r)
  const [stop, home] = [v.stopId, v.dropStopId].map((x) => data.stops.find((y: any) => y.id === x))
  // A route that runs only in the morning needs another one for the way home.
  const needsHome = v.mode === 'both' && route && !goes(route, 'evening')
  const fee = stop && (v.mode !== 'both' ? stop.one_way_paise : Math.max(stop.monthly_paise, home?.monthly_paise ?? 0))
  return (
    <Entry title={ride ? `Edit ${ride.name}` : 'Add student'} onClose={onClose}>
      <Form busy={s.busy} error={s.error} save={ride ? 'Save student' : 'Add student'} disabled={!who || !v.stopId || (needsHome && !home)} onSubmit={() => s.run(async () => { await api('PUT', `/transport/students/${who.id}`, { mode: v.mode, stopId: v.stopId, dropStopId: (v.mode === 'both' && v.dropStopId) || null, from: startOf(v.month) }); toast('Saved. The fee is on their account'); onDone() })}>
        {who ? !ride && <p className="chosen-one"><b>{who.name}</b><button type="button" className="quiet" onClick={() => setWho(undefined)}>Choose someone else</button></p> : <>
          <Text label="Student name" type="search" placeholder="Name or admission number" value={find} onChange={setFind} />
          <Problem error={search.error} />
          {words && <ul className="pick">{search.data?.map((c) => <li key={c.id}><button type="button" onClick={() => setWho(c)}><b>{c.name}</b><small>{c.section ?? 'No section'}, {c.admission_no}{c.route && `. Now at ${c.stop}, ${c.route}`}</small></button></li>)}</ul>}
          {search.data && !search.data.length && <p>Nobody matches. Try a shorter name.</p>}
        </>}
        {!ride && who?.route && <p className="notice">Uses {who.stop} on {who.route} now. This replaces it.</p>}
        <div className="pair">
          <Select label="Trip mode" value={v.mode} onChange={(mode) => set({ ...v, mode })} options={listOf(RIDES)} />
          <Select label="Route" blank="Choose" value={v.routeId} onChange={(routeId) => set({ ...v, routeId, stopId: '', dropStopId: '' })} options={routes.map((r: any) => ({ value: r.id, label: r.name }))} />
          <Select label={v.mode === 'drop' ? 'Drop stop' : 'Pickup stop'} blank={v.routeId ? 'Choose' : 'Choose a route first'} value={v.stopId} error={s.fields.stopId} onChange={(stopId) => set({ ...v, stopId })} options={stopsOf(v.routeId).map((x: any) => ({ value: x.id, label: x.name }))} />
          {v.mode === 'both' && <Field label="Drop stop" error={s.fields.dropStopId}>{(p) => (
            <select {...p} value={v.dropStopId} onChange={(e) => set({ ...v, dropStopId: e.target.value })}><option value="">{needsHome ? 'Choose' : 'Same as pickup'}</option>
              {data.routes.filter((r: any) => goes(r, 'evening')).sort((a: any, b: any) => Number(b.id === v.routeId) - Number(a.id === v.routeId)).map((r: any) => <optgroup key={r.id} label={r.name}>{stopsOf(r.id).map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>)}
            </select>)}</Field>}
          <MonthSelect label={ride ? 'Change from' : 'Starting month'} value={v.month} error={s.fields.from} onChange={(month) => set({ ...v, month })} />
        </div>
        {needsHome && <p className="hint">{route.name} does not run in the evening, so choose a drop stop on another route.</p>}
        {fullText(route) && <p className="notice">{fullText(route)}. You can still add students.</p>}
        {fee !== undefined && <p className="hint">{rupees(fee)} a month, until the school year ends.{home && home.id !== stop.id && ' With two stops, the dearer fee applies.'}</p>}
      </Form>
    </Entry>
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
  const [back, setBack] = useState<any>()
  const e = useEntry()
  const go = useNavigate()
  const toast = useToast()
  const rows = data && together(data.days)
  const [d, editing] = [id, e.id].map((k) => rows?.find((x: any) => x.id === k))
  const close = () => { e.close(); void reload() }
  return <>
    <Split id={id} base="/transport/changes" all="All changes" error={error} reload={reload} rows={rows?.filter((x: any) => !route || x.route_id === route)}
      form={can && data && <Entry title={editing ? `Edit ${editing.route}, ${shortDay(editing.date)}` : 'Add a change for one day'} onClose={e.close}><OneDay key={e.key} data={data} d={editing} onDone={close} /></Entry>}
      filters={rows?.length > MANY && <select aria-label="Show route" value={route} onChange={(x) => setRoute(x.target.value)}><option value="">All routes</option>{data?.routes.map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>}
      empty="No changes from today on. Every bus runs as usual."
      item={(x: any) => ({ title: x.route, note: `${shortDay(x.date)}, ${TRIPS[x.trip]!.toLowerCase()}. ${changeText(x)}`, tools: can && <Tools name={`${x.route}, ${shortDay(x.date)}`} onEdit={() => e.edit(x.id)} onDelete={() => setBack(x)} /> })}>
      {d && <Page title={d.route} note={shortDay(d.date)}><Facts rows={[['Trip', TRIPS[d.trip]], ['What changes', changeText(d)], ['Reason', d.note]]} /></Page>}
    </Split>
    {back && <Confirm title="Delete this change?" action="Delete change" onClose={() => setBack(undefined)} onYes={async () => { await api('DELETE', `/transport/routes/${back.route_id}/day/${back.date}?trip=${back.trip}`); toast('Deleted. Parents have been told'); setBack(undefined); if (e.id === back.id) e.close(); if (id === back.id) go('/transport/changes') }}>On {shortDay(back.date)} {back.route} runs as usual. Its parents get an alert.</Confirm>}
  </>
}

const TYPES: Record<string, string> = { late: 'Runs late', swap: 'Another vehicle or staff', off: 'No bus' }

/** What is different on one day. The day after, the route goes back to normal by itself. */
function OneDay({ data, d, route, onDone }: { data: any; d?: any; route?: string; onDone: () => void }) {
  const [v, set] = useState({ routeId: d?.route_id ?? route ?? '', date: d?.date ?? today(), trip: d?.trip ?? 'both', type: d?.is_cancelled ? 'off' : d && (d.vehicle_id || d.driver_id || d.attendant_id) ? 'swap' : 'late', delay: d?.delay_minutes ? String(d.delay_minutes) : '', vehicleId: d?.vehicle_id ?? '', driverId: d?.driver_id ?? '', attendantId: d?.attendant_id ?? '', note: d?.note ?? '' })
  const s = useSave()
  const toast = useToast()
  const usual = data.routes.find((r: any) => r.id === v.routeId)
  const swap = v.type === 'swap'
  const body = { date: v.date, trip: v.trip, isCancelled: v.type === 'off', delayMinutes: v.type === 'off' ? 0 : Number(v.delay || 0), vehicleId: (swap && v.vehicleId) || null, driverId: (swap && v.driverId) || null, attendantId: (swap && v.attendantId) || null, note: v.note }
  return (
    <Form busy={s.busy} error={s.error} disabled={!v.routeId} save="Save and tell parents" onSubmit={() => s.run(async () => { await api('PUT', `/transport/routes/${v.routeId}/day`, body); toast('Saved. Parents have been told'); onDone() })}>
      <div className="pair">
        {!d && <>
          {!route && <Select label="Route" blank="Choose" value={v.routeId} onChange={(routeId) => set({ ...v, routeId, trip: 'both' })} options={data.routes.map((r: any) => ({ value: r.id, label: r.name }))} />}
          <Text label="Date" type="date" min={today()} value={v.date} error={s.fields.date} onChange={(date) => set({ ...v, date })} />
          {(!usual || usual.runs === 'both') && <Select label="Trip" value={v.trip} error={s.fields.trip} onChange={(trip) => set({ ...v, trip })} options={listOf(TRIPS)} />}
        </>}
        <Select label="What changes" value={v.type} onChange={(type) => set({ ...v, type })} options={listOf(TYPES)} />
        {swap && <>
          <Select label="Substitute vehicle" blank={usual?.vehicle ? `${usual.vehicle}, as usual` : 'As usual'} value={v.vehicleId} onChange={(vehicleId) => set({ ...v, vehicleId })} options={data.vehicles.filter((x: any) => x.id !== usual?.vehicle_id).map((x: any) => ({ value: x.id, label: x.name }))} />
          <Select label="Substitute driver" blank="As usual" value={v.driverId} error={s.fields.driverId} onChange={(driverId) => set({ ...v, driverId })} options={crewOptions(data.crew, 'driver')} />
          <Select label="Substitute attendant" blank="As usual" value={v.attendantId} error={s.fields.attendantId} onChange={(attendantId) => set({ ...v, attendantId })} options={crewOptions(data.crew, 'attendant')} />
        </>}
        {v.type !== 'off' && <Text label="Delay (minutes)" inputMode="numeric" value={v.delay} error={s.fields.delayMinutes} onChange={(delay) => set({ ...v, delay })} />}
      </div>
      <Text label="Reason, for parents to read" maxLength={150} value={v.note} error={s.fields.note} onChange={(note) => set({ ...v, note })} />
    </Form>
  )
}
