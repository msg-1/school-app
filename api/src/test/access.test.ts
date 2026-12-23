// Logins and who may open what: how long a login lasts, when it stops, and what each person can reach.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { RequestMethod } from '@nestjs/common'
import { CONTROLLERS } from '../app.js'
import { type Area, moduleOf } from '../common/permissions.js'
import { client, DEMO_PASSWORD, firstLogin, login, type Client } from '../demo.js'
import { codeAt } from '../common/totp.js'
import { classroom, ok, person, start, type World } from './setup.js'

let w: World
let head: Client
let today: string
before(async () => {
  w = await start()
  head = w.a.admin
  today = (await w.db.query(`select (now() at time zone 'Asia/Kolkata')::date as d`)).rows[0].d
  await ok(head('PUT', '/settings/weeklyOff', { value: [] }))
})
after(() => w.stop())

const NOWHERE = '00000000-0000-4000-8000-000000000000'
const code = async (p: ReturnType<Client>) => { const r = await p; return [r.status, r.body?.code] }
const status = async (p: ReturnType<Client>) => (await p).status
const day = (n: number) => new Date(Date.parse(today) + n * 86_400_000).toISOString().slice(0, 10)
const month = () => today.slice(0, 7)
/** A login where the test sets the headers itself. */
const signIn = (identifier: string, password: string, headers: Record<string, string> = {}, more = {}) =>
  fetch(`${w.base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ identifier, password, ...more }) })
const cookieOf = async (identifier: string) => (await signIn(identifier, DEMO_PASSWORD)).headers.getSetCookie()[0]!.split(';')[0]!
const send = async (cookie: string, method: string, path: string, headers: Record<string, string> = {}, body?: unknown) => {
  const r = await fetch(`${w.base}/api${path}`, { method, headers: { cookie, ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) })
  return { status: r.status, body: await r.json().catch(() => null) as any }
}
const studentLogin = async (as: Client, id: string) => { const m = await ok(as('POST', `/students/${id}/login`)); return firstLogin(w.base, m.login, m.password) }
/** A new school with one section, its teacher, a parent and a student. */
async function school(name: string) {
  const email = `head.${name.toLowerCase()}@test.test`
  const s = await ok(w.owner('POST', '/platform/schools', { name, pack: 'large', firstName: 'Head', email }))
  const admin = await firstLogin(w.base, email, s.temporaryPassword)
  await ok(admin('PUT', '/structure/courses', { add: ['primary'] }))
  const [course] = (await ok(admin('GET', '/structure'))).courses
  const [year] = await ok(admin('GET', '/years'))
  const all = { id: s.id as string, admin, year, course, classes: course.classes as any[] }
  const c = await classroom(w, all, name, [`${name} child`])
  return { ...all, email, c, child: c.ids[0]!, student: await studentLogin(admin, c.ids[0]!) }
}

describe('how long a login lasts', () => {
  test('it ends 7 days after the last use, and only the platform owner has a fixed end', async () => {
    const p = await person(w, head, ['teacher'])
    const left = async () => (await w.db.query(`select extract(epoch from s.expires_at - now()) / 86400 as days from sessions s join users u on u.id = s.user_id where u.email = $1`, [p.email])).rows.map((r) => Number(r.days))
    assert.ok((await left()).every((d) => d > 6.99 && d <= 7))
    const move = (time: string) => w.db.query(`update sessions s set expires_at = now() + $2::interval from users u where u.id = s.user_id and u.email = $1`, [p.email, time])
    // Opening the app again counts as use, once a day. The browser gets the new end too.
    await move('6 days 12 hours')
    await ok(p.as('GET', '/auth/me'))
    assert.ok((await left()).every((d) => d < 6.6))
    await move('1 minute')
    await ok(p.as('GET', '/auth/me'))
    assert.ok((await left()).every((d) => d > 6.99 && d <= 7))
    const cookie = await cookieOf(p.email)
    await move('1 minute')
    const again = await fetch(`${w.base}/api/auth/me`, { headers: { cookie } })
    assert.ok(again.headers.getSetCookie()[0]!.startsWith(`${cookie};`) && again.headers.getSetCookie()[0]!.includes('Max-Age=604800'))
    const owner = `from users u where u.id = s.user_id and u.email = 'owner@test.test'`
    await w.db.query(`update sessions s set expires_at = now() + interval '1 hour' ${owner}`)
    await ok(w.owner('GET', '/auth/me'))
    assert.ok((await w.db.query(`select 1 from sessions s, users u where u.id = s.user_id and u.email = 'owner@test.test' and s.expires_at > now() + interval '2 hours'`)).rowCount === 0)
    await w.db.query(`update sessions s set expires_at = now() + interval '7 days' ${owner}`)
    await move('-1 second')
    for (const path of ['/auth/me', '/holidays', '/notifications']) assert.deepEqual(await code(p.as('GET', path)), [401, 'LOGIN_NEEDED'], path)
    // The next login works, and clears the old one away.
    await login(w.base, p.email, DEMO_PASSWORD)
    assert.equal((await left()).length, 1)
  })
  test('the cookie of someone who logged out is worth nothing', async () => {
    const p = await person(w, head, ['teacher'])
    const cookie = await cookieOf(p.email)
    assert.equal((await send(cookie, 'GET', '/auth/me')).status, 200)
    assert.equal((await send(cookie, 'POST', '/auth/logout')).status, 204)
    const r = await send(cookie, 'GET', '/auth/me')
    assert.deepEqual([r.status, r.body.code, r.body.message], [401, 'LOGIN_NEEDED', 'Log in to continue.'])
    assert.equal(await status(p.as('GET', '/auth/me')), 200, 'their other device stays')
  })
  test('scripts cannot read the cookie, other websites do not get it, and in production it needs HTTPS', async () => {
    const { email } = await person(w, head, ['teacher'])
    const flags = async () => (await signIn(email, DEMO_PASSWORD)).headers.getSetCookie()[0]!.split('; ').slice(1).filter((f) => !f.startsWith('Expires')).sort()
    const was = process.env.NODE_ENV
    try {
      process.env.NODE_ENV = 'production'
      assert.deepEqual(await flags(), ['HttpOnly', 'Max-Age=604800', 'Path=/', 'SameSite=Lax', 'Secure'])
      delete process.env.NODE_ENV
      assert.deepEqual(await flags(), ['HttpOnly', 'Max-Age=604800', 'Path=/', 'SameSite=Lax'])
    } finally { if (was === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = was }
  })
  test('no change is accepted from another website, whatever kind it is', async () => {
    const cookie = await cookieOf((await person(w, head, ['teacher'])).email)
    const host = new URL(w.base).host
    for (const origin of ['https://other.test', 'null', `https://${host}.other.test`])
      for (const [method, path] of [['POST', '/notifications/read'], ['PUT', `/holidays/${NOWHERE}`], ['DELETE', `/holidays/${NOWHERE}`]] as const) {
        const r = await send(cookie, method, path, { origin })
        assert.deepEqual([r.status, r.body?.code], [403, 'WRONG_ORIGIN'], `${method} ${origin}`)
      }
    assert.equal((await send(cookie, 'POST', '/notifications/read', { origin: `http://${host}` })).status, 204)
  })
})

describe('access stops at once', () => {
  test('for staff who are switched off, on every device, and at the next login', async () => {
    const p = await person(w, head, ['accountant'])
    const other = await login(w.base, p.email, DEMO_PASSWORD)
    assert.equal(await status(other('GET', '/fees/sections')), 200)
    await ok(head('PUT', `/staff/${p.id}`, { firstName: 'P', email: p.email, roles: ['accountant'], isActive: false }))
    const again = await login(w.base, p.email, DEMO_PASSWORD)
    for (const as of [p.as, other, again]) {
      for (const path of ['/fees/sections', '/students', '/holidays', '/accounts?month=2026-12']) assert.equal(await status(as('GET', path)), 403, path)
      const me = await ok(as('GET', '/auth/me'))
      assert.deepEqual([me.school, me.roles, me.schools, me.children], [null, [], [], []])
      assert.deepEqual(await ok(as('GET', '/notifications')), [])
      assert.equal(await status(as('POST', '/auth/school', { schoolId: w.a.id })), 403)
    }
  })
  test('for a parent and a student when the student leaves', async () => {
    const c = await classroom(w, w.a, 'Leaves', ['Gone'])
    const kid = await studentLogin(head, c.ids[0]!)
    for (const as of [c.parent, kid]) assert.equal(await status(as('GET', `/my/${c.ids[0]}/attendance?month=${month()}`)), 200)
    await ok(head('POST', `/students/${c.ids[0]}/exit`, { on: today, tcNo: '1', reason: 'Moved' }))
    for (const as of [c.parent, kid]) {
      for (const path of [`/my/${c.ids[0]}/attendance?month=${month()}`, `/my/${c.ids[0]}/diary`, '/my/holidays']) assert.equal(await status(as('GET', path)), 403, path)
      assert.deepEqual((await ok(as('GET', '/auth/me'))).children, [])
    }
  })
  test('for one child only, when the parent has another child here', async () => {
    const c = await classroom(w, w.a, 'Two', ['Stays'])
    const second = await ok(head('POST', '/students', { firstName: 'Goes', phone: c.phone, admissionNo: 'Two-9', joinedOn: today, batchId: c.batchId }))
    assert.equal(await status(c.parent('GET', `/my/${second.id}/fees`)), 200)
    await ok(head('POST', `/students/${second.id}/exit`, { on: today, tcNo: '1', reason: 'Moved' }))
    assert.deepEqual([await status(c.parent('GET', `/my/${second.id}/fees`)), await status(c.parent('GET', `/my/${c.ids[0]}/fees`))], [404, 200])
  })
  test('for a parent whose number was taken off the child', async () => {
    const c = await classroom(w, w.a, 'Number', ['Kid'])
    const s = await ok(head('GET', `/students/${c.ids[0]}`))
    assert.equal(await status(c.parent('GET', `/my/${s.id}/fees`)), 200)
    await ok(head('PUT', `/students/${s.id}`, { firstName: 'Kid', phone: '9722200001', admissionNo: s.admission_no, joinedOn: s.joined_on }))
    assert.equal(await status(c.parent('GET', `/my/${s.id}/fees`)), 403)
    assert.deepEqual((await ok(c.parent('GET', '/auth/me'))).children, [])
  })
  test('for everyone in a paused school, students and open update links too, and it comes back with the school', async () => {
    const s = await school('Pausing')
    const link = (await ok(s.admin('POST', `/students/${s.child}/link`))).path.replace('/update/', '/update-link/')
    const nobody = await client(w.base)
    const all: [Client, string][] = [[s.admin, '/staff'], [s.c.teacher.as, '/diary'], [s.c.parent, `/my/${s.child}/fees`], [s.student, `/my/${s.child}/tests`], [nobody, link]]
    for (const [as, path] of all) assert.equal(await status(as('GET', path)), 200, path)
    await ok(w.owner('PUT', `/platform/schools/${s.id}`, { isOn: false, reason: 'asked' }))
    for (const [as, path] of all) assert.equal(await status(as('GET', path)), as === nobody ? 404 : 403, path)
    for (const as of [s.admin, s.c.teacher.as, s.c.parent, s.student]) assert.equal(await status(as('POST', '/auth/school', { schoolId: s.id })), 403)
    await ok(w.owner('PUT', `/platform/schools/${s.id}`, { isOn: true }))
    for (const [as, path] of all) assert.equal(await status(as('GET', path)), 200, path)
  })
  test('an open page is told that it can no longer use the school, not that another one was opened', async () => {
    const p = await person(w, head, ['accountant'])
    const cookie = await cookieOf(p.email)
    const page = { 'x-school': w.a.id }
    assert.equal((await send(cookie, 'GET', '/fees/sections', page)).status, 200)
    await ok(head('PUT', `/staff/${p.id}`, { firstName: 'P', email: p.email, roles: ['accountant'], isActive: false }))
    const r = await send(cookie, 'GET', '/fees/sections', page)
    assert.deepEqual([r.status, r.body.code], [409, 'SCHOOL_CHANGED'], 'this code makes the page load again')
    assert.ok(!r.body.message.includes('another school'), r.body.message)
  })
  test('for the parent whose password the office resets', async () => {
    const c = await classroom(w, w.a, 'Reset', ['Kid'])
    const second = await login(w.base, c.phone, DEMO_PASSWORD)
    const r = await ok(head('POST', `/students/${c.ids[0]}/reset-password`))
    for (const as of [c.parent, second]) assert.deepEqual(await code(as('GET', '/auth/me')), [401, 'LOGIN_NEEDED'])
    assert.equal((await signIn(c.phone, DEMO_PASSWORD)).status, 401, 'the old password')
    await firstLogin(w.base, c.phone, r.password)
  })
})

describe('temporary passwords and wrong ones', () => {
  test('before the change nothing is saved or shown', async () => {
    const c = await classroom(w, w.a, 'Temp', ['Kid'])
    await ok(c.teacher.as('POST', '/diary', { batchId: c.batchId, body: 'Bring a hat' }))
    const { password } = await ok(head('POST', `/students/${c.ids[0]}/reset-password`))
    const as = await login(w.base, c.phone, password)
    for (const [method, path, body] of [['GET', `/my/${c.ids[0]}/fees`], ['GET', '/my/holidays'], ['POST', `/my/${c.ids[0]}/diary`, { body: 'x' }]] as const) assert.deepEqual(await code(as(method, path, body)), [403, 'CHANGE_PASSWORD'], path)
    assert.deepEqual(await ok(as('GET', '/notifications')), [])
    // Alerts they have not seen must not count as read.
    await as('POST', '/notifications/read')
    assert.equal((await w.db.query(`select 1 from notifications n join users u on u.id = n.user_id where u.phone = $1 and n.read_at is null and n.body like '%hat%'`, [`+91${c.phone}`])).rowCount, 1)
  })
  test('after 30 days it also stops on a page that was left open', async () => {
    const r = await ok(head('POST', '/staff', { firstName: 'Open', email: 'open.page@test.test', roles: ['driver'] }))
    const as = await login(w.base, 'open.page@test.test', r.temporaryPassword)
    await w.db.query(`update users set temporary_since = temporary_since - interval '31 days' where email = 'open.page@test.test'`)
    assert.ok((await status(as('POST', '/auth/change-password', { current: r.temporaryPassword, next: DEMO_PASSWORD }))) >= 400)
  })
  test('staff cannot report a problem with a temporary password', async () => {
    const r = await ok(head('POST', '/staff', { firstName: 'New', email: 'report.temp@test.test', roles: ['driver'] }))
    const as = await login(w.base, 'report.temp@test.test', r.temporaryPassword)
    assert.deepEqual(await code(as('POST', '/problems', { page: '/', message: 'Hello' })), [403, 'CHANGE_PASSWORD'])
  })
  test('the right person gets in after waiting, and each wrong round waits longer, up to 15 minutes', async () => {
    const p = await person(w, head, ['driver'])
    const at = { 'x-forwarded-for': '203.0.113.50' }
    const name = `${p.email}|203.0.113.50`
    const minutes = async () => Math.round(Number((await w.db.query('select extract(epoch from locked_until - now()) / 60 as m from login_attempts where identifier = $1', [name])).rows[0].m))
    const waited = () => w.db.query(`update login_attempts set locked_until = now() - interval '1 second' where identifier = $1`, [name])
    for (let i = 0; i < 5; i++) await signIn(p.email, 'x', at)
    const waits = [await minutes()]
    assert.equal((await signIn(p.email, DEMO_PASSWORD, at)).status, 429)
    for (let i = 0; i < 5; i++) { await waited(); assert.equal((await signIn(p.email, 'x', at)).status, 401); waits.push(await minutes()) }
    assert.deepEqual(waits, [1, 2, 4, 8, 15, 15])
    await waited()
    assert.equal((await signIn(p.email, DEMO_PASSWORD, at)).status, 204)
    // And starts again from nothing.
    for (let i = 0; i < 4; i++) assert.equal((await signIn(p.email, 'x', at)).status, 401)
    assert.equal((await signIn(p.email, DEMO_PASSWORD, at)).status, 204)
  })
  test('one person who tries again and again does not lock out the school they share the internet with', async () => {
    const [stuck, friend] = [await person(w, head, ['driver']), await person(w, head, ['teacher'])]
    const at = { 'x-forwarded-for': '203.0.113.60' }
    const got = []
    for (let i = 0; i < 80; i++) got.push((await signIn(stuck.email, 'x', at)).status)
    assert.deepEqual([got.filter((s) => s === 401).length, got.filter((s) => s === 429).length], [5, 75])
    assert.equal((await signIn(friend.email, DEMO_PASSWORD, at)).status, 204)
  })
  test('60 wrong tries by many people from one address hold up everyone there, and nobody elsewhere', async () => {
    const p = await person(w, head, ['teacher'])
    const at = { 'x-forwarded-for': '203.0.113.70' }
    for (let i = 0; i < 60; i++) await signIn(`many${i}@test.test`, 'x', at)
    assert.equal((await signIn(p.email, DEMO_PASSWORD, at)).status, 429)
    assert.equal((await signIn(p.email, DEMO_PASSWORD, { 'x-forwarded-for': '203.0.113.71' })).status, 204)
  })
  test('one home with many of the long kind of address counts as one address', async () => {
    for (let i = 0; i < 60; i++) await signIn(`long${i}@test.test`, 'x', { 'x-forwarded-for': `2001:db8:5:6::${i + 1}` })
    assert.equal((await signIn('long99@test.test', 'x', { 'x-forwarded-for': '2001:db8:5:6:7:8:9:a' })).status, 429)
    assert.equal((await signIn('long99@test.test', 'x', { 'x-forwarded-for': '2001:db8:5:7::1' })).status, 401)
  })
  test('long answers are sent packed, and a year typed with two digits is refused', async () => {
    const r = await fetch(`${w.base}/api/settings`, { headers: { cookie: await cookieOf('admin.a@test.test') } })
    assert.deepEqual([r.status, r.headers.get('content-encoding')], [200, 'gzip'])
    assert.equal(await status(head('POST', '/holidays', { from: '0026-12-23', to: '0026-12-23', reason: 'Old' })), 400)
    await ok(head('POST', '/holidays', { from: '2027-01-26', to: '2027-01-26', reason: 'New' }))
  })
  test('turning off the second step needs a right code, and guesses are limited', async () => {
    const me = 'owner@test.test'
    const now = () => Math.floor(Date.now() / 30_000)
    const { secret } = await ok(w.owner('POST', '/auth/second-step', { password: DEMO_PASSWORD }))
    await ok(w.owner('POST', '/auth/second-step/confirm', { secret, code: codeAt(secret, now() - 1), password: DEMO_PASSWORD }))
    try {
      const wrong = codeAt(secret, now() + 900)
      assert.deepEqual(await code(w.owner('DELETE', '/auth/second-step', { password: 'x', code: codeAt(secret, now()) })), [400, 'WRONG_PASSWORD'])
      const got = []
      for (let i = 0; i < 8; i++) got.push(await status(w.owner('DELETE', '/auth/second-step', { password: DEMO_PASSWORD, code: wrong })))
      assert.ok(got.includes(429), `no limit on wrong codes: ${got}`)
      assert.equal((await ok(w.owner('GET', '/auth/me'))).secondStep, true)
    } finally {
      await w.db.query('update users set totp_secret = null where email = $1', [me])
      await w.db.query(`delete from login_attempts where identifier like 'change:%' or identifier like 'code:%'`)
    }
  })
})

describe('own records only', () => {
  test('a teacher of another section reaches nothing of this one', async () => {
    const [mine, theirs] = [await classroom(w, w.a, 'Own1', ['Mine']), await classroom(w, w.a, 'Own2', ['Theirs'])]
    const [s1, s2] = w.a.classes[0].subjects as any[]
    for (const s of [s1, s2]) await w.db.query('update subjects set is_elective = false where id = $1', [s.id])
    await ok(head('PUT', `/batches/${mine.batchId}/subjects/${s1.id}`, { teacherId: mine.teacher.id }))
    await ok(head('PUT', `/batches/${theirs.batchId}/subjects/${s2.id}`, { teacherId: theirs.teacher.id }))
    const chapter = await ok(head('POST', `/syllabus/${s2.id}/chapters`, { title: 'Own' }))
    await ok(head('POST', `/syllabus/chapters/${chapter.id}/questions`, { questions: [{ body: '1+1?', options: ['2', '3'], answer: 0, marks: 1 }] }))
    const [question] = (await ok(head('GET', `/syllabus/${s2.id}`))).chapters.find((c: any) => c.id === chapter.id).questions
    const { ids: [quiz] } = await ok(head('POST', '/tests', { subjectId: s2.id, batchIds: [theirs.batchId], title: 'Own', lastDate: today, questionIds: [question.id] }))
    const exam = await ok(head('POST', '/exams', { name: 'Own', weight: 0, batchIds: [theirs.batchId], theoryMax: 100, internalMax: 0 }))
    const paper = (await ok(head('GET', `/exams/${exam.id}`))).papers.find((p: any) => p.subject_id === s2.id)
    const [kid, room] = [theirs.ids[0]!, theirs.batchId]
    const t = mine.teacher.as
    const marks = { marks: [{ studentId: kid, status: 'present', theory: 1, internal: 0 }], clear: [] }
    const routes: [string, string, unknown?][] = [
      ['GET', `/batches/${room}`], ['GET', `/students/${kid}`], ['GET', `/students/electives/${room}`], ['PUT', `/students/electives/${room}`, { choices: [{ studentId: kid, subjectIds: [] }] }],
      ['POST', '/students', { firstName: 'New', phone: '9733300001', admissionNo: 'Own-1', joinedOn: today, batchId: room }], ['POST', '/students/bulk', { batchId: room, joinedOn: today, rows: [{ firstName: 'New', admissionNo: 'Own-2' }] }],
      ['POST', '/students/logins', { batchId: room }], ['POST', `/students/${kid}/login`], ['DELETE', `/students/${kid}/login`],
      ['GET', `/attendance/${room}?month=${month()}`], ['GET', `/attendance/${room}/roll-call?date=${today}`], ['PUT', `/attendance/${room}/roll-call`, { date: today, absent: [kid] }],
      ['GET', `/diary/thread?batch=${room}`], ['GET', `/diary/thread?student=${kid}`], ['POST', '/diary', { batchId: room, body: 'x' }], ['POST', '/diary', { studentId: kid, body: 'x' }], ['POST', '/diary', { body: 'x' }],
      ['GET', `/syllabus/${s2.id}`], ['POST', `/syllabus/${s2.id}/chapters`, { title: 'x' }], ['PUT', `/syllabus/chapters/${chapter.id}`, { title: 'x' }], ['DELETE', `/syllabus/chapters/${chapter.id}`],
      ['POST', `/syllabus/chapters/${chapter.id}/questions`, { questions: [{ body: 'x', options: ['1', '2'], answer: 0, marks: 1 }] }], ['PUT', `/syllabus/questions/${question.id}`, { body: 'x', options: ['1', '2'], answer: 1, marks: 1 }], ['DELETE', `/syllabus/questions/${question.id}`],
      ['GET', `/tests/${quiz}`], ['PUT', `/tests/${quiz}`, { title: 'x', lastDate: today }], ['DELETE', `/tests/${quiz}`], ['PUT', `/tests/${quiz}/answers/0`, { answer: 1 }],
      ['POST', '/tests', { subjectId: s2.id, batchIds: [room], title: 'x', lastDate: today, questionIds: [question.id] }],
      ['GET', `/exams/${exam.id}`], ['GET', `/exams/papers/${paper.id}`], ['PUT', `/exams/papers/${paper.id}/marks`, marks],
      ['GET', `/reports?batch=${room}&exam=${exam.id}`], ['GET', `/reports/students/${kid}`], ['PUT', '/reports/remark', { batchId: room, examId: exam.id, studentId: kid, remark: 'x' }],
    ]
    for (const [method, path, body] of routes) {
      const r = await t(method, path, body)
      assert.ok([403, 404].includes(r.status), `${method} ${path} gave ${r.status} ${JSON.stringify(r.body)}`)
    }
    // Lists show nothing of it either.
    for (const path of ['/batches', '/batches/for/students', '/batches/for/exams', '/students', `/students?batch=${room}`, '/students?find=Theirs', '/attendance/sections', '/attendance/summary', '/diary', '/timetable', '/tests', '/exams', '/syllabus']) {
      const seen = JSON.stringify(await ok(t('GET', path)))
      for (const id of [room, kid, quiz, exam.id, s2.id]) assert.ok(!seen.includes(id), `${path} shows ${id}`)
    }
    const list = await fetch(`${w.base}/api/students/export`, { headers: { cookie: await cookieOf(mine.teacher.email) } }).then((r) => r.text())
    assert.ok(list.includes('Mine') && !list.includes('Theirs'))
    // Their own teacher can, so the requests above are right.
    for (const [method, path] of routes.filter(([m, p]) => m === 'GET' && !p.includes('electives'))) assert.equal(await status(theirs.teacher.as(method, path)), 200, path)
  })
  test('the crew of another bus reaches nothing of this one, and the transport manager watches but does not run it', async () => {
    const [mine, theirs] = [await person(w, head, ['driver']), await person(w, head, ['driver'])]
    const helper = await person(w, head, ['attendant'])
    const v = await ok(head('POST', '/transport/vehicles', { name: 'Own bus', plate: '', capacity: 9, driverId: theirs.id, attendantId: null }))
    const r = await ok(head('POST', '/transport/routes', { name: 'Own route', vehicleId: v.id }))
    const stop = await ok(head('POST', `/transport/routes/${r.id}/stops`, { name: 'One', monthlyPaise: 0, oneWayPaise: 0 }))
    const c = await classroom(w, w.a, 'OwnBus', ['Rider'])
    await ok(head('PUT', `/transport/students/${c.ids[0]}`, { stopId: stop.id, from: today, mode: 'both' }))
    const begin = { routeId: r.id, direction: 'morning' }
    const manager = await person(w, head, ['transport_manager'])
    for (const as of [mine.as, helper.as]) { assert.equal(await status(as('POST', '/trips', begin)), 404); assert.deepEqual(await ok(as('GET', '/trips')), []) }
    assert.equal(await status(manager.as('POST', '/trips', begin)), 403)
    const trip = `/trips/${(await ok(theirs.as('POST', '/trips', begin))).id}`
    const work = [['POST', `${trip}/position`, { lat: 17, lng: 78, accuracy: 5 }], ['POST', `${trip}/stops/${stop.id}`, {}], ['DELETE', `${trip}/stops/${stop.id}`], ['PUT', `${trip}/missed/${c.ids[0]}`, { missed: true }], ['POST', `${trip}/end`]] as const
    for (const as of [mine.as, helper.as]) for (const [m, p, b] of [['GET', trip, undefined] as const, ...work]) assert.equal(await status(as(m, p, b)), 404, `${m} ${p}`)
    for (const [m, p, b] of work) assert.equal(await status(manager.as(m, p, b)), 403, `${m} ${p}`)
    const phones = async (as: Client) => (await ok(as('GET', trip))).stops.flatMap((s: any) => s.riders).map((x: any) => 'phone' in x)
    assert.deepEqual([await phones(manager.as), await phones(theirs.as)], [[false], [true]])
    for (const path of ['/students', `/students/${c.ids[0]}`]) for (const as of [manager.as, theirs.as]) assert.equal(await status(as('GET', path)), 403)
    const known = Object.keys((await ok(manager.as('GET', '/transport/students?find=Rider')))[0]).sort()
    assert.deepEqual(known, ['admission_no', 'id', 'name', 'route', 'section', 'stop'], 'names and stops only')
    await ok(theirs.as('POST', `${trip}/end`))
  })
  test('another family’s child is closed on every family route, with what belongs to that child', async () => {
    const [mine, theirs] = [await classroom(w, w.a, 'Fam1', ['Mine']), await classroom(w, w.a, 'Fam2', ['Theirs'])]
    const kid = theirs.ids[0]!
    const student = await studentLogin(head, mine.ids[0]!)
    await ok(head('POST', '/fees/items', { name: 'Fam', applies: 'all', batchIds: [theirs.batchId], instalments: [{ dueOn: today, amountPaise: 1000 }] }))
    const [charge] = (await ok(head('GET', `/fees/students/${kid}`))).charges
    const paid = await ok(head('POST', '/payments', { studentId: kid, amountPaise: 1000, mode: 'cash', paidOn: today, requestKey: crypto.randomUUID(), parts: [{ chargeId: charge.id, amountPaise: 1000 }] }))
    await ok(theirs.parent('POST', `/my/${kid}/leave`, { from: today, to: today, reason: 'Private' }))
    const leave = (await ok(theirs.parent('GET', `/my/${kid}/attendance?month=${month()}`))).leave[0].id
    const own = mine.ids[0]
    const routes: [string, string, unknown?][] = [
      ['GET', `attendance?month=${month()}`], ['POST', 'leave', { from: today, to: today, reason: 'x' }], ['POST', `leave/${leave}/cancel`], ['GET', 'timetable'], ['GET', 'diary'], ['POST', 'diary', { body: 'x' }],
      ['GET', 'fees'], ['GET', `receipts/${paid.id}`], ['GET', 'tests'], ['GET', `tests/${NOWHERE}`], ['POST', `tests/${NOWHERE}`, { answers: [] }], ['GET', 'reports'], ['GET', 'bus'], ['GET', 'login'], ['POST', 'login'], ['GET', 'details'], ['POST', 'details', { values: { address: 'x' } }],
    ]
    for (const [m, rest, body] of routes) {
      assert.equal(await status(mine.parent(m, `/my/${kid}/${rest}`, body)), 404, `parent ${m} ${rest}`)
      assert.ok([403, 404].includes(await status(student(m, `/my/${kid}/${rest}`, body))), `student ${m} ${rest}`)
    }
    // Another child's receipt or leave under their own child's address.
    assert.equal(await status(mine.parent('GET', `/my/${own}/receipts/${paid.id}`)), 404)
    assert.equal(await status(mine.parent('POST', `/my/${own}/leave/${leave}/cancel`)), 404)
    assert.equal(await status(theirs.parent('GET', `/my/${kid}/receipts/${paid.id}`)), 200)
    // Staff without a child here are not a family.
    for (const as of [head, theirs.teacher.as]) assert.equal(await status(as('GET', `/my/${kid}/fees`)), 403)
  })
})

describe('people of two schools', () => {
  test('see only the school that is open, and everything of the other one is not there', async () => {
    const t = await person(w, head, ['teacher'])
    await ok(w.b.admin('POST', '/staff', { firstName: 'Both', email: t.email, roles: ['accountant'] }))
    const mine = await ok(head('POST', '/batches', { name: 'Both', standardId: w.a.classes[0].id, yearId: w.a.year.id, classTeacherId: t.id }))
    const there = await classroom(w, w.b, 'BothB', ['Far'])
    const as = await login(w.base, t.email, DEMO_PASSWORD)
    assert.equal(await status(as('GET', '/batches')), 403, 'no school is open yet')
    await ok(as('POST', '/auth/school', { schoolId: w.a.id }))
    assert.deepEqual((await ok(as('GET', '/batches'))).map((b: any) => b.id), [mine.id])
    assert.equal(await status(as('GET', `/fees/students/${there.ids[0]}`)), 403, 'an accountant only in the other school')
    assert.equal(await status(as('GET', `/students/${there.ids[0]}`)), 404)
    await ok(as('POST', '/auth/school', { schoolId: w.b.id }))
    assert.equal(await status(as('GET', `/fees/students/${there.ids[0]}`)), 200)
    assert.equal(await status(as('GET', `/batches/${mine.id}`)), 404)
    assert.equal(await status(as('GET', '/diary')), 403, 'a teacher only in the first school')
    // Switched off in one school, they keep the other.
    const id = (await ok(w.b.admin('GET', '/staff'))).find((s: any) => s.email === t.email).id
    await ok(w.b.admin('PUT', `/staff/${id}`, { firstName: 'Both', email: t.email, roles: ['accountant'], isActive: false }))
    assert.equal(await status(as('GET', `/fees/students/${there.ids[0]}`)), 403)
    assert.equal(await status(as('POST', '/auth/school', { schoolId: w.b.id })), 403)
    await ok(as('POST', '/auth/school', { schoolId: w.a.id }))
    assert.equal((await ok(as('GET', '/batches'))).length, 1)
  })
  test('a parent with a child in each reaches one child at a time, and only the alerts of that school', async () => {
    const phone = '9744400001'
    const one = await ok(head('POST', '/students', { firstName: 'Near', phone, admissionNo: 'Two-A', joinedOn: today, batchId: (await classroom(w, w.a, 'PA', ['x'])).batchId }))
    const two = await ok(w.b.admin('POST', '/students', { firstName: 'Far', phone, admissionNo: 'Two-B', joinedOn: today, batchId: (await classroom(w, w.b, 'PB', ['x'])).batchId }))
    const as = await firstLogin(w.base, phone, one.password.password)
    await ok(head('POST', '/diary', { studentId: one.id, body: 'From A' }))
    await ok(w.b.admin('POST', '/diary', { studentId: two.id, body: 'From B' }))
    for (const [school, own, other, words, not] of [[w.a, one, two, 'From A', 'From B'], [w.b, two, one, 'From B', 'From A']] as const) {
      await ok(as('POST', '/auth/school', { schoolId: school.id }))
      assert.deepEqual([await status(as('GET', `/my/${own.id}/fees`)), await status(as('GET', `/my/${other.id}/fees`))], [200, 404])
      assert.deepEqual((await ok(as('GET', '/auth/me'))).children.map((c: any) => c.id), [own.id])
      const alerts = JSON.stringify(await ok(as('GET', '/notifications')))
      assert.ok(alerts.includes(words) && !alerts.includes(not))
    }
  })
})

describe('the parts a school was given', () => {
  /** Every route with the area it needs, read from the code, so that a new one is checked too. */
  const routes = CONTROLLERS.flatMap((c) =>
    Object.getOwnPropertyNames(c.prototype).filter((m) => m !== 'constructor').flatMap((m) => {
      const h = (c.prototype as any)[m]
      const [path, rule] = [Reflect.getMetadata('path', h), Reflect.getMetadata('access-rule', h)]
      if (path === undefined || rule?.kind !== 'area') return []
      return [{ method: RequestMethod[Reflect.getMetadata('method', h)]!, path: `/${[Reflect.getMetadata('path', c), path].map((p: string) => p.replace(/^\/|\/$/g, '')).filter(Boolean).join('/')}`, area: rule.area as Area }]
    }))
  const FAMILY: Record<string, [string, string][]> = {
    attendance: [['GET', 'attendance?month=2026-12'], ['POST', 'leave'], ['POST', `leave/${NOWHERE}/cancel`]], timetable: [['GET', 'timetable']], diary: [['GET', 'diary'], ['POST', 'diary']], fees: [['GET', 'fees'], ['GET', `receipts/${NOWHERE}`]],
    tests: [['GET', 'tests'], ['GET', `tests/${NOWHERE}`], ['POST', `tests/${NOWHERE}`]], exams: [['GET', 'reports']], transport: [['GET', 'bus']],
  }
  const BODY: Record<string, unknown> = { leave: { from: '2099-01-01', to: '2099-01-01', reason: 'x' }, diary: { body: 'x' }, tests: { answers: [] } }

  test('with a part off, every one of its routes is closed to every role, family and the platform owner', async () => {
    const s = await school('Parts')
    const people = new Map<string, Client>([['head', s.admin], ['class teacher', s.c.teacher.as]])
    for (const role of ['teacher', 'accountant', 'transport_manager', 'driver', 'attendant']) people.set(role, (await person(w, s.admin, [role])).as)
    const standIn = await person(w, s.admin, ['teacher'])
    await ok(s.admin('PUT', `/permissions/people/${standIn.id}/full`, {}))
    const given = await person(w, s.admin, ['driver'])
    await ok(s.admin('PUT', `/permissions/people/${given.id}/areas`, { areas: { attendance: 'edit', staff_attendance: 'edit', timetable: 'edit', diary: 'edit', tests: 'edit', exams: 'edit', fees: 'edit', accounts: 'edit', transport: 'edit' } }))
    const owner = await login(w.base, 'owner@test.test', DEMO_PASSWORD)
    await ok(owner('POST', `/platform/schools/${s.id}/open`))
    people.set('stand-in', standIn.as).set('given each page', given.as).set('platform owner', owner)
    const all = Object.keys(FAMILY)
    for (const part of all) {
      await ok(w.owner('PUT', `/platform/schools/${s.id}/features`, { features: all.filter((f) => f !== part) }))
      const closed = routes.filter((r) => moduleOf(r.area) === part)
      assert.ok(closed.length, part)
      for (const [who, as] of people) for (const r of closed) assert.equal(await status(as(r.method, r.path.replace(/:\w+/g, NOWHERE), r.method === 'GET' ? undefined : {})), 403, `${part} off, ${who}: ${r.method} ${r.path}`)
      for (const [who, as] of [['parent', s.c.parent], ['student', s.student]] as const)
        for (const [m, rest] of FAMILY[part]!) assert.equal(await status(as(m, `/my/${s.child}/${rest}`, m === 'GET' ? undefined : (BODY[rest.split('/')[0]!] ?? {}))), 403, `${part} off, ${who}: ${m} ${rest}`)
      // The other parts go on.
      const other = part === 'diary' ? 'fees' : 'diary'
      assert.equal(await status(s.admin('GET', other === 'diary' ? '/diary' : '/fees/sections')), 200)
    }
    await ok(w.owner('PUT', `/platform/schools/${s.id}/features`, { features: all }))
    for (const path of ['/fees/sections', '/exams', '/transport', '/diary', '/tests', '/timetable', '/attendance/sections']) assert.equal(await status(s.admin('GET', path)), 200, path)
  })
  test('nobody in the school can add a part, also not later or by undoing', async () => {
    const s = await school('NoAdd')
    await ok(w.owner('PUT', `/platform/schools/${s.id}/features`, { features: ['fees'] }))
    const standIn = await person(w, s.admin, ['teacher'])
    await ok(s.admin('PUT', `/permissions/people/${standIn.id}/full`, {}))
    for (const as of [s.admin, standIn.as]) {
      for (const from of [undefined, day(1)]) assert.deepEqual(await code(as('PUT', '/settings/modules', { value: ['fees', 'exams'], ...(from && { from }) })), [403, 'NOT_GIVEN'])
      assert.equal(await status(as('PUT', `/platform/schools/${s.id}/features`, { features: ['exams', 'fees'] })), 403)
      await as('POST', '/settings/modules/undo')
      assert.equal(await status(as('GET', '/exams')), 403)
    }
  })
  test('access to single pages ends by itself at its time', async () => {
    const p = await person(w, head, ['driver'])
    await ok(head('PUT', `/permissions/people/${p.id}/areas`, { areas: { accounts: 'view' }, endsAt: new Date(Date.now() + 60_000).toISOString() }))
    assert.equal(await status(p.as('GET', '/accounts?month=2026-12')), 200)
    await w.db.query(`update staff_access set starts_at = now() - interval '2 minutes', ends_at = now() - interval '1 millisecond' where staff_id = $1`, [p.id])
    assert.equal(await status(p.as('GET', '/accounts?month=2026-12')), 403)
    assert.equal((await ok(p.as('GET', '/auth/me'))).access.accounts, 'none')
  })
})

describe('what stays private', () => {
  test('a student gets no alert about fees, absence or a note meant for the parent', async () => {
    const c = await classroom(w, w.a, 'Quiet', ['Kid'])
    const kid = c.ids[0]!
    const student = await studentLogin(head, kid)
    await ok(head('POST', '/fees/items', { name: 'Quiet', applies: 'all', batchIds: [c.batchId], instalments: [{ dueOn: day(-1), amountPaise: 1000 }] }))
    await ok(head('POST', '/fees/remind', { batchId: c.batchId }))
    await ok(head('PUT', `/attendance/${c.batchId}/roll-call`, { date: today, absent: [kid] }))
    await ok(c.teacher.as('POST', '/diary', { studentId: kid, body: 'Parent only' }))
    await ok(c.teacher.as('POST', '/diary', { studentId: kid, body: 'For both', forStudent: true }))
    const types = async (as: Client) => [...new Set((await ok(as('GET', '/notifications'))).map((n: any) => n.type))].sort() as string[]
    assert.deepEqual(await types(student), ['diary'])
    const parent = await types(c.parent)
    assert.ok(parent.includes('absence') && parent.some((t) => t.startsWith('fee')), String(parent))
    assert.ok(!JSON.stringify(await ok(student('GET', '/notifications'))).includes('Parent only'))
    assert.ok(!JSON.stringify(await ok(student('GET', '/auth/me'))).includes(c.phone))
  })
  test('the right answers stay hidden all through the last day', async () => {
    const c = await classroom(w, w.a, 'Key', ['Kid'])
    const kid = c.ids[0]!
    const student = await studentLogin(head, kid)
    const subject = w.a.classes[0].subjects[0]
    await w.db.query('update subjects set is_elective = false where id = $1', [subject.id])
    const chapter = await ok(head('POST', `/syllabus/${subject.id}/chapters`, { title: 'Key' }))
    await ok(head('POST', `/syllabus/chapters/${chapter.id}/questions`, { questions: [{ body: '1+1?', options: ['2', '3'], answer: 0, marks: 1 }] }))
    const [question] = (await ok(head('GET', `/syllabus/${subject.id}`))).chapters.find((x: any) => x.id === chapter.id).questions
    const { ids: [quiz] } = await ok(head('POST', '/tests', { subjectId: subject.id, batchIds: [c.batchId], title: 'Key', lastDate: today, questionIds: [question.id] }))
    await ok(student('POST', `/my/${kid}/tests/${quiz}`, { answers: [1] }))
    const shown = async () => Promise.all([student, c.parent].map(async (as) => JSON.stringify([await ok(as('GET', `/my/${kid}/tests/${quiz}`)), await ok(as('GET', `/my/${kid}/tests`))]).includes('"answer"')))
    assert.deepEqual(await shown(), [false, false], 'on the last day')
    for (const path of [`/tests/${quiz}`, `/syllabus/${subject.id}`]) for (const as of [student, c.parent]) assert.equal(await status(as('GET', path)), 403)
    await w.db.query('update tests set last_date = $2 where id = $1', [quiz, day(-1)])
    assert.deepEqual(await shown(), [true, true], 'the day after')
  })
  test('caste, religion and government IDs a parent sent are not shown again, while they wait or after', async () => {
    const c = await classroom(w, w.a, 'Wait', ['Kid'])
    const kid = c.ids[0]!
    await ok(c.parent('POST', `/my/${kid}/details`, { values: { caste: 'SECRETCASTE', motherName: 'Mira' } }))
    // Someone in the office who may edit students cannot see them, but can give the parent a new password and log in with it.
    const clerk = await person(w, head, ['accountant'])
    await ok(head('PUT', `/permissions/people/${clerk.id}/areas`, { areas: { students: 'edit' } }))
    const { pending } = await ok(clerk.as('GET', `/students/${kid}`))
    assert.deepEqual([pending.hidden, JSON.stringify(pending).includes('SECRETCASTE')], [true, false])
    const { password } = await ok(clerk.as('POST', `/students/${kid}/reset-password`))
    c.parent = await firstLogin(w.base, c.phone, password)
    const waiting = await ok(c.parent('GET', `/my/${kid}/details`))
    assert.ok(!JSON.stringify(waiting).includes('SECRETCASTE'), 'shown while it waits for the school')
    assert.equal(waiting.pending.motherName, 'Mira')
    // Sending the rest again keeps it.
    await ok(c.parent('POST', `/my/${kid}/details`, { values: { ...waiting.pending, motherName: 'Mira S' } }))
    await ok(head('POST', `/students/${kid}/review`, { accept: true }))
    const s = await ok(head('GET', `/students/${kid}`))
    assert.deepEqual([s.details.caste, s.details.motherName], ['SECRETCASTE', 'Mira S'])
    assert.ok(!JSON.stringify(await ok(c.parent('GET', `/my/${kid}/details`))).includes('SECRETCASTE'))
  })
})
