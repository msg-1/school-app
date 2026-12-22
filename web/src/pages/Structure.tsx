import { Link } from 'react-router'
import { Page, Problem, useLoad } from '../ui'

/** Everything the school runs this year, from board down to section. Changes are made on the pages it links to. */
export function Structure() {
  const s = useLoad('/structure')
  const batches = useLoad<any[]>('/batches')
  const years = useLoad<any[]>('/years')
  const now = batches.data?.filter((b) => b.status === 'current') ?? []
  return (
    <Page title="Academic structure" note={years.data?.find((y) => y.status === 'current')?.name}>
      <Problem error={s.error ?? batches.error} />
      {s.data && !s.data.courses.length && <div className="empty"><p>Nothing here yet. <Link to="/classes">Add your classes and subjects</Link> first.</p></div>}
      <ul className="tree">{batches.data && s.data?.courses.map((c: any) => (
        <li key={c.id}><details open><summary><b>{c.name}</b> <small>{c.classes.length} classes</small></summary>
          <ul>{c.classes.map((k: any) => {
            const mine = now.filter((b) => b.course === c.name && b.standard === k.name)
            return (
              <li key={k.id}><details><summary><b>{k.name}</b> <small>{mine.length} {mine.length === 1 ? 'section' : 'sections'}, {mine.reduce((n, b) => n + b.students, 0)} students, {k.subjects.length} subjects</small></summary>
                <ul>
                  {mine.map((b) => <li key={b.id}>Section {b.name}: {b.students} students, {b.class_teacher || 'no class teacher'}</li>)}
                  <li className="faint">{k.subjects.map((x: any) => x.name).join(', ') || 'No subjects'}</li>
                </ul>
              </details></li>
            )
          })}</ul>
        </details></li>
      ))}</ul>
    </Page>
  )
}
