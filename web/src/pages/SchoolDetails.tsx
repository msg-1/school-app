import { useState } from 'react'
import { api, day } from '../api'
import { Confirm, Form, Page, Problem, Register, Text, useCan, useLoad, useMe, useSave, useToast } from '../ui'

export function SchoolDetails() {
  const { data, error } = useLoad('/school')
  return (
    <Page title="School details" note="These appear on receipts and report cards.">
      <Problem error={error} />
      {data && <Details school={data} />}
      <Years />
    </Page>
  )
}

function Details({ school }: { school: any }) {
  const [v, set] = useState({ name: school.name, registrationNo: school.registration_no, phone: school.phone, email: school.email, address: school.address })
  const s = useSave()
  const toast = useToast()
  const can = useCan('school')
  const { reload } = useMe()
  const text = (k: keyof typeof v, label: string, more = {}) => <Text label={label} value={v[k]} disabled={!can} error={s.fields[k]} onChange={(x) => set({ ...v, [k]: x })} {...more} />
  const inside = <>
    {text('name', 'School name')}
    <div className="pair">{text('registrationNo', 'Registration number')}{text('phone', 'Office phone', { type: 'tel', help: 'Drivers and parents call this number.' })}</div>
    {text('email', 'Office email', { type: 'email' })}
    {text('address', 'Address')}
  </>
  return (
    <div className="narrow">
      {can ? <Form busy={s.busy} error={s.error} save="Save details" onSubmit={() => s.run(async () => { await api('PUT', '/school', v); toast('Details saved'); await reload() })}>{inside}</Form> : inside}
    </div>
  )
}

function Years() {
  const { data, error, reload } = useLoad<any[]>('/years')
  const [starting, setStarting] = useState<any>()
  const s = useSave()
  const toast = useToast()
  const can = useCan('school')
  const { me } = useMe()
  if (me.access.batches === 'none') return null
  const next = data?.[0] ? Number(data[0].starts_on.slice(0, 4)) + 1 : new Date().getFullYear()
  return (
    <section>
      <h2>Academic years</h2>
      <Problem error={s.error} />
      <Register rows={data} error={error} empty={<p>No academic year yet.</p>}>
        {(y) => <>
          <b>{y.name}</b><span>{day(y.starts_on)} to {day(y.ends_on)}</span>
          <span>{y.status === 'current' ? 'This year' : y.status === 'passed' ? 'Finished' : can ? <button onClick={() => setStarting(y)}>Start this year</button> : 'Later'}</span>
        </>}
      </Register>
      {can && data && !data.some((y) => y.status === 'future') && <button disabled={s.busy} onClick={() => s.run(async () => { await api('POST', '/years', { startYear: next }); toast('Year added'); await reload() })}>Add the next year</button>}
      {starting && <Confirm title={`Start ${starting.name}?`} action="Start this year" onClose={() => setStarting(undefined)} onYes={async () => { await api('POST', `/years/${starting.id}/start`); toast(`${starting.name} started`); setStarting(undefined); await reload() }}>This finishes the current year and locks its sections. Move everyone to next year from the Sections page first. You cannot go back.</Confirm>}
    </section>
  )
}
