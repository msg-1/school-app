import { X } from 'lucide-react'
import { type CSSProperties, type ReactNode, useContext, useState } from 'react'
import { Link } from 'react-router'
import { day, type Me, today } from '../api'
import { rupees } from '../money'
import { guideUrl } from '../guide'
import { iconOf } from '../theme'
import { MenuContext, Page, PageIcon, useLoad, useMe } from '../ui'

type Step = { done: boolean; to: string; label: string; why: string }
const KEY = 'quick-guide-closed' // The box on the dashboard, not the guided steps in `Tour.tsx`.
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
  const timetable = useLoad(!closed && setup && me.access.timetable === 'edit' ? '/timetable' : null)
  const batches = useLoad<any[]>(me.access.batches !== 'none' ? '/batches' : null)
  const attendance = useLoad(me.access.attendance !== 'none' ? '/attendance/summary' : null)
  const fees = useLoad(me.access.fees !== 'none' ? '/fees/sections' : null)
  const reviews = useLoad(me.access.students === 'edit' ? '/students?state=review' : null)
  const late = fees.data?.sections.reduce((n: number, s: any) => n + s.overdue_paise, 0)
  const holidays = useLoad<any[]>(me.access.holidays !== 'none' ? '/holidays' : null)
  const next = holidays.data?.filter((h) => h.to_date >= today()).at(-1)
  const years = useLoad<any[]>(me.access.batches === 'edit' ? '/years' : null)
  const running = batches.data?.filter((b) => b.status === 'current') ?? []
  const students = running.reduce((n, b) => n + b.students, 0)
  const open = attendance.data?.off ? [] : (attendance.data?.sections.filter((x: any) => x.students && !x.taken) ?? [])
  const uncovered = running.reduce((n, b) => n + b.without_teacher, 0)
  const uses = (m: string) => me.school!.modules.includes(m)

  const loaded = structure.data && staff.data && batches.data && holidays.data && (!uses('timetable') || timetable.data) && (!uses('fees') || fees.data)
  const steps: Step[] | undefined = setup && loaded ? [
    { done: structure.data.courses.length > 0, to: '/school/boards', label: 'Choose your boards and classes', why: 'Everything else is built on these.' },
    { done: staff.data!.some((s) => s.roles.includes('teacher')), to: '/staff', label: 'Add your teachers', why: 'Each gets their own login.' },
    { done: running.length > 0, to: '/sections', label: 'Create sections for this year', why: 'For example, Class 5 A.' },
    { done: running.length > 0 && uncovered === 0, to: '/sections', label: 'Give every subject a teacher', why: uncovered ? `${uncovered} ${uncovered === 1 ? 'subject has' : 'subjects have'} no teacher yet.` : 'Needed before you make the timetable.' },
    { done: students > 0, to: '/admissions', label: 'Admit your students', why: 'You can paste a whole class from Excel.' },
    ...(fees.data ? [{ done: fees.data.sections.some((s: any) => s.items > 0), to: '/fees', label: 'Set your fees', why: 'Students are charged from these.' }] : []),
    ...(timetable.data ? [{ done: timetable.data.slots.length > 0, to: '/timetable', label: 'Build your weekly timetable', why: 'Teachers and parents see it as soon as you save.' }] : []),
    { done: holidays.data!.length > 0, to: '/holidays', label: 'Add this year’s holidays', why: 'Attendance will skip these days.' },
  ] : undefined
  // Asked once a year, until it is done.
  const year = years.data?.find((y) => y.status === 'current')
  const ending = year && Date.parse(year.ends_on) - Date.parse(today()) < 45 * 86_400_000
  const working = staff.data?.filter((s) => s.is_active).length
  const stat = (path: string, n: ReactNode, what: string, note: string, to = path) => <li style={{ '--strong': iconOf(path).strong, '--pale': iconOf(path).pale } as CSSProperties}><Link to={to}><PageIcon path={path} /><span><b>{n}</b> {what}<small>{note}</small></span></Link></li>
  const close = (on: boolean) => { setClosed(on); keep(on ? me.staffId : null) }

  return (
    <Page title={`Hello, ${me.name.split(' ')[0]}`} note={new Date().toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
      action={closed && <button onClick={() => close(false)}>{setup ? 'Show setup steps' : 'Show where to start'}</button>}>
      <ul className="stats">
        {batches.data && stat('/sections', running.length, running.length === 1 ? 'section' : 'sections', me.access.batches === 'own' ? 'You teach here' : 'This year')}
        {batches.data && me.access.students !== 'none' && stat('/students', students, students === 1 ? 'student' : 'students', 'In these sections')}
        {staff.data && stat('/staff', working, working === 1 ? 'staff member' : 'staff members', 'Working now')}
        {reviews.data?.total > 0 && stat('/admissions', reviews.data.total, 'to review', reviews.data.total === 1 ? 'A parent sent details' : 'Parents sent details', '/students?state=review')}
        {late > 0 && stat('/fees-due', rupees(late), 'past due', 'Fees not paid in time')}
        {next && stat('/holidays', new Date(`${next.from_date}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }), next.reason, 'Next holiday')}
      </ul>
      {ending && students > 0 && <p className="notice">{year.name} {year.ends_on < today() ? 'ended' : 'ends'} on {day(year.ends_on)}. <Link to="/promote">Review who goes to which class next year</Link>{year.ends_on < today() && <>, then <Link to="/school/years">start the next year</Link></>}</p>}
      {!closed && (!setup || steps) && <QuickGuide steps={steps} onClose={() => close(true)} />}
      {open.length > 0 && (
        <section><h2>Attendance not taken today</h2>
          <p className="hint">Choose a section to take it now.</p>
          <ul className="todo">{open.map((x: any) => <li key={x.id}><Link to={`/attendance?batch=${x.id}`}>{x.section}</Link></li>)}</ul>
        </section>
      )}
      <section><h2>Quick actions</h2>
        <ul className="tiles">{menu.filter((g) => !['As a parent', 'Platform'].includes(g.label)).flatMap((g) => g.items).filter((i) => i.to !== '/').map((i) => (
          <li key={i.to}><Link to={i.to}><PageIcon path={i.to} /><span><b>{i.label}</b><small>{i.does}</small></span></Link></li>
        ))}</ul>
      </section>
    </Page>
  )
}

/** What most people open first, in this order. */
const DAILY = ['/attendance', '/fees-due', '/accounts', '/transport', '/bus', '/exams', '/diary', '/timetable']

/** The office sees what to set up next. Everyone else sees where to start. */
function QuickGuide({ steps, onClose }: { steps?: Step[]; onClose: () => void }) {
  const { me } = useMe()
  const pages = useContext(MenuContext).flatMap((g) => g.items)
  const next = steps?.find((s) => !s.done)
  const done = steps?.filter((s) => s.done).length ?? 0
  return (
    <section className="quick"><h2>{steps ? 'Set up your school' : 'Where to start'}</h2>
      <button className="icon" aria-label="Close this box" onClick={onClose}><X /></button>
      {steps ? <>
        <p><progress max={steps.length} value={done} aria-label="Setup" /> {done} of {steps.length} done</p>
        {next ? <div className="next"><p><small>What next</small><b>{next.label}</b>{next.why}</p><Link className="button main" to={next.to}>Do this now</Link></div> : <p>Your school is set up. The guide shows how to do each task.</p>}
        <details><summary>See all steps</summary>
          <ol className="steps">{steps.map((s) => <li key={s.label} className={s.done ? 'done' : ''}>{s.done ? <span>✓ {s.label}</span> : <Link to={s.to}><b>{s.label}</b><small>{s.why}</small></Link>}</li>)}</ol>
        </details>
      </> : <>
        <p>Good places to start:</p>
        <ul className="steps">{DAILY.flatMap((to) => pages.filter((p) => p.to === to)).slice(0, 4).map((p) => <li key={p.to}><Link to={p.to}><b>{p.label}</b><small>{p.does}</small></Link></li>)}</ul>
      </>}
      <p className="after"><a href={guideUrl(me)} target="_blank" rel="noreferrer">Open the user guide</a></p>
    </section>
  )
}
