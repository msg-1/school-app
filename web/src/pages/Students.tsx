import { Download, UserPlus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { phoneText } from '../api'
import { Page, Register, useLoad, useMe } from '../ui'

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
  if (total <= size) return null
  return (
    <p className="pager">
      <button disabled={page === 1} onClick={() => onPage(page - 1)}>Previous</button>
      <span>{(page - 1) * size + 1} to {Math.min(page * size, total)} of {total}</span>
      <button disabled={page * size >= total} onClick={() => onPage(page + 1)}>Next</button>
    </p>
  )
}

export function Students() {
  const [params, setParams] = useSearchParams()
  const batch = params.get('batch') ?? ''
  const review = params.get('state') === 'review'
  const [find, setFind] = useState('')
  const [page, setPage] = useState(1)
  const words = useSettled(find)
  const sections = useSections()
  const go = useNavigate()
  const { me } = useMe()
  const edits = me.access.students === 'edit'
  const { data, error } = useLoad(`/students?${new URLSearchParams({ find: words, page: String(page), ...(batch && { batch }), ...(review && { state: 'review' }) })}`)
  const filter = (k: string, v: string) => { setPage(1); setParams((p) => { if (v) p.set(k, v); else p.delete(k); return p }, { replace: true }) }
  return (
    <Page title="Students" note={data && `${data.total} ${data.total === 1 ? 'student' : 'students'}`} action={
      <div className="actions">
        <a className="button" href="/api/students/export" download><Download />Download list</a>
        {me.access.students !== 'view' && <Link className="button main" to="/admissions"><UserPlus />Admit student</Link>}
      </div>}>
      <div className="filters">
        <input type="search" aria-label="Find by name, admission number or phone" placeholder="Find by name, admission number or phone" value={find} onChange={(e) => { setFind(e.target.value); setPage(1) }} />
        {sections.length > 0 && <select aria-label="Section" value={batch} onChange={(e) => filter('batch', e.target.value)}><option value="">All sections</option>{sections.map((b) => <option key={b.id} value={b.id}>{b.standard} {b.name}</option>)}</select>}
        {edits && <select aria-label="Show" value={review ? 'review' : ''} onChange={(e) => filter('state', e.target.value)}><option value="">Everyone</option><option value="review">Waiting for review</option></select>}
      </div>
      <Register rows={data?.rows} error={error} after={(page - 1) * (data?.size ?? 0)} onOpen={(s) => go(`/students/${s.id}`)}
        empty={<p>{review ? 'No details from parents are waiting.' : words || batch ? 'Nobody matches. Try a shorter name or all sections.' : 'No students yet. Admit one, or paste a whole class at once.'}</p>}>
        {(s: any) => <>
          <b>{s.name}</b><span>{s.admission_no}</span><span>{s.section ?? <em className="mark">No section</em>}</span>
          <span>{phoneText(s.phone) || <em className="mark">No phone</em>}</span>
          {edits && <span>{s.review && <em className="mark">Details to review</em>}</span>}
        </>}
      </Register>
      {data && <Pager page={page} size={data.size} total={data.total} onPage={setPage} />}
    </Page>
  )
}
