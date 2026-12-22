import { BookOpen, CalendarDays, ClipboardList, House, LogOut, Menu, School, Settings, Users } from 'lucide-react'
import { type CSSProperties, useCallback, useEffect, useState } from 'react'
import { BrowserRouter, Navigate, NavLink, Route, Routes, useLocation } from 'react-router'
import { api, ApiError, type Area, type Me, ROLE_NAMES } from './api'
import { Audit } from './pages/Audit'
import { ChangePassword, ChooseSchool, Login } from './pages/Login'
import { Classes } from './pages/Classes'
import { Holidays } from './pages/Holidays'
import { Home } from './pages/Home'
import { Platform } from './pages/Platform'
import { SchoolDetails } from './pages/SchoolDetails'
import { Sections } from './pages/Sections'
import { SettingsPage } from './pages/Settings'
import { Staff } from './pages/Staff'
import { MeContext, Problem, ToastArea, useMe } from './ui'

const MENU: { to: string; label: string; icon: typeof House; area: Area; page: () => React.ReactNode }[] = [
  { to: '/sections', label: 'Sections', icon: ClipboardList, area: 'batches', page: Sections },
  { to: '/staff', label: 'Staff', icon: Users, area: 'staff', page: Staff },
  { to: '/holidays', label: 'Holidays', icon: CalendarDays, area: 'holidays', page: Holidays },
  { to: '/classes', label: 'Classes and subjects', icon: BookOpen, area: 'school', page: Classes },
  { to: '/school', label: 'School details', icon: School, area: 'school', page: SchoolDetails },
  { to: '/settings', label: 'Admin settings', icon: Settings, area: 'settings', page: SettingsPage },
  { to: '/audit', label: 'Audit log', icon: ClipboardList, area: 'audit', page: Audit },
]

export function App() {
  const [me, setMe] = useState<Me | null>()
  const [error, setError] = useState<ApiError>()
  const reload = useCallback(async () => {
    try {
      setMe(await api<Me>('GET', '/auth/me'))
      setError(undefined)
    } catch (e) {
      if ((e as ApiError).status === 401) setMe(null)
      else setError(e as ApiError)
    }
  }, [])
  useEffect(() => {
    void reload()
    window.addEventListener('session-changed', reload)
    return () => window.removeEventListener('session-changed', reload)
  }, [reload])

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
  const { me, reload } = useMe()
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  useEffect(() => { setOpen(false); window.scrollTo(0, 0) }, [pathname])
  const items = me.school ? MENU.filter((m) => me.access[m.area] !== 'none') : []
  return (
    <div className="shell" style={{ '--school': me.school?.colour ?? '#1f3a6e' } as CSSProperties}>
      <aside className={open ? 'open' : ''}>
        <button className="menu-button" aria-expanded={open} aria-controls="menu" onClick={() => setOpen(!open)}><Menu /><span>Menu</span></button>
        <p className="school-name">{me.school?.name ?? 'Platform'}</p>
        <nav id="menu">
          {me.school && <NavLink to="/" end><House />Home</NavLink>}
          {me.isPlatformOwner && <NavLink to="/platform"><School />Schools</NavLink>}
          {items.map((m) => <NavLink key={m.to} to={m.to}><m.icon />{m.label}</NavLink>)}
          <div className="person">
            <p><b>{me.name}</b><br />{me.roles.map((r) => ROLE_NAMES[r]).join(', ') || (me.isPlatformOwner ? 'Platform owner' : '')}</p>
            {me.schools.length > 1 && <NavLink to="/choose-school">Change school</NavLink>}
            <NavLink to="/password">Change password</NavLink>
            <button onClick={() => api('POST', '/auth/logout').finally(reload)}><LogOut />Log out</button>
          </div>
        </nav>
      </aside>
      <main>
        <Routes>
          <Route path="/" element={me.isPlatformOwner && !me.school ? <Navigate to="/platform" replace /> : <Home />} />
          {me.isPlatformOwner && <Route path="/platform" element={<Platform />} />}
          {items.map((m) => <Route key={m.to} path={m.to} element={<m.page />} />)}
          <Route path="/password" element={<ChangePassword />} />
          <Route path="/choose-school" element={<ChooseSchool />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  )
}
