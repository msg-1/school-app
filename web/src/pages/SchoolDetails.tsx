import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { api, count, day, names } from '../api'
import { Confirm, Form, Page, Problem, Register, SaveBar, Select, Text, useCan, useLoad, useMe, useSave, useToast } from '../ui'

export function SchoolDetails() {
  const { data, error } = useLoad('/school')
  const { me } = useMe()
  return (
    <Page title="School settings" note="Details, preferences, boards and school years.">
      <Problem error={error} />
      {data && <Details school={data} />}
      {me.access.settings !== 'none' && <Preferences />}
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
    <div className="pair">{text('name', 'School name')}{text('registrationNo', 'Registration number')}</div>
    <div className="pair">{text('phone', 'School phone', { type: 'tel', help: 'Drivers and parents call this number.' })}{text('email', 'School email', { type: 'email' })}</div>
    {text('address', 'Address')}
  </>
  return (
    <section><h2>School details</h2>
      <p className="hint">These appear on receipts and report cards.</p>
      {can ? <Form busy={s.busy} error={s.error} save="Save details" onSubmit={() => s.run(async () => { await api('PUT', '/school', v); toast('Details saved'); await reload() })}>{inside}</Form> : inside}
    </section>
  )
}

/** The rules most schools set first. They are the same settings as in Admin settings, so past changes and undo are there. */
function Preferences() {
  const { data, error, reload } = useLoad<any[]>('/settings')
  const [changes, setChanges] = useState<Record<string, string>>({})
  const s = useSave()
  const toast = useToast()
  const can = useCan('settings')
  const of = (key: string) => data!.find((x) => x.key === key)
  const now = (key: string) => changes[key] ?? String(of(key).value)
  const month = (key: string) => of(key).input.options.find((o: any) => o.value === of(key).value).label
  // The discount goes first, since it is the only one that can be refused.
  const changed = data ? ['maxDiscount', 'yearStart', 'yearEnd'].filter((k) => now(k) !== String(of(k).value)) : []
  const set = (key: string) => (v: string) => setChanges({ ...changes, [key]: v })
  return (
    <section><h2>School preferences</h2>
      <Problem error={error} />
      {data && <>
        <p className="hint">Rules for the school year and for discounts.</p>
        <Form busy={s.busy} error={s.error} save="Save preferences" disabled={!can || !changed.length} onSubmit={() => s.run(async () => {
          for (const k of changed) await api('PUT', `/settings/${k}`, { value: changes[k] === '' ? null : Number(changes[k]) })
          toast('Preferences saved')
          await reload()
          setChanges({})
        })}>
          <h3>Academic year</h3>
          <div className="pair">{[['yearStart', 'Starts from'], ['yearEnd', 'Ends in']].map(([k, label]) => <Select key={k} label={label!} value={now(k!)} disabled={!can} onChange={set(k!)} options={of(k!).input.options.map((o: any) => ({ value: String(o.value), label: o.label }))} />)}</div>
          <h3>Fees and discounts</h3>
          <div className="pair"><Text label="Highest discount allowed (%)" type="number" min={0} max={100} step={1} value={now('maxDiscount')} disabled={!can} help="On each fee. Waivers have no limit." onChange={set('maxDiscount')} /></div>
          <p className="hint">New months are used when you add the next year. The year that is running keeps its dates.</p>
          <p className="after policy"><b>Active policy:</b><span className="yes">{month('yearStart')} to {month('yearEnd')}</span><span className="yes">Discounts up to {of('maxDiscount').value}%</span></p>
        </Form>
        <p className="after">More rules, past changes and undo are in <Link to="/settings">Admin settings</Link>.</p>
      </>}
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
      {x.key ? is(x) && <em className="mark">Added when you save</em> : is(x) ? <span className={x.template_key ? 'yes' : 'tag'}>{x.template_key ? 'Added' : 'Your own'}</span> : <em className="mark">Stops after {x.last_year ?? year ?? 'this year'}</em>}</li>
  )
  return (
    <section id="boards" ref={box} className="boards"><h2>Boards and streams</h2>
      <Problem error={error} />
      <p className="hint">The parts of your school, such as Primary, State Board or Science.</p>
      <ul className="explain">
        <li><b>Ready-made:</b> tick one and save. Its classes and usual subjects are set up for you.</li>
        <li><b>Your own:</b> add it below the list, then add its classes and subjects. You can rename any board in <Link to="/structure">Academic structure</Link>.</li>
        <li><b>Stopping:</b> untick one and save. Its sections go on until the end of this year. No sections can be made under it for later years.</li>
      </ul>
      <p className="notice"><b>Next step:</b> check the classes and subjects of each board in <Link to="/classes">Classes and subjects</Link>.</p>
      <h3>Boards you can run (CBSE)</h3>
      <p className="policy"><span><span className="yes">Added</span> Runs in your school</span><span><em className="mark">Stops</em> No new sections from next year</span><span><span className="tag">Your own</span> You manage its classes and subjects</span></p>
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
