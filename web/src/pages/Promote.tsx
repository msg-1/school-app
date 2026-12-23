import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { api } from '../api'
import { rupees } from '../money'
import { Page, Problem, useLoad, useSave, useToast } from '../ui'
import { useSections } from './Students'

export function Promote() {
  const sections = useSections('students')
  const [picked, setPicked] = useState('')
  const batch = picked || sections.find((b) => b.students > 0)?.id
  const { data, error, reload } = useLoad(batch ? `/promotion/${batch}` : null)
  const [to, setTo] = useState<Record<string, string>>({})
  const [carry, setCarry] = useState(false)
  useEffect(() => {
    const next = data?.targets.find((t: any) => t.suggested)?.id ?? ''
    setTo(Object.fromEntries(data?.students.map((s: any) => [s.id, next]) ?? []))
    setCarry(false)
  }, [data])
  const s = useSave()
  const toast = useToast()
  const moves = Object.entries(to).filter(([, x]) => x).map(([studentId, toBatchId]) => ({ studentId, toBatchId }))
  const owing = data?.students.filter((x: any) => to[x.id] && x.due_paise > 0) ?? []
  return (
    <Page title="Move to next year" note="Do this at the end of the year, one section at a time. Then start the new year in School settings.">
      <div className="filters"><select aria-label="Section" value={batch} onChange={(e) => setPicked(e.target.value)}>{sections.map((b) => <option key={b.id} value={b.id}>{b.standard} {b.name}: {b.students} students</option>)}</select></div>
      <Problem error={error} />
      {data && !data.targets.length && <div className="empty"><p>There are no sections for next year yet. <Link to="/school/years">Add the next year</Link>, then <Link to="/sections">create its sections</Link>.</p></div>}
      {data && data.targets.length > 0 && !data.students.length && <div className="empty"><p>Nobody is left in {data.section}.</p></div>}
      {data && data.targets.length > 0 && data.students.length > 0 && <>
        <p className="hint">Choose the same class for a student who repeats the year. Record an exit for those who are leaving.</p>
        <ul className="split">{data.students.map((x: any) => (
          <li key={x.id}><span>{x.name}<small>{x.admission_no}{x.due_paise > 0 && <>, <Link to={`/students/${x.id}/fees`}>{rupees(x.due_paise)} unpaid</Link></>}</small></span>
            <select aria-label={`Next section for ${x.name}`} value={to[x.id] ?? ''} onChange={(e) => setTo({ ...to, [x.id]: e.target.value })}><option value="">Not now</option>{data.targets.map((t: any) => <option key={t.id} value={t.id}>{t.section}, {t.year}{t.same_class ? ' (repeat)' : ''}</option>)}</select></li>
        ))}</ul>
        {owing.length > 0 && <label className="switch notice"><input type="checkbox" checked={carry} onChange={(e) => setCarry(e.target.checked)} /><span><b>Carry unpaid fees forward</b><small>{owing.length} {owing.length === 1 ? 'student owes' : 'students owe'} {rupees(owing.reduce((n: number, x: any) => n + x.due_paise, 0))}. It stays on their account next year.</small></span></label>}
        <Problem error={s.error} />
        <p className="after"><button className="main" disabled={s.busy || !moves.length || (owing.length > 0 && !carry)} onClick={() => s.run(async () => { const r = await api('POST', `/promotion/${batch}`, { moves, carryDues: carry }); toast(`${r.moved} moved to next year`); await reload() })}>{s.busy ? 'Saving…' : `Move ${moves.length} ${moves.length === 1 ? 'student' : 'students'}`}</button></p>
      </>}
    </Page>
  )
}
