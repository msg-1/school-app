import { useState } from 'react'
import { Link } from 'react-router'
import { api, clockOf, day, moment, phoneText } from '../api'
import { Confirm, Page, Problem, Register, Tabs, useLoad, useSave, useToast } from '../ui'

type Enquiry = { id: string; kind: 'message' | 'demo'; name: string; phone: string; email: string | null; school: string; city: string; topic: string; message: string; demo_on: string | null; demo_at: string | null; status: 'new' | 'done' | 'cancelled'; created_at: string }
const TOPICS: Record<string, string> = { new: 'New school', support: 'Help with the app', partner: 'Partnership', password: 'Forgot password' }
const EMPTY = { new: 'Nothing is waiting for an answer.', done: 'Nothing is marked as done yet.', cancelled: 'Nothing was cancelled.' }

/** What visitors of the public website sent. Only the platform owner sees it. */
export function Enquiries() {
  const { data, error, reload } = useLoad<Enquiry[]>('/platform/enquiries')
  const [status, setStatus] = useState<Enquiry['status']>('new')
  const [gone, setGone] = useState<Enquiry>()
  const s = useSave()
  const toast = useToast()
  const mark = (e: Enquiry, to: Enquiry['status'], said: string) => s.run(async () => { await api('PUT', `/platform/enquiries/${e.id}`, { status: to }); toast(said); await reload() })
  const some = (x: Enquiry['status']) => data?.filter((e) => e.status === x) ?? []
  return (
    <Page title="Enquiries" note="Live demos and messages from the public website, and people who forgot their password. Call or write to confirm each one.">
      <div className="filters"><Tabs label="Show" value={status} onChange={setStatus} options={[{ value: 'new', label: `New (${some('new').length})` }, { value: 'done', label: 'Done' }, { value: 'cancelled', label: 'Cancelled' }]} /></div>
      <Problem error={s.error} />
      <Register heads={['Person', 'Contact', 'Request', '']} rows={data && some(status)} error={error} empty={<p>{EMPTY[status]}</p>}>
        {(e) => <>
          <span><b>{e.name}</b><small className="under">{[e.school, e.city].filter(Boolean).join(', ')}</small></span>
          <span>{e.phone && <a href={`tel:${e.phone}`}>{phoneText(e.phone)}</a>}{e.email && <small className="under"><a href={`mailto:${e.email}`}>{e.email}</a></small>}</span>
          <span><b>{e.kind === 'demo' ? `Live demo, ${day(e.demo_on!)}, ${clockOf(e.demo_at!)}` : TOPICS[e.topic] ?? 'Message'}</b>{e.message && <small className="under">{e.message}</small>}{e.topic === 'password' && <small className="under"><Link to="/reset-password">Reset a password</Link></small>}<small className="under">Sent {moment(e.created_at)}</small></span>
          <span className="actions">
            {e.status === 'new' ? <><button disabled={s.busy} onClick={() => mark(e, 'done', 'Marked as done')}>Done</button><button className="quiet" disabled={s.busy} onClick={() => mark(e, 'cancelled', 'Cancelled')}>Cancel</button></>
              : <><button disabled={s.busy} onClick={() => mark(e, 'new', 'Moved to New')}>Move to New</button><button className="quiet" onClick={() => setGone(e)}>Delete</button></>}
          </span>
        </>}
      </Register>
      {gone && <Confirm title={`Delete the enquiry from ${gone.name}?`} action="Delete enquiry" onClose={() => setGone(undefined)} onYes={async () => { await api('DELETE', `/platform/enquiries/${gone.id}`); toast('Enquiry deleted'); setGone(undefined); await reload() }}>Their name, phone number and message are removed for good.</Confirm>}
    </Page>
  )
}
