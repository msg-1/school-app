import { useState } from 'react'
import { api, phoneText, ROLE_NAMES } from '../api'
import { Confirm, Facts, Form, Page, TemporaryPassword, Text, useSave } from '../ui'

type Found = { userId: string; login: string; schools: { name: string; roles: string[]; parent: boolean; student: boolean }[] }
const shown = (login: string) => (login.startsWith('+91') ? phoneText(login) : login)
const what = (s: Found['schools'][number]) => [...s.roles.map((r) => ROLE_NAMES[r]), s.parent && 'Parent', s.student && 'Student'].filter(Boolean).join(', ')

/** For the platform owner: gives anyone a new temporary password, when their school cannot. */
export function ResetPassword() {
  const [login, setLogin] = useState('')
  const [found, setFound] = useState<Found>()
  const [asking, setAsking] = useState(false)
  const [made, setMade] = useState<{ name: string; login: string; password: string }>()
  const s = useSave()
  return (
    <Page title="Reset a password" note="For someone their own school cannot help, such as a parent with children in two schools.">
      <div className="narrow">
        <Form busy={s.busy} error={s.error} save="Find login" onSubmit={() => s.run(async () => { setFound(undefined); setFound(await api('POST', '/platform/logins/find', { login })) })}>
          <Text label="Phone, email or student login" autoCapitalize="none" value={login} error={s.fields.login} help="Enter all of it, exactly as they log in." onChange={(x) => { setLogin(x); setFound(undefined) }} />
        </Form>
        {found && <section><h2>{shown(found.login)}</h2>
          {found.schools.length ? <>
            <Facts rows={found.schools.map((x) => [x.name, what(x)])} />
            <p className="hint after">First make sure that this is really the person. Call them on the number their school has.</p>
            <p className="after"><button className="main" onClick={() => setAsking(true)}>Reset password</button></p>
          </> : <p>No school uses this login now, so it cannot be reset.</p>}
        </section>}
      </div>
      {asking && <Confirm title={`Reset the password of ${shown(found!.login)}?`} action="Reset password" danger={false} onClose={() => setAsking(false)} onYes={async () => {
        const r = await api('POST', '/platform/logins/reset', { userId: found!.userId })
        setMade({ name: 'This person', login: shown(r.login), password: r.temporaryPassword })
        setAsking(false)
      }}>They are logged out everywhere and get a temporary password. Each school they belong to sees in its audit log that you did this.</Confirm>}
      {made && <TemporaryPassword {...made} onClose={() => { setMade(undefined); setFound(undefined); setLogin('') }} />}
    </Page>
  )
}
