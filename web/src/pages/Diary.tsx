import { ArrowLeft, ChevronRight, MessageSquare, SendHorizontal } from 'lucide-react'
import { type FormEvent, Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { NavLink, useSearchParams } from 'react-router'
import { api, clock, day, today } from '../api'
import { Confirm, Page, Problem, useEvery, useLoad, useMe, useSave, useToast, useUnsaved } from '../ui'

type Message = { id: string; body: string; created_at: string; from_parent: boolean; from_student: boolean; for_student: boolean; for_teachers: boolean; audience: 'student' | 'section' | 'school'; sender: string }

const dayOf = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
const AUDIENCE = { student: '', section: 'to the whole section', school: 'to the whole school' }

/** A conversation: oldest on top, newest at the bottom, with the box to write in below. Fills the space it is given. */
export function Chat({ title, note, mine, path, button, ask, placeholder, closed, onBack, send }: {
  title: string; note?: string; mine: 'school' | 'parent' | 'student'; path: string; closed?: boolean; button: string; ask?: string; placeholder: string; onBack?: () => void; send: (body: string, forStudent: boolean) => Promise<unknown>
}) {
  const { data, error, reload } = useLoad(path)
  const [all, setAll] = useState<Record<string, Message>>({})
  const [more, setMore] = useState<boolean>()
  const [body, setBody] = useState('')
  useUnsaved(!!body.trim())
  const [asking, setAsking] = useState(false)
  const [both, setBoth] = useState<boolean>()
  const [removing, setRemoving] = useState<Message>()
  const { me } = useMe()
  const s = useSave()
  const box = useRef<HTMLOListElement>(null)
  // How far the reader is from the newest message. New ones pull the list down only when they are already there.
  const below = useRef(0)
  const older = useRef(false)
  const add = (list: Message[]) => setAll((old) => ({ ...old, ...Object.fromEntries(list.map((m) => [m.id, m])) }))
  useEvery(reload)
  useEffect(() => {
    const first: Message[] | undefined = data?.messages ?? data
    if (!first) return
    add(first)
    setMore((old) => old ?? first.length === 50)
  }, [data])
  const list = Object.values(all).sort((a, b) => Number(a.id) - Number(b.id))
  useLayoutEffect(() => { const b = box.current; if (b && (older.current || below.current < 60)) b.scrollTop = b.scrollHeight - b.clientHeight - (older.current ? below.current : 0); older.current = false }, [list.length])
  // An answer to the student goes to the student too, unless the box is cleared.
  const one = mine === 'school' && !ask
  const forStudent = one && (both ?? !!list.findLast((m) => m.audience === 'student' && (m.from_parent || m.from_student))?.from_student)
  const post = async () => { await send(body, forStudent); setBoth(undefined); setBody(''); setAsking(false); below.current = 0; await reload() }
  return (
    <div className="chat">
      <header>{onBack && <button className="icon" aria-label="Back" onClick={onBack}><ArrowLeft /></button>}<h2>{title}{note && <small>{data?.limited ? 'You see your own notes, what the student writes, and what the class teacher shares with you' : note}</small>}</h2></header>
      <Problem error={error} />
      <ol ref={box} tabIndex={0} aria-label={`Messages, ${title}`} onScroll={(e) => { const b = e.currentTarget; below.current = b.scrollHeight - b.clientHeight - b.scrollTop }}>
        {more && <li className="older"><button disabled={s.busy} onClick={() => s.run(async () => { const r = await api('GET', `${path}${path.includes('?') ? '&' : '?'}before=${list[0]!.id}`); const next: Message[] = r.messages ?? r; const b = box.current!; below.current = b.scrollHeight - b.clientHeight - b.scrollTop; older.current = true; add(next); setMore(next.length === 50) })}>Show older messages</button></li>}
        {!data && !error && <li className="older">Loading…</li>}
        {data && !list.length && <li className="older">No messages yet. Write the first one below.</li>}
        {list.map((m, i) => (
          <Fragment key={m.id}>
            {(!i || dayOf(list[i - 1]!.created_at) !== dayOf(m.created_at)) && <li className="date">{dayOf(m.created_at) === today() ? 'Today' : day(dayOf(m.created_at))}</li>}
            <li className={(m.from_parent ? 'parent' : m.from_student ? 'student' : 'school') === mine ? 'mine' : ''}><b>{[m.sender, m.audience !== 'student' ? AUDIENCE[m.audience] : mine !== 'student' && !m.from_student && m.for_student && 'to the parent and the student', mine !== 'student' && m.for_teachers && 'shown to the other teachers'].filter(Boolean).join(', ')}</b><p>{m.body}</p><small>{clock(m.created_at)}{one && data?.canShare && m.audience === 'student' && !m.from_student && !m.for_student && <> <button className="quiet" disabled={s.busy} onClick={() => s.run(async () => { await api('POST', `/diary/${m.id}/share`, { on: !m.for_teachers }); add([{ ...m, for_teachers: !m.for_teachers }]) })}>{m.for_teachers ? 'Stop showing to teachers' : 'Show to other teachers'}</button></>}{me.isPlatformOwner && <> <button className="quiet" onClick={() => setRemoving(m)}>Delete</button></>}</small></li>
          </Fragment>
        ))}
      </ol>
      {closed ? <p className="hint">Your school does not take messages from students here. Speak to your teacher.</p> : <form onSubmit={(e: FormEvent) => { e.preventDefault(); if (ask) setAsking(true); else void s.run(post) }}>
        <Problem error={s.error} />
        {one && <label className="both"><input type="checkbox" checked={forStudent} onChange={(e) => setBoth(e.target.checked)} />Show it to the student too</label>}
        <textarea aria-label={placeholder} placeholder={placeholder} rows={2} maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} />
        <button className="main" aria-label={button} disabled={s.busy || !body.trim()}><SendHorizontal /><span>{s.busy ? 'Sending…' : button}</span></button>
        <small>{ask ? 'Parents and students read this and reply to you in private. ' : ''}You cannot change or delete a message after sending it.</small>
      </form>}
      {removing && <Confirm title="Delete this message?" action="Delete message" onClose={() => setRemoving(undefined)} onYes={async () => { await api('DELETE', `/platform/messages/${removing.id}`); setAll(({ [removing.id]: _, ...rest }) => rest); setRemoving(undefined); await reload() }}>Nobody can read it any more, and its alerts are removed. The audit log keeps what it said.</Confirm>}
      {asking && <Confirm title={`${button}?`} action={button} danger={false} onClose={() => setAsking(false)} onYes={post}>{ask}</Confirm>}
    </div>
  )
}

/** The school's side of a conversation with one parent, one section or the whole school. */
export function Conversation({ student, batch, title, note, onBack, onSent }: { student?: string | null; batch?: string | null; title: string; note?: string; onBack?: () => void; onSent?: () => void }) {
  const toast = useToast()
  const target = student ? `student=${student}` : batch ? `batch=${batch}` : ''
  return (
    <Chat key={target} title={title} note={note} mine="school" onBack={onBack} path={`/diary/thread?${target}`} placeholder="Write a message" button={student ? 'Send message' : batch ? 'Send to section' : 'Send to whole school'}
      ask={student ? undefined : `Every parent and student in ${batch ? title : 'the school'} gets this message.`}
      send={async (body, forStudent) => { const r = await api('POST', '/diary', { studentId: student ?? null, batchId: batch ?? null, body, forStudent }); if (!r.sentTo) toast('Saved, but nobody here has a login yet'); onSent?.() }} />
  )
}

/** Opens the diary in place of the page's own parts. The address remembers it, so Back works on a phone too. */
export function useDiary() {
  const [params, setParams] = useSearchParams()
  const set = (on: boolean) => setParams((p) => { if (on) p.set('diary', '1'); else p.delete('diary'); return p })
  return [params.has('diary'), set] as const
}
export const DiaryRow = ({ note, onOpen }: { note: string; onOpen: () => void }) => <button className="panel-row" onClick={onOpen}><MessageSquare /><b>Diary</b><span>{note}</span><ChevronRight /></button>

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
    <Page title="Diary" note="Announcements go to parents and students. Conversations are private, with one family.">
      <Problem error={error} />
      {data && (
        <div className={chosen ? 'diary chosen' : 'diary'}>
          <div className="people">
            <h2>Announcements</h2>
            {all && link('school', params.has('school'), <b>Whole school</b>)}
            {data.sections.map((b: any) => link(`batch=${b.id}`, batch === b.id, b.section))}
            <h2>Private conversations</h2>
            {!data.conversations.length && <p className="faint">To write to one family, open the student and choose Diary.</p>}
            {data.conversations.map((c: any) => link(`student=${c.id}`, student === c.id, <><b>{c.name}</b> <small>{c.section}</small><small className="last">{c.from_parent ? 'Parent: ' : c.from_student ? 'Student: ' : ''}{c.body}</small></>))}
          </div>
          <div>
            {chosen ? <>
              <NavLink className="back" to="/diary">All conversations</NavLink>
              {title && <Conversation student={student} batch={batch} title={title} note={student ? 'Private: only this family, the class teacher and the office can read it' : `Announcements. Every parent and student ${batch ? 'here' : 'in the school'} reads them`} onSent={() => void reload()} />}
            </> : <p className="empty">Choose who to write to.</p>}
          </div>
        </div>
      )}
    </Page>
  )
}
