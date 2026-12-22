import { useState } from 'react'
import { api, moment, phoneText, ROLE_NAMES } from '../api'
import { Confirm, Facts, Form, Page, Problem, TemporaryPassword, Text, useEvery, useLoad, useMe, useSave, useToast } from '../ui'

type Use = { name: string; asked?: boolean; roles: string[]; parent: boolean; student: boolean }
type Found = { userId: string; login: string; schools: Use[] }
type Request = { id: string; login: string; askedAt: string; own: boolean; schools: Use[] }
const shown = (login: string) => (login.startsWith('+91') ? phoneText(login) : login)
const what = (s: Use) => [...s.roles.map((r) => ROLE_NAMES[r]), s.parent && 'Parent', s.student && 'Student'].filter(Boolean).join(', ')

/** For the platform owner: answers what schools ask, and gives anyone a new temporary password. */
export function ResetPassword() {
  const { data, error, reload } = useLoad<Request[]>('/platform/password-requests')
  const { reload: reloadMe } = useMe()
  const [asking, setAsking] = useState<{ userId: string; login: string }>()
  const [made, setMade] = useState<{ name: string; login: string; password: string }>()
  const [turn, setTurn] = useState(0)
  const answer = useSave()
  const toast = useToast()
  useEvery(reload)
  const refresh = async () => { await reload(); await reloadMe() }
  const decide = (r: Request, approve: boolean) => answer.run(async () => { await api('POST', '/platform/password-requests', { userId: r.id, approve }); toast(approve ? 'Allowed. The school has been told.' : 'Refused. The school has been told.'); await refresh() })
  return (
    <Page title="Passwords" note="Requests from schools, and a new password for any login.">
      <section><h2>Waiting for your answer</h2>
        <Problem error={error ?? answer.error} />
        {data && !data.length && <p className="faint">No school is waiting.</p>}
        {data?.map((r) => (
          <article key={r.id} className="request">
            <h3>{shown(r.login)}</h3>
            {r.own ? <p>The head of {r.schools.find((s) => s.asked)?.name} forgot their password. Reset it, and send the new one only to this phone or email.</p>
              : <p>{r.schools.filter((s) => s.asked).map((s) => s.name).join(' and ')} {r.schools.filter((s) => s.asked).length > 1 ? 'ask' : 'asks'} to reset this password. When you allow it, the school makes the new password and gives it to the person.</p>}
            <Facts rows={r.schools.map((s) => [s.name, `${what(s)}${s.asked ? '. Asked for this' : ''}`])} />
            <p className="hint after">Asked {moment(r.askedAt)}</p>
            <p className="actions after">{r.own ? <button className="main" onClick={() => setAsking({ userId: r.id, login: r.login })}>Reset password</button> : <button className="main" disabled={answer.busy} onClick={() => decide(r, true)}>Allow</button>}<button className="quiet" disabled={answer.busy} onClick={() => decide(r, false)}>Refuse</button></p>
          </article>
        ))}
      </section>
      <section><h2>Reset any login</h2><Direct key={turn} onReset={(f) => setAsking(f)} /></section>
      {asking && <Confirm title={`Reset the password of ${shown(asking.login)}?`} action="Reset password" danger={false} onClose={() => setAsking(undefined)} onYes={async () => {
        const r = await api('POST', '/platform/logins/reset', { userId: asking.userId })
        setMade({ name: 'This person', login: shown(r.login), password: r.temporaryPassword })
        setAsking(undefined)
        await refresh()
      }}>They are logged out everywhere and get a temporary password. Send it only to this phone or email, or to their school. Each school they belong to sees in its audit log that you did this.</Confirm>}
      {made && <TemporaryPassword {...made} onClose={() => { setMade(undefined); setTurn(turn + 1) }} />}
    </Page>
  )
}

function Direct({ onReset }: { onReset: (f: Found) => void }) {
  const [login, setLogin] = useState('')
  const [found, setFound] = useState<Found>()
  const s = useSave()
  return (
    <div className="narrow">
      <Form busy={s.busy} error={s.error} save="Find login" onSubmit={() => s.run(async () => { setFound(undefined); setFound(await api('POST', '/platform/logins/find', { login })) })}>
        <Text label="Phone, email or student login" autoCapitalize="none" value={login} error={s.fields.login} help="Enter all of it, exactly as they log in." onChange={(x) => { setLogin(x); setFound(undefined) }} />
      </Form>
      {found && (found.schools.length ? <>
        <Facts rows={found.schools.map((x) => [x.name, what(x)])} />
        <p className="after"><button className="main" onClick={() => onReset(found)}>Reset password</button></p>
      </> : <p>No school uses this login now, so it cannot be reset.</p>)}
    </div>
  )
}
