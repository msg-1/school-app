import { ChevronLeft, ChevronRight, Download, UserPlus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { pageNumbers } from '../pager'
import { Page, Problem, useFirst, useLoad, useMe } from '../ui'
import { Student } from './Student'

/** Sections of this year. With `next`, also those of a year that has not started, for early admissions. */
export function useSections(next = false) {
  const { me } = useMe()
  return useLoad<any[]>(me.access.batches === 'none' ? null : '/batches').data?.filter((b) => b.status === 'current' || (next && b.status === 'future')) ?? []
}

/** What is typed, a moment after typing stops. */
export function useSettled(value: string) {
  const [settled, set] = useState(value)
  useEffect(() => { const t = setTimeout(() => set(value.trim()), 300); return () => clearTimeout(t) }, [value])
  return settled
}

export function Pager({ page, size, total, onPage }: { page: number; size: number; total: number; onPage: (p: number) => void }) {
  const last = Math.ceil(total / size)
  if (last <= 1) return null
  return (
    <nav className="pager" aria-label="Pages">
      <button className="icon" aria-label="Page before" disabled={page === 1} onClick={() => onPage(page - 1)}><ChevronLeft /></button>
      {pageNumbers(page, last).map((n, i) => (n ? <button key={i} aria-label={`Page ${n}`} aria-current={n === page ? 'page' : undefined} onClick={() => onPage(n)}>{n}</button> : <span key={i}>…</span>))}
      <button className="icon" aria-label="Page after" disabled={page === last} onClick={() => onPage(page + 1)}><ChevronRight /></button>
      <small>{(page - 1) * size + 1} to {Math.min(page * size, total)} of {total}</small>
    </nav>
  )
}

export function Students() {
  const { id } = useParams()
  const [params, setParams] = useSearchParams()
  const batch = params.get('batch') ?? ''
  const review = params.get('state') === 'review'
  const [find, setFind] = useState('')
  const [page, setPage] = useState(1)
  const words = useSettled(find)
  const sections = useSections()
  const { me } = useMe()
  const edits = me.access.students === 'edit'
  const { data, error, reload } = useLoad(`/students?${new URLSearchParams({ find: words, page: String(page), ...(batch && { batch }), ...(review && { state: 'review' }) })}`)
  const waiting = useLoad(edits ? '/students?state=review' : null)
  const filter = (k: string, v: string) => { setPage(1); setParams((p) => { if (v) p.set(k, v); else p.delete(k); return p }, { replace: true }) }
  // Another student opens on their details, not on the diary.
  const kept = new URLSearchParams([...params].filter(([k]) => k !== 'diary'))
  const query = kept.size ? `?${kept}` : ''
  useFirst(!id && data?.rows[0] && `/students/${data.rows[0].id}${query}`)
  return (
    <Page title="Students" note={data && `${data.total} ${data.total === 1 ? 'student' : 'students'}${review ? ' with details to review' : ''}`} action={
      <div className="actions">
        <a className="button" href="/api/students/export" download><Download />Download list</a>
        {me.access.students !== 'view' && <Link className="button main" to="/admissions"><UserPlus />Admit student</Link>}
      </div>}>
      <div className={id ? 'diary chosen' : 'diary'}>
        <div className="people">
          <div className="filters">
            <input type="search" aria-label="Find by name, admission number or phone" placeholder="Name, number or phone" value={find} onChange={(e) => { setFind(e.target.value); setPage(1) }} />
            {sections.length > 0 && <select aria-label="Section" value={batch} onChange={(e) => filter('batch', e.target.value)}><option value="">All sections</option>{sections.map((b) => <option key={b.id} value={b.id}>{b.standard} {b.name}</option>)}</select>}
          </div>
          {(waiting.data?.total > 0 || review) && <button className="waiting" aria-pressed={review} onClick={() => filter('state', review ? '' : 'review')}>{review ? 'Show everyone' : 'Details to review'}{!review && <b>{waiting.data.total}</b>}</button>}
          <Problem error={error} />
          {!data && !error && <p className="wait">Loading…</p>}
          {data && !data.rows.length && <p className="faint">{review ? 'No details from parents are waiting.' : words || batch ? 'Nobody matches. Try a shorter name or all sections.' : 'No students yet. Admit one, or paste a whole class at once.'}</p>}
          {data?.rows.map((s: any) => <Link key={s.id} to={`/students/${s.id}${query}`} className={s.id === id ? 'on' : ''} aria-current={s.id === id ? 'page' : undefined}><b>{s.name}</b>{edits && s.review && <em className="mark">Review</em>}<small>{s.section ?? 'No section'}</small></Link>)}
          {data && <Pager page={page} size={data.size} total={data.total} onPage={setPage} />}
        </div>
        <div>
          {id ? <><Link className="back" to={`/students${query}`}>All students</Link><Student key={id} id={id} onChange={() => { void reload(); void waiting.reload() }} /></> : <p className="empty">Select a student to see their details, fees and messages.</p>}
        </div>
      </div>
    </Page>
  )
}
