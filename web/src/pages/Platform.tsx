import { DoorOpen } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { api, moment, phoneText } from '../api'
import { Alone, Confirm, Facts, Form, Page, PageIcon, Problem, SaveBar, Search, DeleteForGood, Dialog, Select, type Sort, sorted, Split, TemporaryPassword, Text, useLoad, useMe, useSave, useToast } from '../ui'

/** Each has the icon of its page in the school. */
const FEATURES = [
  { value: 'attendance', path: '/attendance', label: 'Attendance', help: 'Daily attendance of students and staff, and leave.' },
  { value: 'timetable', path: '/timetable', label: 'Timetable', help: 'Periods, subjects and teachers for the week.' },
  { value: 'diary', path: '/diary', label: 'Diary', help: 'Messages between the school, parents and students.' },
  { value: 'fees', path: '/fees', label: 'Fees and accounts', help: 'Fees, receipts, expenses and salaries.' },
  { value: 'tests', path: '/tests', label: 'Online tests', help: 'Syllabus, question bank and tests that are marked by the app.' },
  { value: 'exams', path: '/exams', label: 'Exams and report cards', help: 'Marks, grades and report cards.' },
  { value: 'transport', path: '/transport', label: 'Transport', help: 'Buses, routes, bus fees and live trips.' },
]
const PACKS = [
  { value: 'small', features: ['attendance', 'diary', 'fees'], label: 'Small school', help: 'Attendance, fees and diary. Suits a school where one or two people run the office.' },
  { value: 'medium', features: ['attendance', 'timetable', 'diary', 'fees', 'exams', 'transport'], label: 'Mid-size school', help: 'Adds timetable, exams and transport.' },
  { value: 'large', features: FEATURES.map((f) => f.value), label: 'Large school', help: 'Every part of the app.' },
]
const PAUSE: Record<string, string> = { payment: 'Payment not received', asked: 'The school asked for it', other: 'Another reason' }
type Made = { name: string; login: string; password: string | null }

export function Platform() {
  const { id } = useParams()
  const { data, error, reload } = useLoad<any[]>('/platform/schools')
  const [find, setFind] = useState('')
  const [sort, setSort] = useState<Sort>('az')
  const [state, setState] = useState('')
  const [made, setMade] = useState<Made>()
  const { me } = useMe()
  const go = useNavigate()
  const words = find.trim().toLowerCase()
  const rows = sorted(data?.filter((s) => s.name.toLowerCase().includes(words) && (!state || s.is_on === (state === 'active'))), sort, (s) => s.name)
  return (
    <Page title="Schools" note={data && `${data.filter((s) => s.is_on).length} active, ${data.filter((s) => !s.is_on).length} paused`}>
      {!me.secondStep && <p className="notice">Your login opens every school, and only a password protects it. <Link to="/second-step">Turn on the second login step</Link></p>}
      <Split id={id} base="/platform" all="All schools" add="Add school" rows={rows} error={error} reload={reload}
        filters={<>
          <Search label="Name of the school" value={find} onChange={setFind} sorts={['az', 'za']} sort={sort} onSort={setSort} />
          <select aria-label="Active or paused" value={state} onChange={(e) => setState(e.target.value)}><option value="">Active and paused</option><option value="active">Active</option><option value="paused">Paused</option></select>
        </>}
        empty={words || state ? 'No school matches.' : 'No schools yet. Add the first one.'}
        item={(s) => ({ title: s.name, note: s.is_on ? 'Active' : PAUSE[s.pause_reason], mark: !s.is_on && 'Paused' })}>
        {id === 'new' ? <Add onDone={(m, school) => { setMade(m); void reload(); go(`/platform/${school}`) }} /> : <School key={id} id={id!} onPassword={setMade} />}
      </Split>
      {made && <TemporaryPassword {...made} onClose={() => setMade(undefined)} />}
    </Page>
  )
}

/** What a school gets. The rest is not in its menu, for anyone. */
function FeatureList({ value, onChange, hidden = [] }: { value: string[]; onChange: (v: string[]) => void; hidden?: string[] }) {
  return <>
    <ul className="courses features">{FEATURES.map((f) => {
      const on = value.includes(f.value)
      return <li key={f.value} className={on ? 'on' : ''}><label><input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked ? [...value, f.value] : value.filter((x) => x !== f.value))} /><PageIcon path={f.path} /><span><b>{f.label}</b><small>{f.help}</small></span></label>{on && hidden.includes(f.value) && <em className="badge stops">Hidden by the head</em>}</li>
    })}</ul>
    <p className="hint after">Every school also has students, admissions, sections, staff, holidays and settings.</p>
  </>
}

function School({ id, onPassword }: { id: string; onPassword: (m: Made) => void }) {
  const { data: s, error, reload } = useLoad(`/platform/schools/${id}`)
  const { reload: reloadMe } = useMe()
  const [asking, setAsking] = useState<'features' | 'open' | 'reset' | 'pause' | 'start' | 'delete'>()
  const [draft, setDraft] = useState<string[]>()
  const save = useSave()
  const toast = useToast()
  const go = useNavigate()
  if (!s) return error ? <Problem error={error} /> : <p className="wait">Loading…</p>
  const close = () => setAsking(undefined)
  const none = 'Not filled in'
  const now = draft ?? (s.features as string[])
  const off = FEATURES.filter((f) => s.features.includes(f.value) && !now.includes(f.value))
  const give = async () => { await api('PUT', `/platform/schools/${id}/features`, { features: now }); toast('Features saved'); await reload(); setDraft(undefined); await reloadMe() }
  const changes = off.length + now.filter((f) => !s.features.includes(f)).length
  return (
    <>
      <header className="who"><h2>{s.name}</h2><p>{s.is_on ? 'Active' : `Paused since ${moment(s.paused_at)}. ${PAUSE[s.pause_reason]}. Nobody in the school can use it.`}</p></header>
      <p className="actions"><button className="main" onClick={() => setAsking('open')}><DoorOpen />Open school</button><button onClick={() => setAsking('reset')}>Reset head’s password</button><button onClick={() => setAsking(s.is_on ? 'pause' : 'start')}>{s.is_on ? 'Pause school' : 'Start school again'}</button></p>
      <section><h3>Features</h3>
        <p className="hint">Tick what this school may use. Its staff, parents and students see only these.</p>
        <FeatureList value={now} onChange={setDraft} hidden={s.hidden} />
        <Problem error={save.error} />
        {changes > 0 && <SaveBar changes={changes} busy={save.busy} onCancel={() => setDraft(undefined)} onSave={() => (off.length ? setAsking('features') : void save.run(give))} />}
      </section>
      <section><h3>In the school now</h3><Facts rows={[['Students', String(s.students)], ['Parents', String(s.parents)], ['Staff', String(s.staff)], ['Sections this year', String(s.sections)], ['Last change', s.last_change ? moment(s.last_change) : 'None']]} /></section>
      <section><h3>Head</h3>{s.heads.map((h: any) => <Facts key={h.name} rows={[['Name', h.name], ['Phone', phoneText(h.phone) || none], ['Email', h.email || none], ['Has logged in', h.hasLoggedIn ? 'Yes' : 'Not yet']]} />)}</section>
      <section><h3>School details</h3><Facts rows={[['Phone', s.phone || none], ['Email', s.email || none], ['Address', s.address || none], ['Registration number', s.registration_no || none], ['Size', PACKS.find((p) => p.value === s.pack)!.label], ['Code in student logins', s.code], ['Added', moment(s.created_at)]]} />
        <p className="hint after">To change these, open the school and go to School settings.</p></section>
      <section><h3>Delete school</h3><p className="hint">{s.is_on ? 'Only a paused school can be deleted. Pausing keeps every record, and is enough in most cases.' : 'This removes the school and every record in it for good.'}</p>
        {!s.is_on && <p className="after"><button onClick={() => setAsking('delete')}>Delete school</button></p>}</section>
      {asking === 'features' && <Confirm title={`Take away ${off.map((f) => f.label).join(', ')}?`} action="Save features" onClose={close} onYes={async () => { await give(); close() }}>
        Nobody in {s.name} sees {off.length === 1 ? 'it' : 'them'} any more, from now on. The records are kept, and come back when you tick {off.length === 1 ? 'it' : 'them'} again.{off.some((f) => f.value === 'transport') && ' Bus fees already charged stay in the students’ fees. The school can end them first, by taking the students off the bus.'}</Confirm>}
      {asking === 'open' && <Confirm title={`Open ${s.name}?`} action="Open school" danger={false} onClose={close} onYes={async () => { await api('POST', `/platform/schools/${id}/open`); await reloadMe(); await go('/') }}>You see and can change everything that the head can, including private details of students. Everything you do is recorded in the school’s audit log. Choose Leave school at the top when you finish.</Confirm>}
      {asking === 'reset' && <Confirm title="Reset the head’s password?" action="Reset password" danger={false} onClose={close} onYes={async () => {
        const r = await api('POST', `/platform/schools/${id}/reset-head`)
        onPassword({ name: r.name, login: r.phone ? phoneText(r.phone) : r.email, password: r.temporaryPassword })
        close()
      }}>The head is logged out everywhere and gets a temporary password. Send it only to the phone or email shown here.</Confirm>}
      {asking === 'pause' && <Pause s={s} onClose={close} onDone={() => { toast('School paused'); close(); void reload() }} />}
      {asking === 'start' && <Confirm title={`Start ${s.name} again?`} action="Start school again" danger={false} onClose={close} onYes={async () => { await api('PUT', `/platform/schools/${id}`, { isOn: true }); toast('School started again'); close(); await reload() }}>Everyone in the school can use it again at once.</Confirm>}
      {asking === 'delete' && <DeleteForGood name={s.name} what="school" onClose={close} onYes={async () => { await api('DELETE', `/platform/schools/${id}`, { name: s.name }); toast('School deleted'); await reloadMe(); go('/platform') }}>Every student ({s.students}), staff member ({s.staff}), payment, mark, message and report card of this school is removed. This cannot be undone, by anyone. Download what the school needs first.</DeleteForGood>}
    </>
  )
}

function Pause({ s, onClose, onDone }: { s: any; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('payment')
  const save = useSave()
  return (
    <Dialog title={`Pause ${s.name}?`} onClose={onClose}>
      <p>Staff, parents and students are stopped at once, until you start the school again. All records are kept, and you can still open the school.</p>
      <Form busy={save.busy} error={save.error} save="Pause school" onSubmit={() => save.run(async () => { await api('PUT', `/platform/schools/${s.id}`, { isOn: false, reason }); onDone() })}>
        <Select label="Reason" value={reason} onChange={setReason} help="When the payment is missing, the head is told so. Everyone else only sees that the school is paused." options={Object.entries(PAUSE).map(([value, label]) => ({ value, label }))} />
      </Form>
    </Dialog>
  )
}

function Add({ onDone }: { onDone: (m: Made, id: string) => void }) {
  const [v, set] = useState({ name: '', pack: 'medium', features: PACKS[1]!.features, firstName: '', lastName: '', phone: '', email: '' })
  const s = useSave()
  const go = useNavigate()
  const text = (k: Exclude<keyof typeof v, 'features'>, label: string, more = {}) => <Text label={label} value={v[k]} error={s.fields[k]} onChange={(x) => set({ ...v, [k]: x })} {...more} />
  return (
    <Alone title="Add school" onClose={() => go('/platform')}>
      <Form busy={s.busy} error={s.error} save="Add school" onSubmit={() => s.run(async () => {
        const r = await api('POST', '/platform/schools', v)
        onDone({ name: v.firstName, login: v.phone || v.email, password: r.temporaryPassword }, r.id)
      })}>
        {text('name', 'School name')}
        <fieldset className="radio"><legend>Size of the school</legend>
          {PACKS.map((p) => <label key={p.value}><input type="radio" name="pack" checked={v.pack === p.value} onChange={() => set({ ...v, pack: p.value, features: p.features })} /><span><b>{p.label}</b><small>{p.help}</small></span></label>)}
        </fieldset>
        <h3>Features</h3>
        <p className="hint">The usual ones for this size are ticked. Change them as you agreed with the school. You can change them later too.</p>
        <FeatureList value={v.features} onChange={(features) => set({ ...v, features })} />
        <h3 className="after">Head of the school</h3>
        <p className="hint">The head logs in with this phone or email. When you save, the app makes a temporary password and shows it to you once. Give it to the head.</p>
        <div className="pair">{text('firstName', 'First name')}{text('lastName', 'Last name')}</div>
        <div className="pair">{text('phone', 'Phone', { type: 'tel' })}{text('email', 'Email', { type: 'email' })}</div>
      </Form>
    </Alone>
  )
}
