import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { api, count, day, names } from '../api'
import { Confirm, Form, Page, Problem, Register, SaveBar, Text, useCan, useLoad, useMe, useSave, useToast } from '../ui'

export function SchoolDetails() {
  const { data, error } = useLoad('/school')
  return (
    <Page title="School settings" note="Details, boards and school years.">
      <Problem error={error} />
      {data && <Details school={data} />}
      <Boards />
      <Years />
    </Page>
  )
}

function Details({ school }: { school: any }) {
  const [v, set] = useState({ name: school.name, registrationNo: school.registration_no, phone: school.phone, email: school.email, address: school.address })
  const s = useSave()
  const toast = useToast()
  const can = useCan('school')
  const { reload } = useMe()
  const text = (k: keyof typeof v, label: string, more = {}) => <Text label={label} value={v[k]} disabled={!can} error={s.fields[k]} onChange={(x) => set({ ...v, [k]: x })} {...more} />
  const inside = <>
    {text('name', 'School name')}
    <div className="pair">{text('registrationNo', 'Registration number')}{text('phone', 'Office phone', { type: 'tel', help: 'Drivers and parents call this number.' })}</div>
    {text('email', 'Office email', { type: 'email' })}
    {text('address', 'Address')}
  </>
  return (
    <section><h2>School details</h2>
      <p className="hint">These appear on receipts and report cards.</p>
      {can ? <Form busy={s.busy} error={s.error} save="Save details" onSubmit={() => s.run(async () => { await api('PUT', '/school', v); toast('Details saved'); await reload() })}>{inside}</Form> : inside}
    </section>
  )
}

/** The boards the school runs. Ticking adds a ready-made one, and unticking stops it after this year. */
function Boards() {
  const { data, error, reload } = useLoad('/structure')
  const years = useLoad<any[]>('/years')
  const [ticks, setTicks] = useState<Record<string, boolean>>({})
  const [own, setOwn] = useState({ name: '', otherNames: '' })
  const s = useSave()
  const add = useSave()
  const toast = useToast()
  const can = useCan('school')
  const { hash } = useLocation()
  const box = useRef<HTMLElement>(null)
  useEffect(() => { if (data && hash === '#boards') box.current?.scrollIntoView() }, [!data, hash])
  const year = years.data?.find((y) => y.status === 'current')?.name
  const was = (x: any) => !x.key && !x.last_year
  const is = (x: any) => ticks[x.id ?? x.key] ?? was(x)
  const changed = (list?: any[]) => list?.filter((x) => is(x) !== was(x)) ?? []
  const [courses, ready] = [changed(data?.courses), changed(data?.templates)]
  const size = (x: any) => `${count(x.classes.length ?? x.classes, 'class', 'classes')}, ${count(x.subjects ?? x.classes.reduce((n: number, k: any) => n + k.subjects.length, 0), 'subject')}`
  const row = (x: any) => (
    <li key={x.id ?? x.key}><label><input type="checkbox" disabled={!can} checked={is(x)} onChange={(e) => setTicks({ ...ticks, [x.id ?? x.key]: e.target.checked })} /><span><b>{names(x)}</b><small>{size(x)}</small></span></label>
      {x.key ? is(x) && <em className="mark">Added when you save</em> : is(x) ? <span className="yes">{x.template_key ? 'Added' : 'Your own'}</span> : <em className="mark">Stops after {x.last_year ?? year ?? 'this year'}</em>}</li>
  )
  return (
    <section id="boards" ref={box} className="boards"><h2>Boards and streams</h2>
      <Problem error={error} />
      <p className="hint">Tick what your school runs. Each ready-made one comes with its classes and usual subjects, which you can change in <Link to="/classes">Classes and subjects</Link>. If you untick one, its sections go on until the end of this year, and no new ones can be made after that.</p>
      <ul>{data?.courses.map(row)}{data?.templates.map(row)}</ul>
      <Problem error={s.error} />
      {can && courses.length + ready.length > 0 && <SaveBar changes={courses.length + ready.length} busy={s.busy} onCancel={() => setTicks({})} onSave={() => s.run(async () => {
        await api('PUT', '/structure/courses', { add: ready.map((x) => x.key), stop: courses.filter((x) => !is(x)).map((x) => x.id), resume: courses.filter(is).map((x) => x.id) })
        toast('Boards saved')
        await reload()
        setTicks({})
      })} />}
      {can && <div className="group own"><h3>Add your own board or stream</h3>
        <Form busy={add.busy} error={add.error} save="Add" disabled={!own.name.trim()} onSubmit={() => add.run(async () => { await api('POST', '/structure/courses', own); toast(`${own.name} added. Now add its classes.`); setOwn({ name: '', otherNames: '' }); await reload() })}>
          <div className="pair">
            <Text label="Name" placeholder="State Board" value={own.name} error={add.fields.name} onChange={(name) => setOwn({ ...own, name })} />
            <Text label="Other names" value={own.otherNames} error={add.fields.otherNames} help="Put a comma between names." onChange={(otherNames) => setOwn({ ...own, otherNames })} />
          </div>
        </Form></div>}
    </section>
  )
}

function Years() {
  const { data, error, reload } = useLoad<any[]>('/years')
  const [starting, setStarting] = useState<any>()
  const s = useSave()
  const toast = useToast()
  const can = useCan('school')
  const { me } = useMe()
  if (me.access.batches === 'none') return null
  const next = data?.[0] ? Number(data[0].starts_on.slice(0, 4)) + 1 : new Date().getFullYear()
  return (
    <section>
      <h2>Academic years</h2>
      <p className="hint">The months of the year and the highest discount are in <Link to="/settings">Admin settings</Link>.</p>
      <Problem error={s.error} />
      <Register rows={data} error={error} empty={<p>No academic year yet.</p>}>
        {(y) => <>
          <b>{y.name}</b><span>{day(y.starts_on)} to {day(y.ends_on)}</span>
          <span>{y.status === 'current' ? 'This year' : y.status === 'passed' ? 'Finished' : can ? <button onClick={() => setStarting(y)}>Start this year</button> : 'Later'}</span>
        </>}
      </Register>
      {can && data && !data.some((y) => y.status === 'future') && <button disabled={s.busy} onClick={() => s.run(async () => { await api('POST', '/years', { startYear: next }); toast('Year added'); await reload() })}>Add the next year</button>}
      {starting && <Confirm title={`Start ${starting.name}?`} action="Start this year" onClose={() => setStarting(undefined)} onYes={async () => { await api('POST', `/years/${starting.id}/start`); toast(`${starting.name} started`); setStarting(undefined); await reload() }}>This finishes the current year and locks its sections. Move everyone to next year from the Sections page first. You cannot go back.</Confirm>}
    </section>
  )
}
