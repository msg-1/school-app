import { useState } from 'react'
import { Link } from 'react-router'
import { api, phoneText, today } from '../api'
import { Page, Problem, Select, TemporaryPassword, Tabs, Text, useLoad, useMe, useSave, useToast } from '../ui'
import { type FormField, StudentForm } from './StudentForm'
import { useSections } from './Students'

type Password = { name: string; phone: string; password: string }

export function Admissions() {
  const [many, setMany] = useState(0)
  const { me } = useMe()
  // Class teachers admit only into their own section.
  const sections = useSections(true).filter((b) => me.access.students === 'edit' || b.class_teacher_id === me.staffId)
  const options = sections.map((b) => ({ value: b.id as string, label: `${b.standard} ${b.name}${b.status === 'future' ? `, ${b.year}` : ''}` }))
  return (
    <Page title="Admissions" note="Each new student’s parent gets a login with their phone number.">
      <Tabs label="How many" value={many} onChange={setMany} options={[{ value: 0, label: 'One student' }, { value: 1, label: 'A whole class' }]} />
      {many ? <Many options={options} /> : <One options={options} />}
    </Page>
  )
}

function One({ options }: { options: { value: string; label: string }[] }) {
  const { me } = useMe()
  const form = useLoad<FormField[]>('/students/form')
  const [batchId, setBatchId] = useState('')
  const [turn, setTurn] = useState(0)
  const [done, setDone] = useState<{ id: string; name: string }>()
  const [password, setPassword] = useState<Password | null>(null)
  const s = useSave()
  if (!form.data) return form.error ? <Problem error={form.error} /> : <p className="wait">Loading…</p>
  return (
    <div className="narrow wide">
      {done && <p className="notice" role="status">{done.name} is admitted. <Link to={`/students/${done.id}`}>Open profile</Link></p>}
      <StudentForm key={turn} fields={form.data} start={{ joinedOn: today() }} busy={s.busy} error={s.error} save="Admit student" onSave={(body) => s.run(async () => {
        const r = await api('POST', '/students', { ...body, batchId: batchId || null })
        setDone({ id: r.id, name: `${body.firstName} ${body.lastName}`.trim() })
        setPassword(r.password)
        setTurn(turn + 1)
        window.scrollTo(0, 0)
      })}>
        <Select label={me.access.students === 'edit' ? 'Section' : 'Your section *'} blank={me.access.students === 'edit' ? 'Choose later' : 'Choose a section'} value={batchId} error={s.fields.batchId} onChange={setBatchId} options={options} />
      </StudentForm>
      {password && <TemporaryPassword name={`${password.name}’s parent`} login={phoneText(password.phone)} password={password.password} onClose={() => setPassword(null)} />}
    </div>
  )
}

/** Reads rows copied from Excel or a CSV: admission number, first name, last name, phone. */
export function readRows(text: string) {
  return text.split(/\r?\n/).filter((l) => l.trim()).map((l) => l.split(l.includes('\t') ? '\t' : ',').map((c) => c.trim().replace(/^"(.*)"$/, '$1')))
    .filter((c, i) => i > 0 || !/^(adm|s\.? ?no|serial|roll)/i.test(c[0]!))
    .map(([admissionNo = '', firstName = '', lastName = '', phone = '']) => ({ admissionNo, firstName, lastName, phone }))
}

function Many({ options }: { options: { value: string; label: string }[] }) {
  const [v, set] = useState({ batchId: '', joinedOn: today(), text: '' })
  const [made, setMade] = useState<{ added: number; passwords: Password[] }>()
  const s = useSave()
  const toast = useToast()
  const rows = readRows(v.text)
  const copy = () => navigator.clipboard.writeText(['Name\tPhone\tPassword', ...made!.passwords.map((p) => [p.name, phoneText(p.phone), p.password].join('\t'))].join('\n')).then(() => toast('List copied'), () => toast('Could not copy. Select the table instead.'))
  if (made)
    return (
      <section>
        <h2>{made.added} students admitted</h2>
        {made.passwords.length > 0 ? <>
          <p>Give each parent their temporary password. This list is shown only once, so copy it before you leave.</p>
          <div className="scroll"><table><thead><tr><th>Student</th><th>Login</th><th>Temporary password</th></tr></thead>
            <tbody>{made.passwords.map((p) => <tr key={p.phone}><th scope="row">{p.name}</th><td>{phoneText(p.phone)}</td><td><b>{p.password}</b></td></tr>)}</tbody></table></div>
        </> : <p>No new logins were needed.</p>}
        <p className="actions after">{made.passwords.length > 0 && <button className="main" onClick={copy}>Copy list</button>}<button onClick={() => { setMade(undefined); set({ ...v, text: '' }) }}>Admit another class</button></p>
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
        <textarea id="paste" rows={7} value={v.text} onChange={(e) => set({ ...v, text: e.target.value })} placeholder={'101\tAarav\tShah\t98765 43210'} spellCheck={false} />
        <small>Four columns in this order: admission number, first name, last name, parent’s phone. Phone can be empty and added later.</small>
      </div>
      {rows.length > 0 && (
        <div className="scroll"><table><thead><tr><th>Row</th><th>Admission number</th><th>First name</th><th>Last name</th><th>Phone</th><th /></tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i}><td>{i + 1}</td><td>{r.admissionNo}</td><td>{r.firstName}</td><td>{r.lastName}</td><td>{r.phone}</td><td className="bad">{rowError(i)}</td></tr>)}</tbody></table></div>
      )}
      {s.error && <Problem error={s.error} />}
      <p className="after"><button className="main" disabled={s.busy || !rows.length} onClick={() => s.run(async () => setMade(await api('POST', '/students/bulk', { batchId: v.batchId, joinedOn: v.joinedOn, rows })))}>{s.busy ? 'Admitting…' : rows.length ? `Admit ${rows.length} ${rows.length === 1 ? 'student' : 'students'}` : 'Admit students'}</button></p>
    </div>
  )
}
