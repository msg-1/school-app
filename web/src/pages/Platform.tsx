import { DoorOpen } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { api, moment, phoneText } from '../api'
import { Alone, Confirm, Facts, Form, Page, Problem, Search, DeleteForGood, Dialog, Select, type Sort, sorted, Split, TemporaryPassword, Text, useLoad, useMe, useSave, useToast } from '../ui'

const PACKS = [
  { value: 'small', label: 'Small school', help: 'Attendance, fees and diary. Suits a school where one or two people run the office.' },
  { value: 'medium', label: 'Mid-size school', help: 'Adds timetable, exams and transport.' },
  { value: 'large', label: 'Large school', help: 'Every part of the app.' },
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
        {id === 'new' ? <Add onDone={(m, school) => { setMade(m); void reload(); go(`/platform/${school}`) }} /> : <School id={id!} onPassword={setMade} />}
      </Split>
      {made && <TemporaryPassword {...made} onClose={() => setMade(undefined)} />}
    </Page>
  )
}

function School({ id, onPassword }: { id: string; onPassword: (m: Made) => void }) {
  const { data: s, error, reload } = useLoad(`/platform/schools/${id}`)
  const { reload: reloadMe } = useMe()
  const [asking, setAsking] = useState<'open' | 'reset' | 'pause' | 'start' | 'delete'>()
  const toast = useToast()
  const go = useNavigate()
  if (!s) return error ? <Problem error={error} /> : <p className="wait">Loading…</p>
  const close = () => setAsking(undefined)
  const none = 'Not filled in'
  return (
    <>
      <header className="who"><h2>{s.name}</h2><p>{s.is_on ? 'Active' : `Paused since ${moment(s.paused_at)}. ${PAUSE[s.pause_reason]}. Nobody in the school can use it.`}</p></header>
      <p className="actions"><button className="main" onClick={() => setAsking('open')}><DoorOpen />Open school</button><button onClick={() => setAsking('reset')}>Reset head’s password</button><button onClick={() => setAsking(s.is_on ? 'pause' : 'start')}>{s.is_on ? 'Pause school' : 'Start school again'}</button></p>
      <section><h3>In the school now</h3><Facts rows={[['Students', String(s.students)], ['Parents', String(s.parents)], ['Staff', String(s.staff)], ['Sections this year', String(s.sections)], ['Last change', s.last_change ? moment(s.last_change) : 'None']]} /></section>
      <section><h3>Head</h3>{s.heads.map((h: any) => <Facts key={h.name} rows={[['Name', h.name], ['Phone', phoneText(h.phone) || none], ['Email', h.email || none], ['Has logged in', h.hasLoggedIn ? 'Yes' : 'Not yet']]} />)}</section>
      <section><h3>School details</h3><Facts rows={[['Phone', s.phone || none], ['Email', s.email || none], ['Address', s.address || none], ['Registration number', s.registration_no || none], ['Size', PACKS.find((p) => p.value === s.pack)!.label], ['Code in student logins', s.code], ['Added', moment(s.created_at)]]} />
        <p className="hint after">To change these, open the school and go to School settings.</p></section>
      <section><h3>Delete school</h3><p className="hint">{s.is_on ? 'Only a paused school can be deleted. Pausing keeps every record, and is enough in most cases.' : 'This removes the school and every record in it for good.'}</p>
        {!s.is_on && <p className="after"><button onClick={() => setAsking('delete')}>Delete school</button></p>}</section>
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
  const [v, set] = useState({ name: '', pack: 'medium', firstName: '', lastName: '', phone: '', email: '' })
  const s = useSave()
  const go = useNavigate()
  const text = (k: keyof typeof v, label: string, more = {}) => <Text label={label} value={v[k]} error={s.fields[k]} onChange={(x) => set({ ...v, [k]: x })} {...more} />
  return (
    <Alone title="Add school" onClose={() => go('/platform')}>
      <Form busy={s.busy} error={s.error} save="Add school" onSubmit={() => s.run(async () => {
        const r = await api('POST', '/platform/schools', v)
        onDone({ name: v.firstName, login: v.phone || v.email, password: r.temporaryPassword }, r.id)
      })}>
        {text('name', 'School name')}
        <fieldset className="radio"><legend>Start with</legend>
          {PACKS.map((p) => <label key={p.value}><input type="radio" name="pack" checked={v.pack === p.value} onChange={() => set({ ...v, pack: p.value })} /><span><b>{p.label}</b><small>{p.help}</small></span></label>)}
        </fieldset>
        <h3>Head of the school</h3>
        <p className="hint">The head logs in with this phone or email. When you save, the app makes a temporary password and shows it to you once. Give it to the head.</p>
        <div className="pair">{text('firstName', 'First name')}{text('lastName', 'Last name')}</div>
        <div className="pair">{text('phone', 'Phone', { type: 'tel' })}{text('email', 'Email', { type: 'email' })}</div>
      </Form>
    </Alone>
  )
}
