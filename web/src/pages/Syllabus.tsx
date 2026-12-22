import { Pencil, Plus } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router'
import { api } from '../api'
import { Confirm, Field, Form, Page, Problem, Side, Split, Text, useLoad, useSave, useToast } from '../ui'
import { readQuestions } from '../paste'

export type Question = { id: string; body: string; options: string[]; answer: number; marks: number }
type Chapter = { id: string; title: string; questions: Question[] }

export function Syllabus() {
  const { id } = useParams()
  const { data, error, reload } = useLoad<any[]>('/syllabus')
  const [cls, setCls] = useState('')
  const [find, setFind] = useState('')
  const classes = [...new Set(data?.map((s) => s.class))]
  return (
    <Page title="Syllabus" note="Chapters and questions for each subject. Tests are made from these.">
      <Split id={id} base="/syllabus" all="All subjects" error={error} reload={reload}
        rows={data?.filter((s) => (!cls || s.class === cls) && `${s.name} ${s.class}`.toLowerCase().includes(find.trim().toLowerCase()))}
        filters={<><input type="search" aria-label="Find a subject" placeholder="Find a subject" value={find} onChange={(e) => setFind(e.target.value)} />
          {classes.length > 1 && <select aria-label="Class" value={cls} onChange={(e) => setCls(e.target.value)}><option value="">All classes</option>{classes.map((c) => <option key={c}>{c}</option>)}</select>}</>}
        empty={data?.length ? 'No subject matches.' : 'You have no subjects yet. The office gives each subject a teacher in Sections.'}
        item={(s) => ({ title: s.name, note: `${s.class}. ${s.chapters} ${s.chapters === 1 ? 'chapter' : 'chapters'}, ${s.questions} ${s.questions === 1 ? 'question' : 'questions'}` })}>
        <SubjectSyllabus />
      </Split>
    </Page>
  )
}

function SubjectSyllabus() {
  const { id: subject } = useParams()
  const { data, error, reload } = useLoad(`/syllabus/${subject}`)
  const [chapter, setChapter] = useState<Chapter | 'new'>()
  const [question, setQuestion] = useState<{ chapter: string; q?: Question }>()
  const [pasting, setPasting] = useState<Chapter>()
  if (!data) return <Page title="Syllabus"><Problem error={error} />{!error && <p className="wait">Loading…</p>}</Page>
  const done = () => { setChapter(undefined); setQuestion(undefined); setPasting(undefined); void reload() }
  return (
    <Page title={data.name} note={data.class} action={<button className="main" onClick={() => setChapter('new')}><Plus />Add chapter</button>}>
      {!data.chapters.length && <div className="empty"><p>No chapters yet. Add the first one, then its questions.</p></div>}
      {data.chapters.map((c: Chapter) => (
        <section key={c.id} className="board"><h2>{c.title}<button className="icon" aria-label={`Change ${c.title}`} onClick={() => setChapter(c)}><Pencil /></button></h2>
          <ol className="questions">{c.questions.map((x) => (
            <li key={x.id}><button onClick={() => setQuestion({ chapter: c.id, q: x })}><span>{x.body}<small>Answer: {x.options[x.answer]}</small></span><span>{x.marks} {x.marks === 1 ? 'mark' : 'marks'}</span></button></li>
          ))}</ol>
          {!c.questions.length && <p className="faint">No questions yet.</p>}
          <p className="actions after"><button onClick={() => setQuestion({ chapter: c.id })}><Plus />Add question</button><button onClick={() => setPasting(c)}>Paste from Excel</button></p>
        </section>
      ))}
      {chapter && <EditChapter subject={data.id} chapter={chapter === 'new' ? undefined : chapter} onClose={() => setChapter(undefined)} onDone={done} />}
      {question && <EditQuestion chapter={question.chapter} q={question.q} onClose={() => setQuestion(undefined)} onDone={done} />}
      {pasting && <Paste chapter={pasting} onClose={() => setPasting(undefined)} onDone={done} />}
    </Page>
  )
}

function EditChapter({ subject, chapter, onClose, onDone }: { subject: string; chapter?: Chapter; onClose: () => void; onDone: () => void }) {
  const [title, setTitle] = useState(chapter?.title ?? '')
  const s = useSave()
  const toast = useToast()
  return (
    <Side title={chapter ? 'Change chapter' : 'Add chapter'} onClose={onClose}>
      <Form busy={s.busy} error={s.error} save={chapter ? 'Save chapter' : 'Add chapter'} extra={chapter && <button type="button" onClick={() => s.run(async () => { await api('DELETE', `/syllabus/chapters/${chapter.id}`); toast('Chapter removed'); onDone() })}>Remove</button>}
        onSubmit={() => s.run(async () => { await (chapter ? api('PUT', `/syllabus/chapters/${chapter.id}`, { title }) : api('POST', `/syllabus/${subject}/chapters`, { title })); toast('Chapter saved'); onDone() })}>
        <Text label="Name" value={title} error={s.fields.title} onChange={setTitle} autoFocus />
      </Form>
    </Side>
  )
}

function EditQuestion({ chapter, q, onClose, onDone }: { chapter: string; q?: Question; onClose: () => void; onDone: () => void }) {
  const [v, set] = useState({ body: q?.body ?? '', options: q?.options ?? ['', '', '', ''], answer: q?.answer ?? -1, marks: String(q?.marks ?? 1) })
  const [removing, setRemoving] = useState(false)
  const s = useSave()
  const toast = useToast()
  // One new question is sent as a list, so its errors carry a prefix.
  const err = (k: string) => s.fields[k] ?? s.fields[`questions.0.${k}`]
  const general = err('options') ?? err('answer') ?? Object.entries(s.fields).find(([k]) => k.includes('options.'))?.[1]
  if (removing) return <Confirm title="Remove question?" action="Remove question" onClose={() => setRemoving(false)} onYes={async () => { await api('DELETE', `/syllabus/questions/${q!.id}`); toast('Question removed'); onDone() }}>Tests already given keep their own copy.</Confirm>
  return (
    <Side title={q ? 'Change question' : 'Add question'} onClose={onClose}>
      <Form busy={s.busy} error={s.error} save={q ? 'Save question' : 'Add question'} extra={q && <button type="button" onClick={() => setRemoving(true)}>Remove</button>} onSubmit={() => s.run(async () => {
        // Empty boxes at the end are options that are not needed.
        const options = v.options.slice(0, v.options.findLastIndex((o) => o.trim()) + 1)
        const body = { body: v.body, options, answer: v.answer, marks: Number(v.marks) }
        await (q ? api('PUT', `/syllabus/questions/${q.id}`, body) : api('POST', `/syllabus/chapters/${chapter}/questions`, { questions: [body] }))
        toast('Question saved')
        onDone()
      })}>
        <Field label="Question" error={err('body')}>{(p) => <textarea {...p} rows={3} value={v.body} onChange={(e) => set({ ...v, body: e.target.value })} />}</Field>
        <fieldset className="options"><legend>Options. Mark the right one.</legend>
          {v.options.map((o, i) => (
            <span key={i}><input type="radio" name="right" aria-label={`Option ${i + 1} is right`} checked={v.answer === i} onChange={() => set({ ...v, answer: i })} />
              <input aria-label={`Option ${i + 1}`} maxLength={300} value={o} onChange={(e) => set({ ...v, options: v.options.map((x, j) => (j === i ? e.target.value : x)) })} /></span>
          ))}
          {v.options.length < 6 && <button type="button" className="add" onClick={() => set({ ...v, options: [...v.options, ''] })}><Plus />Add option</button>}
        </fieldset>
        {general && <p className="problem" role="alert">{general}</p>}
        <Text label="Marks" inputMode="numeric" value={v.marks} error={err('marks')} onChange={(marks) => set({ ...v, marks })} />
      </Form>
    </Side>
  )
}

function Paste({ chapter, onClose, onDone }: { chapter: Chapter; onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState('')
  const s = useSave()
  const toast = useToast()
  const rows = readQuestions(text)
  const rowError = (i: number) => Object.entries(s.fields).find(([k]) => k.startsWith(`questions.${i}.`))?.[1]
  return (
    <Side title={`Paste questions into ${chapter.title}`} onClose={onClose}>
      <Form busy={s.busy} disabled={!rows.length} error={s.error} save={rows.length ? `Add ${rows.length} ${rows.length === 1 ? 'question' : 'questions'}` : 'Add questions'} onSubmit={() => s.run(async () => { await api('POST', `/syllabus/chapters/${chapter.id}/questions`, { questions: rows }); toast(`${rows.length} questions added`); onDone() })}>
        <Field label="Copy the rows from Excel and paste them here" help="Columns in this order: question, the options, the letter of the right option, marks.">
          {(p) => <textarea {...p} rows={6} value={text} spellCheck={false} placeholder={'2 + 2 = ?\t3\t4\t5\t6\tB\t1'} onChange={(e) => setText(e.target.value)} />}
        </Field>
        <ol className="questions">{rows.map((r, i) => <li key={i}><div><span>{r.body}<small>{r.options.join(', ')}. Answer: {r.options[r.answer] ?? 'not clear'}</small>{rowError(i) && <small className="bad">{rowError(i)}</small>}</span><span>{r.marks || '?'}</span></div></li>)}</ol>
        {s.error && Object.keys(s.fields).length > 0 && <p className="problem" role="alert">Nothing was added. Fix the marked rows in Excel and paste again.</p>}
      </Form>
    </Side>
  )
}
