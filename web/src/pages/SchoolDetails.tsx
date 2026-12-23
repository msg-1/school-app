import { CirclePlus, SquareCheckBig } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Link, useParams } from 'react-router'
import { api, count, day, names, today } from '../api'
import { Confirm, Form, Page, PageIcon, Problem, Register, SaveBar, Select, Split, Tabs, Text, useCan, useLoad, useMe, useSave, useToast, useUnsaved } from '../ui'
import { PersonAccess } from './PersonAccess'
import { History, Permissions, PREFERENCES, Rules, type Setting, words } from './Settings'

/** Every heading is on the left, and only the chosen one opens on the right. A new group of rules gets its own heading by itself. */
export function SchoolDetails() {
  const { me } = useMe()
  const { id } = useParams()
  const [school, settings] = [me.access.school !== 'none', me.access.settings !== 'none']
  const { data, error, reload } = useLoad<Setting[]>(settings ? '/settings' : null)
  const rules = data?.filter((s) => !PREFERENCES.includes(s.key))
  const part = (id: string, title: string, group: string, show: ReactNode) => ({ id, title, group, show })
  const rows = [
    ...(school ? [part('details', 'School details', 'Your school', <Details />)] : []),
    ...(data ? [part('preferences', 'School preferences', 'Your school', <Preferences data={data} reload={reload} />)] : []),
    ...(school ? [part('boards', 'Boards and streams', 'Your school', <Boards />)] : []),
    ...(school && me.access.batches !== 'none' ? [part('years', 'Academic years', 'Your school', <Years />)] : []),
    ...[...new Set(rules?.map((s) => s.group))].map((g) => part(g.toLowerCase().replaceAll(' ', '-'), g, 'Rules', <Rules title={g} list={rules!.filter((s) => s.group === g)} reload={reload} />)),
    ...(me.roles.includes('admin') && !me.standsIn ? [part('access', 'Who can do what', 'Staff', <Permissions />), part('person', 'Access for one person', 'Staff', <PersonAccess />)] : []),
  ]
  const chosen = rows.find((x) => x.id === id)
  return (
    <Page title="School settings" note="Your school’s details and rules. Choose a heading to open it.">
      <Split id={chosen?.id} base="/school" all="All settings" error={error} rows={settings && !data && !error ? undefined : rows} empty="Nothing here is open to you." item={(x) => ({ title: x.title, group: x.group, icon: <PageIcon path={`/school/${x.id}`} /> })}>{chosen?.show}</Split>
    </Page>
  )
}

function Details() {
  const { data, error } = useLoad('/school')
  return data ? <EditDetails school={data} /> : <Problem error={error} />
}

function EditDetails({ school }: { school: any }) {
  const [v, set] = useState({ name: school.name, registrationNo: school.registration_no, phone: school.phone, email: school.email, address: school.address })
  const [saved, setSaved] = useState(v)
  const changed = JSON.stringify(v) !== JSON.stringify(saved)
  useUnsaved(changed)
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
      {can ? <Form busy={s.busy} error={s.error} save="Save details" disabled={!changed} onSubmit={() => s.run(async () => { await api('PUT', '/school', v); setSaved(v); toast('Details saved'); await reload() })}>{inside}</Form> : inside}
    </section>
  )
}

/** The rules most schools set first. */
function Preferences({ data, reload }: { data: Setting[]; reload: () => Promise<void> }) {
  const [changes, setChanges] = useState<Record<string, string>>({})
  const [history, setHistory] = useState<Setting>()
  const s = useSave()
  const toast = useToast()
  const can = useCan('settings')
  const of = (key: string) => data.find((x) => x.key === key)!
  // Not there in a school without fees.
  const shown = PREFERENCES.filter((k) => data.some((x) => x.key === k))
  const fees = shown.includes('maxDiscount')
  const now = (key: string) => changes[key] ?? String(of(key).value)
  const month = (key: string) => words(of(key), of(key).value)
  // The discount goes first, since it is the only one that can be refused.
  const changed = ['maxDiscount', 'yearStart', 'yearEnd'].filter((k) => shown.includes(k) && now(k) !== String(of(k).value))
  useUnsaved(changed.length > 0)
  const set = (key: string) => (v: string) => setChanges({ ...changes, [key]: v })
  return (
    <section><h2>School preferences</h2>
      <p className="hint">Rules for the school year{fees && ' and for discounts'}.</p>
      <Form busy={s.busy} error={s.error} save="Save preferences" disabled={!can || !changed.length} onSubmit={() => s.run(async () => {
        for (const k of changed) await api('PUT', `/settings/${k}`, { value: changes[k] === '' ? null : Number(changes[k]) })
        toast('Preferences saved')
        await reload()
        setChanges({})
      })}>
        <h3>Academic year</h3>
        <div className="pair">{[['yearStart', 'Year starts from'], ['yearEnd', 'Year ends in']].map(([k, label]) => <Select key={k} label={label!} value={now(k!)} disabled={!can} onChange={set(k!)} options={of(k!).input.options.map((o) => ({ value: String(o.value), label: o.label }))} />)}</div>
        {fees && <><h3>Fees and discounts</h3>
        <div className="pair"><Text label="Highest discount allowed (%)" type="number" min={0} max={100} step={1} value={now('maxDiscount')} disabled={!can} help="On each fee. Waivers have no limit." onChange={set('maxDiscount')} /></div></>}
        <p className="hint">New months are used when you add the next year. The year that is running keeps its dates.</p>
        <p className="after policy"><b>Active policy:</b><span className="yes">{month('yearStart')} to {month('yearEnd')}</span>{fees && <span className="yes">Discounts up to {of('maxDiscount').value}%</span>}</p>
      </Form>
      {shown.map(of).flatMap((x) => x.scheduled.map((n) => <p key={x.key + n.from} className="hint">{x.label} from {day(n.from)}: {words(x, n.value)}</p>))}
      <p className="after policy">See past changes: {shown.map(of).map((x) => <button key={x.key} className="quiet" onClick={() => setHistory(x)}>{x.label}</button>)}</p>
      {history && <History s={history} can={can} onClose={() => setHistory(undefined)} onUndone={async () => { setHistory(undefined); setChanges({}); await reload() }} />}
    </section>
  )
}

/** The boards the school runs. Ticking adds a ready-made one, and unticking stops it after this year. */
function Boards() {
  const { data, error, reload } = useLoad('/structure')
  const years = useLoad<any[]>('/years')
  const [ticks, setTicks] = useState<Record<string, boolean>>({})
  const [marks, setMarks] = useState<Record<string, string>>({})
  const [own, setOwn] = useState<{ name: string; otherNames: string; pass?: string }>({ name: '', otherNames: '' })
  const [picked, setPicked] = useState<string>()
  const s = useSave()
  const add = useSave()
  const exams = useMe().me.school!.modules.includes('exams')
  const toast = useToast()
  const can = useCan('school')
  const year = years.data?.find((y) => y.status === 'current')?.name
  const was = (x: any) => !x.key && !x.last_year
  const is = (x: any) => ticks[x.id ?? x.key] ?? was(x)
  const changed = (list?: any[]) => list?.filter((x) => is(x) !== was(x)) ?? []
  const [courses, ready] = [changed(data?.courses), changed(data?.templates)]
  // What was typed, or the board's own pass mark, or the usual one.
  const saved = (x: any) => String(x.pass_percent ?? x.usual_pass)
  const mark = (x: any) => marks[x.id ?? x.key] ?? saved(x)
  const marked = [...(data?.courses ?? []), ...(data?.templates ?? [])].filter((x: any) => is(x) && mark(x) !== saved(x))
  const wrong = marked.some((x) => !/^\d+$/.test(mark(x)) || Number(mark(x)) > 100)
  const changes = new Set([...courses, ...ready, ...marked]).size
  const size = (x: any) => `${count(x.classes.length ?? x.classes, 'class', 'classes')}, ${count(x.subjects ?? x.classes.reduce((n: number, k: any) => n + k.subjects.length, 0), 'subject')}`
  // A school's own boards have no board name, so they stand under a heading of their own.
  const OWN = 'Your own'
  const all: any[] = data ? [...data.courses, ...data.templates] : []
  const under = (board: string) => all.filter((x) => (x.board ?? OWN) === board)
  const boards: string[] = [...(data?.boards ?? []), ...(under(OWN).length ? [OWN] : [])]
  const board = picked && boards.includes(picked) ? picked : boards.find((b) => under(b).some(was)) ?? boards[0]
  const row = (x: any) => (
    <li key={x.id ?? x.key} className={is(x) ? 'on' : ''}><label><input type="checkbox" disabled={!can} checked={is(x)} onChange={(e) => setTicks({ ...ticks, [x.id ?? x.key]: e.target.checked })} /><span><b>{names(x)}</b> <small>({size(x)})</small></span></label>
      {exams && is(x) && <label className="pass-mark">Pass mark <input inputMode="numeric" disabled={!can} aria-label={`Pass mark for ${x.name}, in percent`} aria-invalid={!/^\d+$/.test(mark(x)) || Number(mark(x)) > 100} value={mark(x)} onChange={(e) => setMarks({ ...marks, [x.id ?? x.key]: e.target.value.trim() })} /> %</label>}
      {x.key ? is(x) && <em className="badge stops">Added when you save</em> : is(x) ? <span className={x.template_key ? 'badge added' : 'badge own'}>{x.template_key ? 'Added' : 'Your own'}</span> : <em className="badge stops">Stops after {x.last_year ?? year ?? 'this year'}</em>}</li>
  )
  return (
    <section className="boards"><h2>Boards and streams</h2>
      <Problem error={error} />
      <p className="hint">The parts of your school, such as Primary, State Board or Science.</p>
      <ul className="explain">
        <li><b>Ready-made:</b> tick one and save. Its classes and usual subjects are set up for you.</li>
        {exams && <li><b>Pass mark:</b> it starts with the board’s own. Change it if your school uses another one. A subject with its own pass mark keeps it. Grades are under <Link to="/school/exams">Exams</Link>.</li>}
        <li><b>Your own:</b> add it below the list, then add its classes and subjects. You can rename any board in <Link to="/structure">Academic structure</Link>.</li>
        <li><b>Stopping:</b> untick one and save. Its sections go on until the end of this year. No sections can be made under it for later years.</li>
      </ul>
      <p className="notice"><b>Next step:</b> check the classes and subjects of each board in <Link to="/classes">Classes and subjects</Link>.</p>
      {board && <>
        <Tabs label="Board" value={board} onChange={setPicked} options={boards.map((b) => ({ value: b, label: `${b} (${under(b).filter(is).length})` }))} />
        <h3><SquareCheckBig />{board === OWN ? 'Boards you added yourself' : `Available courses (${board})`}</h3>
        <ul className="policy"><li><span className="badge added">Added</span> Runs in your school</li><li><em className="badge stops">Stops</em> No new sections from next year. Sections running now go on.</li><li><span className="badge own">Your own</span> You manage its classes and subjects</li></ul>
        {board === 'State Board' && <p className="hint">These are the subjects of Telangana and Andhra Pradesh. In another state, change the languages after you add one.</p>}
        <ul className="courses">{under(board).map(row)}</ul>
      </>}
      <Problem error={s.error} />
      {wrong && <p className="notice after">A pass mark is a whole number from 0 to 100.</p>}
      {can && changes > 0 && <SaveBar changes={changes} busy={s.busy || wrong} onCancel={() => { setTicks({}); setMarks({}) }} onSave={() => s.run(async () => {
        await api('PUT', '/structure/courses', { add: ready.map((x) => x.key), stop: courses.filter((x) => !is(x)).map((x) => x.id), resume: courses.filter(is).map((x) => x.id), pass: Object.fromEntries(marked.map((x) => [x.id ?? x.key, Number(mark(x))])) })
        toast('Boards saved')
        await reload()
        setTicks({})
        setMarks({})
      })} />}
      {can && <div className="add-own"><h3><CirclePlus />Add your own board or stream</h3>
        <p className="hint">For a board that is not above, such as IB, Cambridge or another state.</p>
        <Form busy={add.busy} error={add.error} save="Add" disabled={!own.name.trim()} onSubmit={() => add.run(async () => { await api('POST', '/structure/courses', { ...own, pass: own.pass?.trim() ? Number(own.pass) : null }); toast(`${own.name} added. Now add its classes.`); setOwn({ name: '', otherNames: '' }); await reload(); setPicked(OWN) })}>
          <div className="pair">
            <Text label="Name" placeholder="Cambridge" value={own.name} error={add.fields.name} onChange={(name) => setOwn({ ...own, name })} />
            <Text label="Other names" value={own.otherNames} error={add.fields.otherNames} help="Put a comma between names." onChange={(otherNames) => setOwn({ ...own, otherNames })} />
            {exams && <Text label="Pass mark (%)" inputMode="numeric" value={own.pass ?? String(data?.usual_pass ?? '')} error={add.fields.pass} help="You can change it later." onChange={(pass) => setOwn({ ...own, pass })} />}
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
  const now = data?.find((y) => y.status === 'current')
  const next = data?.[0] ? Number(data[0].starts_on.slice(0, 4)) + 1 : new Date().getFullYear()
  return (
    <section>
      <h2>Academic years</h2>
      <Problem error={s.error} />
      <Register rows={data} error={error} empty={<p>No academic year yet.</p>}>
        {(y) => <>
          <b>{y.name}</b><span>{day(y.starts_on)} to {day(y.ends_on)}</span>
          <span>{y.status === 'current' ? 'This year' : y.status === 'passed' ? 'Finished' : now && today() <= now.ends_on ? `Can start after ${day(now.ends_on)}` : can ? <button onClick={() => setStarting(y)}>Start this year</button> : 'Later'}</span>
        </>}
      </Register>
      {data?.some((y) => y.status === 'future') && <p className="hint after">You can prepare the next year now: its sections, fees, new admissions, and who moves to which class. This year stays as it is until you start the next one.</p>}
      {can && data && !data.some((y) => y.status === 'future') && <button disabled={s.busy} onClick={() => s.run(async () => { await api('POST', '/years', { startYear: next }); toast('Year added'); await reload() })}>Add the next year</button>}
      {starting && <Confirm title={`Start ${starting.name}?`} action="Start this year" onClose={() => setStarting(undefined)} onYes={async () => { await api('POST', `/years/${starting.id}/start`); toast(`${starting.name} started`); setStarting(undefined); await reload() }}>This finishes the current year and locks its sections. Do the yearly review first: Sections, then Move to next year. Students marked as leaving get their exit now and move to Alumni. You cannot go back.</Confirm>}
    </section>
  )
}
