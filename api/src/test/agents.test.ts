// Role agents working together: each test has two or more roles acting, and checks that a change made by
// one role reaches the others the way it should. This is the cross-role side of the app — a head changes
// what a role may do, a head is handed over, a child is moved, a register is marked — and everyone else
// must see the right thing at once. Runs on every push, beside the single-role boundary checks in security.test.ts.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { classroom, ok, person, start, type World } from './setup.js'

let w: World
let A: World['a']
let B: World['b']
before(async () => {
  w = await start()
  A = w.a
  B = w.b
})
after(() => w.stop())

/** The status of a request, without throwing on a refusal. */
const st = async (p: Promise<{ status: number }>) => (await p).status
/** India's date, the one the app counts as "today". */
const today = async () => (await w.db.query("select (now() at time zone 'Asia/Kolkata')::date as d")).rows[0].d
/** One person's alerts right now. */
const alerts = (who: World['a']['admin']) => ok(who('GET', '/notifications')) as Promise<{ type: string; body: string }[]>

// ───────────────────────── the head changes what a role may do ─────────────────────────
test('a change to what a role can do reaches everyone who holds that role, at once', async () => {
  const [one, two] = [await person(w, A.admin, ['teacher']), await person(w, A.admin, ['teacher'])]
  // Teachers cannot see fees to begin with.
  for (const t of [one, two]) assert.equal(await st(t.as('GET', '/fees/sections')), 403)

  await ok(A.admin('PUT', '/permissions', { role: 'teacher', area: 'fees', access: 'view' }))

  // Both teachers can now see fees, and both see it in their own access, without logging in again.
  for (const t of [one, two]) {
    assert.equal((await ok(t.as('GET', '/auth/me'))).access.fees, 'view')
    assert.equal(await st(t.as('GET', '/fees/sections')), 200)
    assert.equal(await st(t.as('POST', '/fees/items', {})), 403) // view, not edit — they still cannot change fees
  }

  await ok(A.admin('PUT', '/permissions', { role: 'teacher', area: 'fees', access: 'none' }))
  for (const t of [one, two]) assert.equal(await st(t.as('GET', '/fees/sections')), 403) // and the door closes again for all of them
})

// ───────────────────────── the head is handed over ─────────────────────────
test('handing over the head promotes the new head and demotes the old one, for both of them', async () => {
  const bHeadId = (await ok(B.admin('GET', '/staff'))).find((s: any) => s.roles.includes('admin')).id
  // A head keeps their other roles when they hand over, so a head with only the head role is given a teaching role first — as a real head usually has.
  await ok(B.admin('PUT', `/staff/${bHeadId}`, { firstName: 'Admin', email: 'admin.b@test.test', roles: ['teacher', 'admin'] }))
  const heir = await person(w, B.admin, ['teacher'])
  assert.ok(!(await ok(heir.as('GET', '/auth/me'))).roles.includes('admin'))
  assert.equal(await st(heir.as('GET', '/permissions')), 403) // an ordinary teacher cannot reach the head-only grid

  await ok(B.admin('PUT', `/staff/${heir.id}`, { firstName: 'Person', email: heir.email, roles: ['teacher', 'admin'], handOver: true }))

  // The heir is the head now.
  assert.ok((await ok(heir.as('GET', '/auth/me'))).roles.includes('admin'))
  assert.equal(await st(heir.as('GET', '/permissions')), 200)
  // And the old head is not, at once, on the session they already had open.
  assert.ok(!(await ok(B.admin('GET', '/auth/me'))).roles.includes('admin'))
  assert.equal(await st(B.admin('GET', '/permissions')), 403)

  // Hand it back, so the rest of the suite still has B's usual head.
  await ok(heir.as('PUT', `/staff/${bHeadId}`, { firstName: 'Admin', email: 'admin.b@test.test', roles: ['teacher', 'admin'], handOver: true }))
  assert.ok((await ok(B.admin('GET', '/auth/me'))).roles.includes('admin'))
})

// ───────────────────────── the office moves a child ─────────────────────────
test('moving a student to another section re-charges the right fees, and the parent sees it', async () => {
  const c = await classroom(w, A, 'MOVE-1', ['Isha'])
  const other = await ok(A.admin('POST', '/batches', { name: 'MOVE-2', standardId: A.classes[0].id, yearId: A.year.id }))
  const day = await today()
  const sid = c.ids[0]
  await ok(A.admin('POST', '/fees/items', { name: 'Section one fee', applies: 'all', batchIds: [c.batchId], instalments: [{ dueOn: day, amountPaise: 100000 }] }))
  await ok(A.admin('POST', '/fees/items', { name: 'Section two fee', applies: 'all', batchIds: [other.id], instalments: [{ dueOn: day, amountPaise: 250000 }] }))

  const before = JSON.stringify(await ok(c.parent('GET', `/my/${sid}/fees`)))
  assert.ok(before.includes('Section one fee') && !before.includes('Section two fee'))

  await ok(A.admin('POST', `/students/${sid}/section`, { batchId: other.id, from: day }))

  const after = JSON.stringify(await ok(c.parent('GET', `/my/${sid}/fees`)))
  assert.ok(after.includes('Section two fee'), 'the new section’s fee did not reach the parent')
  assert.notEqual(after, before)
})

// ───────────────────────── a teacher marks the register ─────────────────────────
test('a teacher marking a child absent notifies the parent, and correcting it takes the alert back', async () => {
  const c = await classroom(w, A, 'ATT-1', ['Jatin'])
  const sid = c.ids[0]
  const day = await today()

  await ok(c.teacher.as('PUT', `/attendance/${c.batchId}/roll-call`, { date: day, absent: [sid] }))
  const sent = await alerts(c.parent)
  assert.ok(sent.some((n) => n.type === 'absence'), 'the parent was not told their child was marked absent')

  await ok(c.teacher.as('PUT', `/attendance/${c.batchId}/roll-call`, { date: day, absent: [] })) // the teacher fixes a wrong mark
  assert.ok(!(await alerts(c.parent)).some((n) => n.type === 'absence'), 'the absence alert was not taken back')
})

// ───────────────────────── the diary carries both ways ─────────────────────────
test('a note from a teacher reaches the parent, and the parent’s reply reaches the teacher', async () => {
  const c = await classroom(w, A, 'DIARY-1', ['Kiran'])
  const sid = c.ids[0]
  const before = (await alerts(c.parent)).length

  await ok(c.teacher.as('POST', '/diary', { batchId: c.batchId, body: 'Please bring a water bottle tomorrow.' }))
  assert.ok((await alerts(c.parent)).length > before, 'the parent was not alerted to the diary note')

  await ok(c.parent('POST', `/my/${sid}/diary`, { body: 'Thank you, noted.' }))
  const thread = JSON.stringify(await ok(c.teacher.as('GET', `/diary/thread?student=${sid}`)))
  assert.ok(thread.includes('Thank you, noted.'), 'the parent’s reply did not reach the teacher')
})

// ───────────────────────── the platform owner pauses a school ─────────────────────────
test('when the platform owner pauses a school, the head, teacher and parent are all locked out at once', async () => {
  const c = await classroom(w, B, 'PAUSE-1', ['Lata'])
  assert.equal(await st(B.admin('GET', '/students?page=1')), 200)
  assert.equal(await st(c.teacher.as('GET', '/students?page=1')), 200)

  await ok(w.owner('PUT', `/platform/schools/${B.id}`, { isOn: false, reason: 'payment' }))

  assert.ok((await st(B.admin('GET', '/students?page=1'))) >= 400, 'the head still reached the school while it was paused')
  assert.ok((await ok(B.admin('GET', '/auth/me'))).paused, 'the head was not told the school is paused')
  assert.ok((await st(c.teacher.as('GET', '/students?page=1'))) >= 400)
  assert.ok((await st(c.parent('GET', `/my/${c.ids[0]}/fees`))) >= 400)

  await ok(w.owner('PUT', `/platform/schools/${B.id}`, { isOn: true }))

  assert.equal(await st(B.admin('GET', '/students?page=1')), 200, 'the head was not let back in after the school started again')
  assert.equal(await st(c.teacher.as('GET', '/students?page=1')), 200)
})
