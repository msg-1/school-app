import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { api, type ApiError, day } from '../api'
import { Confirm, Page, Problem, Register, useLoad, useToast, useUnsaved } from '../ui'
import { useChild } from './Parent'
import { CardList } from './Reports'
import { AnswerSheet } from './Tests'

export function ChildTests() {
  const { child, picker } = useChild()
  const { data, error } = useLoad<any[]>(`/my/${child.id}/tests`)
  const go = useNavigate()
  return (
    <Page title="Tests" note={child.name}>
      {picker}
      <Register heads={['Test', 'Subject', 'Result']} rows={data} error={error} empty={<p>No tests yet.</p>} onOpen={(t) => go(`/my/tests/${t.id}?child=${child.id}`)}>
        {(t) => <><b>{t.title}</b><span>{t.subject}</span><span>{t.score !== null ? `Scored ${t.score} of ${t.marks}` : t.is_over ? 'Missed' : <em className="mark">Take by {day(t.last_date)}</em>}</span></>}
      </Register>
    </Page>
  )
}

export function ChildTest() {
  const { child } = useChild()
  const { id } = useParams()
  const path = `/my/${child.id}/tests/${id}`
  const { data: t, error, reload } = useLoad(path)
  const [answers, setAnswers] = useState<Record<number, number>>({})
  const [asking, setAsking] = useState(false)
  const toast = useToast()
  useUnsaved(Object.keys(answers).length > 0 && !!t && !t.answers)
  if (!t) return <Page title="Test"><Problem error={error} />{!error && <p className="wait">Loading…</p>}</Page>
  const blank = t.questions.length - Object.keys(answers).length
  const note = `${t.subject}, for ${child.name}. ${t.questions.length} questions, ${t.marks} marks.`
  if (t.answers || t.is_over)
    return (
      <Page title={t.title} note={note}>
        {t.answers ? <ul className="counts"><li>Score <b>{t.score}</b> of {t.marks}</li></ul> : <p className="notice">This test ended on {day(t.last_date)}. It was not taken.</p>}
        {!t.is_over && <p className="notice">You can see the right answers after {day(t.last_date)}.</p>}
        <div className="after"><AnswerSheet questions={t.questions} answers={t.answers ?? t.questions.map(() => null)} /></div>
      </Page>
    )
  return (
    <Page title={t.title} note={note}>
      <p className="notice">Hand it in by {day(t.last_date)}. It can be taken only once, and answers are not kept if you leave this page.</p>
      <ol className="paper take">{t.questions.map((x: any, i: number) => (
        <li key={i}><fieldset><legend>{i + 1}. {x.body} <small>{x.marks} {x.marks === 1 ? 'mark' : 'marks'}</small></legend>
          {x.options.map((o: string, k: number) => <label key={k}><input type="radio" name={`q${i}`} checked={answers[i] === k} onChange={() => setAnswers({ ...answers, [i]: k })} />{o}</label>)}
        </fieldset></li>
      ))}</ol>
      <div className="stick page"><span>{t.questions.length - blank} of {t.questions.length} answered</span><button className="main" onClick={() => setAsking(true)}>Hand in</button></div>
      {asking && <Confirm title="Hand in this test?" action="Hand in" danger={false} onClose={() => setAsking(false)} onYes={async () => {
        // Handed in already: the answer to the first try was lost on the way.
        await api('POST', path, { answers: t.questions.map((_: any, i: number) => answers[i] ?? null) }).catch((e: ApiError) => { if (!['ALREADY_DONE', 'ALREADY_SAVED'].includes(e.code)) throw e })
        toast('Test handed in'); setAsking(false); window.scrollTo(0, 0); await reload() }}>
        {blank > 0 ? `${blank} ${blank === 1 ? 'question is' : 'questions are'} not answered. ` : ''}You cannot change the answers afterwards.</Confirm>}
    </Page>
  )
}

export function ChildReports() {
  const { child, picker } = useChild()
  const { data, error } = useLoad<any[]>(`/my/${child.id}/reports`)
  return <Page title="Report cards" note={child.name}>{picker}<Problem error={error} />{data && <CardList key={child.id} cards={data} />}</Page>
}
