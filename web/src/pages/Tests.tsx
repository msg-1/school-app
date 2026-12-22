import { Plus } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { addDays, api, day, today } from '../api'
import { Confirm, Dialog, Form, Page, Problem, Register, Select, Tabs, Text, useLoad, useSave, useToast } from '../ui'
import type { Question } from './Syllabus'

const LETTERS = 'ABCDEF'

export function Tests() {
  const { data, error } = useLoad('/tests')
  const [tab, setTab] = useState<'open' | 'over' | 'all'>('open')
  const [find, setFind] = useState('')
  const go = useNavigate()
  const words = find.trim().toLowerCase()
  const found: any[] | undefined = data?.tests.filter((t: any) => !words || `${t.title} ${t.section} ${t.subject}`.toLowerCase().includes(words))
  const [active, closed] = [found?.filter((t) => !t.is_over), found?.filter((t) => t.is_over)]
  const count = (list?: any[]) => (list ? ` (${list.length})` : '')
  return (
    <Page title="Tests" note="Students take these in the parent app. Scores are worked out at once." action={!!data?.targets.length && <Link className="button main" to="/tests/new"><Plus />New test</Link>}>
      <div className="filters"><input type="search" aria-label="Find a test, section or subject" placeholder="Find a test, section or subject" value={find} onChange={(e) => setFind(e.target.value)} />
        <Tabs label="Show" value={tab} onChange={setTab} options={[{ value: 'open', label: `Active${count(active)}` }, { value: 'over', label: `Closed${count(closed)}` }, { value: 'all', label: `All${count(found)}` }]} /></div>
      <Register heads={['Test', 'Section', 'Subject', 'Last day', 'Handed in']} rows={{ open: active, over: closed, all: found }[tab]} error={error} onOpen={(t: any) => go(`/tests/${t.id}`)}
        empty={<p>{words ? 'Nothing matches. Try another word or tab.' : data?.tests.length ? (tab === 'open' ? 'No test is active now.' : 'No test has closed yet.') : data?.targets.length ? 'No tests yet. Add questions in Syllabus, then make a test from them.' : 'You have no subjects this year. The office gives each subject a teacher in Sections.'}</p>}>
        {(t: any) => <><b>{t.title}</b><span>{t.section}</span><span>{t.subject}</span><span>{day(t.last_date)} {t.is_over ? <em className="mark off">Closed</em> : <em className="mark">Active</em>}</span><span>{t.submitted} of {t.students}</span></>}
      </Register>
    </Page>
  )
}

export function NewTest() {
  const { data, error } = useLoad('/tests')
  const [subjectId, setSubjectId] = useState('')
  const [v, set] = useState({ title: '', lastDate: addDays(today(), 7), batchIds: [] as string[], questionIds: [] as string[] })
  const bank = useLoad(subjectId ? `/syllabus/${subjectId}` : null)
  const s = useSave()
  const toast = useToast()
  const go = useNavigate()
  const targets: any[] = data?.targets ?? []
  const subjects = [...new Map(targets.map((t) => [t.subject_id, `${t.class}: ${t.subject}`]))]
  const chapters: { id: string; title: string; questions: Question[] }[] = bank.data?.chapters ?? []
  const all = chapters.flatMap((c) => c.questions)
  const marks = all.filter((x) => v.questionIds.includes(x.id)).reduce((n, x) => n + x.marks, 0)
  const pick = (ids: string[], on: boolean) => set({ ...v, questionIds: all.map((x) => x.id).filter((x) => (ids.includes(x) ? on : v.questionIds.includes(x))) })
  return (
    <Page title="New test">
      <Problem error={error} />
      <div className="narrow wide">
        <Form busy={s.busy} error={s.error} disabled={!subjectId} save={v.questionIds.length ? `Give test: ${v.questionIds.length} ${v.questionIds.length === 1 ? 'question' : 'questions'}, ${marks} marks` : 'Give test'} onSubmit={() => s.run(async () => {
          const r = await api('POST', '/tests', { subjectId, ...v })
          toast('Test given. Parents have been told.')
          go(r.ids.length === 1 ? `/tests/${r.ids[0]}` : '/tests')
        })}>
          <Select label="Subject" blank="Choose a subject" value={subjectId} onChange={(x) => { setSubjectId(x); const mine = targets.filter((t) => t.subject_id === x); set({ ...v, questionIds: [], batchIds: mine.length === 1 ? [mine[0].batch_id] : [] }) }} options={subjects.map(([value, label]) => ({ value, label }))} />
          {subjectId && <>
            <fieldset className="checks"><legend>Sections</legend>
              {targets.filter((t) => t.subject_id === subjectId).map((t) => <label key={t.batch_id}><input type="checkbox" checked={v.batchIds.includes(t.batch_id)} onChange={(e) => set({ ...v, batchIds: e.target.checked ? [...v.batchIds, t.batch_id] : v.batchIds.filter((x) => x !== t.batch_id) })} />{t.section}</label>)}
              {s.fields.batchIds && <small className="bad">{s.fields.batchIds}</small>}
            </fieldset>
            <div className="pair"><Text label="Name of the test" value={v.title} error={s.fields.title} onChange={(title) => set({ ...v, title })} /><Text label="Last day" type="date" min={today()} value={v.lastDate} error={s.fields.lastDate} help="Parents see the right answers after this day." onChange={(lastDate) => set({ ...v, lastDate })} /></div>
            <Problem error={bank.error} />
            {bank.data && !all.length && <p className="notice">This subject has no questions yet. <Link to={`/syllabus/${subjectId}`}>Add some in Syllabus</Link>.</p>}
            {chapters.filter((c) => c.questions.length).map((c) => {
              const ids = c.questions.map((x) => x.id)
              return (
                <fieldset key={c.id} className="group choose"><legend>{c.title}</legend>
                  <label><input type="checkbox" checked={ids.every((x) => v.questionIds.includes(x))} onChange={(e) => pick(ids, e.target.checked)} /><b>All {ids.length}</b></label>
                  {c.questions.map((x) => <label key={x.id}><input type="checkbox" checked={v.questionIds.includes(x.id)} onChange={(e) => pick([x.id], e.target.checked)} /><span>{x.body}<small>{x.marks} {x.marks === 1 ? 'mark' : 'marks'}</small></span></label>)}
                </fieldset>
              )
            })}
            {s.fields.questionIds && <p className="problem" role="alert">{s.fields.questionIds}</p>}
          </>}
        </Form>
      </div>
    </Page>
  )
}

export function TestResults() {
  const { id } = useParams()
  const { data: t, error, reload } = useLoad(`/tests/${id}`)
  const [open, setOpen] = useState<any>()
  const [editing, setEditing] = useState(false)
  const [fixing, setFixing] = useState<number>()
  if (!t) return <Page title="Test"><Problem error={error} />{!error && <p className="wait">Loading…</p>}</Page>
  const done = t.students.filter((s: any) => s.answers)
  const not = t.students.filter((s: any) => !s.answers)
  const right = (i: number) => done.filter((s: any) => s.answers[i] === t.questions[i].answer).length
  return (
    <Page title={t.title} note={`${t.section}, ${t.subject}. ${t.is_over ? 'Ended' : 'Open until'} ${day(t.last_date)}.`} action={<button onClick={() => setEditing(true)}>Change test</button>}>
      <ul className="counts"><li><b>{done.length}</b> of {t.students.length} done</li>{t.average !== null && <li>Average <b>{t.average}</b> of {t.marks}</li>}</ul>
      <section><h2>Done</h2>
        {done.length ? <ul className="scores">{done.toSorted((a: any, b: any) => b.score - a.score).map((s: any) => <li key={s.id}><button onClick={() => setOpen(s)}><b>{s.name}</b><span>{s.score} of {t.marks}</span></button></li>)}</ul> : <p className="faint">Nobody yet.</p>}
      </section>
      <section><h2>Not done</h2>{not.length ? <p>{not.map((s: any) => s.name).join(', ')}</p> : <p className="faint">Everyone has finished.</p>}</section>
      <section><h2>Questions</h2>
        <ol className="paper">{t.questions.map((x: any, i: number) => (
          <li key={i}><p>{x.body} <small>{x.marks} {x.marks === 1 ? 'mark' : 'marks'}{done.length > 0 && `, ${right(i)} of ${done.length} right`}</small></p>
            <ul>{x.options.map((o: string, k: number) => <li key={k} className={k === x.answer ? 'right' : ''}>{LETTERS[k]}. {o}{k === x.answer && <small> Right answer</small>}</li>)}</ul>
            <button className="quiet" onClick={() => setFixing(i)}>The marked answer is wrong</button></li>
        ))}</ol>
      </section>
      {open && <Dialog title={`${open.name}: ${open.score} of ${t.marks}`} onClose={() => setOpen(undefined)}><AnswerSheet questions={t.questions} answers={open.answers} /></Dialog>}
      {editing && <EditTest t={t} onClose={() => setEditing(false)} onDone={() => { setEditing(false); void reload() }} />}
      {fixing !== undefined && <FixAnswer t={t} i={fixing} onClose={() => setFixing(undefined)} onDone={() => { setFixing(undefined); void reload() }} />}
    </Page>
  )
}

/** One student's answers beside the right ones. Before the last day, parents get no right answers, so only the choice shows. */
export function AnswerSheet({ questions, answers }: { questions: any[]; answers: (number | null)[] }) {
  return (
    <ol className="paper">{questions.map((x, i) => {
      const [mine, known] = [answers[i], x.answer !== undefined]
      return (
        <li key={i}><p>{x.body} <small>{x.marks} {x.marks === 1 ? 'mark' : 'marks'}</small></p>
          <p className={!known ? '' : mine === x.answer ? 'right' : 'wrong'}>{mine === null || mine === undefined ? 'Left blank' : `${LETTERS[mine]}. ${x.options[mine]}`}{known && (mine === x.answer ? ' ✓ Right' : ' ✗ Wrong')}</p>
          {known && mine !== x.answer && <p>Right answer: {LETTERS[x.answer]}. {x.options[x.answer]}</p>}</li>
      )
    })}</ol>
  )
}

function EditTest({ t, onClose, onDone }: { t: any; onClose: () => void; onDone: () => void }) {
  const [v, set] = useState({ title: t.title, lastDate: t.last_date })
  const [removing, setRemoving] = useState(false)
  const s = useSave()
  const toast = useToast()
  const go = useNavigate()
  if (removing) return <Confirm title="Remove test?" action="Remove test" onClose={() => setRemoving(false)} onYes={async () => { await api('DELETE', `/tests/${t.id}`); toast('Test removed'); go('/tests') }}>{t.title} disappears for {t.section}. This works only while nobody has taken it.</Confirm>
  return (
    <Dialog title="Change test" onClose={onClose}>
      <Form busy={s.busy} error={s.error} save="Save test" extra={<button type="button" onClick={() => setRemoving(true)}>Remove</button>} onSubmit={() => s.run(async () => { await api('PUT', `/tests/${t.id}`, v); toast('Test saved'); onDone() })}>
        <Text label="Name of the test" value={v.title} error={s.fields.title} onChange={(title) => set({ ...v, title })} />
        <Text label="Last day" type="date" min={today()} disabled={t.is_over} value={v.lastDate} error={s.fields.lastDate} help={t.is_over ? 'The answers are already shown, so it cannot be opened again.' : undefined} onChange={(lastDate) => set({ ...v, lastDate })} />
      </Form>
    </Dialog>
  )
}

function FixAnswer({ t, i, onClose, onDone }: { t: any; i: number; onClose: () => void; onDone: () => void }) {
  const x = t.questions[i]
  const [answer, setAnswer] = useState(x.answer)
  const s = useSave()
  const toast = useToast()
  return (
    <Dialog title="Correct the answer" onClose={onClose}>
      <Form busy={s.busy} disabled={answer === x.answer} error={s.error} save="Correct and score again" onSubmit={() => s.run(async () => { await api('PUT', `/tests/${t.id}/answers/${i}`, { answer }); toast('Every score is updated'); onDone() })}>
        <p>{x.body}</p>
        <fieldset className="checks one"><legend>Right answer</legend>{x.options.map((o: string, k: number) => <label key={k}><input type="radio" name="fix" checked={answer === k} onChange={() => setAnswer(k)} />{LETTERS[k]}. {o}</label>)}</fieldset>
        <p className="hint">This changes this test only. Correct the question in Syllabus too.</p>
      </Form>
    </Dialog>
  )
}
