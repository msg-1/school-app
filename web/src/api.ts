import { newKey } from './money'

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly fields: Record<string, string> = {}, readonly requestId = '') {
    super(message)
  }
}

/** The school this page shows. The server refuses a save when another window opened another school meanwhile. */
let school = ''
export const showSchool = (id: string) => { school = id }
/** Saves whose answer never came. Sending the same again uses the same key, so nothing is saved twice. */
const lost = new Map<string, string>()

export async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response
  let raw = ''
  const text = body === undefined ? undefined : JSON.stringify(body)
  const same = `${path} ${text}`
  // Payments and expenses carry a key of their own.
  const key = method === 'POST' && !text?.includes('"requestKey"') ? (lost.get(same) ?? newKey()) : ''
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: { ...(text && { 'content-type': 'application/json' }), ...(school && path !== '/auth/me' && { 'x-school': school }), ...(key && { 'x-request-key': key }) },
      body: text,
      // A phone on the road can wait for ever on a dead connection.
      signal: AbortSignal.timeout(path.endsWith('/position') ? 15_000 : 45_000),
    })
    raw = await res.text()
    // The answer came from the proxy, or the connection was lost at the last moment: it may be saved all the same.
    if (res.status < 500) lost.delete(same)
    else if (key) lost.set(same, key)
  } catch {
    if (key) lost.set(same, key)
    throw new ApiError(0, 'OFFLINE', 'No connection. Check your internet, then try again.')
  }
  let data: any = null
  try {
    data = raw ? JSON.parse(raw) : null
  } catch {
    throw new ApiError(res.status, 'BAD_REPLY', 'The server is not answering properly. Try again in a minute.')
  }
  // Lists beside a record listen for this, so that they show what was just saved. A bus sends its place too often to count.
  if (res.ok && method !== 'GET' && !path.endsWith('/position')) window.dispatchEvent(new Event('saved'))
  if (res.ok) return data
  const e = new ApiError(res.status, data?.code, data?.message ?? 'Something went wrong.', data?.fields, data?.requestId)
  // The login ended, or a password change is due: reload shows the right screen.
  if (['LOGIN_NEEDED', 'CHANGE_PASSWORD', 'SCHOOL_CHANGED'].includes(e.code) && path !== '/auth/me') window.dispatchEvent(new Event('session-changed'))
  throw e
}

/** Sends one document as it is. Saves of other things use `api`. */
export async function upload<T = any>(path: string, file: Blob): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream', ...(school && { 'x-school': school }) }, body: file, signal: AbortSignal.timeout(180_000) })
  } catch {
    throw new ApiError(0, 'OFFLINE', 'The document was not sent. Check your internet, then add it again.')
  }
  const data = await res.json().catch(() => null)
  if (res.ok) return data
  const e = new ApiError(res.status, data?.code, data?.message ?? 'Something went wrong.', data?.fields, data?.requestId)
  if (['LOGIN_NEEDED', 'CHANGE_PASSWORD', 'SCHOOL_CHANGED'].includes(e.code)) window.dispatchEvent(new Event('session-changed'))
  throw e
}

export type Level = 'none' | 'own' | 'view' | 'edit'
export type Area = 'school' | 'staff' | 'batches' | 'students' | 'attendance' | 'staff_attendance' | 'timetable' | 'diary' | 'tests' | 'exams' | 'fees' | 'accounts' | 'transport' | 'holidays' | 'settings' | 'audit'
export type Child = { id: string; name: string; section: string | null }
export type Me = {
  name: string
  mustChangePassword: boolean
  tourSeen: boolean
  isPlatformOwner: boolean
  /** The platform owner also enters a code from their phone at login. */
  secondStep: boolean
  /** Set when their school is paused. */
  paused: { name: string; unpaid: boolean } | null
  /** What waits for the platform owner. */
  waiting: { passwords: number; enquiries: number; problems: number } | null
  staffId: string | null
  /** Students see the same pages as parents, about themselves, without fees, leave and admission details. */
  isStudent: boolean
  roles: string[]
  /** Has the head's access for a time, or until the head stops it. */
  standsIn: { until: string | null } | null
  access: Record<Area, Level>
  /** Areas where they may change their own records, also when they can see everything. */
  owns: Area[]
  school: { id: string; name: string; phone: string; colour: string; icons: string; menu: string; font: string; textSize: string; modules: string[]; studentsWrite: boolean } | null
  children: Child[]
  unread: number
  schools: { id: string; name: string }[]
}

export const ROLE_NAMES: Record<string, string> = {
  admin: 'Head', teacher: 'Teacher', accountant: 'Accountant', transport_manager: 'Transport manager', driver: 'Driver', attendant: 'Bus attendant',
}
/** A school without buses needs nobody for them. */
export const rolesFor = (me: Me) => Object.entries(ROLE_NAMES).filter(([r]) => me.school!.modules.includes('transport') || !['transport_manager', 'driver', 'attendant'].includes(r))
/** A board or class with its other names, such as LKG / PP1 / Lower Kindergarten. */
export const names = (x: { name: string; other_names: string }) => [x.name, ...x.other_names.split(', ')].filter(Boolean).join(' / ')
export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
export const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
export const moment = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })
export const shortDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
export const monthName = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })
/** Today in India, whatever the clock on this computer is set to. */
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
export const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10)
/** The time of day in India, such as 7:32 am. */
export const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })
/** The same for a saved time such as 07:32. */
export const clockOf = (t: string) => clock(`2000-01-01T${t}:00+05:30`)
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
/** Shows +919876543210 as 98765 43210. */
export const phoneText = (p: string | null) => p?.replace(/^\+91(\d{5})/, '$1 ') ?? ''
