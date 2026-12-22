import { type FormEvent, useEffect, useState } from 'react'
import { NavLink, useSearchParams } from 'react-router'
import { api, moment } from '../api'
import { Confirm, Page, Problem, useLoad, useMe, useSave, useToast } from '../ui'

type Message = { id: string; body: string; created_at: string; from_parent: boolean; audience: 'student' | 'section' | 'school'; sender: string }

/** Messages, newest first, with a box to write one. `path` gives the messages, `send` saves a new one. */
export function Thread({ path, button, ask, placeholder, send }: { path: string; button: string; ask?: string; placeholder: string; send?: (body: string) => Promise<unknown> }) {
  const join = path.includes('?') ? '&' : '?'
  const { data, error, reload } = useLoad(path)
  const [older, setOlder] = useState<Message[]>([])
  const [more, setMore] = useState(true)
  const [body, setBody] = useState('')
  const [asking, setAsking] = useState(false)
  const s = useSave()
  const first: Message[] | undefined = data?.messages ?? data
  const list = [...(first ?? []), ...older]
  const post = async () => { await send!(body); setBody(''); setAsking(false); setOlder([]); setMore(true); await reload() }
  return <>
    {send && (
      <form className="write" onSubmit={(e: FormEvent) => { e.preventDefault(); if (ask) setAsking(true); else void s.run(post) }}>
        <textarea aria-label={placeholder} placeholder={placeholder} rows={3} maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} />
        <Problem error={s.error} />
        <footer><small>Messages cannot be changed or deleted after sending.</small><button className="main" disabled={s.busy || !body.trim()}>{s.busy ? 'Sending…' : button}</button></footer>
      </form>
    )}
    <Problem error={error} />
    {!first && !error && <p className="wait">Loading…</p>}
    {first && !list.length && <div className="empty"><p>No messages yet.</p></div>}
    <ol className="messages">{list.map((m) => (
      <li key={m.id} className={m.from_parent ? 'parent' : ''}><p>{m.body}</p><small>{m.sender}{m.audience !== 'student' && `, to ${m.audience === 'school' ? 'the whole school' : 'the section'}`}, {moment(m.created_at)}</small></li>
    ))}</ol>
    {more && list.length > 0 && list.length % 50 === 0 && <button onClick={() => s.run(async () => { const r = await api('GET', `${path}${join}before=${list.at(-1)!.id}`); const next: Message[] = r.messages ?? r; setOlder([...older, ...next]); setMore(next.length === 50) })}>Show older messages</button>}
    {asking && <Confirm title={`${button}?`} action={button} danger={false} onClose={() => setAsking(false)} onYes={post}>{ask}</Confirm>}
  </>
}

/** The messages with one parent, one section or the whole school, and a box to write to them. */
export function Conversation({ student, batch, title, onSent }: { student?: string | null; batch?: string | null; title: string; onSent?: () => void }) {
  const toast = useToast()
  const target = student ? `student=${student}` : batch ? `batch=${batch}` : ''
  return (
    <Thread key={target} path={`/diary/thread?${target}`} placeholder="Write a message" button={student ? 'Send to parent' : batch ? 'Send to section' : 'Send to whole school'}
      ask={student ? undefined : `Every parent in ${batch ? title : 'the school'} gets this message.`}
      send={async (body) => { const r = await api('POST', '/diary', { studentId: student ?? null, batchId: batch ?? null, body }); toast(r.sentTo ? 'Message sent' : 'Saved, but no parent has a login here yet'); onSent?.() }} />
  )
}

export function Diary() {
  const [params] = useSearchParams()
  const { me } = useMe()
  const { data, error, reload } = useLoad('/diary')
  const [student, batch] = [params.get('student'), params.get('batch')]
  const all = me.access.diary === 'edit'
  const chosen = !!student || !!batch || params.has('school')
  const target = student ? `student=${student}` : batch ? `batch=${batch}` : ''
  const thread = useLoad(chosen ? `/diary/thread?${target}` : null)
  const title = thread.data?.title
  useEffect(() => { if (chosen) document.title = `Diary: ${title ?? ''}` }, [title, chosen])
  const link = (to: string, on: boolean, words: React.ReactNode) => <NavLink key={to} to={`/diary?${to}`} className={on ? 'on' : ''} aria-current={on ? 'page' : false}>{words}</NavLink>
  return (
    <Page title="Diary" note="Notes for parents, and their replies.">
      <Problem error={error} />
      {data && (
        <div className={chosen ? 'diary chosen' : 'diary'}>
          <div className="people">
            <h2>Write to</h2>
            {all && link('school', params.has('school'), <b>Whole school</b>)}
            {data.sections.map((b: any) => link(`batch=${b.id}`, batch === b.id, b.section))}
            <h2>Conversations</h2>
            {!data.conversations.length && <p className="faint">To write to one parent, open the student and choose Diary.</p>}
            {data.conversations.map((c: any) => link(`student=${c.id}`, student === c.id, <><b>{c.name}</b> <small>{c.section}</small><small className="last">{c.from_parent ? 'Parent: ' : ''}{c.body}</small></>))}
          </div>
          <div>
            {chosen ? <>
              <NavLink className="back" to="/diary">All conversations</NavLink>
              <h2>{title}</h2>
              <Conversation student={student} batch={batch} title={title} onSent={() => void reload()} />
            </> : <p className="empty">Choose who to write to.</p>}
          </div>
        </div>
      )}
    </Page>
  )
}
