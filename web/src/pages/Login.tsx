import { useState } from 'react'
import { api } from '../api'
import { Form, Page, Text, useMe, useSave, useToast } from '../ui'
import { useNavigate } from 'react-router'

export function Login({ onDone }: { onDone: () => Promise<void> }) {
  const [v, set] = useState({ identifier: '', password: '' })
  const s = useSave()
  const [forgot, setForgot] = useState(false)
  if (forgot) return <Forgot start={v.identifier} onBack={() => setForgot(false)} />
  return (
    <main className="alone">
      <h1>Log in</h1>
      <Form busy={s.busy} error={s.error} save="Log in" onSubmit={() => s.run(async () => { await api('POST', '/auth/login', v); await onDone() })}>
        <Text label="Phone, email or student login" autoComplete="username" autoCapitalize="none" value={v.identifier} error={s.fields.identifier} onChange={(identifier) => set({ ...v, identifier })} autoFocus />
        <Text label="Password" type="password" autoComplete="current-password" value={v.password} error={s.fields.password} onChange={(password) => set({ ...v, password })} />
      </Form>
      <p className="after"><button className="quiet" onClick={() => setForgot(true)}>Forgot your password?</button></p>
    </main>
  )
}

/** Nothing is sent by email or SMS. The person who can reset the password gets an alert in the app. */
function Forgot({ start, onBack }: { start: string; onBack: () => void }) {
  const [login, setLogin] = useState(start)
  const [sent, setSent] = useState(false)
  const s = useSave()
  return (
    <main className="alone">
      <h1>Forgot your password?</h1>
      {sent ? <>
        <p className="notice" role="status">If this login exists, your school has been told.</p>
        <p className="after">They call you on the number they have, and give you a temporary password. You then choose your own.</p>
        <p className="hint after">If nobody calls, contact your school office. A student can also ask a parent, who can reset it from their own login.</p>
      </> : <>
        <p>Enter what you log in with. Your school gets an alert and gives you a new password.</p>
        <div className="after"><Form busy={s.busy} error={s.error} save="Ask for a new password" onSubmit={() => s.run(async () => { await api('POST', '/public/forgot-password', { login }); setSent(true) })}>
          <Text label="Phone, email or student login" autoComplete="username" autoCapitalize="none" value={login} error={s.fields.login} onChange={setLogin} autoFocus />
        </Form></div>
      </>}
      <p className="after"><button className="quiet" onClick={onBack}>Back to log in</button></p>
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
