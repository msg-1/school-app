import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { api, phoneText, today } from '../api'
import { Dialog, type NewLogin, NewLogins, Page, Problem, Select, TemporaryPassword, Tabs, Text, useLoad, useMe, useSave } from '../ui'
import { type FormField, StudentForm } from './StudentForm'
import { useSections } from './Students'
import { readRows } from '../paste'

type Password = { name: string; phone: string; password: string }
type Made = { added: number; passwords: Password[]; students: NewLogin[] }
const asLogins = (passwords: Password[], students: NewLogin[]): NewLogin[] => [...passwords.map((p) => ({ name: `Parent of ${p.name}`, login: phoneText(p.phone), password: p.password })), ...students]
const AlsoStudent = ({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) => (
  <div className="checks one"><label><input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} /><span>Also create a student login<small className="under">For students old enough to use it. You can also do this later.</small></span></label></div>
)

export function Admissions() {
  const [many, setMany] = useState(0)
  const { me } = useMe()
  // Class teachers admit only into their own section.
  const sections = useSections('students', true).filter((b) => me.access.students === 'edit' || b.class_teacher_id === me.staffId)
  const options = sections.map((b) => ({ value: b.id as string, label: `${b.standard} ${b.name}${b.status === 'future' ? `, ${b.year}` : ''}` }))
  return (
    <Page title="Admissions" note="Each new parent gets a login with their phone number. The app shows you their temporary password once, after you save.">
      <Tabs label="How many" value={many} onChange={setMany} options={[{ value: 0, label: 'One student' }, { value: 1, label: 'A whole class' }]} />
      {many ? <Many options={options} /> : <One options={options} />}
    </Page>
  )
}

function One({ options }: { options: { value: string; label: string }[] }) {
  const { me } = useMe()
  const form = useLoad<FormField[]>('/students/form')
  // A section's own Admit button carries the section.
  const [batchId, setBatchId] = useState(useSearchParams()[0].get('batch') ?? '')
  const [turn, setTurn] = useState(0)
  const [done, setDone] = useState<{ id: string; name: string }>()
  const [password, setPassword] = useState<Password | null>(null)
  const [own, setOwn] = useState(false)
  const [made, setMade] = useState<NewLogin[]>()
  const s = useSave()
  if (!form.data) return form.error ? <Problem error={form.error} /> : <p className="wait">Loading…</p>
  return (
    <div className="narrow wide">
      {done && <p className="notice" role="status">{done.name} is admitted. <Link to={`/students/${done.id}`}>Open profile</Link></p>}
      <StudentForm key={turn} brief fields={form.data} start={{ joinedOn: today() }} busy={s.busy} error={s.error} save="Admit student" onSave={(body) => s.run(async () => {
        const r = await api('POST', '/students', { ...body, batchId: batchId || null, studentLogin: own })
        setDone({ id: r.id, name: `${body.firstName} ${body.lastName}`.trim() })
        if (r.student) setMade(asLogins(r.password ? [r.password] : [], [r.student])); else setPassword(r.password)
        setTurn(turn + 1)
        window.scrollTo(0, 0)
      })}>
        <Select label={me.access.students === 'edit' ? 'Section' : 'Your section *'} blank={me.access.students === 'edit' ? 'Choose later' : 'Choose a section'} value={batchId} error={s.fields.batchId} onChange={setBatchId} options={options} />
        <AlsoStudent value={own} onChange={setOwn} />
      </StudentForm>
      {made && <Dialog title="Give these to them" onClose={() => setMade(undefined)}><NewLogins list={made} /><footer><button onClick={() => setMade(undefined)}>Done</button></footer></Dialog>}
      {password && <TemporaryPassword name={`${password.name}’s parent`} login={phoneText(password.phone)} password={password.password} onClose={() => setPassword(null)} />}
    </div>
  )
}

function Many({ options }: { options: { value: string; label: string }[] }) {
  const [v, set] = useState({ batchId: '', joinedOn: today(), text: '' })
  const [made, setMade] = useState<Made>()
  const [own, setOwn] = useState(false)
  const s = useSave()
  const rows = readRows(v.text)
  if (made)
    return (
      <section>
        <h2>{made.added} students admitted</h2>
        {made.passwords.length + made.students.length > 0 ? <NewLogins list={asLogins(made.passwords, made.students)} /> : <p>No new logins were needed.</p>}
        <p className="actions after"><button onClick={() => { setMade(undefined); set({ ...v, text: '' }) }}>Admit another class</button></p>
      </section>
    )
  const rowError = (i: number) => Object.entries(s.fields).filter(([k]) => k.startsWith(`rows.${i}.`)).map(([, m]) => m).join(' ')
  return (
    <div className="narrow wide">
      <div className="pair">
        <Select label="Section" blank="Choose a section" value={v.batchId} error={s.fields.batchId} onChange={(batchId) => set({ ...v, batchId })} options={options} />
        <Text label="Joining date" type="date" value={v.joinedOn} error={s.fields.joinedOn} onChange={(joinedOn) => set({ ...v, joinedOn })} />
      </div>
      <div className="field">
        <label htmlFor="paste">Copy the rows from Excel and paste them here</label>
        <textarea id="paste" rows={7} value={v.text} onChange={(e) => set({ ...v, text: e.target.value })} placeholder={'101\tFirst name\tLast name\tPhone'} spellCheck={false} />
        <small>Four columns in this order: admission number, first name, last name, parent’s phone. Phone can be empty and added later.</small>
      </div>
      {rows.length > 0 && (
        <div className="scroll"><table><thead><tr><th>Row</th><th>Admission number</th><th>First name</th><th>Last name</th><th>Phone</th><th /></tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i}><td>{i + 1}</td><td>{r.admissionNo}</td><td>{r.firstName}</td><td>{r.lastName}</td><td>{r.phone}</td><td className="bad">{rowError(i)}</td></tr>)}</tbody></table></div>
      )}
      <AlsoStudent value={own} onChange={setOwn} />
      {s.error && <Problem error={s.error} />}
      <p className="after"><button className="main" disabled={s.busy || !rows.length} onClick={() => s.run(async () => setMade(await api('POST', '/students/bulk', { batchId: v.batchId, joinedOn: v.joinedOn, studentLogin: own, rows })))}>{s.busy ? 'Admitting…' : rows.length ? `Admit ${rows.length} ${rows.length === 1 ? 'student' : 'students'}` : 'Admit students'}</button></p>
    </div>
  )
}
