import { KeyRound, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { api, phoneText, ROLE_NAMES } from '../api'
import { Alone, Confirm, Facts, Form, Page, Split, TemporaryPassword, Text, useCan, useLoad, useMe, useSave, useToast } from '../ui'

type Person = { id: string; first_name: string; last_name: string; qualification: string; phone: string | null; email: string | null; roles: string[]; is_active: boolean; must_change_password: boolean }
const nameOf = (p: Person) => `${p.first_name} ${p.last_name}`.trim()

export function Staff() {
  const { id } = useParams()
  const { data, error, reload } = useLoad<Person[]>('/staff')
  const [find, setFind] = useState('')
  const [role, setRole] = useState('')
  const [made, setMade] = useState<{ name: string; login: string; password: string | null }>()
  const can = useCan('staff')
  const go = useNavigate()
  const rows = data?.filter((p) => (!role || p.roles.includes(role)) && `${nameOf(p)} ${p.phone} ${p.email}`.toLowerCase().includes(find.trim().toLowerCase()))
  const person = data?.find((p) => p.id === id)
  const roles = (p: Person) => p.roles.map((r) => ROLE_NAMES[r]).join(', ')
  return (
    <Page title="Staff" note={data && `${data.filter((p) => p.is_active).length} active`} action={can && <Link className="button main" to="/staff/new"><Plus />Add staff</Link>}>
      <Split id={id} base="/staff" all="All staff" rows={rows} error={error} reload={reload}
        filters={<>
          <input type="search" aria-label="Find staff by name, phone or email" placeholder="Name, phone or email" value={find} onChange={(e) => setFind(e.target.value)} />
          <select aria-label="Role" value={role} onChange={(e) => setRole(e.target.value)}><option value="">All roles</option>{Object.entries(ROLE_NAMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </>}
        empty={data?.length ? 'Nobody matches. Try a shorter name or all roles.' : 'No staff yet.'}
        item={(p) => ({ title: nameOf(p), note: roles(p), mark: !p.is_active ? 'Switched off' : p.must_change_password && 'Has not logged in' })}>
        {data && (id === 'new' ? can && <Edit person={null} onDone={() => {}} onPassword={(m, made) => { setMade(m); go(`/staff/${made}`) }} />
          : !person ? <p className="faint">This person is not on the list.</p>
          : can ? <Edit person={person} onDone={reload} onPassword={(m) => { setMade(m); void reload() }} />
          : <Page title={nameOf(person)}><Facts rows={[['Roles', roles(person)], ['Phone', phoneText(person.phone)], ['Email', person.email], ['Qualification', person.qualification]]} /></Page>)}
      </Split>
      {made && <TemporaryPassword {...made} onClose={() => setMade(undefined)} />}
    </Page>
  )
}

function Edit({ person, onDone, onPassword }: { person: Person | null; onDone: () => void; onPassword: (m: { name: string; login: string; password: string | null }, id: string) => void }) {
  const go = useNavigate()
  const Frame = person ? Page : Alone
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
        onPassword({ name: nameOf(person!), login: person!.phone ?? person!.email!, password: r.temporaryPassword }, person!.id)
        setResetting(false)
      }}>{nameOf(person!)} is logged out everywhere and gets a temporary password.</Confirm>
    )
  return (
    <Frame title={person ? nameOf(person) : 'Add staff'} onClose={() => go('/staff')}>
      <Form busy={s.busy} error={s.error} save={person ? 'Save changes' : 'Add staff'}
        extra={person && <button type="button" onClick={() => setResetting(true)}><KeyRound />Reset password</button>}
        onSubmit={() => s.run(async () => {
          if (person) {
            await api('PUT', `/staff/${person.id}`, v)
            toast('Changes saved')
            onDone()
          } else {
            const r = await api('POST', '/staff', v)
            onPassword({ name: v.firstName, login, password: r.temporaryPassword }, r.id)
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
    </Frame>
  )
}
