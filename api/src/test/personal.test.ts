import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { Client } from '../demo.js'
import { classroom, ok, person, start, type World } from './setup.js'

let w: World
let head: Client
before(async () => {
  w = await start()
  head = w.a.admin
})
after(() => w.stop())

const code = async (p: ReturnType<Client>) => { const r = await p; return [r.status, r.body?.code] }
const at = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString()
const path = (id: string, what: string) => `/permissions/people/${id}/${what}`
/** Moves the saved times instead of waiting for them. */
const shift = (id: string, minutes: number) => w.db.query(`update staff_access set starts_at = starts_at + $2 * interval '1 minute', ends_at = ends_at + $2 * interval '1 minute' where staff_id = $1`, [id, minutes])

test('full access is the head’s, for the time given, under the person’s own name', async () => {
  const t = await person(w, head, ['teacher'])
  assert.equal((await t.as('GET', '/accounts?month=2026-12')).status, 403)
  await ok(head('PUT', path(t.id, 'full'), { startsAt: at(60), endsAt: at(120) }))
  assert.equal((await t.as('GET', '/accounts?month=2026-12')).status, 403)
  await shift(t.id, -90)
  for (const p of ['/accounts?month=2026-12', '/staff', '/audit', '/settings', '/fees/sections']) assert.equal((await t.as('GET', p)).status, 200, p)
  const me = await ok(t.as('GET', '/auth/me'))
  assert.deepEqual([me.roles.toSorted(), typeof me.standsIn.until, me.access.fees], [['admin', 'teacher'], 'string', 'edit'])
  await ok(t.as('POST', '/staff', { firstName: 'New', email: 'new@test.test', roles: ['driver'] }))
  const [entry] = await ok(head('GET', '/audit'))
  assert.match(entry.who, /^Person/)
  await shift(t.id, -60)
  assert.equal((await t.as('GET', '/accounts?month=2026-12')).status, 403)
  assert.equal((await ok(t.as('GET', '/auth/me'))).standsIn, null)
  assert.equal((await ok(head('GET', '/permissions/people'))).find((p: any) => p.id === t.id).full, null)
})

test('full access cannot be made longer, given on, or turned into being the head', async () => {
  const t = await person(w, head, ['teacher'])
  const other = await person(w, head, ['accountant'])
  await ok(head('PUT', path(t.id, 'full'), { startsAt: null, endsAt: at(60) }))
  const staff = await ok(t.as('GET', '/staff'))
  const [boss, self] = [staff.find((s: any) => s.roles.includes('admin')), staff.find((s: any) => s.id === t.id)]
  const as = (s: any, roles: string[], more = {}) => ({ firstName: s.first_name, email: s.email, roles, ...more })
  assert.equal((await t.as('PUT', path(t.id, 'full'), { endsAt: null })).status, 403)
  assert.equal((await t.as('PUT', path(other.id, 'full'), { endsAt: null })).status, 403)
  assert.equal((await t.as('PUT', '/permissions', { role: 'teacher', area: 'fees', access: 'edit' })).status, 403)
  assert.equal((await t.as('POST', `/staff/${boss.id}/reset-password`)).status, 403)
  assert.equal((await t.as('PUT', `/staff/${boss.id}`, as(boss, ['teacher']))).status, 403)
  assert.equal((await t.as('PUT', `/staff/${t.id}`, as(self, ['teacher', 'admin'], { handOver: true }))).status, 403)
  assert.deepEqual(await code(t.as('PUT', `/staff/${t.id}`, as(self, ['teacher', 'accountant']))), [403, 'OWN_ROLES'])
  assert.equal((await t.as('PUT', `/staff/${t.id}`, as(self, ['teacher']))).status, 204)
  await ok(head('DELETE', path(t.id, 'full')))
  assert.equal((await t.as('GET', '/accounts?month=2026-12')).status, 403)
})

test('single pages can be opened or closed for one person', async () => {
  const [one, two] = [await person(w, head, ['teacher']), await person(w, head, ['teacher'])]
  await ok(head('PUT', path(one.id, 'areas'), { areas: { accounts: 'view', diary: 'none' }, endsAt: at(60) }))
  assert.deepEqual([(await one.as('GET', '/accounts?month=2026-12')).status, (await one.as('GET', '/diary')).status], [200, 403])
  assert.equal((await one.as('POST', '/accounts/expenses', {})).status, 403)
  assert.deepEqual([(await two.as('GET', '/accounts?month=2026-12')).status, (await two.as('GET', '/diary')).status], [403, 200])
  // Full access takes nothing away.
  await ok(head('PUT', path(one.id, 'full'), {}))
  assert.equal((await one.as('GET', '/diary')).status, 200)
  await ok(head('DELETE', path(one.id, 'full')))
  await ok(head('PUT', path(one.id, 'areas'), { areas: {} }))
  assert.deepEqual([(await one.as('GET', '/accounts?month=2026-12')).status, (await one.as('GET', '/diary')).status], [403, 200])
  assert.equal((await head('PUT', path(one.id, 'areas'), { areas: { fees: 'own' } })).status, 400)
  assert.equal((await head('PUT', path(one.id, 'full'), { endsAt: at(-5) })).status, 400)
  assert.equal((await head('PUT', path(one.id, 'full'), { startsAt: at(60), endsAt: at(30) })).status, 400)
  assert.equal((await w.b.admin('PUT', path(one.id, 'full'), {})).status, 404)
  const boss = (await ok(head('GET', '/staff'))).find((s: any) => s.roles.includes('admin'))
  assert.deepEqual(await code(head('PUT', path(boss.id, 'full'), {})), [409, 'ADMIN_FIXED'])
})

test('alerts for the head also reach whoever stands in', async () => {
  const t = await person(w, head, ['accountant'])
  const c = await classroom(w, w.a, 'S1', ['Ivy'])
  await ok(head('PUT', path(t.id, 'full'), {}))
  await ok(t.as('POST', '/notifications/read'))
  await fetch(`${w.base}/api/public/forgot-password`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ login: c.phone }) })
  assert.match((await ok(t.as('GET', '/notifications')))[0].body, /parent of Ivy forgot/)
})
