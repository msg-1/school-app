import { ArrowDown, ArrowUp, Pencil, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { api, clockOf, day, shortDay, today } from '../api'
import { rupees, toPaise, typed } from '../money'
import { Confirm, Dialog, Form, Page, Problem, Select, Text, useCan, useLoad, useSave, useToast } from '../ui'
import { useSettled } from './Students'

export const RIDES: Record<string, string> = { both: 'Both ways', pickup: 'Morning only', drop: 'Evening only' }
type Crew = { id: string; name: string; roles: string[] }
const crewOptions = (crew: Crew[], role: string) => crew.filter((c) => c.roles.includes(role)).map((c) => ({ value: c.id, label: c.name }))
const most = (r: any) => Math.max(r.morning, r.evening)
/** Said when a bus is full. It does not stop anyone from being added. */
const fullText = (r: any) => (r.capacity && most(r) >= r.capacity ? (most(r) > r.capacity ? `${most(r) - r.capacity} more than its ${r.capacity} seats` : `Full: all ${r.capacity} seats taken`) : '')

export function Transport() {
  const { data, error, reload } = useLoad('/transport')
  const can = useCan('transport')
  const [bus, setBus] = useState<any>()
  const [route, setRoute] = useState(false)
  const go = useNavigate()
  return (
    <Page title="Transport" note="Routes, stops, buses and who uses them." action={can && <div className="actions"><button onClick={() => setBus({})}><Plus />Add bus</button><button className="main" onClick={() => setRoute(true)}><Plus />Add route</button></div>}>
      <Problem error={error} />
      {!data && !error && <p className="wait">Loading…</p>}
      {data && <>
        <section><h2>Routes</h2>
          {data.routes.length ? <ul className="scores">{data.routes.map((r: any) => (
            <li key={r.id}><Link to={`/transport/routes/${r.id}`}><span><b>{r.name}</b><small className="under">{r.stops} {r.stops === 1 ? 'stop' : 'stops'}</small></span><span>{r.vehicle ?? <em className="mark">No bus yet</em>}{r.driver && <small className="under">{r.driver}</small>}</span>
              <span>{r.morning} in the morning, {r.evening} in the evening{fullText(r) && <em className="mark under">{fullText(r)}</em>}</span></Link></li>
          ))}</ul> : <p className="faint">No routes yet. Add a bus first, then a route and its stops.</p>}
        </section>
        <section><h2>Buses</h2>
          {data.vehicles.length ? <ul className="scores">{data.vehicles.map((v: any) => (
            <li key={v.id}><button disabled={!can} onClick={() => setBus(v)}><span><b>{v.name}</b><small className="under">{v.plate}</small></span><span>{v.driver ?? <em className="mark">No driver yet</em>}{v.attendant && <small className="under">With {v.attendant}</small>}</span><span>{v.capacity} seats<small className="under">{v.routes ?? 'Not on a route'}</small></span></button></li>
          ))}</ul> : <p className="faint">No buses yet.</p>}
        </section>
      </>}
      {bus && <EditBus v={bus} crew={data.crew} onClose={() => setBus(undefined)} onDone={() => { setBus(undefined); void reload() }} />}
      {route && <EditRoute vehicles={data.vehicles} onClose={() => setRoute(false)} onDone={(id) => go(`/transport/routes/${id}`)} />}
    </Page>
  )
}

function EditBus({ v: old, crew, onClose, onDone }: { v: any; crew: Crew[]; onClose: () => void; onDone: () => void }) {
  const [v, set] = useState({ name: old.name ?? '', plate: old.plate ?? '', capacity: String(old.capacity ?? ''), driverId: old.driver_id ?? '', attendantId: old.attendant_id ?? '' })
  const s = useSave()
  const toast = useToast()
  const body = { ...v, capacity: Number(v.capacity), driverId: v.driverId || null, attendantId: v.attendantId || null }
  return (
    <Dialog title={old.id ? 'Change bus' : 'Add bus'} onClose={onClose}>
      <Form busy={s.busy} error={s.error} save={old.id ? 'Save bus' : 'Add bus'} extra={old.id && <button type="button" onClick={() => s.run(async () => { await api('DELETE', `/transport/vehicles/${old.id}`); toast('Bus removed'); onDone() })}>Remove</button>}
        onSubmit={() => s.run(async () => { await (old.id ? api('PUT', `/transport/vehicles/${old.id}`, body) : api('POST', '/transport/vehicles', body)); toast('Bus saved'); onDone() })}>
        <div className="pair">
          <Text label="Name" help="Such as Bus 1." value={v.name} error={s.fields.name} onChange={(name) => set({ ...v, name })} autoFocus />
          <Text label="Number plate" value={v.plate} error={s.fields.plate} onChange={(plate) => set({ ...v, plate })} />
          <Text label="Seats for students" inputMode="numeric" value={v.capacity} error={s.fields.capacity} onChange={(capacity) => set({ ...v, capacity })} />
        </div>
        <div className="pair">
          <Select label="Driver" blank="Nobody yet" value={v.driverId} error={s.fields.driverId} onChange={(driverId) => set({ ...v, driverId })} options={crewOptions(crew, 'driver')} help="Add drivers in Staff, with the driver role." />
          <Select label="Attendant" blank="Nobody" value={v.attendantId} error={s.fields.attendantId} onChange={(attendantId) => set({ ...v, attendantId })} options={crewOptions(crew, 'attendant')} />
        </div>
      </Form>
    </Dialog>
  )
}

function EditRoute({ r, vehicles, onClose, onDone, onRemoved }: { r?: any; vehicles: any[]; onClose: () => void; onDone: (id: string) => void; onRemoved?: () => void }) {
  const [v, set] = useState({ name: r?.name ?? '', vehicleId: r?.vehicle_id ?? '', morningAt: r?.morning_at ?? '', eveningAt: r?.evening_at ?? '' })
  const s = useSave()
  const toast = useToast()
  const body = { ...v, vehicleId: v.vehicleId || null }
  return (
    <Dialog title={r ? 'Change route' : 'Add route'} onClose={onClose}>
      <Form busy={s.busy} error={s.error} save={r ? 'Save route' : 'Add route'} extra={r && <button type="button" onClick={() => s.run(async () => { await api('DELETE', `/transport/routes/${r.id}`); toast('Route removed'); onRemoved!() })}>Remove</button>}
        onSubmit={() => s.run(async () => { const saved = await (r ? api('PUT', `/transport/routes/${r.id}`, body) : api('POST', '/transport/routes', body)); toast('Route saved'); onDone(saved.id) })}>
        <div className="pair">
          <Text label="Name" help="Such as the area it serves." value={v.name} error={s.fields.name} onChange={(name) => set({ ...v, name })} autoFocus />
          <Select label="Bus" blank="Choose later" value={v.vehicleId} error={s.fields.vehicleId} onChange={(vehicleId) => set({ ...v, vehicleId })} options={vehicles.map((x) => ({ value: x.id, label: x.name }))} />
        </div>
        <div className="pair">
          <Text label="Sets out in the morning" type="time" value={v.morningAt} error={s.fields.morningAt} onChange={(morningAt) => set({ ...v, morningAt })} />
          <Text label="Sets out in the evening" type="time" value={v.eveningAt} error={s.fields.eveningAt} onChange={(eveningAt) => set({ ...v, eveningAt })} />
        </div>
        <p className="hint">Leave the times empty if you like. The first trip fills them in.</p>
      </Form>
    </Dialog>
  )
}

type Open = { stop: any } | { ride: any } | 'route' | 'day'
export function RoutePage() {
  const { id } = useParams()
  const { data: r, error, reload } = useLoad(`/transport/routes/${id}`)
  const can = useCan('transport')
  const [open, setOpen] = useState<Open>()
  const [back, setBack] = useState<any>()
  const s = useSave()
  const toast = useToast()
  const go = useNavigate()
  if (!r) return <Page title="Route"><Problem error={error} />{!error && <p className="wait">Loading…</p>}</Page>
  const close = () => setOpen(undefined)
  const done = () => { close(); void reload() }
  const move = (i: number, by: number) => s.run(async () => {
    const ids = r.list.map((x: any) => x.id)
    ;[ids[i], ids[i + by]] = [ids[i + by], ids[i]]
    await api('PUT', `/transport/routes/${id}/order`, { ids })
    await reload()
  })
  const times = (x: any) => [x.morning_at && `${clockOf(x.morning_at)} in the morning`, x.evening_at && `${clockOf(x.evening_at)} in the evening`].filter(Boolean).join(', ') || 'Times not known yet'
  return (
    <Page title={r.name} note={[r.vehicle ?? 'No bus yet', r.driver].filter(Boolean).join(', ')} action={can && <div className="actions"><button onClick={() => setOpen('route')}>Change route</button><button onClick={() => setOpen('day')}>Change for one day</button><button className="main" disabled={!r.list.length} onClick={() => setOpen({ ride: {} })}><Plus />Add student</button></div>}>
      <ul className="counts"><li><b>{r.morning}</b> in the morning</li><li><b>{r.evening}</b> in the evening</li>{r.capacity && <li><b>{r.capacity}</b> seats</li>}</ul>
      {fullText(r) && <p className="notice">{fullText(r)}. You can still add students.</p>}
      <Problem error={s.error} />
      {r.days.length > 0 && <section><h2>Changed days</h2>
        <ul className="history">{r.days.map((d: any) => <li key={d.date}><b>{shortDay(d.date)}</b>: {d.is_cancelled ? 'no bus' : [d.delay_minutes > 0 && `about ${d.delay_minutes} minutes late`, d.vehicle && `with ${d.vehicle}`, d.driver && `driven by ${d.driver}`, d.attendant && `attendant ${d.attendant}`].filter(Boolean).join(', ')}{d.note && <small>{d.note}</small>}{can && <button className="quiet" onClick={() => setBack(d)}>Back to normal</button>}</li>)}</ul>
      </section>}
      <section><h2>Stops, in morning order</h2>
        <p className="hint">The evening runs the same stops backwards. Adding, moving or removing a stop clears the usual times. The next trip fills them in.</p>
        <ol className="stops">{r.list.map((x: any, i: number) => (
          <li key={x.id}>
            <div><h3>{x.name}</h3><small>{times(x)}</small><small>{rupees(x.monthly_paise)} a month both ways, {rupees(x.one_way_paise)} one way</small></div>
            {can && <p><button className="icon" aria-label={`Move ${x.name} up`} disabled={!i || s.busy} onClick={() => move(i, -1)}><ArrowUp /></button><button className="icon" aria-label={`Move ${x.name} down`} disabled={i === r.list.length - 1 || s.busy} onClick={() => move(i, 1)}><ArrowDown /></button><button className="icon" aria-label={`Change ${x.name}`} onClick={() => setOpen({ stop: x })}><Pencil /></button></p>}
            <ul>{x.riders.map((c: any) => <li key={c.id + c.from}><button disabled={!can} onClick={() => setOpen({ ride: { ...c, stopId: x.id } })}>{c.name}</button> <small>{[c.section, c.mode !== 'both' && RIDES[c.mode], c.from > today() && `from ${day(c.from)}`, c.to && `until ${day(c.to)}`].filter(Boolean).join(', ')}</small></li>)}</ul>
          </li>
        ))}</ol>
        {!r.list.length && <p className="faint">No stops yet.</p>}
        {can && <button className="add" onClick={() => setOpen({ stop: {} })}><Plus />Add stop</button>}
      </section>
      {open === 'route' && <EditRoute r={r} vehicles={r.vehicles} onClose={close} onDone={done} onRemoved={() => go('/transport')} />}
      {open === 'day' && <OneDay r={r} onClose={close} onDone={done} />}
      {typeof open === 'object' && 'stop' in open && <EditStop route={r.id} s={open.stop} onClose={close} onDone={done} />}
      {typeof open === 'object' && 'ride' in open && <Ride r={r} ride={open.ride} onClose={close} onDone={done} />}
      {back && <Confirm title="Back to normal?" action="Back to normal" danger={false} onClose={() => setBack(undefined)} onYes={async () => { await api('DELETE', `/transport/routes/${id}/day/${back.date}`); toast('Parents have been told'); setBack(undefined); await reload() }}>On {shortDay(back.date)} the route runs as usual. Its parents get an alert.</Confirm>}
    </Page>
  )
}

function EditStop({ route, s: old, onClose, onDone }: { route: string; s: any; onClose: () => void; onDone: () => void }) {
  const [v, set] = useState({ name: old.name ?? '', both: old.id ? typed(old.monthly_paise) || '0' : '', one: old.id ? typed(old.one_way_paise) || '0' : '', morningAt: old.morning_at ?? '', eveningAt: old.evening_at ?? '', forgetPlace: false })
  const s = useSave()
  const toast = useToast()
  const body = { name: v.name, monthlyPaise: toPaise(v.both), oneWayPaise: toPaise(v.one), morningAt: v.morningAt, eveningAt: v.eveningAt, forgetPlace: v.forgetPlace }
  return (
    <Dialog title={old.id ? 'Change stop' : 'Add stop'} onClose={onClose}>
      <Form busy={s.busy} error={s.error} save={old.id ? 'Save stop' : 'Add stop'} extra={old.id && <button type="button" onClick={() => s.run(async () => { await api('DELETE', `/transport/stops/${old.id}`); toast('Stop removed'); onDone() })}>Remove</button>}
        onSubmit={() => s.run(async () => { await (old.id ? api('PUT', `/transport/stops/${old.id}`, body) : api('POST', `/transport/routes/${route}/stops`, body)); toast('Stop saved'); onDone() })}>
        <Text label="Name" value={v.name} error={s.fields.name} onChange={(name) => set({ ...v, name })} autoFocus />
        <div className="pair">
          <Text label="Fee a month, both ways (₹)" inputMode="decimal" value={v.both} error={s.fields.monthlyPaise} onChange={(both) => set({ ...v, both })} />
          <Text label="Fee a month, one way (₹)" inputMode="decimal" value={v.one} error={s.fields.oneWayPaise} onChange={(one) => set({ ...v, one })} />
        </div>
        {old.riders?.length > 0 && <p className="hint">A new fee applies from this month. Months that are paid, even in part, keep the old fee.</p>}
        {old.id && <>
          <div className="pair">
            <Text label="Usual time, morning" type="time" value={v.morningAt} error={s.fields.morningAt} onChange={(morningAt) => set({ ...v, morningAt })} />
            <Text label="Usual time, evening" type="time" value={v.eveningAt} error={s.fields.eveningAt} onChange={(eveningAt) => set({ ...v, eveningAt })} />
          </div>
          {old.has_place && <label className="switch"><input type="checkbox" checked={v.forgetPlace} onChange={(e) => set({ ...v, forgetPlace: e.target.checked })} /><span>Forget where this stop is<small>Use this when the stop has moved. The driver taps Reached there once to save the new place.</small></span></label>}
        </>}
      </Form>
    </Dialog>
  )
}

function Ride({ r, ride, onClose, onDone }: { r: any; ride: any; onClose: () => void; onDone: () => void }) {
  const [who, setWho] = useState<any>(ride.id && ride)
  const [find, setFind] = useState('')
  const words = useSettled(find)
  const { data, error } = useLoad<any[]>(!who && words ? `/transport/students?${new URLSearchParams({ find: words })}` : null)
  const [v, set] = useState({ stopId: ride.stopId ?? '', mode: ride.mode ?? 'both', from: ride.from > today() ? ride.from : today() })
  const s = useSave()
  const toast = useToast()
  const stop = r.list.find((x: any) => x.id === v.stopId)
  const send = (stopId: string | null, message: string) => s.run(async () => { await api('PUT', `/transport/students/${who.id}`, { ...v, stopId }); toast(message); onDone() })
  if (!who) return (
    <Dialog title="Add student to this route" onClose={onClose}>
      <Text label="Which student?" type="search" placeholder="Name or admission number" value={find} onChange={setFind} autoFocus />
      <Problem error={error} />
      <ul className="pick">{data?.map((c) => <li key={c.id}><button onClick={() => setWho(c)}><b>{c.name}</b><small>{c.section ?? 'No section'}, {c.admission_no}{c.route && `. Now at ${c.stop}, ${c.route}`}</small></button></li>)}</ul>
      {data && !data.length && <p>Nobody matches. Try a shorter name.</p>}
    </Dialog>
  )
  return (
    <Dialog title={who.name} onClose={onClose}>
      {who.route && <p className="notice">Uses {who.stop} on {who.route} now. That ends the day before the new stop starts.</p>}
      <Form busy={s.busy} error={s.error} save={ride.id ? 'Save bus' : 'Add to bus'} disabled={!v.stopId} extra={ride.id && <button type="button" disabled={s.busy} onClick={() => send(null, `${who.name} is off the bus`)}>Stop using the bus</button>} onSubmit={() => send(v.stopId, 'Bus saved. The fee is on their account')}>
        <Select label="Stop" blank="Choose" value={v.stopId} error={s.fields.stopId} onChange={(stopId) => set({ ...v, stopId })} options={r.list.map((x: any) => ({ value: x.id, label: x.name }))} />
        <div className="pair">
          <Select label="Uses the bus" value={v.mode} onChange={(mode) => set({ ...v, mode })} options={Object.entries(RIDES).map(([value, label]) => ({ value, label }))} />
          <Text label={ride.id ? 'This change starts on' : 'From'} type="date" value={v.from} error={s.fields.from} onChange={(from) => set({ ...v, from })} />
        </div>
        {stop && <p className="hint">{rupees(v.mode === 'both' ? stop.monthly_paise : stop.one_way_paise)} a month, until the school year ends.</p>}
      </Form>
    </Dialog>
  )
}

function OneDay({ r, onClose, onDone }: { r: any; onClose: () => void; onDone: () => void }) {
  const [v, set] = useState({ date: today(), what: 'late', delay: '', vehicleId: '', driverId: '', attendantId: '', note: '' })
  const s = useSave()
  const toast = useToast()
  const off = v.what === 'off'
  const body = { date: v.date, isCancelled: off, delayMinutes: off ? 0 : Number(v.delay || 0), vehicleId: (!off && v.vehicleId) || null, driverId: (!off && v.driverId) || null, attendantId: (!off && v.attendantId) || null, note: v.note }
  return (
    <Dialog title="Change for one day" onClose={onClose}>
      <Form busy={s.busy} error={s.error} save="Save and tell parents" onSubmit={() => s.run(async () => { await api('PUT', `/transport/routes/${r.id}/day`, body); toast('Saved. Parents have been told'); onDone() })}>
        <div className="pair">
          <Text label="Day" type="date" min={today()} value={v.date} error={s.fields.date} onChange={(date) => set({ ...v, date })} />
          <Select label="What changes" value={v.what} onChange={(what) => set({ ...v, what })} options={[{ value: 'late', label: 'Late, or another bus or driver' }, { value: 'off', label: 'No bus on this day' }]} />
        </div>
        {!off && <>
          <div className="pair">
            <Text label="Late by (minutes)" inputMode="numeric" value={v.delay} error={s.fields.delayMinutes} onChange={(delay) => set({ ...v, delay })} />
            <Select label="Another bus" blank="Same as usual" value={v.vehicleId} onChange={(vehicleId) => set({ ...v, vehicleId })} options={r.vehicles.filter((x: any) => x.id !== r.vehicle_id).map((x: any) => ({ value: x.id, label: x.name }))} />
          </div>
          <div className="pair">
            <Select label="Another driver" blank="The driver of the bus" value={v.driverId} error={s.fields.driverId} onChange={(driverId) => set({ ...v, driverId })} options={crewOptions(r.crew, 'driver')} />
            <Select label="Another attendant" blank="The attendant of the bus" value={v.attendantId} error={s.fields.attendantId} onChange={(attendantId) => set({ ...v, attendantId })} options={crewOptions(r.crew, 'attendant')} />
          </div>
        </>}
        <Text label="Note for parents" maxLength={150} value={v.note} error={s.fields.note} onChange={(note) => set({ ...v, note })} />
        <p className="hint">The day after, the route goes back to normal by itself.</p>
      </Form>
    </Dialog>
  )
}
