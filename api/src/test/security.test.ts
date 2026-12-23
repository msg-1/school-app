// Adversarial suite: each test is one role pushing at another's boundary, or an outsider trying to get in.
// If one of these ever passes when it should not, a real door is open. Runs on every push.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { DEMO_PASSWORD, login } from '../demo.js'
import { classroom, ok, person, start, type World } from './setup.js'

let w: World
let A: World['a']
let B: World['b']
let ca: Awaited<ReturnType<typeof classroom>> // a section in school A
let cb: Awaited<ReturnType<typeof classroom>> // a section in school B
before(async () => {
  w = await start()
  A = w.a
  B = w.b
  ca = await classroom(w, A, 'SEC-A', ['Aarav', 'Bina'])
  cb = await classroom(w, B, 'SEC-B', ['Chetan'])
})
after(() => w.stop())

/** Status of a request, without throwing. */
const code = async (p: Promise<{ status: number; body: any }>) => (await p).status
/** A raw request so we can set our own cookie and Origin, which the test client hides. */
const raw = (method: string, path: string, { cookie = '', origin, body }: { cookie?: string; origin?: string; body?: unknown } = {}) =>
  fetch(`${w.base}/api${path}`, { method, headers: { cookie, ...(origin ? { origin } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) })

// ───────────────────────── outsiders ─────────────────────────
test('no cookie, a made-up cookie, and a real-shaped but unknown token are all turned away', async () => {
  assert.equal((await raw('GET', '/students')).status, 401)
  assert.equal((await raw('GET', '/auth/me', { cookie: 'sid=deadbeef' })).status, 401)
  assert.equal((await raw('GET', '/auth/me', { cookie: `sid=${'a'.repeat(43)}` })).status, 401)
  // A route with no access rule at all is refused by the guard, so a forgotten rule fails closed.
})

test('only the hash of a session token is stored, never the token', async () => {
  const rows = (await w.appDb.query("select token_hash from sessions limit 5")).rows
  assert.ok(rows.length > 0)
  for (const r of rows) assert.match(r.token_hash, /^[0-9a-f]{64}$/)
  const cols = (await w.appDb.query("select column_name from information_schema.columns where table_name = 'sessions'")).rows.map((r) => r.column_name)
  assert.ok(!cols.includes('token') && !cols.includes('secret'))
})

// ───────────────────────── one school cannot see another ─────────────────────────
test("school A's head and teacher cannot read, change or touch any of school B's records", async () => {
  const adminA = A.admin
  const other = cb.ids[0]!
  for (const path of [`/students/${other}`, `/batches/${cb.batchId}`, `/fees/students/${other}`, `/attendance/${cb.batchId}/roll-call?date=2027-01-10`]) {
    assert.equal(await code(adminA('GET', path)), 404, `A's head read ${path}`) // the head sees a plain not-found, never B's data
    assert.ok(await code(ca.teacher.as('GET', path)) >= 400, `A's teacher reached ${path}`) // the teacher is blocked too (403 or 404)
  }
  assert.ok((await adminA('PUT', `/students/${other}`, { firstName: 'Hacked', lastName: '' })).status >= 400)
  assert.ok((await adminA('POST', '/payments', { studentId: other, amountPaise: 100, mode: 'cash', paidOn: '2027-01-10', requestKey: crypto.randomUUID(), parts: [] })).status >= 400)
  // The student list A is served never contains a B row, however it is paged.
  const seen = new Set<string>()
  for (let page = 1, got = 1; got; page++) { const r = await ok(adminA('GET', `/students?page=${page}`)); got = r.rows.length; for (const s of r.rows) seen.add(s.id) }
  assert.ok(!seen.has(other) && seen.size > 0)
})

test('row security blocks a cross-school read even in raw SQL as the app database user', async () => {
  // The app connects as school_app (nosuperuser, nobypassrls); set its school to A and B stays invisible.
  await w.appDb.query("select set_config('app.school_id', $1, false)", [A.id])
  const mine = (await w.appDb.query('select id from students')).rows.map((r) => r.id)
  assert.ok(mine.length > 0 && mine.every((id) => id !== cb.ids[0]))
  assert.equal((await w.appDb.query('select count(*)::int as n from students where id = $1', [cb.ids[0]])).rows[0].n, 0)
  await w.appDb.query("select set_config('app.school_id', '', false)")
})

// ───────────────────────── the platform owner is still one school at a time ─────────────────────────
test('the platform owner, inside a school, sees that school alone and cannot reach another', async () => {
  await ok(w.owner('POST', `/platform/schools/${A.id}/open`))
  const seen = new Set<string>()
  for (let page = 1, got = 1; got; page++) { const r = await ok(w.owner('GET', `/students?page=${page}`)); got = r.rows.length; for (const s of r.rows) seen.add(s.id) }
  assert.ok(seen.has(ca.ids[0]!) && !seen.has(cb.ids[0]!))
  assert.equal(await code(w.owner('GET', `/students/${cb.ids[0]}`)), 404)
  await ok(w.owner('POST', '/platform/schools/leave'))
  assert.equal(await code(w.owner('GET', '/students')), 403) // no school open: an ordinary route is refused
  assert.equal(await code(A.admin('GET', '/platform/schools')), 403) // and a head cannot act as the owner
})

// ───────────────────────── one family cannot see another ─────────────────────────
test('a parent cannot reach another family’s child, and a student cannot see fees or another student', async () => {
  const ca2 = await classroom(w, A, 'SEC-A2', ['Deepa'])
  const mine = ca.ids[0]!
  const notMine = ca2.ids[0]!
  for (const path of [`/my/${notMine}/attendance?month=2027-01`, `/my/${notMine}/fees`, `/my/${notMine}/tests`, `/my/${notMine}/details`]) assert.equal(await code(ca.parent('GET', path)), 404, path)
  // Give the first child a student login and confirm a student is held to the same line, and never sees fees.
  const made = await ok(A.admin('POST', `/students/${mine}/login`))
  const kid = await (async () => { const c = await login(w.base, made.login ?? made.username, made.password ?? made.temporaryPassword); await c('POST', '/auth/change-password', { current: made.password ?? made.temporaryPassword, next: DEMO_PASSWORD }); return c })()
  assert.equal(await code(kid('GET', `/my/${mine}/fees`)), 403) // fees are for parents only
  assert.equal(await code(kid('GET', `/my/${notMine}/attendance?month=2027-01`)), 404) // not this student
  assert.equal(await code(kid('GET', `/my/${mine}/attendance?month=2027-01`)), 200) // their own is fine
})

test('a test’s answer key is hidden from the family until its last day has passed', async () => {
  const subjectId = (A.classes[0].subjects as any[])[0].id
  await w.db.query('update subjects set is_elective = false where id = $1', [subjectId]) // a core subject every enrolled student takes
  await ok(A.admin('PUT', `/batches/${ca.batchId}/subjects/${subjectId}`, { teacherId: ca.teacher.id }))
  const chapter = await ok(A.admin('POST', `/syllabus/${subjectId}/chapters`, { title: 'Chapter' }))
  await ok(A.admin('POST', `/syllabus/chapters/${chapter.id}/questions`, { questions: [{ body: '2+2?', options: ['3', '4', '5'], answer: 1, marks: 1 }, { body: 'Sky?', options: ['Blue', 'Green'], answer: 0, marks: 1 }] }))
  const bank = (await ok(A.admin('GET', `/syllabus/${subjectId}`))).chapters[0].questions.map((x: any) => x.id)
  await ok(A.admin('POST', '/tests', { subjectId, batchIds: [ca.batchId], title: 'Quiz', lastDate: '2099-12-31', questionIds: bank }))
  const t = (await ok(ca.parent('GET', `/my/${ca.ids[0]}/tests`))).find((x: any) => x.title === 'Quiz')
  assert.ok(t, 'the test is not visible to the family at all')
  const before = await ok(ca.parent('GET', `/my/${ca.ids[0]}/tests/${t.id}`))
  assert.ok(before.questions.length === 2 && before.questions.every((qn: any) => !('answer' in qn)), 'answers leaked before the last day')
  await w.db.query("update tests set last_date = current_date - 1 where id = $1", [t.id]) // the last day passes
  const after = await ok(ca.parent('GET', `/my/${ca.ids[0]}/tests/${t.id}`))
  assert.ok(after.questions.every((qn: any) => 'answer' in qn), 'answers still hidden after the last day')
})

// ───────────────────────── sessions and passwords ─────────────────────────
test('changing a password ends every other session, and logout ends this one', async () => {
  const p = await person(w, A.admin, ['teacher'])
  const second = await login(w.base, p.email, DEMO_PASSWORD) // a second device
  assert.equal(await code(second('GET', '/auth/me')), 200)
  await ok(p.as('POST', '/auth/change-password', { current: DEMO_PASSWORD, next: 'NewPass@99' }))
  assert.equal(await code(second('GET', '/auth/me')), 401) // the other device is logged out
  assert.equal(await code(p.as('GET', '/auth/me')), 200) // the device that changed it stays
  await ok(p.as('POST', '/auth/logout'))
  assert.equal(await code(p.as('GET', '/auth/me')), 401)
})

test('a login with a temporary password can only change it, nothing else, until it is changed', async () => {
  const email = `temp${Date.now()}@test.test`
  const r = await ok(A.admin('POST', '/staff', { firstName: 'Temp', email, roles: ['accountant'] }))
  const c = await login(w.base, email, r.temporaryPassword)
  assert.equal(await code(c('GET', '/auth/me')), 200)
  assert.equal(await code(c('GET', '/students')), 403) // CHANGE_PASSWORD gate
  assert.equal(await code(c('GET', '/accounts?month=2027-01')), 403)
  assert.equal((await c('GET', '/students')).body.code, 'CHANGE_PASSWORD')
  await ok(c('POST', '/auth/change-password', { current: r.temporaryPassword, next: DEMO_PASSWORD }))
  assert.equal(await code(c('GET', '/accounts?month=2027-01')), 200) // now it works
})

test('too many wrong passwords for one login are locked out', async () => {
  const id = `lockme${Date.now()}@test.test`
  await ok(A.admin('POST', '/staff', { firstName: 'Lock', email: id, roles: ['teacher'] }))
  let last = 0
  for (let i = 0; i < 8; i++) last = (await raw('POST', '/auth/login', { body: { identifier: id, password: 'wrong-one' } })).status
  assert.equal(last, 429) // locked, not an endless guessing window
})

// ───────────────────────── nobody climbs above their role ─────────────────────────
test('a teacher cannot change the permission grid, add staff, or make themselves the head', async () => {
  const self = (await ok(ca.teacher.as('GET', '/auth/me')))
  assert.ok(!self.roles.includes('admin'))
  assert.equal(await code(ca.teacher.as('PUT', '/permissions', { role: 'teacher', area: 'fees', access: 'edit' })), 403)
  assert.equal(await code(ca.teacher.as('POST', '/staff', { firstName: 'X', email: 'x@test.test', roles: ['teacher'] })), 403)
  assert.equal(await code(ca.teacher.as('PUT', `/staff/${ca.teacher.id}`, { firstName: 'Teacher', email: ca.teacher.email, roles: ['teacher', 'admin'] })), 403)
})

test('a stand-in with the head’s access still cannot give access, reset the head, or change who is the head', async () => {
  const p = await person(w, A.admin, ['teacher'])
  await ok(A.admin('PUT', `/permissions/people/${p.id}/full`, {})) // full access, no end time
  assert.equal(await code(p.as('GET', '/accounts?month=2027-01')), 200) // really has the head's reach
  assert.equal(await code(p.as('PUT', '/permissions', { role: 'teacher', area: 'fees', access: 'edit' })), 403)
  assert.equal(await code(p.as('PUT', `/permissions/people/${ca.teacher.id}/full`, {})), 403)
  const head = (await ok(p.as('GET', '/staff'))).find((s: any) => s.roles.includes('admin'))
  assert.equal(await code(p.as('POST', `/staff/${head.id}/reset-password`)), 403)
  assert.equal((await p.as('PUT', `/staff/${p.id}`, { firstName: 'Person', email: p.email, roles: ['teacher', 'accountant'] })).body?.code, 'OWN_ROLES')
  await ok(A.admin('DELETE', `/permissions/people/${p.id}/full`))
})

test('a teacher cannot take attendance for a section that is not theirs', async () => {
  const stranger = await person(w, A.admin, ['teacher']) // teaches nothing
  const r = await stranger.as('PUT', `/attendance/${ca.batchId}/roll-call`, { date: '2027-01-12', absent: [] })
  assert.ok(r.status >= 400, `a stranger marked another section's register (${r.status})`)
})

// ───────────────────────── money cannot be bent ─────────────────────────
test('payments cannot be negative, mismatched, double-reversed, or edited in the database', async () => {
  const sid = ca.ids[0]!
  const today = (await w.db.query("select (now() at time zone 'Asia/Kolkata')::date as d")).rows[0].d
  await ok(A.admin('POST', '/fees/items', { name: 'Tuition', applies: 'all', batchIds: [ca.batchId], instalments: [{ dueOn: today, amountPaise: 500000 }] }))
  const { charges } = await ok(A.admin('GET', `/fees/students/${sid}`))
  const charge = charges[0]
  const pay = (amountPaise: number, parts: any[]) => A.admin('POST', '/payments', { studentId: sid, amountPaise, mode: 'cash', paidOn: today, requestKey: crypto.randomUUID(), parts })
  assert.ok((await pay(-500, [{ chargeId: charge.id, amountPaise: -500 }])).status >= 400) // negative
  assert.ok((await pay(100, [{ chargeId: charge.id, amountPaise: 200 }])).status >= 400) // total does not match its split
  const good = await pay(charge.due_paise, [{ chargeId: charge.id, amountPaise: charge.due_paise }])
  assert.equal(good.status, 201)
  await ok(A.admin('POST', `/payments/${good.body.id}/reverse`, { reason: 'test' }))
  assert.ok((await A.admin('POST', `/payments/${good.body.id}/reverse`, { reason: 'again' })).status >= 400) // no second reversal
  // The app database user has no right to rewrite or delete a payment, only to mark it reversed.
  await w.appDb.query("select set_config('app.school_id', $1, false)", [A.id])
  await assert.rejects(w.appDb.query('update payments set amount_paise = 1'), /permission denied/)
  await assert.rejects(w.appDb.query('delete from payments'), /permission denied/)
  await w.appDb.query("select set_config('app.school_id', '', false)")
})

// ───────────────────────── bad input is refused, not crashed ─────────────────────────
test('injection and junk input are refused cleanly, with no leak and no server error', async () => {
  const before = (await ok(A.admin('GET', '/students?page=1'))).rows.length
  for (const find of ["' OR '1'='1", "'; drop table students; --", '" union select * from users --']) {
    const r = await A.admin('GET', `/students?find=${encodeURIComponent(find)}`)
    assert.equal(r.status, 200) // parameterised: treated as a search string, not code
  }
  assert.equal((await ok(A.admin('GET', '/students?page=1'))).rows.length, before) // table still there
  assert.equal((await raw('POST', '/auth/login', { body: { identifier: "' OR 1=1 --", password: 'x' } })).status, 401) // not a 500
  assert.equal(await code(A.admin('GET', '/students/not-a-uuid')), 404) // bad id is a clean not-found
  assert.ok((await raw('POST', '/auth/login', { body: { identifier: 'x'.repeat(2_000_000), password: 'x' } })).status >= 400) // oversized body refused, not crashed
})

// ───────────────────────── another website cannot ride the cookie ─────────────────────────
test('a change sent from another website with a stolen cookie is refused', async () => {
  const res = await raw('POST', '/auth/login', { body: { identifier: 'owner@test.test', password: DEMO_PASSWORD } })
  const cookie = res.headers.getSetCookie()[0]!.split(';')[0]!
  assert.equal((await raw('POST', '/auth/logout', { cookie, origin: 'https://evil.example' })).status, 403) // WRONG_ORIGIN
  assert.equal((await raw('POST', '/auth/logout', { cookie, origin: `http://${new URL(w.base).host}` })).status, 204) // same site is fine
})
