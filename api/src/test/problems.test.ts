import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { plain } from '../platform/problems.js'
import { classroom, ok, person, start, type World } from './setup.js'

let w: World
before(async () => { w = await start() })
after(() => w.stop())

const list = async () => (await ok(w.owner('GET', '/platform/problems'))) as any[]
/** They are written after the answer has gone out. */
const until = async (fits: (all: any[]) => boolean) => { for (let i = 0; i < 50; i++) { const all = await list(); if (fits(all)) return all; await sleep(40) } return list() }

test('a failure reaches the platform owner by itself, once, with everyone it happened to', async () => {
  const c = await classroom(w, w.b, 'P1', ['Ana'])
  await w.db.query('alter table holidays rename to holidays_gone')
  const r = await w.a.admin('GET', '/holidays')
  assert.deepEqual([r.status, r.body.code], [500, 'SERVER_ERROR'])
  assert.doesNotMatch(r.body.message, /relation/)
  await w.a.admin('GET', '/holidays')
  await w.b.admin('GET', '/holidays')
  await w.db.query('alter table holidays_gone rename to holidays')
  const [p, ...rest] = await until((all) => all[0]?.times === 3)
  assert.equal(rest.length, 0)
  assert.deepEqual([p.kind, p.place, p.what, p.times, p.people, p.schools], ['server', 'GET /holidays', 'error: relation "holidays" does not exist', 3, 2, ['School a', 'School b']])
  assert.match(p.detail, /^at async Object.rows \(api\//)
  assert.equal((await ok(w.owner('GET', '/auth/me'))).waiting.problems, 1)
  assert.equal((await w.a.admin('GET', '/platform/problems')).status, 403)

  await ok(w.owner('PUT', `/platform/problems/${p.id}`, { answer: 'It is fixed.' }))
  for (const s of [w.a, w.b]) assert.equal((await ok(s.admin('GET', '/notifications')))[0].body, 'It is fixed.')
  assert.equal((await ok(c.parent('GET', '/notifications'))).length, 0)
  assert.equal((await ok(w.owner('GET', '/auth/me'))).waiting.problems, 0)
  assert.equal((await w.owner('PUT', `/platform/problems/${p.id}`, {})).status, 404)
})

test('refusals and wrong input are not problems', async () => {
  const before = (await list()).length
  await w.a.admin('GET', '/batches/not-an-id')
  await w.a.admin('POST', '/holidays', {})
  await w.a.admin('GET', '/nothing')
  const big = await w.a.admin('POST', '/holidays', { reason: 'x'.repeat(200_000) })
  assert.deepEqual([big.status, big.body.code], [413, 'BAD_REQUEST'])
  await sleep(200)
  assert.equal((await list()).length, before)
})

test('staff can write about what the app cannot notice, and get an answer', async () => {
  const c = await classroom(w, w.a, 'P2', ['Bo'])
  assert.equal((await c.parent('POST', '/problems', { page: '/my', message: 'Wrong' })).status, 403)
  await ok(c.teacher.as('POST', '/problems', { page: '/exams', message: 'The total is wrong' }))
  const p = (await list()).find((x) => x.kind === 'report')
  assert.deepEqual([p.what, p.place, p.schools], ['The total is wrong', '/exams', ['School a']])
  await ok(w.owner('PUT', `/platform/problems/${p.id}`, { answer: 'Corrected' }))
  assert.equal((await ok(c.teacher.as('GET', '/notifications')))[0].body, 'About the problem you reported: Corrected')
})

test('a broken page is recorded, but one person cannot fill the list', async () => {
  const { as } = await person(w, w.a.admin, ['teacher'])
  for (let i = 0; i < 35; i++) await ok(as('POST', '/problems/screen', { page: '/diary', what: `TypeError: broken ${'x'.repeat(i)}` }))
  assert.equal((await list()).filter((p) => p.kind === 'screen').length, 30)
  assert.equal((await as('POST', '/problems', { page: '/', message: 'One more' })).status, 429)
})

test('what people typed is left out', () => {
  assert.equal(plain('error: invalid input syntax for type date: "Ravi 12"\nmore'), 'error: invalid input syntax for type date: …')
  assert.equal(plain('Failed for +919876543210 and a.b@c.in in 0b9f0a52-1111-4222-8333-444455556666'), 'Failed for +… and … in …')
  assert.equal(plain('Unexpected token, "Ravi" is not valid JSON'), 'Unexpected token, … is not valid JSON')
})
