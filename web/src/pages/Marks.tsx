import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { api } from '../api'
import { Page, Problem, useLoad, useSave, useToast } from '../ui'

const was = (s: any): Row => ({ theory: s.status === 'present' ? String(s.theory) : '', internal: s.status === 'present' ? String(s.internal) : '', status: s.status ?? 'present' })
type Row = { theory: string; internal: string; status: 'present' | 'absent' | 'excused' }
const STATUS = { present: 'Present', absent: 'Absent', excused: 'Excused' }

export function Marks() {
  const { id } = useParams()
  const { data: p, error, reload } = useLoad(`/exams/papers/${id}`)
  const [rows, setRows] = useState<Record<string, Row>>({})
  const [changed, setChanged] = useState(false)
  useEffect(() => {
    if (p) setRows(Object.fromEntries(p.list.map((s: any) => [s.id, was(s)])))
    setChanged(false)
  }, [p])
  // Typing thirty marks and then losing them to a wrong tap would hurt.
  useEffect(() => {
    if (!changed) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [changed])
  const s = useSave()
  const toast = useToast()
  if (!p) return <Page title="Marks"><Problem error={error} />{!error && <p className="wait">Loading…</p>}</Page>
  const bad = (t: string, max: number) => t !== '' && !(Number(t) >= 0 && Number(t) <= max && Number.isInteger(Number(t) * 2))
  // A student with nothing typed yet has no marks. With only one of the two typed, the other is still missing.
  // Only these are sent, so that marks another person saves meanwhile stay.
  const touched = (x: any) => { const [a, b] = [rows[x.id]!, was(x)]; return a.theory !== b.theory || a.internal !== b.internal || a.status !== b.status }
  const typed = (r: Row) => r.status !== 'present' || r.theory !== '' || r.internal !== ''
  const half = (r: Row) => r.status === 'present' && typed(r) && ((p.theory_max > 0 && r.theory === '') || (p.internal_max > 0 && r.internal === ''))
  const list = p.list.filter((x: any) => rows[x.id])
  const wrong = list.some((x: any) => half(rows[x.id]!) || bad(rows[x.id]!.theory, p.theory_max) || bad(rows[x.id]!.internal, p.internal_max))
  const left = list.filter((x: any) => !typed(rows[x.id]!) && !x.earlier && !x.locked).length
  const set = (k: string, r: Partial<Row>) => { setChanged(true); setRows({ ...rows, [k]: { ...rows[k]!, ...r } }) }
  const box = (x: any, k: 'theory' | 'internal', max: number, label: string) => max > 0 && (
    <input inputMode="decimal" aria-label={`${x.name}, ${label} out of ${max}`} aria-invalid={bad(rows[x.id]![k], max) || (half(rows[x.id]!) && rows[x.id]![k] === '')} disabled={!p.can_enter || x.locked || rows[x.id]!.status !== 'present'} value={rows[x.id]![k]} onChange={(e) => set(x.id, { [k]: e.target.value.trim() })} />
  )
  return (
    <Page title={`${p.subject}, ${p.section}`} note={<><Link to={`/exams/${p.exam_id}`}>{p.exam}</Link>. {p.teacher || 'No teacher'}.</>}>
      {p.is_published && <p className="notice">Report cards are published, so these marks are locked. The head can take the cards back.</p>}
      {!p.is_published && !p.can_enter && <p className="notice">Only the teacher of this subject and the office can enter these marks.</p>}
      {!list.length && <div className="empty"><p>Nobody takes this subject yet.</p></div>}
      {list.length > 0 && <>
        <div className="marks" role="table" aria-label="Marks">
          <div role="row" className="head"><span role="columnheader">Student</span><span role="columnheader">{p.theory_max > 0 && `Theory (${p.theory_max})`}</span><span role="columnheader">{p.internal_max > 0 && `Internal (${p.internal_max})`}</span><span role="columnheader">Exam</span></div>
          {list.map((x: any) => (
            <div role="row" key={x.id}><span role="rowheader"><b>{x.name}</b><small>{x.admission_no}{x.earlier && `. Earlier section: ${x.earlier}. Counts unless you enter new marks.`}{x.locked && !p.is_published && '. Report card published, so locked.'}</small></span>
              <span role="cell">{box(x, 'theory', p.theory_max, 'theory')}</span><span role="cell">{box(x, 'internal', p.internal_max, 'internal')}</span>
              <span role="cell"><select aria-label={`${x.name} was`} disabled={!p.can_enter || x.locked} value={rows[x.id]!.status} onChange={(e) => set(x.id, { status: e.target.value as Row['status'], theory: '', internal: '' })}>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></span></div>
          ))}
        </div>
        <p className="hint after">Absent counts as zero. Excused leaves this paper out of the student’s result, such as for someone who joined later. Half marks are allowed.</p>
        <Problem error={s.error} />
        {p.can_enter && <div className="stick page"><span>{wrong ? 'Fix the marked boxes.' : left ? `${left} still to enter` : 'All marks are in'}</span>
          <button className="main" disabled={s.busy || wrong || !changed} onClick={() => s.run(async () => {
            await api('PUT', `/exams/papers/${id}/marks`, { clear: list.filter((x: any) => touched(x) && !typed(rows[x.id]!)).map((x: any) => x.id), marks: list.filter((x: any) => touched(x) && typed(rows[x.id]!)).map((x: any) => { const r = rows[x.id]!; return { studentId: x.id, status: r.status, theory: Number(r.theory), internal: Number(r.internal) } }) })
            toast('Marks saved')
            await reload()
          })}>{s.busy ? 'Saving…' : 'Save marks'}</button></div>}
      </>}
    </Page>
  )
}
