import { useState } from 'react'
import { api } from '../api'
import { Form, Page, Text, useMe, useSave, useToast } from '../ui'
import { useNavigate } from 'react-router'

export function Login({ onDone }: { onDone: () => Promise<void> }) {
  const [v, set] = useState({ identifier: '', password: '' })
  const s = useSave()
  return (
    <main className="alone">
      <h1>Log in</h1>
      <Form busy={s.busy} error={s.error} save="Log in" onSubmit={() => s.run(async () => { await api('POST', '/auth/login', v); await onDone() })}>
        <Text label="Phone, email or student login" autoComplete="username" autoCapitalize="none" value={v.identifier} error={s.fields.identifier} onChange={(identifier) => set({ ...v, identifier })} autoFocus />
        <Text label="Password" type="password" autoComplete="current-password" value={v.password} error={s.fields.password} onChange={(password) => set({ ...v, password })} />
      </Form>
      <p className="hint">Forgot your password? Ask your school office to reset it. A parent can reset their child’s password too.</p>
    </main>
  )
}

const RULES: [string, RegExp][] = [['8 characters', /.{8}/], ['a capital letter', /[A-Z]/], ['a small letter', /[a-z]/], ['a number', /\d/], ['a symbol, such as @ or #', /[^A-Za-z0-9]/]]

export function ChangePassword({ first }: { first?: boolean }) {
  const [v, set] = useState({ current: '', next: '', again: '' })
  const [mismatch, setMismatch] = useState(false)
  const s = useSave()
  const toast = useToast()
  const { reload } = useMe()
  const save = () => {
    setMismatch(v.next !== v.again)
    if (v.next !== v.again) return
    void s.run(async () => {
      await api('POST', '/auth/change-password', { current: v.current, next: v.next })
      toast('Password changed')
      set({ current: '', next: '', again: '' })
      await reload()
    })
  }
  return (
    <Page title={first ? 'Choose your own password' : 'Change password'} note={first ? 'You logged in with a temporary password. Only you should know the new one.' : 'This logs you out on every other device.'}>
      <div className="narrow">
        <Form busy={s.busy} error={s.error} save="Change password" onSubmit={save}>
          <Text label={first ? 'Temporary password' : 'Current password'} type="password" autoComplete="current-password" value={v.current} error={s.fields.current} onChange={(current) => set({ ...v, current })} />
          <Text label="New password" type="password" autoComplete="new-password" value={v.next} error={s.fields.next} onChange={(next) => set({ ...v, next })} />
          <ul className="rules">{RULES.map(([label, r]) => <li key={label} className={r.test(v.next) ? 'met' : ''}>{r.test(v.next) ? '✓' : '○'} {label}</li>)}</ul>
          <Text label="New password again" type="password" autoComplete="new-password" value={v.again} error={mismatch ? 'The two new passwords are different.' : undefined} onChange={(again) => { set({ ...v, again }); setMismatch(false) }} />
        </Form>
      </div>
    </Page>
  )
}

export function ChooseSchool() {
  const { me, reload } = useMe()
  const s = useSave()
  const go = useNavigate()
  return (
    <main className="alone">
      <h1>Choose a school</h1>
      <div className="choices">
        {me.schools.map((x) => (
          <button key={x.id} disabled={s.busy} onClick={() => s.run(async () => { await api('POST', '/auth/school', { schoolId: x.id }); await reload(); await go('/') })}>{x.name}</button>
        ))}
      </div>
      {s.error && <p className="problem" role="alert">{s.error.message}</p>}
    </main>
  )
}
