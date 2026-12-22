import { useState } from 'react'
import { api } from '../api'
import { Form, Problem, useLoad, useSave } from '../ui'
import { Details } from './StudentForm'

/** Opened by a parent from a link or QR code, without a login. */
export function UpdateLink({ token }: { token: string }) {
  const { data, error } = useLoad(`/update-link/${token}`)
  const [v, set] = useState<Record<string, string>>({})
  const [done, setDone] = useState(false)
  const s = useSave()
  if (done) return <main className="alone"><h1>Thank you</h1><p>The school will check these details and add them. You can close this page.</p></main>
  if (!data) return <main className="alone"><h1>Student details</h1><Problem error={error} />{!error && <p className="wait">Loading…</p>}</main>
  return (
    <main className="alone broad">
      <h1>{data.firstName}’s details</h1>
      <p>{data.school} needs these details. Fill in what you can, then send. This link works once.</p>
      {data.fields.length ? (
        <Form busy={s.busy} error={s.error} save="Send to school" onSubmit={() => s.run(async () => { await api('POST', `/update-link/${token}`, { values: v }); setDone(true) })}>
          <Details fields={data.fields} values={v} errors={s.fields} onChange={(k, x) => set((old) => ({ ...old, [k]: x }))} />
        </Form>
      ) : <p>Nothing is missing. You can close this page.</p>}
    </main>
  )
}
