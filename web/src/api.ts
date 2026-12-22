export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly fields: Record<string, string> = {}, readonly requestId = '') {
    super(message)
  }
}

export async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, 'OFFLINE', 'No connection. Check your internet, then try again.')
  }
  const raw = await res.text()
  let data: any = null
  try {
    data = raw ? JSON.parse(raw) : null
  } catch {
    throw new ApiError(res.status, 'BAD_REPLY', 'The server is not answering properly. Try again in a minute.')
  }
  if (res.ok) return data
  const e = new ApiError(res.status, data?.code, data?.message ?? 'Something went wrong.', data?.fields, data?.requestId)
  // The login ended, or a password change is due: reload shows the right screen.
  if (['LOGIN_NEEDED', 'CHANGE_PASSWORD'].includes(e.code) && path !== '/auth/me') window.dispatchEvent(new Event('session-changed'))
  throw e
}

export type Level = 'none' | 'own' | 'view' | 'edit'
export type Area = 'school' | 'staff' | 'batches' | 'students' | 'attendance' | 'staff_attendance' | 'timetable' | 'diary' | 'tests' | 'exams' | 'fees' | 'accounts' | 'holidays' | 'settings' | 'audit'
export type Child = { id: string; name: string; section: string | null }
export type Me = {
  name: string
  mustChangePassword: boolean
  isPlatformOwner: boolean
  staffId: string | null
  roles: string[]
  access: Record<Area, Level>
  school: { id: string; name: string; phone: string; colour: string; modules: string[] } | null
  children: Child[]
  unread: number
  schools: { id: string; name: string }[]
}

export const ROLE_NAMES: Record<string, string> = {
  admin: 'Admin', teacher: 'Teacher', accountant: 'Accountant', transport_manager: 'Transport manager', driver: 'Driver', attendant: 'Bus attendant',
}
export const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
export const moment = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
export const shortDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
export const monthName = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })
/** Today in India, whatever the clock on this computer is set to. */
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
export const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10)
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
/** Shows +919876543210 as 98765 43210. */
export const phoneText = (p: string | null) => p?.replace(/^\+91(\d{5})/, '$1 ') ?? ''
