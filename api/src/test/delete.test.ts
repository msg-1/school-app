import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import { type Client, DEMO_PASSWORD, login } from '../demo.js'
import { classroom, ok, person, start, type World } from './setup.js'

let w: World
let admin: Client
let owner: Client
let today: string
before(async () => {
  w = await start()
  admin = w.a.admin
  today = (await w.db.query(`select (now() at time zone 'Asia/Kolkata')::date as d`)).rows[0].d
  owner = await login(w.base, 'owner@test.test', DEMO_PASSWORD)
  await ok(owner('POST', `/platform/schools/${w.a.id}/open`))
})
after(() => w.stop())

const code = async (p: ReturnType<Client>) => { const r = await p; return [r.status, r.body?.code] }
const latest = async () => (await ok(admin('GET', '/audit')))[0]

test('a student is deleted with everything about them, once their payments are cancelled', async () => {
  const c = await classroom(w, w.a, 'D1', ['Ava', 'Bo'])
  const [ava, bo] = c.ids as [string, string]
  await ok(admin('POST', '/fees/items', { batchIds: [c.batchId], name: 'Tuition', applies: 'all', instalments: [{ dueOn: today, amountPaise: 100000 }] }))
  const [charge] = (await ok(admin('GET', `/fees/students/${ava}`))).charges
  await ok(admin('POST', `/fees/students/${ava}/reductions`, { chargeIds: [charge.id], kind: 'discount', amountPaise: 1000, reason: 'Test' }))
  const paid = await ok(admin('POST', '/payments', { studentId: ava, amountPaise: 5000, mode: 'cash', paidOn: today, requestKey: randomUUID(), parts: [{ chargeId: charge.id, amountPaise: 5000 }] }))
  await ok(admin('POST', '/diary', { studentId: ava, body: 'Hello' }))
  const { login: name } = await ok(admin('POST', `/students/${ava}/login`))
  assert.deepEqual(await code(owner('DELETE', `/platform/students/${ava}`)), [409, 'HAS_PAID'])
  assert.equal((await admin('DELETE', `/platform/students/${ava}`)).status, 403)
  await ok(admin('POST', `/payments/${paid.id}/reverse`, { reason: 'Test' }))
  await ok(owner('DELETE', `/platform/students/${ava}`))
  assert.equal((await admin('GET', `/students/${ava}`)).status, 404)
  assert.equal((await c.parent('GET', '/auth/me')).status, 401)
  assert.equal((await w.db.query('select 1 from users where phone = $1 or username = $2', [c.phone, name])).rowCount, 0)
  const e = await latest()
  assert.deepEqual([e.who, e.action, e.entity, e.before.name, e.before.cancelledReceipts.length], ['Platform owner', 'deleted', 'student', 'Ava', 1])
  assert.equal((await admin('GET', `/students/${bo}`)).status, 200)
  assert.equal((await owner('DELETE', `/platform/students/${randomUUID()}`)).status, 404)
})

test('deleting one of two children keeps the parent’s login', async () => {
  const c = await classroom(w, w.a, 'D2', ['Cy'])
  const second = await ok(admin('POST', '/students', { firstName: 'Di', lastName: '', admissionNo: 'D2-2', phone: c.phone, joinedOn: today }))
  await ok(owner('DELETE', `/platform/students/${second.id}`))
  assert.deepEqual((await ok(c.parent('GET', '/auth/me'))).children.map((x: any) => x.name), ['Cy'])
})

test('a deleted staff member leaves their sections, and what they did stays without their name', async () => {
  const c = await classroom(w, w.a, 'D3', ['Eve'])
  await ok(c.teacher.as('POST', '/diary', { batchId: c.batchId, body: 'Bring water' }))
  await ok(admin('POST', '/accounts/salaries', { staffId: c.teacher.id, month: today.slice(0, 7), amountPaise: 700, mode: 'cash', paidOn: today, requestKey: randomUUID() }))
  const before = (await w.db.query('select sum(amount_paise) as s from expenses where school_id = $1', [w.a.id])).rows[0].s
  await ok(owner('DELETE', `/platform/staff/${c.teacher.id}`))
  assert.equal((await c.teacher.as('GET', '/auth/me')).status, 401)
  assert.equal((await ok(admin('GET', `/batches/${c.batchId}`))).class_teacher_id, null)
  assert.deepEqual((await ok(admin('GET', `/diary/thread?batch=${c.batchId}`))).messages.map((m: any) => [m.sender, m.body]), [['School', 'Bring water']])
  assert.equal((await w.db.query('select sum(amount_paise) as s from expenses where school_id = $1', [w.a.id])).rows[0].s, before)
  assert.equal((await w.db.query('select 1 from users where email = $1', [c.teacher.email])).rowCount, 0)
  const head = (await ok(admin('GET', '/staff'))).find((s: any) => s.roles.includes('admin'))
  assert.deepEqual(await code(owner('DELETE', `/platform/staff/${head.id}`)), [409, 'LAST_ADMIN'])
})

test('a deleted message leaves the diary and the alerts, and the audit log keeps it', async () => {
  const c = await classroom(w, w.a, 'D4', ['Flo'])
  const { id } = await ok(admin('POST', '/diary', { studentId: c.ids[0], body: 'Wrong child' }))
  assert.equal((await ok(c.parent('GET', '/notifications'))).length, 1)
  await ok(owner('DELETE', `/platform/messages/${id}`))
  assert.equal((await ok(c.parent('GET', '/notifications'))).length, 0)
  assert.equal((await ok(admin('GET', `/diary/thread?student=${c.ids[0]}`))).messages.length, 0)
  assert.equal((await latest()).before.message, 'Wrong child')
})

test('a school is deleted only when it is paused and its name is typed, and nothing of another school changes', async () => {
  const c = await classroom(w, w.b, 'E1', ['Gus'])
  const both = await person(w, w.b.admin, ['teacher'])
  await ok(admin('POST', '/staff', { firstName: 'Both', email: both.email, roles: ['driver'] }))
  const path = `/platform/schools/${w.b.id}`
  const gone = async () => {
    const { rows } = await w.db.query(`select c.relname as t from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attname = 'school_id' where c.relkind = 'r' and c.relnamespace = 'public'::regnamespace`)
    const count = async (id: string) => Object.fromEntries(await Promise.all(rows.map(async ({ t }) => [t, Number((await w.db.query(`select count(*) as n from ${t} where school_id = $1`, [id])).rows[0].n)])))
    return { a: await count(w.a.id), b: Object.values(await count(w.b.id)).reduce((x: number, y: any) => x + y, 0) }
  }
  assert.deepEqual(await code(owner('DELETE', path, { name: 'School b' })), [409, 'STILL_ACTIVE'])
  await assert.rejects(w.appDb.query('select delete_school($1, $1)', [w.b.id]), /only a paused school/)
  await ok(owner('PUT', path, { isOn: false, reason: 'other' }))
  assert.deepEqual(await code(owner('DELETE', path, { name: 'School' })), [400, 'WRONG_NAME'])
  assert.equal((await w.b.admin('DELETE', path, { name: 'School b' })).status, 403)
  const first = await gone()
  await ok(owner('DELETE', path, { name: 'School b' }))
  assert.deepEqual(await gone(), { a: first.a, b: 0 })
  assert.equal((await owner('GET', path)).status, 404)
  assert.equal((await c.parent('GET', '/auth/me')).status, 401)
  assert.equal((await w.db.query('select 1 from users where phone = $1', [c.phone])).rowCount, 0)
  assert.equal((await login(w.base, both.email, DEMO_PASSWORD).then((as) => as('GET', '/auth/me'))).body.school.id, w.a.id)
  assert.equal((await w.db.query('select name from deleted_schools')).rows[0].name, 'School b')
})
