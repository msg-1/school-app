import { ArrowRightLeft, Award, Banknote, Bell, BookMarked, BookOpen, Bus, CalendarCheck, CalendarDays, CalendarRange, ChevronDown, CircleUser, ClipboardList, ExternalLink, FilePenLine, GraduationCap, HandCoins, House, KeyRound, LifeBuoy, LogOut, Menu, MessageSquare, Network, ReceiptIndianRupee, Route as RouteIcon, School, ScrollText, Settings, UserCheck, UserPlus, Users, UsersRound } from 'lucide-react'
import { type CSSProperties, useCallback, useEffect, useRef, useState } from 'react'
import { BrowserRouter, Link, Navigate, NavLink, Route, Routes, useLocation, useSearchParams } from 'react-router'
import { api, ApiError, type Area, type Me, ROLE_NAMES } from './api'
import { Accounts } from './pages/Accounts'
import { Admissions } from './pages/Admissions'
import { Alerts } from './pages/Alerts'
import { Alumni } from './pages/Alumni'
import { Attendance } from './pages/Attendance'
import { AttendanceSummary } from './pages/AttendanceSummary'
import { Audit } from './pages/Audit'
import { Buses, ChildBus, Trip } from './pages/Bus'
import { ChangePassword, ChooseSchool, Login } from './pages/Login'
import { ChildReports, ChildTest, ChildTests } from './pages/ChildLearning'
import { Classes } from './pages/Classes'
import { Diary } from './pages/Diary'
import { Exam, Exams } from './pages/Exams'
import { Fees, SectionFees } from './pages/Fees'
import { FeesDue } from './pages/FeesDue'
import { Guide } from './pages/Guide'
import { Holidays } from './pages/Holidays'
import { Home } from './pages/Home'
import { Marks } from './pages/Marks'
import { ChildAttendance, ChildDetails, ChildDiary, ChildFees, ChildHolidays, ChildTimetable, ParentHome } from './pages/Parent'
import { Platform } from './pages/Platform'
import { Promote } from './pages/Promote'
import { Receipt } from './pages/Receipt'
import { PrintReports, Reports, StudentReports } from './pages/Reports'
import { SchoolDetails } from './pages/SchoolDetails'
import { Sections } from './pages/Sections'
import { SettingsPage } from './pages/Settings'
import { Staff } from './pages/Staff'
import { StaffAttendance } from './pages/StaffAttendance'
import { Structure } from './pages/Structure'
import { StudentFees } from './pages/StudentFees'
import { Students } from './pages/Students'
import { SubjectSyllabus, Syllabus } from './pages/Syllabus'
import { NewTest, TestResults, Tests } from './pages/Tests'
import { Timetable } from './pages/Timetable'
import { RoutePage, Transport } from './pages/Transport'
import { UpdateLink } from './pages/UpdateLink'
import { MeContext, MenuContext, Problem, ToastArea, useMe } from './ui'

/** `at` is the address when a page also shows one record, such as /students/123. */
type Item = { to: string; at?: string; label: string; does: string; icon: typeof House; show: (me: Me) => boolean; page: () => React.ReactNode }
const can = (area: Area) => (me: Me) => me.access[area] !== 'none'
/** People with "own" access see only their own sections, so whole-school pages are left out for them. */
const canAll = (area: Area) => (me: Me) => ['view', 'edit'].includes(me.access[area])
const usesModule = (module: string) => (me: Me) => me.school!.modules.includes(module)

/** Drivers and attendants start on their bus. The dashboard has nothing for them. */
const onlyBus = (me: Me) => me.access.transport === 'own' && me.access.batches === 'none'

/** The side menu. A group with nothing to show is left out. */
const GROUPS: { label: string; items: Item[] }[] = [
  { label: 'Daily', items: [
    { to: '/', label: 'Dashboard', does: 'Today at a glance', icon: House, show: (me) => me.roles.length > 0 && !onlyBus(me), page: Home },
    { to: '/sections', label: 'Sections', does: 'Classrooms, subject teachers, fees and students', icon: ClipboardList, show: can('batches'), page: Sections, at: '/sections/:id?' },
    { to: '/students', label: 'Students', does: 'Find a student, see and change everything about them', icon: UsersRound, show: can('students'), page: Students, at: '/students/:id?' },
    { to: '/admissions', label: 'Admissions', does: 'Admit one student or a whole class', icon: UserPlus, show: (me) => ['own', 'edit'].includes(me.access.students), page: Admissions },
    { to: '/attendance', label: 'Attendance', does: 'Take attendance and see the month', icon: CalendarCheck, show: can('attendance'), page: Attendance },
    { to: '/attendance-summary', label: 'Attendance summary', does: 'Every section on one day', icon: ScrollText, show: can('attendance'), page: AttendanceSummary },
    { to: '/tests', label: 'Tests', does: 'Give online tests and see scores', icon: FilePenLine, show: can('tests'), page: Tests },
    { to: '/exams', label: 'Exams and report cards', does: 'Enter marks and publish report cards', icon: Award, show: can('exams'), page: Exams },
    { to: '/diary', label: 'Diary', does: 'Write to parents and read replies', icon: MessageSquare, show: can('diary'), page: Diary },
    { to: '/timetable', label: 'Timetable', does: 'Periods, subjects and teachers for the week', icon: CalendarRange, show: can('timetable'), page: Timetable },
  ] },
  { label: 'Finance and transport', items: [
    { to: '/accounts', label: 'Accounts', does: 'Payments, expenses, salaries and the balance', icon: Banknote, show: can('accounts'), page: Accounts },
    { to: '/fees-due', label: 'Fees due', does: 'Who is late, and remind them', icon: HandCoins, show: can('fees'), page: FeesDue },
    { to: '/fees', label: 'Fee structures', does: 'What each section pays, and when', icon: ReceiptIndianRupee, show: can('fees'), page: Fees },
    { to: '/bus', label: 'My bus', does: 'Start a trip and mark stops', icon: Bus, show: (me) => me.access.transport === 'own', page: Buses },
    { to: '/bus', label: 'Buses today', does: 'Where each bus is now', icon: Bus, show: canAll('transport'), page: Buses },
    { to: '/transport', label: 'Transport', does: 'Routes, stops, buses and who uses them', icon: RouteIcon, show: canAll('transport'), page: Transport },
  ] },
  { label: 'Staff and alumni', items: [
    { to: '/staff', label: 'Staff', does: 'Add staff, give roles and reset passwords', icon: Users, show: can('staff'), page: Staff },
    { to: '/staff-attendance', label: 'Staff attendance', does: 'Mark staff present, absent or on leave', icon: UserCheck, show: can('staff_attendance'), page: StaffAttendance },
    { to: '/alumni', label: 'Alumni', does: 'Students who have left', icon: GraduationCap, show: canAll('students'), page: Alumni },
  ] },
  { label: 'Setup and academics', items: [
    { to: '/holidays', label: 'Holidays', does: 'Days the school is closed', icon: CalendarDays, show: can('holidays'), page: Holidays },
    { to: '/syllabus', label: 'Syllabus', does: 'Chapters and the question bank', icon: BookMarked, show: can('tests'), page: Syllabus },
    { to: '/structure', label: 'Academic structure', does: 'Boards, classes and sections as one tree', icon: Network, show: can('school'), page: Structure },
    { to: '/classes', label: 'Classes and subjects', does: 'Boards, classes and the subjects they study', icon: BookOpen, show: can('school'), page: Classes },
    { to: '/school', label: 'School details', does: 'Name, address and school years', icon: School, show: can('school'), page: SchoolDetails },
    { to: '/settings', label: 'Admin settings', does: 'Rules, roles, grades and colours', icon: Settings, show: can('settings'), page: SettingsPage },
    { to: '/audit', label: 'Audit log', does: 'Who changed what, and when', icon: ScrollText, show: can('audit'), page: Audit },
  ] },
]
const PARENT: Item[] = [
  { to: '/my', label: 'My children', does: '', icon: House, show: () => true, page: ParentHome },
  { to: '/my/attendance', label: 'Attendance and leave', does: '', icon: CalendarCheck, show: usesModule('attendance'), page: ChildAttendance },
  { to: '/my/diary', label: 'Diary', does: '', icon: MessageSquare, show: usesModule('diary'), page: ChildDiary },
  { to: '/my/tests', label: 'Tests', does: '', icon: FilePenLine, show: usesModule('tests'), page: ChildTests },
  { to: '/my/reports', label: 'Report cards', does: '', icon: Award, show: usesModule('exams'), page: ChildReports },
  { to: '/my/fees', label: 'Fees and receipts', does: '', icon: ReceiptIndianRupee, show: usesModule('fees'), page: ChildFees },
  { to: '/my/bus', label: 'My bus', does: '', icon: Bus, show: usesModule('transport'), page: ChildBus },
  { to: '/my/timetable', label: 'Timetable', does: '', icon: CalendarRange, show: usesModule('timetable'), page: ChildTimetable },
  { to: '/my/holidays', label: 'Holidays', does: '', icon: CalendarDays, show: () => true, page: ChildHolidays },
  { to: '/my/details', label: 'Admission details', does: '', icon: ScrollText, show: () => true, page: ChildDetails },
]

export function App() {
  const [me, setMe] = useState<Me | null>()
  const [error, setError] = useState<ApiError>()
  const known = useRef(false)
  const reload = useCallback(async () => {
    try {
      setMe(await api<Me>('GET', '/auth/me'))
      setError(undefined)
      known.current = true
    } catch (e) {
      if ((e as ApiError).status === 401) setMe(null)
      // A lost connection must not take away the page someone is typing in.
      else if (!known.current) setError(e as ApiError)
    }
  }, [])
  const link = location.pathname.match(/^\/update\/([\w-]+)$/)?.[1]
  useEffect(() => {
    if (link) return
    void reload()
    // Coming back to the tab refreshes the number of new alerts.
    const events = ['session-changed', 'focus']
    for (const e of events) window.addEventListener(e, reload)
    return () => { for (const e of events) window.removeEventListener(e, reload) }
  }, [reload, link])

  if (link) return <UpdateLink token={link} />
  if (error) return <main className="alone"><Problem error={error} /><button onClick={reload}>Try again</button></main>
  if (me === undefined) return null
  if (!me) return <Login onDone={reload} />
  return (
    <MeContext value={{ me, reload }}>
      <ToastArea>
        <BrowserRouter>
          {me.mustChangePassword ? <main className="alone"><ChangePassword first /></main>
            : !me.school && me.schools.length ? <ChooseSchool />
            : <Shell />}
        </BrowserRouter>
      </ToastArea>
    </MeContext>
  )
}

function Shell() {
  const { me } = useMe()
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  useEffect(() => { setOpen(false); window.scrollTo(0, 0) }, [pathname])
  const [params] = useSearchParams()
  const groups: { label: string; items: Item[] }[] = [
    ...(me.isPlatformOwner ? [{ label: 'Platform', items: [{ to: '/platform', label: 'Schools', does: 'Schools on this install', icon: School, show: () => true, page: Platform }] }] : []),
    ...(me.school ? GROUPS : []),
    ...(me.children.length ? [{ label: me.roles.length ? 'As a parent' : '', items: PARENT }] : []),
  ].map((g) => ({ ...g, items: g.items.filter((i) => i.show(me)) })).filter((g) => g.items.length)
  const start = groups[0]?.items[0]?.to
  // Parents with several children stay on the same child from page to page.
  const child = params.get('child')
  return (
    <div className="shell" style={{ '--school': me.school?.colour ?? '#1f3a6e' } as CSSProperties}>
      <header className="top">
        <button className="menu-button" aria-expanded={open} aria-controls="menu" aria-label="Menu" onClick={() => setOpen(!open)}><Menu /></button>
        <p className="school-name">{me.school?.name ?? 'Platform'}</p>
        {me.school && <a className="help" href={`/guide#${pathname}`} target="_blank" rel="noreferrer" aria-label="User guide, opens in a new tab"><LifeBuoy /><span>Guide</span><ExternalLink /></a>}
        {me.school && <NavLink className="bell" to="/alerts" aria-label={me.unread ? `Alerts, ${me.unread} new` : 'Alerts'}><Bell />{me.unread > 0 && <b>{me.unread > 99 ? '99+' : me.unread}</b>}</NavLink>}
        <button className="me" popoverTarget="me" aria-label={`${me.name}, your account`}><CircleUser /><span>{me.name}</span><ChevronDown /></button>
        <div id="me" popover="auto" className="me-menu" onClick={(e) => e.currentTarget.hidePopover()}>
          <p><b>{me.name}</b><small className="under">{me.roles.map((r) => ROLE_NAMES[r]).join(', ') || (me.isPlatformOwner ? 'Platform owner' : 'Parent')}</small></p>
          {me.schools.length > 1 && <Link to="/choose-school"><ArrowRightLeft />Change school</Link>}
          <Link to="/password"><KeyRound />Change password</Link>
          <button onClick={() => api('POST', '/auth/logout').finally(() => location.assign('/'))}><LogOut />Log out</button>
        </div>
      </header>
      <aside className={open ? 'open' : ''}>
        <nav id="menu">
          {groups.map((g) => (
            <section key={g.label} aria-label={g.label || undefined}>
              {g.label && <h2>{g.label}</h2>}
              {g.items.map((m) => <NavLink key={m.to} to={m.to.startsWith('/my') && child ? `${m.to}?child=${child}` : m.to} end={['/', '/my'].includes(m.to)}><m.icon />{m.label}</NavLink>)}
            </section>
          ))}
        </nav>
      </aside>
      <main>
        <MenuContext value={groups}><Routes>
          {groups.flatMap((g) => g.items).map((m) => <Route key={m.to} path={m.at ?? m.to} element={<m.page />} />)}
          {can('tests')(me) && <Route path="/syllabus/:subject" element={<SubjectSyllabus />} />}
          {can('tests')(me) && <Route path="/tests/new" element={<NewTest />} />}
          {can('tests')(me) && <Route path="/tests/:id" element={<TestResults />} />}
          {can('exams')(me) && <Route path="/exams/:id" element={<Exam />} />}
          {can('exams')(me) && <Route path="/exams/papers/:id" element={<Marks />} />}
          {can('exams')(me) && <Route path="/reports" element={<Reports />} />}
          {can('exams')(me) && <Route path="/reports/print" element={<PrintReports />} />}
          {can('exams')(me) && <Route path="/students/:id/reports" element={<StudentReports />} />}
          {me.children.length > 0 && <Route path="/my/tests/:id" element={<ChildTest />} />}
          {can('fees')(me) && <Route path="/fees/:batch" element={<SectionFees />} />}
          {can('fees')(me) && <Route path="/students/:id/fees" element={<StudentFees />} />}
          {can('fees')(me) && <Route path="/receipts/:id" element={<Receipt />} />}
          {can('transport')(me) && <Route path="/bus/:id" element={<Trip />} />}
          {canAll('transport')(me) && <Route path="/transport/routes/:id" element={<RoutePage />} />}
          {me.access.batches === 'edit' && <Route path="/promote" element={<Promote />} />}
          {me.children.length > 0 && <Route path="/my/receipts/:id" element={<Receipt mine />} />}
          {me.school && <Route path="/alerts" element={<Alerts />} />}
          {me.school && <Route path="/guide" element={<Guide />} />}
          <Route path="/password" element={<ChangePassword />} />
          <Route path="/choose-school" element={<ChooseSchool />} />
          <Route path="*" element={start ? <Navigate to={start} replace /> : <p className="empty">Nothing is open to you here yet. Ask your school office.</p>} />
        </Routes></MenuContext>
      </main>
    </div>
  )
}
