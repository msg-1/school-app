import { ArrowRightLeft, Award, Banknote, Bell, BookMarked, BookOpen, Bus, CalendarCheck, CalendarDays, CalendarRange, ClipboardList, FilePenLine, GraduationCap, HandCoins, House, KeyRound, LifeBuoy, LogOut, Menu, MessageSquare, Network, ReceiptIndianRupee, Route as RouteIcon, School, ScrollText, Settings, UserCheck, UserPlus, Users, UsersRound } from 'lucide-react'
import { type CSSProperties, useCallback, useEffect, useRef, useState } from 'react'
import { BrowserRouter, Navigate, NavLink, Route, Routes, useLocation, useSearchParams } from 'react-router'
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
import { Student } from './pages/Student'
import { StudentFees } from './pages/StudentFees'
import { Students } from './pages/Students'
import { SubjectSyllabus, Syllabus } from './pages/Syllabus'
import { NewTest, TestResults, Tests } from './pages/Tests'
import { Timetable } from './pages/Timetable'
import { RoutePage, Transport } from './pages/Transport'
import { UpdateLink } from './pages/UpdateLink'
import { MeContext, Problem, ToastArea, useMe } from './ui'

type Item = { to: string; label: string; icon: typeof House; show: (me: Me) => boolean; page: () => React.ReactNode }
const can = (area: Area) => (me: Me) => me.access[area] !== 'none'
/** People with "own" access see only their own sections, so whole-school pages are left out for them. */
const canAll = (area: Area) => (me: Me) => ['view', 'edit'].includes(me.access[area])
const usesModule = (module: string) => (me: Me) => me.school!.modules.includes(module)

/** Drivers and attendants start on their bus. The dashboard has nothing for them. */
const onlyBus = (me: Me) => me.access.transport === 'own' && me.access.batches === 'none'

/** The side menu. A group with nothing to show is left out. */
const GROUPS: { label: string; items: Item[] }[] = [
  { label: 'Daily', items: [
    { to: '/', label: 'Dashboard', icon: House, show: (me) => me.roles.length > 0 && !onlyBus(me), page: Home },
    { to: '/sections', label: 'Sections', icon: ClipboardList, show: can('batches'), page: Sections },
    { to: '/students', label: 'Students', icon: UsersRound, show: can('students'), page: Students },
    { to: '/admissions', label: 'Admissions', icon: UserPlus, show: (me) => ['own', 'edit'].includes(me.access.students), page: Admissions },
    { to: '/attendance', label: 'Attendance', icon: CalendarCheck, show: can('attendance'), page: Attendance },
    { to: '/attendance-summary', label: 'Attendance summary', icon: ScrollText, show: can('attendance'), page: AttendanceSummary },
    { to: '/tests', label: 'Tests', icon: FilePenLine, show: can('tests'), page: Tests },
    { to: '/exams', label: 'Exams and report cards', icon: Award, show: can('exams'), page: Exams },
    { to: '/diary', label: 'Diary', icon: MessageSquare, show: can('diary'), page: Diary },
    { to: '/timetable', label: 'Timetable', icon: CalendarRange, show: can('timetable'), page: Timetable },
  ] },
  { label: 'Finance and transport', items: [
    { to: '/accounts', label: 'Accounts', icon: Banknote, show: can('accounts'), page: Accounts },
    { to: '/fees-due', label: 'Fees due', icon: HandCoins, show: can('fees'), page: FeesDue },
    { to: '/fees', label: 'Fee structures', icon: ReceiptIndianRupee, show: can('fees'), page: Fees },
    { to: '/bus', label: 'My bus', icon: Bus, show: (me) => me.access.transport === 'own', page: Buses },
    { to: '/bus', label: 'Buses today', icon: Bus, show: canAll('transport'), page: Buses },
    { to: '/transport', label: 'Transport', icon: RouteIcon, show: canAll('transport'), page: Transport },
  ] },
  { label: 'Staff and alumni', items: [
    { to: '/staff', label: 'Staff', icon: Users, show: can('staff'), page: Staff },
    { to: '/staff-attendance', label: 'Staff attendance', icon: UserCheck, show: can('staff_attendance'), page: StaffAttendance },
    { to: '/alumni', label: 'Alumni', icon: GraduationCap, show: canAll('students'), page: Alumni },
  ] },
  { label: 'Setup and academics', items: [
    { to: '/holidays', label: 'Holidays', icon: CalendarDays, show: can('holidays'), page: Holidays },
    { to: '/syllabus', label: 'Syllabus', icon: BookMarked, show: can('tests'), page: Syllabus },
    { to: '/structure', label: 'Academic structure', icon: Network, show: can('school'), page: Structure },
    { to: '/classes', label: 'Classes and subjects', icon: BookOpen, show: can('school'), page: Classes },
    { to: '/school', label: 'School details', icon: School, show: can('school'), page: SchoolDetails },
    { to: '/settings', label: 'Admin settings', icon: Settings, show: can('settings'), page: SettingsPage },
    { to: '/audit', label: 'Audit log', icon: ScrollText, show: can('audit'), page: Audit },
  ] },
]
const PARENT: Item[] = [
  { to: '/my', label: 'My children', icon: House, show: () => true, page: ParentHome },
  { to: '/my/attendance', label: 'Attendance and leave', icon: CalendarCheck, show: usesModule('attendance'), page: ChildAttendance },
  { to: '/my/diary', label: 'Diary', icon: MessageSquare, show: usesModule('diary'), page: ChildDiary },
  { to: '/my/tests', label: 'Tests', icon: FilePenLine, show: usesModule('tests'), page: ChildTests },
  { to: '/my/reports', label: 'Report cards', icon: Award, show: usesModule('exams'), page: ChildReports },
  { to: '/my/fees', label: 'Fees and receipts', icon: ReceiptIndianRupee, show: usesModule('fees'), page: ChildFees },
  { to: '/my/bus', label: 'My bus', icon: Bus, show: usesModule('transport'), page: ChildBus },
  { to: '/my/timetable', label: 'Timetable', icon: CalendarRange, show: usesModule('timetable'), page: ChildTimetable },
  { to: '/my/holidays', label: 'Holidays', icon: CalendarDays, show: () => true, page: ChildHolidays },
  { to: '/my/details', label: 'Admission details', icon: ScrollText, show: () => true, page: ChildDetails },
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
  const groups = [
    ...(me.isPlatformOwner ? [{ label: 'Platform', items: [{ to: '/platform', label: 'Schools', icon: School, show: () => true, page: Platform }] }] : []),
    ...(me.school ? GROUPS : []),
    ...(me.children.length ? [{ label: me.roles.length ? 'As a parent' : '', items: PARENT }] : []),
  ].map((g) => ({ ...g, items: g.items.filter((i) => i.show(me)) })).filter((g) => g.items.length)
  const start = groups[0]?.items[0]?.to
  // Parents with several children stay on the same child from page to page.
  const child = params.get('child')
  return (
    <div className="shell" style={{ '--school': me.school?.colour ?? '#1f3a6e' } as CSSProperties}>
      <aside className={open ? 'open' : ''}>
        <button className="menu-button" aria-expanded={open} aria-controls="menu" onClick={() => setOpen(!open)}><Menu /><span>Menu</span></button>
        <p className="school-name">{me.school?.name ?? 'Platform'}</p>
        {me.school && <NavLink className="bell" to="/alerts" aria-label={me.unread ? `Alerts, ${me.unread} new` : 'Alerts'}><Bell />{me.unread > 0 && <b>{me.unread > 99 ? '99+' : me.unread}</b>}</NavLink>}
        <nav id="menu">
          {groups.map((g) => (
            <section key={g.label} aria-label={g.label || undefined}>
              {g.label && <h2>{g.label}</h2>}
              {g.items.map((m) => <NavLink key={m.to} to={m.to.startsWith('/my') && child ? `${m.to}?child=${child}` : m.to} end={['/', '/my'].includes(m.to)}><m.icon />{m.label}</NavLink>)}
            </section>
          ))}
          <section className="person">
            <p><b>{me.name}</b><br />{me.roles.map((r) => ROLE_NAMES[r]).join(', ') || (me.isPlatformOwner ? 'Platform owner' : '')}</p>
            {me.school && <NavLink to={`/guide#${pathname}`}><LifeBuoy />User guide</NavLink>}
            {me.schools.length > 1 && <NavLink to="/choose-school"><ArrowRightLeft />Change school</NavLink>}
            <NavLink to="/password"><KeyRound />Change password</NavLink>
            <button onClick={() => api('POST', '/auth/logout').finally(() => location.assign('/'))}><LogOut />Log out</button>
          </section>
        </nav>
      </aside>
      <main>
        <Routes>
          {groups.flatMap((g) => g.items).map((m) => <Route key={m.to} path={m.to} element={<m.page />} />)}
          {can('students')(me) && <Route path="/students/:id" element={<Student />} />}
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
        </Routes>
      </main>
    </div>
  )
}
