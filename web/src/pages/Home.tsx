import { X } from 'lucide-react'
import { useContext, useState } from 'react'
import { Link } from 'react-router'
import { type Me, today } from '../api'
import { rupees } from '../money'
import { MenuContext, Page, useLoad, useMe } from '../ui'
import { topicsFor } from './Guide'

type Step = { done: boolean; to: string; label: string; why: string }
const KEY = 'quick-guide-closed'
// Storage can be switched off in a browser. The guide then simply stays open.
const isClosed = (me: Me) => { try { return localStorage.getItem(KEY) === me.staffId } catch { return false } }
const keep = (value: string | null) => { try { if (value) localStorage.setItem(KEY, value); else localStorage.removeItem(KEY) } catch { /* see above */ } }

export function Home() {
  const { me } = useMe()
  const menu = useContext(MenuContext)
  const [closed, setClosed] = useState(isClosed(me))
  const setup = me.access.school === 'edit' && me.access.staff === 'edit' && me.access.batches === 'edit'
  const structure = useLoad(setup ? '/structure' : null)
  const staff = useLoad<any[]>(setup ? '/staff' : null)
  const timetable = useLoad(setup && me.access.timetable === 'edit' ? '/timetable' : null)
  const batches = useLoad<any[]>(me.access.batches !== 'none' ? '/batches' : null)
  const attendance = useLoad(me.access.attendance !== 'none' ? '/attendance/summary' : null)
  const fees = useLoad(me.access.fees !== 'none' ? '/fees/sections' : null)
  const reviews = useLoad(me.access.students === 'edit' ? '/students?state=review' : null)
  const late = fees.data?.sections.reduce((n: number, s: any) => n + s.overdue_paise, 0)
  const holidays = useLoad<any[]>(me.access.holidays !== 'none' ? '/holidays' : null)
  const next = holidays.data?.filter((h) => h.to_date >= today()).at(-1)
  const running = batches.data?.filter((b) => b.status === 'current') ?? []
  const students = running.reduce((n, b) => n + b.students, 0)
  const open = attendance.data?.off ? [] : (attendance.data?.sections.filter((x: any) => x.students && !x.taken) ?? [])
  const uncovered = running.reduce((n, b) => n + b.without_teacher, 0)
  const uses = (m: string) => me.school!.modules.includes(m)

  const loaded = structure.data && staff.data && batches.data && holidays.data && (!uses('timetable') || timetable.data) && (!uses('fees') || fees.data)
  const steps: Step[] | undefined = setup && loaded ? [
    { done: structure.data.courses.length > 0, to: '/school#boards', label: 'Choose your boards and classes', why: 'Everything else is built on these.' },
    { done: staff.data!.some((s) => s.roles.includes('teacher')), to: '/staff', label: 'Add your teachers', why: 'Each gets their own login.' },
    { done: running.length > 0, to: '/sections', label: 'Create sections for this year', why: 'For example, Class 5 A.' },
    { done: running.length > 0 && uncovered === 0, to: '/sections', label: 'Give every subject a teacher', why: uncovered ? `${uncovered} ${uncovered === 1 ? 'subject has' : 'subjects have'} no teacher yet.` : 'Needed before you make the timetable.' },
    { done: students > 0, to: '/admissions', label: 'Admit your students', why: 'You can paste a whole class from Excel.' },
    ...(fees.data ? [{ done: fees.data.sections.some((s: any) => s.items > 0), to: '/fees', label: 'Set your fees', why: 'Students are charged from these.' }] : []),
    ...(timetable.data ? [{ done: timetable.data.slots.length > 0, to: '/timetable', label: 'Build your weekly timetable', why: 'Teachers and parents see it as soon as you save.' }] : []),
    { done: holidays.data!.length > 0, to: '/holidays', label: 'Add this year’s holidays', why: 'Attendance will skip these days.' },
  ] : undefined
  const count = (n: number, one: string, many: string) => <li><b>{n}</b> {n === 1 ? one : many}</li>
  const close = (on: boolean) => { setClosed(on); keep(on ? me.staffId : null) }

  return (
    <Page title={`Hello, ${me.name.split(' ')[0]}`} note={new Date().toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
      action={closed && <button onClick={() => close(false)}>Show quick guide</button>}>
      <ul className="counts">
        {batches.data && count(running.length, me.access.batches === 'own' ? 'section you teach' : 'section this year', me.access.batches === 'own' ? 'sections you teach' : 'sections this year')}
        {batches.data && count(students, 'student', 'students')}
        {staff.data && count(staff.data.filter((s) => s.is_active).length, 'staff member', 'staff members')}
        {reviews.data?.total > 0 && <li><Link to="/students?state=review"><b>{reviews.data.total}</b> {reviews.data.total === 1 ? 'parent sent details' : 'parents sent details'} to review</Link></li>}
        {late > 0 && <li><Link to="/fees-due"><b>{rupees(late)}</b> in fees past due</Link></li>}
        {next && <li>Next holiday: <b>{next.reason}</b>, {new Date(`${next.from_date}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', timeZone: 'UTC' })}</li>}
      </ul>
      {!closed && (!setup || steps) && <QuickGuide steps={steps} onClose={() => close(true)} />}
      {open.length > 0 && (
        <section><h2>Attendance not taken today</h2>
          <ul className="chips">{open.map((x: any) => <li key={x.id}><Link className="button" to={`/attendance?batch=${x.id}`}>{x.section}</Link></li>)}</ul>
        </section>
      )}
      <section><h2>Quick actions</h2>
        <ul className="tiles">{menu.filter((g) => g.label !== 'As a parent').flatMap((g) => g.items).filter((i) => i.to !== '/').map((i) => (
          <li key={i.to}><Link to={i.to}><i.icon /><span><b>{i.label}</b><small>{i.does}</small></span></Link></li>
        ))}</ul>
      </section>
    </Page>
  )
}

const DAILY = ['/attendance', '/fees-due', '/accounts', '/transport', '/bus', '/exams', '/diary', '/timetable']
/** What this person does most days, before anything else. */
const firstTopics = (me: Me) => topicsFor(me).filter((t) => DAILY.includes(t.path)).sort((a, b) => DAILY.indexOf(a.path) - DAILY.indexOf(b.path)).slice(0, 4)

/** The office sees what to set up next. Everyone else sees where to start. */
function QuickGuide({ steps, onClose }: { steps?: Step[]; onClose: () => void }) {
  const { me } = useMe()
  const next = steps?.find((s) => !s.done)
  const done = steps?.filter((s) => s.done).length ?? 0
  return (
    <section className="quick"><h2>Quick guide</h2>
      <button className="icon" aria-label="Close quick guide" onClick={onClose}><X /></button>
      {steps ? <>
        <p><progress max={steps.length} value={done} aria-label="Setup" /> {done} of {steps.length} done</p>
        {next ? <div className="next"><p><small>What next</small><b>{next.label}</b>{next.why}</p><Link className="button main" to={next.to}>Do this now</Link></div> : <p>Your school is set up. The user guide shows how to do each task.</p>}
        <details><summary>See all steps</summary>
          <ol className="steps">{steps.map((s) => <li key={s.label} className={s.done ? 'done' : ''}>{s.done ? <span>✓ {s.label}</span> : <Link to={s.to}><b>{s.label}</b><small>{s.why}</small></Link>}</li>)}</ol>
        </details>
      </> : <>
        <p>Good places to start:</p>
        <ul className="steps">{firstTopics(me).map((t) => <li key={t.title}><Link to={`/guide#${t.path}`}><b>{t.title}</b><small>{t.why}</small></Link></li>)}</ul>
      </>}
      <p className="after"><Link to="/guide">Open the full user guide</Link></p>
    </section>
  )
}
