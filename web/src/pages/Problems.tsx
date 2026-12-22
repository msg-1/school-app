import { useState } from 'react'
import { api, count, moment } from '../api'
import { Dialog, Facts, Field, Form, Page, Problem, Tabs, useEvery, useLoad, useMe, useSave, useToast } from '../ui'

type Item = { id: string; kind: 'server' | 'screen' | 'report'; place: string; what: string; detail: string; times: number; first_at: string; last_at: string; request_id: string; fixed_at: string | null; answer: string; people: number; schools: string[] }
const KIND = { server: 'A request failed', screen: 'A page stopped working', report: 'Someone wrote to us' }
const facts = (p: Item): [string, string][] => [
  [p.kind === 'server' ? 'Request' : 'Page', p.place],
  ...(p.kind === 'report' ? [] : [['Happened', `${count(p.times, 'time')}, to ${p.people ? count(p.people, 'person', 'people') : 'someone not logged in'}`] as [string, string]]),
  ['School', p.schools.join(', ') || 'None'],
  ...(p.times > 1 ? [['First', moment(p.first_at)] as [string, string]] : []),
  [p.times > 1 ? 'Latest' : 'When', moment(p.last_at)],
  ['Number in the log', p.request_id],
  ...(p.answer ? [['Your answer', p.answer] as [string, string]] : []),
]

/** For the platform owner: what failed, noticed by the app itself, and what staff wrote. */
export function Problems() {
  const { data, error, reload } = useLoad<Item[]>('/platform/problems')
  const [show, setShow] = useState<'open' | 'fixed'>('open')
  const [fixing, setFixing] = useState<Item>()
  const { reload: reloadMe } = useMe()
  const toast = useToast()
  useEvery(reload)
  const some = (x: typeof show) => data?.filter((p) => !p.fixed_at === (x === 'open')) ?? []
  const copy = (p: Item) => navigator.clipboard.writeText([KIND[p.kind], p.what, ...facts(p).map((f) => f.join(': ')), p.detail].filter(Boolean).join('\n')).then(() => toast('Copied. Give it to whoever fixes it.'), () => toast('Could not copy.'))
  return (
    <Page title="Problems" note="The app records failures by itself. Schools do not have to report them.">
      <div className="filters"><Tabs label="Show" value={show} onChange={setShow} options={[{ value: 'open', label: `Open (${some('open').length})` }, { value: 'fixed', label: 'Fixed' }]} /></div>
      <Problem error={error} />
      {data && !some(show).length && <p className="faint">{show === 'open' ? 'Nothing has failed.' : 'Nothing is marked as fixed yet.'}</p>}
      {some(show).map((p) => (
        <article key={p.id} className="request">
          <h3>{KIND[p.kind]}</h3>
          <p className="said">{p.what}</p>
          <Facts rows={facts(p)} />
          {p.detail && <details><summary>Where in the code</summary><pre>{p.detail}</pre></details>}
          <p className="actions after">{!p.fixed_at && <button className="main" onClick={() => setFixing(p)}>Mark as fixed</button>}<button onClick={() => void copy(p)}>Copy details</button></p>
        </article>
      ))}
      {fixing && <Fix p={fixing} onClose={() => setFixing(undefined)} onDone={() => { toast('Marked as fixed'); setFixing(undefined); void reload(); void reloadMe() }} />}
    </Page>
  )
}

function Fix({ p, onClose, onDone }: { p: Item; onClose: () => void; onDone: () => void }) {
  const [answer, setAnswer] = useState(p.kind === 'report' ? '' : 'Something went wrong for you in the app earlier. It is fixed now, so please try again. We are sorry for the trouble.')
  const s = useSave()
  return (
    <Dialog title="Mark as fixed" onClose={onClose}>
      <Form busy={s.busy} error={s.error} save="Mark as fixed" onSubmit={() => s.run(async () => { await api('PUT', `/platform/problems/${p.id}`, { answer }); onDone() })}>
        <Field label={p.kind === 'report' ? 'Your answer' : 'Tell the people it happened to'} error={s.fields.answer} help="They get it as an alert. Leave it empty to send nothing.">{(x) => <textarea {...x} rows={4} value={answer} onChange={(e) => setAnswer(e.target.value)} />}</Field>
      </Form>
    </Dialog>
  )
}

export function ReportProblem({ onClose }: { onClose: () => void }) {
  const [message, setMessage] = useState('')
  const s = useSave()
  const toast = useToast()
  return (
    <Dialog title="Report a problem" onClose={onClose}>
      <p>When a page fails, the app tells us without your help. Write here when something is wrong that the app cannot notice, such as a wrong total. We also see which page you are on.</p>
      <Form busy={s.busy} error={s.error} save="Send" disabled={!message.trim()} onSubmit={() => s.run(async () => { await api('POST', '/problems', { page: location.pathname, message }); toast('Sent. The answer comes to your alerts.'); onClose() })}>
        <Field label="What is wrong?" error={s.fields.message} help="Do not write passwords.">{(p) => <textarea {...p} rows={4} value={message} onChange={(e) => setMessage(e.target.value)} />}</Field>
      </Form>
    </Dialog>
  )
}
