import { ArrowRightLeft, Bell, ChevronDown, CircleUser, BookOpen, Compass, ExternalLink, KeyRound, LifeBuoy, LogOut, Menu, PanelLeftClose, PanelLeftOpen, ShieldCheck, Smartphone } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { BrowserRouter, Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router'
import { api, showSchool, ApiError, type Area, type Me, moment, ROLE_NAMES } from './api'
import { Accounts } from './pages/Accounts'
import { Admissions } from './pages/Admissions'
import { Alerts } from './pages/Alerts'
import { Alumni } from './pages/Alumni'
import { Attendance } from './pages/Attendance'
import { AttendanceSummary } from './pages/AttendanceSummary'
import { Audit } from './pages/Audit'
import { Buses, ChildBus } from './pages/Bus'
import { INSTALL, isOnPhone, OnPhone } from './OnPhone'
import { ChangePassword, ChooseSchool, Login, SecondStep } from './pages/Login'
import { ChildReports, ChildTest, ChildTests } from './pages/ChildLearning'
import { Classes } from './pages/Classes'
import { Diary } from './pages/Diary'
import { Exams } from './pages/Exams'
import { Fees } from './pages/Fees'
import { FeesDue } from './pages/FeesDue'
import { Holidays } from './pages/Holidays'
import { Home } from './pages/Home'
import { Marks } from './pages/Marks'
import { ChildAttendance, ChildDetails, ChildDiary, ChildFees, ChildHolidays, ChildLogin, ChildTimetable, ParentHome } from './pages/Parent'
import { Platform } from './pages/Platform'
import { Enquiries } from './pages/Enquiries'
import { Problems, ReportProblem } from './pages/Problems'
import { ResetPassword } from './pages/ResetPassword'
import { Promote } from './pages/Promote'
import { Payslip, Payslips } from './pages/Payslips'
import { Receipt } from './pages/Receipt'
import { PrintReports, Reports, StudentReports } from './pages/Reports'
import { SchoolDetails } from './pages/SchoolDetails'
import { Sections } from './pages/Sections'
import { Staff } from './pages/Staff'
import { StaffAttendance } from './pages/StaffAttendance'
import { Structure } from './pages/Structure'
import { StudentFees } from './pages/StudentFees'
import { Students } from './pages/Students'
import { Syllabus } from './pages/Syllabus'
import { Tests } from './pages/Tests'
import { Timetable } from './pages/Timetable'
import { Transport } from './pages/Transport'
import { UpdateLink } from './pages/UpdateLink'
import { Crash } from './Crash'
import { applyTheme } from './theme'
import { guideUrl } from './guide'
import { Tour, tourFor } from './Tour'
import { MeContext, MenuContext, PageIcon, Problem, ToastArea, useMe } from './ui'

/** The icon and colour of each page are in `theme.ts`. `at` is the address when a page also shows one record, such as /students/123. */
type Item = { to: string; at?: string; label: string; does: string; show: (me: Me) => boolean; page: () => React.ReactNode }
const can = (area: Area) => (me: Me) => me.access[area] !== 'none'
/** People with "own" access see only their own sections, so whole-school pages are left out for them. */
const canAll = (area: Area) => (me: Me) => ['view', 'edit'].includes(me.access[area])
const usesModule = (module: string) => (me: Me) => me.school!.modules.includes(module)

/** Drivers and attendants start on their bus. The dashboard has nothing for them. */
const onlyBus = (me: Me) => me.access.transport === 'own' && me.access.batches === 'none'

/** The side menu. A group with nothing to show is left out. The tour says what `about` says. */
type Group = { label: string; about: string; items: Item[] }
const GROUPS: Group[] = [
  { label: 'Daily', about: 'The work of every day. Most people stay in this part.', items: [
    { to: '/', label: 'Dashboard', does: 'Today at a glance', show: (me) => me.roles.length > 0 && !onlyBus(me), page: Home },
    { to: '/sections', label: 'Sections', does: 'Classrooms, subject teachers, fees and students', show: can('batches'), page: Sections, at: '/sections/:id?' },
    { to: '/students', label: 'Students', does: 'Find a student, see and change everything about them', show: can('students'), page: Students, at: '/students/:id?' },
    { to: '/admissions', label: 'Admissions', does: 'Admit one student or a whole class', show: (me) => ['own', 'edit'].includes(me.access.students), page: Admissions },
    { to: '/attendance', label: 'Attendance', does: 'Take attendance and see the month', show: can('attendance'), page: Attendance },
    { to: '/attendance-summary', label: 'Attendance summary', does: 'Every section on one day', show: can('attendance'), page: AttendanceSummary },
    { to: '/tests', label: 'Tests', does: 'Give online tests and see scores', show: can('tests'), page: Tests, at: '/tests/:id?' },
    { to: '/exams', label: 'Exams and report cards', does: 'Enter marks and publish report cards', show: can('exams'), page: Exams, at: '/exams/:id?' },
    { to: '/diary', label: 'Diary', does: 'Write to parents and students, and read replies', show: can('diary'), page: Diary },
    { to: '/timetable', label: 'Timetable', does: 'Periods, subjects and teachers for the week', show: can('timetable'), page: Timetable },
  ] },
  { label: 'Finance and transport', about: 'Everything about money and buses.', items: [
    { to: '/accounts', label: 'Accounts', does: 'Payments, expenses, salaries and the balance', show: can('accounts'), page: Accounts },
    { to: '/fees-due', label: 'Fees due', does: 'Who is late, and remind them', show: can('fees'), page: FeesDue, at: '/fees-due/:id?' },
    { to: '/fees', label: 'Fee structures', does: 'What each section pays, and when', show: can('fees'), page: Fees, at: '/fees/:id?' },
    { to: '/bus', label: 'My bus', does: 'Start a trip and mark stops', show: (me) => me.access.transport === 'own', page: Buses, at: '/bus/:id?' },
    { to: '/bus', label: 'Buses today', does: 'Where each bus is now', show: canAll('transport'), page: Buses, at: '/bus/:id?' },
    { to: '/transport', label: 'Transport', does: 'Routes, stops, buses and who uses them', show: canAll('transport'), page: Transport, at: '/transport/:tab?/:id?' },
  ] },
  { label: 'Staff and alumni', about: 'The people who work here, and the students who have left.', items: [
    { to: '/staff', label: 'Staff', does: 'Add staff, give roles and reset passwords', show: can('staff'), page: Staff, at: '/staff/:id?' },
    { to: '/staff-attendance', label: 'Staff attendance', does: 'Mark staff present, absent or on leave', show: can('staff_attendance'), page: StaffAttendance },
    { to: '/payslips', label: 'My payslips', does: 'What the school paid you each month', show: (me) => !!me.staffId && usesModule('fees')(me), page: Payslips },
    { to: '/alumni', label: 'Alumni', does: 'Students who have left', show: canAll('students'), page: Alumni, at: '/alumni/:id?' },
  ] },
  { label: 'Setup and academics', about: 'How your school is set up. You need this mostly at the start of a year.', items: [
    { to: '/holidays', label: 'Holidays', does: 'Days the school is closed', show: can('holidays'), page: Holidays },
    { to: '/syllabus', label: 'Syllabus', does: 'Chapters and the question bank', show: can('tests'), page: Syllabus, at: '/syllabus/:id?' },
    { to: '/structure', label: 'Academic structure', does: 'Boards, classes, subjects and sections in one place', show: can('school'), page: Structure },
    { to: '/classes', label: 'Classes and subjects', does: 'Each class and the subjects it studies', show: can('school'), page: Classes, at: '/classes/:id?' },
    { to: '/school', label: 'School settings', does: 'Details, boards, rules and who can do what', show: (me) => me.access.school !== 'none' || me.access.settings !== 'none', page: SchoolDetails, at: '/school/:id?' },
    { to: '/audit', label: 'Audit log', does: 'Who changed what, and when', show: can('audit'), page: Audit },
  ] },
]
const parentOnly = (me: Me) => !me.isStudent
const PARENT: Item[] = [
  { to: '/my', label: 'My children', does: '', show: () => true, page: ParentHome },
  { to: '/my/attendance', label: 'Attendance and leave', does: '', show: usesModule('attendance'), page: ChildAttendance },
  { to: '/my/diary', label: 'Diary', does: '', show: usesModule('diary'), page: ChildDiary },
  { to: '/my/tests', label: 'Tests', does: '', show: usesModule('tests'), page: ChildTests },
  { to: '/my/reports', label: 'Report cards', does: '', show: usesModule('exams'), page: ChildReports },
  { to: '/my/fees', label: 'Fees and receipts', does: '', show: (me) => parentOnly(me) && usesModule('fees')(me), page: ChildFees },
  { to: '/my/bus', label: 'My bus', does: '', show: usesModule('transport'), page: ChildBus },
  { to: '/my/timetable', label: 'Timetable', does: '', show: usesModule('timetable'), page: ChildTimetable },
  { to: '/my/holidays', label: 'Holidays', does: '', show: () => true, page: ChildHolidays },
  { to: '/my/details', label: 'Admission details', does: '', show: parentOnly, page: ChildDetails },
  { to: '/my/login', label: 'Student login', does: '', show: parentOnly, page: ChildLogin },
]

/** Students read the same pages about themselves. */
const STUDENT_LABELS: Record<string, string> = { '/my': 'My page', '/my/attendance': 'Attendance' }

/** Tells the public website, which shares this address, that this person already uses the app. Its guides then hide Contact us and Book a live demo. */
const member = (yes: boolean) => { try { yes ? localStorage.setItem('member', 'yes') : localStorage.removeItem('member') } catch { /* storage is off */ } }

export function App() {
  const [me, setMe] = useState<Me | null>()
  const [error, setError] = useState<ApiError>()
  const known = useRef(false)
  const reload = useCallback(async () => {
    try {
      const now = await api<Me>('GET', '/auth/me')
      showSchool(now.school?.id ?? '')
      setMe(now)
      member(true)
      setError(undefined)
      known.current = true
    } catch (e) {
      if ((e as ApiError).status === 401) { setMe(null); member(false) }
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
  if (!me) return <Login onDone={reload} ended={known.current} />
  return (
    <MeContext value={{ me, reload }}>
      <ToastArea>
        <BrowserRouter>
          {me.mustChangePassword ? <main className="alone"><ChangePassword first /></main>
            : !me.school && me.schools.length ? <ChooseSchool />
            : <Shell key={me.school?.id} />}
        </BrowserRouter>
      </ToastArea>
    </MeContext>
  )
}

const MINI = 'small-menu'
// Storage can be switched off in a browser. The menu then starts at full size each time.
const wasMini = () => { try { return localStorage.getItem(MINI) === 'yes' } catch { return false } }

function Shell() {
  const { me, reload } = useMe()
  const [open, setOpen] = useState(false)
  const [mini, setMini] = useState(wasMini)
  const [reporting, setReporting] = useState(false)
  const resize = () => { setMini(!mini); try { localStorage.setItem(MINI, mini ? 'no' : 'yes') } catch { /* see above */ } }
  const { pathname } = useLocation()
  useLayoutEffect(() => applyTheme(me.school), [me.school])
  useEffect(() => { setOpen(false); window.scrollTo(0, 0) }, [pathname])
  const [params] = useSearchParams()
  const groups: Group[] = [
    ...(me.isPlatformOwner ? [{ label: 'Platform', about: 'All schools, and what waits for you.', items: [{ to: '/platform', at: '/platform/:id?', label: 'Schools', does: 'Every school, and how to open one', show: () => true, page: Platform }, { to: '/enquiries', label: 'Enquiries', does: 'Demos and messages from the website', show: () => true, page: Enquiries }, { to: '/reset-password', label: 'Passwords', does: 'Requests from schools', show: () => true, page: ResetPassword }, { to: '/problems', label: 'Problems', does: 'What failed, and what schools reported', show: () => true, page: Problems }] }] : []),
    ...(me.school ? GROUPS : []),
    ...(me.children.length ? [{ label: me.roles.length ? 'As a parent' : '', about: 'Everything about your own children.', items: PARENT.map((i) => ({ ...i, label: (me.isStudent && STUDENT_LABELS[i.to]) || i.label })) }] : []),
  ].map((g) => ({ ...g, items: g.items.filter((i) => i.show(me)) })).filter((g) => g.items.length)
  const start = groups[0]?.items[0]?.to
  // Parents with several children stay on the same child from page to page.
  const child = params.get('child')
  const go = useNavigate()
  // It opens by itself once for each person, on any device, and only on their first page, so a link to another page is left alone.
  const [touring, setTouring] = useState(() => !!me.school && !me.isPlatformOwner && ['/', start].includes(pathname) && !me.tourSeen)
  const tour = () => { if (start && pathname !== start) go(start); setTouring(true) }
  const small = mini && !touring
  const waits = (me.waiting?.passwords ?? 0) + (me.waiting?.enquiries ?? 0) + (me.waiting?.problems ?? 0)
  const badges: Record<string, number | undefined> = { '/reset-password': me.waiting?.passwords, '/enquiries': me.waiting?.enquiries, '/problems': me.waiting?.problems }
  // Nobody else tells the platform owner that something came in, or closes the head's pages when the time is over.
  useEffect(() => {
    if (!me.isPlatformOwner && !me.standsIn) return
    const t = setInterval(() => { if (document.visibilityState === 'visible') void reload() }, 30_000)
    return () => clearInterval(t)
  }, [me.isPlatformOwner, !me.standsIn, reload])
  return (
    <div className={small ? 'shell mini' : 'shell'}>
      <a className="skip" href="#main" target="_self">Skip the menu</a>
      <header className="top">
        <button className="menu-button" aria-expanded={open} aria-controls="menu" aria-label="Menu" onClick={() => setOpen(!open)}><Menu /></button>
        <button className="mini-button" aria-pressed={mini} aria-controls="menu" aria-label="Small menu" title={mini ? 'Show the full menu' : 'Make the menu small'} onClick={resize}>{mini ? <PanelLeftOpen /> : <PanelLeftClose />}</button>
        <p className="school-name">{me.school?.name ?? 'Platform'}</p>
        {me.school && me.isPlatformOwner && <button className="leave" onClick={() => void api('POST', '/platform/schools/leave').then(reload).then(() => go('/platform'))}><LogOut />Leave school</button>}
        {me.school && !me.isPlatformOwner && <button className="tour-button" aria-label="Tour" title="Take a tour of the app" onClick={tour}><Compass /></button>}
        {me.school && <a className="help" href={guideUrl(me, pathname)} target="_blank" rel="noreferrer" aria-label="Guide, opens in a new tab"><BookOpen /><span>Guide</span><ExternalLink /></a>}
        {me.school && <NavLink className="bell" to="/alerts" aria-label={me.unread ? `Alerts, ${me.unread} new` : 'Alerts'}><Bell />{me.unread > 0 && <b>{me.unread > 99 ? '99+' : me.unread}</b>}</NavLink>}
        {!me.school && me.waiting && <NavLink className="bell" to={['/reset-password', '/problems', '/enquiries'].find((x) => badges[x]) ?? '/reset-password'} aria-label={waits ? `Waiting for you: ${waits}` : 'Nothing is waiting'}><Bell />{waits > 0 && <b>{waits > 99 ? '99+' : waits}</b>}</NavLink>}
        <button className="me" popoverTarget="me" aria-label={`${me.name}, your account`}><CircleUser /><span>{me.name}</span><ChevronDown /></button>
        <div id="me" popover="auto" className="me-menu" onClick={(e) => e.currentTarget.hidePopover()}>
          <p><b>{me.name}</b><small className="under">{me.isPlatformOwner ? 'Platform owner' : me.roles.filter((r) => !me.standsIn || r !== 'admin').map((r) => ROLE_NAMES[r]).join(', ') || (me.isStudent ? 'Student' : 'Parent')}{me.standsIn && `, with the head’s access ${me.standsIn.until ? `until ${moment(me.standsIn.until)}` : 'for now'}`}</small></p>
          {me.schools.length > 1 && <Link to="/choose-school"><ArrowRightLeft />Change school</Link>}
          {me.school && <a href={guideUrl(me, pathname)} target="_blank" rel="noreferrer"><BookOpen />Guide</a>}
          {me.staffId && <button onClick={() => setReporting(true)}><LifeBuoy />Report a problem</button>}
          {!isOnPhone() && <a href={`${INSTALL}#/`} target="_blank" rel="noreferrer"><Smartphone />Get it on your phone</a>}
          <Link to="/password"><KeyRound />Change password</Link>
          {me.isPlatformOwner && <Link to="/second-step"><ShieldCheck />Second login step</Link>}
          <button onClick={() => api('POST', '/auth/logout').finally(() => location.assign('/'))}><LogOut />Log out</button>
        </div>
      </header>
      <aside className={open ? 'open' : ''}>
        <div className="ours">
          <p title={small ? 'AdyaSetu, school management' : undefined}><img src="/symbol.webp" alt="" width="160" height="127" /><span><b>Adya<i>Setu</i></b><small>School management</small></span></p>
        </div>
        <nav id="menu">
          {groups.map((g) => (
            <section key={g.label} aria-label={g.label || undefined}>
              {g.label && <h2>{g.label}</h2>}
              {g.items.map((m) => <NavLink key={m.to} title={small ? m.label : undefined} to={m.to.startsWith('/my') && child ? `${m.to}?child=${child}` : m.to} end={['/', '/my'].includes(m.to)}><PageIcon path={m.to} /><span>{m.label}</span>{!!badges[m.to] && <b className="count" aria-label={`${badges[m.to]} new`}>{badges[m.to]}</b>}</NavLink>)}
            </section>
          ))}
        </nav>
      </aside>
      <main id="main" tabIndex={-1}>
        {!touring && <OnPhone />}
        <MenuContext value={groups}><Crash at={pathname}><Routes>
          {groups.flatMap((g) => g.items).map((m) => <Route key={m.to} path={m.at ?? m.to} element={<m.page />} />)}
          {can('exams')(me) && <Route path="/exams/papers/:id" element={<Marks />} />}
          {can('exams')(me) && <Route path="/reports" element={<Reports />} />}
          {can('exams')(me) && <Route path="/reports/print" element={<PrintReports />} />}
          {can('exams')(me) && <Route path="/students/:id/reports" element={<StudentReports />} />}
          {me.children.length > 0 && <Route path="/my/tests/:id" element={<ChildTest />} />}
          {can('fees')(me) && <Route path="/students/:id/fees" element={<StudentFees />} />}
          {can('fees')(me) && <Route path="/receipts/:id" element={<Receipt />} />}
          {(me.staffId || can('accounts')(me)) && <Route path="/payslips/:month" element={<Payslip />} />}
          {me.access.batches === 'edit' && <Route path="/promote" element={<Promote />} />}
          {me.children.length > 0 && !me.isStudent && <Route path="/my/receipts/:id" element={<Receipt mine />} />}
          {me.school && <Route path="/alerts" element={<Alerts />} />}
          <Route path="/password" element={<ChangePassword />} />
          {me.isPlatformOwner && <Route path="/second-step" element={<SecondStep />} />}
          <Route path="/choose-school" element={<ChooseSchool />} />
          <Route path="*" element={start ? <Navigate to={start} replace /> : <p className="empty">{!me.paused ? 'Nothing is open to you here now. Ask your school office.' : me.paused.unpaid ? `${me.paused.name} is paused because its payment has not been received. Please contact us. Your records are safe, and everything opens again after the payment.` : `${me.paused.name} is paused for now. Ask your school office.`}</p>} />
        </Routes></Crash></MenuContext>
      </main>
      {reporting && <ReportProblem onClose={() => setReporting(false)} />}
      {touring && <Tour steps={tourFor(me, groups)} onMenu={setOpen} onClose={() => { setTouring(false); setOpen(false); if (!me.tourSeen) void api('POST', '/auth/tour-seen').then(reload, () => {}); window.scrollTo(0, 0); document.querySelector('aside')!.scrollTop = 0 }} />}
    </div>
  )
}
