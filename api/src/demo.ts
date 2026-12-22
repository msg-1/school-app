import pg from 'pg'
import { createApp } from './app.js'
import { hashPassword } from './common/passwords.js'

/** Fills an empty database with a made-up school, through the same API the screens use. For testing only. */
export const DEMO_PASSWORD = 'Demo@1234'

export async function client(base: string) {
  let cookie = ''
  return async (method: string, path: string, body?: unknown) => {
    const res = await fetch(`${base}/api${path}`, {
      method,
      headers: { cookie, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const set = res.headers.getSetCookie()[0]
    if (set) cookie = set.split(';')[0]!
    const raw = await res.text()
    return { status: res.status, body: raw ? JSON.parse(raw) : null }
  }
}
export type Client = Awaited<ReturnType<typeof client>>

export async function login(base: string, identifier: string, password: string) {
  const c = await client(base)
  const r = await c('POST', '/auth/login', { identifier, password })
  if (r.status !== 204) throw new Error(`Login failed for ${identifier}: ${JSON.stringify(r.body)}`)
  return c
}

/** Logs in with a temporary password and replaces it. */
export async function firstLogin(base: string, identifier: string, temporary: string, next = DEMO_PASSWORD) {
  const c = await login(base, identifier, temporary)
  const r = await c('POST', '/auth/change-password', { current: temporary, next })
  if (r.status !== 204) throw new Error(JSON.stringify(r.body))
  return c
}

export async function addOwner(ownerUrl: string, email: string) {
  const c = new pg.Client({ connectionString: ownerUrl })
  await c.connect()
  await c.query('insert into users (email, password_hash, is_platform_owner, must_change_password) values ($1, $2, true, false)', [email, await hashPassword(DEMO_PASSWORD)])
  await c.end()
}

async function must(p: Promise<{ status: number; body: any }>) {
  const r = await p
  if (r.status >= 300) throw new Error(JSON.stringify(r.body))
  return r.body
}

async function demo() {
  if (process.env.NODE_ENV === 'production') throw new Error('Demo data is not for a live database')
  await addOwner(process.env.OWNER_DATABASE_URL!, 'owner@demo.test')
  const app = await createApp()
  await app.listen(0)
  const base = await app.getUrl().then((u) => u.replace('[::1]', 'localhost'))
  const owner = await login(base, 'owner@demo.test', DEMO_PASSWORD)
  const s = await must(owner('POST', '/platform/schools', { name: 'Neem Tree Public School', pack: 'medium', firstName: 'Lalitha', lastName: 'Menon', email: 'admin@demo.test' }))
  const admin = await firstLogin(base, 'admin@demo.test', s.temporaryPassword)
  await must(admin('PUT', '/school', { name: 'Neem Tree Public School', registrationNo: 'DEMO-001', phone: '040 5550 0100', email: 'office@demo.test', address: '12 Lake Road, Hyderabad' }))
  await must(admin('POST', '/structure/templates', { keys: ['pre-primary', 'primary', 'middle', 'secondary'] }))
  const people: [string, string, string, string[]][] = [
    ['Farida', 'Sheikh', 'M.A., B.Ed.', ['teacher']], ['Joseph', 'Pinto', 'M.Sc., B.Ed.', ['teacher']], ['Kavya', 'Iyer', 'B.A., B.Ed.', ['teacher']],
    ['Harpreet', 'Gill', 'M.Com.', ['accountant']], ['Naveen', 'Das', '', ['transport_manager']], ['Ismail', 'Baig', '', ['driver']],
  ]
  const ids: string[] = []
  for (const [i, [firstName, lastName, qualification, roles]] of people.entries()) {
    const email = `${firstName.toLowerCase()}@demo.test`
    const r = await must(admin('POST', '/staff', { firstName, lastName, qualification, roles, email, phone: `90000 0000${i}` }))
    ids.push(r.id)
    await firstLogin(base, email, r.temporaryPassword)
  }
  const [year] = await must(admin('GET', '/years'))
  const { courses } = await must(admin('GET', '/structure'))
  const classes = courses.flatMap((c: any) => c.classes)
  for (const [i, c] of classes.entries()) {
    const b = await must(admin('POST', '/batches', { name: 'A', standardId: c.id, yearId: year.id, classTeacherId: ids[i % 3] }))
    if (i % 2 === 0) for (const [j, x] of c.subjects.entries()) await must(admin('PUT', `/batches/${b.id}/subjects/${x.id}`, { teacherId: ids[j % 3] }))
  }
  for (const [from, to, reason] of [['2026-08-15', '2026-08-15', 'Independence Day'], ['2026-10-02', '2026-10-02', 'Gandhi Jayanti'], ['2026-12-25', '2026-12-25', 'Christmas'], ['2027-01-14', '2027-01-16', 'Sankranti'], ['2027-01-26', '2027-01-26', 'Republic Day']])
    await must(admin('POST', '/holidays', { from, to, reason }))
  await app.close()
  console.log(`Demo school is ready. Every login uses the password ${DEMO_PASSWORD}:\n  owner@demo.test (platform owner), admin@demo.test, farida@demo.test (teacher), harpreet@demo.test (accountant)`)
}

if (process.argv[1]?.endsWith('demo.js')) await demo()
