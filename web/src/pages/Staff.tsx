import { KeyRound, Plus } from 'lucide-react'
import { useState } from 'react'
import { api, ROLE_NAMES } from '../api'
import { Confirm, Dialog, Form, Page, Register, TemporaryPassword, Text, useCan, useLoad, useMe, useSave, useToast } from '../ui'

type Person = { id: string; first_name: string; last_name: string; qualification: string; phone: string | null; email: string | null; roles: string[]; is_active: boolean; must_change_password: boolean }
const nameOf = (p: Person) => `${p.first_name} ${p.last_name}`.trim()

export function Staff() {
  const { data, error, reload } = useLoad<Person[]>('/staff')
  const [find, setFind] = useState('')
  const [role, setRole] = useState('')
  const [open, setOpen] = useState<Person | 'new'>()
  const [made, setMade] = useState<{ name: string; login: string; password: string | null }>()
  const can = useCan('staff')
  const rows = data?.filter((p) => (!role || p.roles.includes(role)) && `${nameOf(p)} ${p.phone} ${p.email}`.toLowerCase().includes(find.trim().toLowerCase()))
  return (
    <Page title="Staff" note={data && `${data.filter((p) => p.is_active).length} active`} action={can && <button className="main" onClick={() => setOpen('new')}><Plus />Add staff</button>}>
      <div className="filters">
        <input type="search" aria-label="Find staff by name, phone or email" placeholder="Find by name, phone or email" value={find} onChange={(e) => setFind(e.target.value)} />
        <select aria-label="Role" value={role} onChange={(e) => setRole(e.target.value)}><option value="">All roles</option>{Object.entries(ROLE_NAMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      </div>
      <Register heads={['Name', 'Roles', 'Login', 'Status']} rows={rows} error={error} empty={<p>{data?.length ? 'Nobody matches. Try a shorter name or all roles.' : 'No staff yet.'}</p>} onOpen={can ? setOpen : undefined}>
        {(p) => <>
          <b>{nameOf(p)}</b>
          <span>{p.roles.map((r) => ROLE_NAMES[r]).join(', ')}</span>
          <span>{p.phone ?? p.email}</span>
          <span>{!p.is_active ? <em className="mark off">Switched off</em> : p.must_change_password && <em className="mark">Has not logged in</em>}</span>
        </>}
      </Register>
      {open && <Edit person={open === 'new' ? null : open} onClose={() => setOpen(undefined)} onDone={() => { setOpen(undefined); void reload() }} onPassword={(m) => { setOpen(undefined); setMade(m); void reload() }} />}
      {made && <TemporaryPassword {...made} onClose={() => setMade(undefined)} />}
    </Page>
  )
}

function Edit({ person, onClose, onDone, onPassword }: { person: Person | null; onClose: () => void; onDone: () => void; onPassword: (m: { name: string; login: string; password: string | null }) => void }) {
  const [v, set] = useState({
    firstName: person?.first_name ?? '', lastName: person?.last_name ?? '', qualification: person?.qualification ?? '',
    phone: person?.phone ?? '', email: person?.email ?? '', roles: person?.roles ?? ['teacher'], isActive: person?.is_active ?? true,
  })
  const [resetting, setResetting] = useState(false)
  const s = useSave()
  const toast = useToast()
  const { me } = useMe()
  const isAdmin = me.roles.includes('admin')
  const text = (k: 'firstName' | 'lastName' | 'qualification' | 'phone' | 'email', label: string, more = {}) => <Text label={label} value={v[k]} error={s.fields[k]} onChange={(x) => set({ ...v, [k]: x })} {...more} />
  const login = v.phone || v.email
  if (resetting)
    return (
      <Confirm title="Reset password?" action="Reset password" danger={false} onClose={() => setResetting(false)} onYes={async () => {
        const r = await api('POST', `/staff/${person!.id}/reset-password`)
        onPassword({ name: nameOf(person!), login: person!.phone ?? person!.email!, password: r.temporaryPassword })
      }}>{nameOf(person!)} is logged out everywhere and gets a temporary password.</Confirm>
    )
  return (
    <Dialog title={person ? nameOf(person) : 'Add staff'} onClose={onClose}>
      <Form busy={s.busy} error={s.error} save={person ? 'Save changes' : 'Add staff'}
        extra={person && <button type="button" onClick={() => setResetting(true)}><KeyRound />Reset password</button>}
        onSubmit={() => s.run(async () => {
          if (person) {
            await api('PUT', `/staff/${person.id}`, v)
            toast('Changes saved')
            onDone()
          } else {
            const r = await api('POST', '/staff', v)
            onPassword({ name: v.firstName, login, password: r.temporaryPassword })
          }
        })}>
        <div className="pair">{text('firstName', 'First name')}{text('lastName', 'Last name')}</div>
        <div className="pair">{text('phone', 'Phone', { type: 'tel', help: 'Used to log in.' })}{text('email', 'Email', { type: 'email', help: 'Also works for logging in.' })}</div>
        {text('qualification', 'Qualification')}
        <fieldset className="checks"><legend>Roles</legend>
          {Object.entries(ROLE_NAMES).map(([k, label]) => (
            <label key={k}><input type="checkbox" disabled={k === 'admin' && !isAdmin} checked={v.roles.includes(k)} onChange={(e) => set({ ...v, roles: e.target.checked ? [...v.roles, k] : v.roles.filter((r) => r !== k) })} />{label}</label>
          ))}
          {s.fields.roles && <small className="bad">{s.fields.roles}</small>}
        </fieldset>
        {person && <label className="switch"><input type="checkbox" checked={v.isActive} onChange={(e) => set({ ...v, isActive: e.target.checked })} /><span><b>Works here</b><small>Switch off when someone leaves. They cannot log in, and their records stay.</small></span></label>}
      </Form>
    </Dialog>
  )
}
