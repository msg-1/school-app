import { Link } from 'react-router'
import { today } from '../api'
import { rupees } from '../money'
import { Page, useLoad, useMe } from '../ui'

export function Home() {
  const { me } = useMe()
  const setup = me.access.school === 'edit' && me.access.staff === 'edit' && me.access.batches === 'edit'
  const structure = useLoad(setup ? '/structure' : null)
  const staff = useLoad<any[]>(setup ? '/staff' : null)
  const batches = useLoad<any[]>(me.access.batches !== 'none' ? '/batches' : null)
  const attendance = useLoad(me.access.attendance !== 'none' ? '/attendance/summary' : null)
  const fees = useLoad(me.access.fees !== 'none' ? '/fees/sections' : null)
  const late = fees.data?.sections.reduce((n: number, s: any) => n + s.overdue_paise, 0)
  const holidays = useLoad<any[]>(me.access.holidays !== 'none' ? '/holidays' : null)
  const next = holidays.data?.filter((h) => h.to_date >= today()).at(-1)
  const running = batches.data?.filter((b) => b.status === 'current') ?? []
  const students = running.reduce((n, b) => n + b.students, 0)
  const open = attendance.data?.off ? [] : (attendance.data?.sections.filter((x: any) => x.students && !x.taken) ?? [])
  const uncovered = running.reduce((n, b) => n + b.without_teacher, 0)

  const steps = setup && structure.data && staff.data && batches.data ? [
    { done: structure.data.courses.length > 0, to: '/classes', label: 'Add your classes and subjects', why: 'Everything else is built on these.' },
    { done: staff.data.some((s) => s.roles.includes('teacher')), to: '/staff', label: 'Add your teachers', why: 'Each gets their own login.' },
    { done: running.length > 0, to: '/sections', label: 'Create sections for this year', why: 'For example, Class 5 A.' },
    { done: running.length > 0 && uncovered === 0, to: '/sections', label: 'Give every subject a teacher', why: uncovered ? `${uncovered} ${uncovered === 1 ? 'subject has' : 'subjects have'} no teacher yet.` : 'Needed before you make the timetable.' },
    { done: students > 0, to: '/admissions', label: 'Admit your students', why: 'You can paste a whole class from Excel.' },
    ...(fees.data ? [{ done: fees.data.sections.some((s: any) => s.items > 0), to: '/fees', label: 'Set your fees', why: 'Students are charged from these.' }] : []),
    { done: !!holidays.data?.length, to: '/holidays', label: 'Add this year’s holidays', why: 'Attendance will skip these days.' },
  ] : []
  const left = steps.filter((s) => !s.done)
  const count = (n: number, one: string, many: string) => <li><b>{n}</b> {n === 1 ? one : many}</li>

  return (
    <Page title={`Hello, ${me.name.split(' ')[0]}`} note={new Date().toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}>
      <ul className="counts">
        {batches.data && count(running.length, me.access.batches === 'own' ? 'section you teach' : 'section this year', me.access.batches === 'own' ? 'sections you teach' : 'sections this year')}
        {batches.data && count(students, 'student', 'students')}
        {staff.data && count(staff.data.filter((s) => s.is_active).length, 'staff member', 'staff members')}
        {late > 0 && <li><Link to="/fees-due"><b>{rupees(late)}</b> in fees past due</Link></li>}
        {next && <li>Next holiday: <b>{next.reason}</b>, {new Date(`${next.from_date}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', timeZone: 'UTC' })}</li>}
      </ul>
      {open.length > 0 && (
        <section><h2>Attendance not taken today</h2>
          <ul className="chips">{open.map((x: any) => <li key={x.id}><Link className="button" to={`/attendance?batch=${x.id}`}>{x.section}</Link></li>)}</ul>
        </section>
      )}
      {left.length > 0 && (
        <section>
          <h2>{left.length === 1 ? 'One thing left to set up' : `${left.length} things left to set up`}</h2>
          <ol className="steps">
            {steps.map((s) => (
              <li key={s.label} className={s.done ? 'done' : ''}>
                {s.done ? <span>✓ {s.label}</span> : <Link to={s.to}><b>{s.label}</b><small>{s.why}</small></Link>}
              </li>
            ))}
          </ol>
        </section>
      )}
    </Page>
  )
}
