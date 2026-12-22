import { Plus } from 'lucide-react'
import { useState } from 'react'
import { api, moment, phoneText } from '../api'
import { Confirm, Dialog, Form, Page, Register, TemporaryPassword, Text, useLoad, useSave } from '../ui'

const PACKS = [
  { value: 'small', label: 'Small school', help: 'Attendance, fees and diary. Suits a school where one or two people run the office.' },
  { value: 'medium', label: 'Mid-size school', help: 'Adds timetable, exams and transport.' },
  { value: 'large', label: 'Large school', help: 'Every part of the app.' },
]

export function Platform() {
  const { data, error, reload } = useLoad<any[]>('/platform/schools')
  const [adding, setAdding] = useState(false)
  const [made, setMade] = useState<{ name: string; login: string; password: string | null }>()
  const [forgot, setForgot] = useState<any>()
  return (
    <Page title="Schools" note="You can add schools here. Their records stay private to them." action={<button className="main" onClick={() => setAdding(true)}><Plus />Add school</button>}>
      <Register heads={['School', 'Size', 'Added', '']} rows={data} error={error} empty={<p>No schools yet. Add the first one.</p>}>
        {(s) => <><b>{s.name}</b><span>{PACKS.find((p) => p.value === s.pack)?.label}</span><span>Added {moment(s.created_at)}</span><span className="actions"><button className="quiet" aria-label={`Reset the head’s password: ${s.name}`} onClick={() => setForgot(s)}>Reset head’s password</button></span></>}
      </Register>
      {adding && <Add onClose={() => setAdding(false)} onDone={(m) => { setAdding(false); setMade(m); void reload() }} />}
      {forgot && <Confirm title="Reset the head’s password?" action="Reset password" danger={false} onClose={() => setForgot(undefined)} onYes={async () => {
        const r = await api('POST', `/platform/schools/${forgot.id}/reset-head`)
        setMade({ name: r.name, login: r.phone ? phoneText(r.phone) : r.email, password: r.temporaryPassword })
        setForgot(undefined)
      }}>Use this when the head of {forgot.name} forgot their password. They are logged out everywhere and get a temporary password. The school’s audit log shows that you did this.</Confirm>}
      {made && <TemporaryPassword {...made} onClose={() => setMade(undefined)} />}
    </Page>
  )
}

function Add({ onClose, onDone }: { onClose: () => void; onDone: (m: { name: string; login: string; password: string | null }) => void }) {
  const [v, set] = useState({ name: '', pack: 'medium', firstName: '', lastName: '', phone: '', email: '' })
  const s = useSave()
  const text = (k: keyof typeof v, label: string, more = {}) => <Text label={label} value={v[k]} error={s.fields[k]} onChange={(x) => set({ ...v, [k]: x })} {...more} />
  return (
    <Dialog title="Add school" onClose={onClose}>
      <Form busy={s.busy} error={s.error} save="Add school" onSubmit={() => s.run(async () => {
        const r = await api('POST', '/platform/schools', v)
        onDone({ name: v.firstName, login: v.phone || v.email, password: r.temporaryPassword })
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
    </Dialog>
  )
}
