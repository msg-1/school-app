import { Plus } from 'lucide-react'
import { useState } from 'react'
import { api, moment } from '../api'
import { Dialog, Form, Page, Register, TemporaryPassword, Text, useLoad, useSave } from '../ui'

const PACKS = [
  { value: 'small', label: 'Small school', help: 'Attendance, fees and diary. Suits a school where one or two people run the office.' },
  { value: 'medium', label: 'Mid-size school', help: 'Adds timetable, exams and transport.' },
  { value: 'large', label: 'Large school', help: 'Every part of the app.' },
]

export function Platform() {
  const { data, error, reload } = useLoad<any[]>('/platform/schools')
  const [adding, setAdding] = useState(false)
  const [made, setMade] = useState<{ name: string; login: string; password: string | null }>()
  return (
    <Page title="Schools" note="You can add schools here. Their records stay private to them." action={<button className="main" onClick={() => setAdding(true)}><Plus />Add school</button>}>
      <Register heads={['School', 'Size', 'Added']} rows={data} error={error} empty={<p>No schools yet. Add the first one.</p>}>
        {(s) => <><b>{s.name}</b><span>{PACKS.find((p) => p.value === s.pack)?.label}</span><span>Added {moment(s.created_at)}</span></>}
      </Register>
      {adding && <Add onClose={() => setAdding(false)} onDone={(m) => { setAdding(false); setMade(m); void reload() }} />}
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
        <h3>First admin</h3>
        <div className="pair">{text('firstName', 'First name')}{text('lastName', 'Last name')}</div>
        <div className="pair">{text('phone', 'Phone', { type: 'tel' })}{text('email', 'Email', { type: 'email' })}</div>
      </Form>
    </Dialog>
  )
}
