import { useState } from 'react'
import { renderSVG } from 'uqr'
import { Smartphone } from 'lucide-react'
import { api, type ApiError } from '../api'
import { INSTALL, isOnPhone } from '../OnPhone'
import { Form, Page, Text, useMe, useSave, useToast } from '../ui'
import { useNavigate } from 'react-router'

/** `ended`: they were logged in on this page a moment ago. */
export function Login({ onDone, ended }: { onDone: () => Promise<void>; ended?: boolean }) {
  const [v, set] = useState({ identifier: '', password: '', code: '' })
  // Asked for only when this login has the second step.
  const [coded, setCoded] = useState(false)
  const s = useSave()
  const [forgot, setForgot] = useState(false)
  if (forgot) return <Forgot start={v.identifier} onBack={() => setForgot(false)} />
  return (
    <main className="alone">
      <img className="logo" src="/logo.webp" alt="AdyaSetu" width="640" height="185" />
      <h1>Log in</h1>
      {ended && <p className="notice" role="status">You were logged out, because your login ended or your password was changed. Log in again to go on.</p>}
      <Form busy={s.busy} error={s.error} save="Log in" onSubmit={() => s.run(async () => { 
        try { await api('POST', '/auth/login', { identifier: v.identifier, password: v.password, ...(coded && { code: v.code }) }) } catch (e) {
          if ((e as ApiError).code !== 'CODE_NEEDED') throw e
          return setCoded(true)
        }
        await onDone()
      })}>
        <Text label="Phone, email or student login" autoComplete="username" autoCapitalize="none" value={v.identifier} error={s.fields.identifier} onChange={(identifier) => set({ ...v, identifier })} autoFocus />
        <Text label="Password" type="password" autoComplete="current-password" value={v.password} error={s.fields.password} onChange={(password) => set({ ...v, password })} />
        {coded && <Text label="Code from your authenticator app" inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={v.code} error={s.fields.code} help="Six digits, new every 30 seconds." onChange={(code) => set({ ...v, code })} autoFocus />}
      </Form>
      <p className="after login-links"><button className="quiet" onClick={() => setForgot(true)}>Forgot your password?</button>{!isOnPhone() && <a href={`${INSTALL}#/`}><Smartphone />Get it on your phone</a>}</p>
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
        <p className="after">They give you a temporary password. You then choose your own.</p>
        <p className="hint after">If you do not hear from them, contact your school office. A student can also ask a parent, who can reset it from their own login.</p>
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

/** For the platform owner, who can open every school: a password alone is not enough. */
export function SecondStep() {
  const { me, reload } = useMe()
  const [v, set] = useState({ password: '', code: '' })
  const [made, setMade] = useState<{ secret: string; link: string }>()
  const s = useSave()
  const toast = useToast()
  const password = <Text label="Your password" type="password" autoComplete="current-password" value={v.password} error={s.fields.password} onChange={(password) => set({ ...v, password })} />
  const code = <Text label="Code from the app" inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={v.code} error={s.fields.code} help="Six digits, new every 30 seconds." onChange={(code) => set({ ...v, code })} />
  const done = async (words: string) => { toast(words); setMade(undefined); set({ password: '', code: '' }); await reload() }
  return (
    <Page title="Second login step" note={me.secondStep ? 'On. Your phone gives you a code each time you log in.' : 'Off. Only your password protects every school.'}>
      <div className="narrow">
        {me.secondStep ? <Form busy={s.busy} error={s.error} save="Turn off" onSubmit={() => s.run(async () => { await api('DELETE', '/auth/second-step', v); await done('Second step turned off') })}>
          <p>To change to a new phone, turn this off here, then turn it on again with the new phone.</p>
          {password}{code}
        </Form> : !made ? <Form busy={s.busy} error={s.error} save="Continue" onSubmit={() => s.run(async () => setMade(await api('POST', '/auth/second-step', { password: v.password })))}>
          <p>You need a free authenticator app on your phone, such as Google Authenticator or Microsoft Authenticator. It works without a network and costs nothing.</p>
          {password}
        </Form> : <Form busy={s.busy} error={s.error} save="Turn on" onSubmit={() => s.run(async () => { await api('POST', '/auth/second-step/confirm', { ...v, secret: made.secret }); await done('Second step turned on') })}>
          <p>1. In the app on your phone, add an account and scan this.</p>
          <div className="qr" role="img" aria-label="QR code for the authenticator app" dangerouslySetInnerHTML={{ __html: renderSVG(made.link) }} />
          <p className="hint">Cannot scan it? Type this key: <b>{made.secret.match(/.{4}/g)!.join(' ')}</b></p>
          <p>2. Enter the code that the app shows.</p>
          {code}
          <p className="notice">If you lose the phone, whoever runs the server can set a new password for you, which also turns this off.</p>
        </Form>}
      </div>
    </Page>
  )
}
