import { KeyRound } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { api, phoneText, ROLE_NAMES, rolesFor } from '../api'
import { Alone, AskOwner, Confirm, DeleteForGood, Facts, Form, Page, Search, type Sort, sorted, Split, TemporaryPassword, Text, useCan, useLoad, useMe, useSave, useToast } from '../ui'

type Person = { id: string; first_name: string; last_name: string; qualification: string; phone: string | null; email: string | null; roles: string[]; is_active: boolean; must_change_password: boolean }
const nameOf = (p: Person) => `${p.first_name} ${p.last_name}`.trim()

export function Staff() {
  const { id } = useParams()
  const { data, error, reload } = useLoad<Person[]>('/staff')
  const [find, setFind] = useState('')
  const [role, setRole] = useState('')
  const [sort, setSort] = useState<Sort>('active')
  const [made, setMade] = useState<{ name: string; login: string; password: string | null }>()
  const can = useCan('staff')
  const { me } = useMe()
  const go = useNavigate()
  const rows = sorted(data?.filter((p) => (!role || p.roles.includes(role)) && `${nameOf(p)} ${p.phone} ${p.email}`.toLowerCase().includes(find.trim().toLowerCase())), sort, nameOf)
  const person = data?.find((p) => p.id === id)
  const head = data?.find((p) => p.is_active && p.id !== id && p.roles.includes('admin'))
  const roles = (p: Person) => p.roles.map((r) => ROLE_NAMES[r]).join(', ')
  return (
    <Page title="Staff" note={data && `${data.filter((p) => p.is_active).length} active`}>
      <Split id={id} base="/staff" all="All staff" add={can && 'Add new staff'} rows={rows} error={error} reload={reload}
        filters={<>
          <Search label="Name, phone or email" value={find} onChange={setFind} sorts={['active', 'az', 'za']} sort={sort} onSort={setSort} />
          <select aria-label="Role" value={role} onChange={(e) => setRole(e.target.value)}><option value="">All roles</option>{rolesFor(me).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </>}
        empty={data?.length ? 'Nobody matches. Try a shorter name or all roles.' : 'No staff yet.'}
        item={(p) => ({ title: nameOf(p), note: roles(p), mark: !p.is_active ? 'Switched off' : p.must_change_password && 'Has not logged in' })}>
        {data && (id === 'new' ? can && <Edit person={null} head={head} onDone={() => {}} onPassword={(m, made) => { setMade(m); go(`/staff/${made}`) }} />
          : !person ? <p className="faint">This person is not on the list.</p>
          : can ? <Edit person={person} head={head} onDone={reload} onPassword={(m) => { setMade(m); void reload() }} />
          : <Page title={nameOf(person)}><Facts rows={[['Roles', roles(person)], ['Phone', phoneText(person.phone)], ['Email', person.email], ['Qualification', person.qualification], ['Status', person.is_active ? 'Active' : 'Switched off']]} /></Page>)}
      </Split>
      {made && <TemporaryPassword {...made} onClose={() => setMade(undefined)} />}
    </Page>
  )
}

/** `head` is whoever else is the head now. */
function Edit({ person, head, onDone, onPassword }: { person: Person | null; head?: Person; onDone: () => void; onPassword: (m: { name: string; login: string; password: string | null }, id: string) => void }) {
  const go = useNavigate()
  const Frame = person ? Page : Alone
  const [v, set] = useState({
    firstName: person?.first_name ?? '', lastName: person?.last_name ?? '', qualification: person?.qualification ?? '',
    phone: phoneText(person?.phone ?? null), email: person?.email ?? '', roles: person?.roles ?? ['teacher'], isActive: person?.is_active ?? true,
  })
  const [resetting, setResetting] = useState(false)
  const [asking, setAsking] = useState(false)
  const [taking, setTaking] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const s = useSave()
  const toast = useToast()
  const { me, reload } = useMe()
  const isAdmin = me.roles.includes('admin') && !me.standsIn
  const text = (k: 'firstName' | 'lastName' | 'qualification' | 'phone' | 'email', label: string, more = {}) => <Text label={label} value={v[k]} error={s.fields[k]} onChange={(x) => set({ ...v, [k]: x })} {...more} />
  const login = v.phone || v.email
  const wasHead = person?.is_active && person.roles.includes('admin')
  const willBeHead = v.isActive && v.roles.includes('admin')
  const send = (handOver: boolean) => s.run(async () => {
    setTaking(false)
    if (person) {
      await api('PUT', `/staff/${person.id}`, { ...v, handOver })
      toast('Changes saved')
      onDone()
      // Whoever changed their own roles, or gave the head's role away, gets another menu.
      void reload()
    } else {
      const r = await api('POST', '/staff', { ...v, handOver })
      onPassword({ name: v.firstName, login, password: r.temporaryPassword }, r.id)
    }
  })
  if (asking) return <AskOwner path={`/staff/${person!.id}`} onClose={() => setAsking(false)} />
  if (resetting)
    return (
      <Confirm title="Reset password?" action="Reset password" danger={false} onClose={() => setResetting(false)} onYes={async () => {
        const r = await api('POST', `/staff/${person!.id}/reset-password`).catch((e) => { if (e.code === 'NEEDS_APPROVAL') return null; throw e })
        if (!r) { setResetting(false); setAsking(true); return }
        onPassword({ name: nameOf(person!), login: person!.phone ?? person!.email!, password: r.temporaryPassword }, person!.id)
        setResetting(false)
      }}>{nameOf(person!)} is logged out everywhere and gets a temporary password.</Confirm>
    )
  return (
    <Frame title={person ? nameOf(person) : 'Add staff'} onClose={() => go('/staff')}>
      <Form busy={s.busy} error={s.error} save={person ? 'Save changes' : 'Add staff'}
        extra={person && <button type="button" onClick={() => setResetting(true)}><KeyRound />Reset password</button>}
        onSubmit={() => (head && willBeHead && !wasHead ? setTaking(true) : void send(false))}>
        <div className="pair">{text('firstName', 'First name')}{text('lastName', 'Last name')}</div>
        <div className="pair">{text('phone', 'Phone', { type: 'tel', help: 'Used to log in.' })}{text('email', 'Email', { type: 'email', help: 'Also works for logging in.' })}</div>
        {!person && <p className="hint">When you save, the app makes a temporary password and shows it to you once. Give it to them.</p>}
        <div className="pair">{text('qualification', 'Qualification')}
          <div className="field"><b>Status</b>
            <label className="toggle"><input type="checkbox" role="switch" disabled={!person} checked={v.isActive} onChange={(e) => set({ ...v, isActive: e.target.checked })} />{v.isActive ? 'Active' : 'Switched off'}</label>
            <small>{person ? 'Switch off when someone leaves. They cannot log in, and their records stay.' : 'New staff start as active.'}</small></div>
        </div>
        <fieldset className="checks"><legend>Roles</legend>
          {/* A role someone already has stays on the list, so that it can be taken away. */}
          {Object.entries(ROLE_NAMES).filter(([k]) => person?.roles.includes(k) || rolesFor(me).some(([r]) => r === k)).map(([k, label]) => (
            <label key={k}><input type="checkbox" disabled={k === 'admin' && !isAdmin} checked={v.roles.includes(k)} onChange={(e) => set({ ...v, roles: e.target.checked ? [...v.roles, k] : v.roles.filter((r) => r !== k) })} />{label}</label>
          ))}
          <small>The head can see and change everything. A school has one head.</small>
          {person && isAdmin && !wasHead && <small><Link to={`/school/person?who=${person.id}`}>Give {person.first_name} other access than the role</Link>, for a time or for always.</small>}
          {s.fields.roles && <small className="bad">{s.fields.roles}</small>}
        </fieldset>
      </Form>
      {person && me.isPlatformOwner && !person.roles.includes('admin') && <section><h3>Delete staff member</h3>
        <p className="hint">Only the platform owner sees this. For someone who leaves, switch them off instead.</p>
        <p className="after"><button onClick={() => setDeleting(true)}>Delete staff member</button></p></section>}
      {deleting && <DeleteForGood name={nameOf(person!)} what="staff member" onClose={() => setDeleting(false)} onYes={async () => { await api('DELETE', `/platform/staff/${person!.id}`); toast('Staff member deleted'); go('/staff'); onDone() }}>Their details, own attendance and login are removed, and their sections, subjects and buses are left without them. Attendance they took, receipts they wrote and salaries paid to them stay in the school’s records. This cannot be undone.</DeleteForGood>}
      {taking && <Confirm title={`Make ${v.firstName} the head?`} action="Make head" onClose={() => setTaking(false)} onYes={() => send(true)}>{nameOf(head!)} is the head now. They keep their other roles, but can no longer see or change everything. This happens at once.</Confirm>}
    </Frame>
  )
}
