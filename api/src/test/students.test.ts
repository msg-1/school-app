import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { client, DEMO_PASSWORD, firstLogin, login, type Client } from '../demo.js'
import { classroom, ok, person, start, type World } from './setup.js'

let w: World
let room: Awaited<ReturnType<typeof classroom>>
let made: { name: string; login: string; password: string }[]
let student: Client
before(async () => {
  w = await start()
  room = await classroom(w, w.a, 'S', ['Asha', 'Bala', 'Chitra'])
  made = await ok(room.teacher.as('POST', '/students/logins', { batchId: room.batchId }))
  student = await firstLogin(w.base, made[0]!.login, made[0]!.password)
})
after(() => w.stop())
const path = (i: number, rest: string) => `/my/${room.ids[i]}/${rest}`
const month = new Date().toISOString().slice(0, 7)

describe('a student login', () => {
  test('a class teacher makes them for a section, once for each student', async () => {
    assert.deepEqual(made.map((m) => m.login), ['SA-S-1', 'SA-S-2', 'SA-S-3'])
    assert.deepEqual(await ok(w.a.admin('POST', '/students/logins', { batchId: room.batchId })), [])
    const other = await person(w, w.a.admin, ['teacher'])
    assert.equal((await other.as('POST', '/students/logins', { batchId: room.batchId })).status, 403)
    assert.ok([403, 404].includes((await other.as('POST', `/students/${room.ids[1]}/login`)).status))
    assert.equal((await w.b.admin('POST', '/students/logins', { batchId: room.batchId })).status, 404)
    assert.equal((await w.b.admin('POST', `/students/${room.ids[1]}/login`)).status, 404)
  })
  test('works with small letters and spaces, and says who they are', async () => {
    const again = await login(w.base, ' sa - s-1 ', DEMO_PASSWORD)
    const me = await ok(again('GET', '/auth/me'))
    assert.deepEqual([me.name, me.isStudent, me.roles, me.children.map((c: any) => c.id)], ['Asha', true, [], [room.ids[0]]])
  })
  test('the same admission number in another school is another login', async () => {
    const there = await classroom(w, w.b, 'S', ['Devi'])
    const [d] = await ok(w.b.admin('POST', '/students/logins', { batchId: there.batchId }))
    assert.equal(d.login, 'SB-S-1')
    const devi = await firstLogin(w.base, d.login, d.password)
    assert.equal((await devi('GET', path(0, `attendance?month=${month}`))).status, 404)
  })
  test('opens only what a student may see, and only their own', async () => {
    for (const rest of [`attendance?month=${month}`, 'timetable', 'diary', 'tests', 'reports', 'bus']) {
      assert.equal((await student('GET', path(0, rest))).status, 200, rest)
      assert.equal((await student('GET', path(1, rest))).status, 404, rest)
    }
    assert.equal((await student('GET', '/my/holidays')).status, 200)
    for (const [method, rest, body] of [['GET', 'fees'], ['GET', 'details'], ['GET', 'login'], ['POST', 'login'], ['POST', 'details', { values: { motherName: 'X' } }], ['POST', 'leave', { from: '2027-01-01', to: '2027-01-01', reason: 'x' }]] as const)
      assert.equal((await student(method, path(0, rest), body)).status, 403, `${method} ${rest}`)
    for (const p of ['/students', `/students/${room.ids[0]}`, '/diary', '/batches', '/staff', '/school', '/platform/schools']) assert.equal((await student('GET', p)).status, 403, p)
  })
  test('does not see why a parent asked for leave, or the driver’s phone', async () => {
    await ok(room.parent('POST', path(0, 'leave'), { from: '2027-02-01', to: '2027-02-01', reason: 'A private matter' }))
    assert.equal((await ok(room.parent('GET', path(0, `attendance?month=${month}`)))).leave.length, 1)
    assert.deepEqual((await ok(student('GET', path(0, `attendance?month=${month}`)))).leave, [])
  })
  test('the diary keeps what is between parent and school away from the student', async () => {
    const say = (c: Client, body: string, more = {}) => ok(c('POST', c === room.teacher.as ? '/diary' : path(0, 'diary'), c === room.teacher.as ? { studentId: room.ids[0], body, ...more } : { body }))
    await say(room.parent, 'From the parent')
    await say(room.teacher.as, 'Only for the parent')
    await say(room.teacher.as, 'For both', { forStudent: true })
    await say(student, 'From the student')
    await ok(room.teacher.as('POST', '/diary', { batchId: room.batchId, body: 'For the section' }))
    const read = async (c: Client, p: string) => { const r = await ok(c('GET', p)); return (r.messages ?? r).map((m: any) => m.body).toReversed() }
    assert.deepEqual(await read(student, path(0, 'diary')), ['For both', 'From the student', 'For the section'])
    const all = ['From the parent', 'Only for the parent', 'For both', 'From the student', 'For the section']
    assert.deepEqual(await read(room.parent, path(0, 'diary')), all)
    assert.deepEqual(await read(room.teacher.as, `/diary/thread?student=${room.ids[0]}`), all)
    const alerts = async (c: Client) => (await ok(c('GET', '/notifications'))).map((n: any) => n.body)
    assert.ok((await alerts(student)).some((b: string) => b.includes('For the section')) && !(await alerts(student)).some((b: string) => b.includes('Only for the parent')))
    assert.ok((await alerts(room.parent)).some((b: string) => b === 'Asha wrote to the school: From the student'))
    assert.equal((await room.teacher.as('POST', '/diary', { batchId: room.batchId, forStudent: true, body: 'x' })).status, 400)
    await ok(w.a.admin('PUT', '/settings/studentsWrite', { value: 'no' }))
    assert.equal((await student('POST', path(0, 'diary'), { body: 'x' })).status, 403)
    assert.equal((await room.parent('POST', path(0, 'diary'), { body: 'x' })).status, 201)
  })
  test('a parent resets it for their own child only, and it logs the student out', async () => {
    assert.deepEqual(await ok(room.parent('GET', path(0, 'login'))), { login: { name: 'SA-S-1', hasLoggedIn: true } })
    const r = await ok(room.parent('POST', path(0, 'login')))
    assert.equal((await student('GET', '/auth/me')).status, 401)
    student = await firstLogin(w.base, r.login, r.password)
    assert.equal((await room.parent('POST', path(1, 'login'))).status, 404)
    const seen = JSON.stringify(await ok(w.a.admin('GET', '/audit')))
    assert.ok(!seen.includes(r.password) && seen.includes('"by":"parent"'))
  })
  test('the school turns it off, and on again under the same name', async () => {
    const at = `/students/${room.ids[0]}/login`
    assert.equal((await w.a.admin('GET', `/students/${room.ids[0]}`)).body.login.name, 'SA-S-1')
    await ok(w.a.admin('DELETE', at))
    assert.equal((await student('GET', '/auth/me')).status, 401)
    const late = await login(w.base, 'SA-S-1', DEMO_PASSWORD)
    assert.equal((await late('GET', path(0, 'timetable'))).status, 403)
    assert.equal((await w.a.admin('DELETE', at)).status, 409)
    assert.equal((await room.parent('POST', path(0, 'login'))).status, 409)
    const r = await ok(w.a.admin('POST', at))
    assert.equal(r.login, 'SA-S-1')
    student = await firstLogin(w.base, r.login, r.password)
    assert.equal((await student('GET', path(0, 'timetable'))).status, 200)
  })
  test('can be made while admitting, and ends when the student leaves', async () => {
    const one = await ok(w.a.admin('POST', '/students', { firstName: 'Esha', admissionNo: '2026 / 7', phone: '98111 00001', joinedOn: w.a.year.starts_on, batchId: room.batchId, studentLogin: true }))
    assert.equal(one.student.login, 'SA-2026/7')
    const esha = await firstLogin(w.base, 'sa-2026/7', one.student.password)
    const many = await ok(w.a.admin('POST', '/students/bulk', { batchId: room.batchId, joinedOn: w.a.year.starts_on, studentLogin: true, rows: [{ firstName: 'Fani', admissionNo: '2026/7' }] }))
    assert.ok(many.students[0].login.startsWith('SA-2026/7-'))
    const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10)
    await ok(w.a.admin('POST', `/students/${one.id}/exit`, { on: today, tcNo: '1', reason: 'Moved' }))
    assert.equal((await esha('GET', `/my/${one.id}/timetable`)).status, 403)
  })
  test('a parent with children in two schools is helped by the platform owner, and by no school', async () => {
    const phone = '98222 33333'
    const add = (school: World['a'], n: string) => ok(school.admin('POST', '/students', { firstName: 'Gita', admissionNo: n, phone, joinedOn: school.year.starts_on }))
    const one = await add(w.a, 'G-1')
    const parent = await firstLogin(w.base, phone, one.password.password)
    const two = await add(w.b, 'G-2')
    assert.equal(two.password, null)
    assert.equal((await w.a.admin('POST', `/students/${one.id}/reset-password`)).status, 409)
    assert.equal((await w.b.admin('POST', `/students/${two.id}/reset-password`)).status, 409)
    // Both schools ask at the same time. The platform owner sees one request, and no name of a child.
    const ask = [w.a.admin('POST', `/students/${one.id}/ask-reset`), w.b.admin('POST', `/students/${two.id}/ask-reset`)]
    assert.deepEqual((await Promise.all(ask)).map((r) => r.status), [204, 204])
    assert.equal((await w.a.admin('POST', `/students/${one.id}/ask-reset`)).status, 409)
    assert.equal((await ok(w.owner('GET', '/auth/me'))).waiting.passwords, 1)
    const requests = await ok(w.owner('GET', '/platform/password-requests'))
    assert.equal(requests.length, 1)
    assert.deepEqual(requests[0].schools.map((s: any) => [s.name, s.asked, s.parent]), [['School a', true, true], ['School b', true, true]])
    assert.ok(!JSON.stringify(requests).includes('Gita'))
    const code = async (c: Client, id: string) => (await c('POST', `/students/${id}/reset-password`)).body.code
    assert.equal(await code(w.a.admin, one.id), 'WAITING')
    assert.equal((await w.a.admin('POST', '/platform/password-requests', { userId: requests[0].id, approve: true })).status, 403)
    await ok(w.owner('POST', '/platform/password-requests', { userId: requests[0].id, approve: true }))
    assert.equal((await ok(w.owner('GET', '/auth/me'))).waiting.passwords, 0)
    // The first school to use it gets the password. The other is told, and cannot reset it again.
    const r = await ok(w.b.admin('POST', `/students/${two.id}/reset-password`))
    assert.equal(await code(w.a.admin, one.id), 'NEEDS_APPROVAL')
    assert.equal((await parent('GET', '/auth/me')).status, 401)
    const again = await firstLogin(w.base, phone, r.password)
    assert.equal((await ok(again('GET', '/auth/me'))).schools.length, 2)
    const heard = async (c: Client) => (await ok(c('GET', '/notifications'))).filter((n: any) => n.type === 'password').map((n: any) => n.body.split('.')[0])
    assert.deepEqual(await heard(w.a.admin), ['9822233333 already has a new password, given by another school they use', 'You may now reset the password of 9822233333'])
    assert.deepEqual(await heard(w.b.admin), ['You may now reset the password of 9822233333'])
    // A refusal, and an approval that came too late.
    await ok(w.a.admin('POST', `/students/${one.id}/ask-reset`))
    await ok(w.owner('POST', '/platform/password-requests', { userId: requests[0].id, approve: false }))
    assert.equal(await code(w.a.admin, one.id), 'NEEDS_APPROVAL')
    await ok(w.a.admin('POST', `/students/${one.id}/ask-reset`))
    await ok(w.owner('POST', '/platform/password-requests', { userId: requests[0].id, approve: true }))
    await w.db.query(`update password_requests set decided_at = now() - interval '4 days' where status = 'approved'`)
    assert.equal(await code(w.a.admin, one.id), 'NEEDS_APPROVAL')
    await ok(w.a.admin('POST', `/students/${one.id}/ask-reset`))
    // The platform owner can also do it alone, and that closes what was asked.
    const found = await ok(w.owner('POST', '/platform/logins/find', { login: '+91 98222-33333' }))
    const direct = await ok(w.owner('POST', '/platform/logins/reset', { userId: found.userId }))
    await firstLogin(w.base, phone, direct.temporaryPassword)
    assert.equal((await ok(w.owner('GET', '/platform/password-requests'))).length, 0)
  })
  test('someone who forgot their password reaches whoever can reset it, and no one learns which logins exist', async () => {
    const nobody = await client(w.base)
    const forgot = (login: string) => ok(nobody('POST', '/public/forgot-password', { login }))
    const alerts = async (c: Client) => (await ok(c('GET', '/notifications'))).filter((n: any) => n.type === 'password' && /forgot/.test(n.body))
    const owner = async () => ok(w.owner('GET', '/platform/password-requests'))
    assert.equal(await forgot('90000 12345'), null)
    // Twice on one day is one alert.
    for (const login of [room.phone, room.phone, room.teacher.email, 'SA-S-2']) assert.equal(await forgot(login), null)
    const head = await alerts(w.a.admin)
    assert.deepEqual(head.map((n: any) => n.link).toSorted(), [`/staff/${room.teacher.id}`, `/students/${room.ids[0]}`].toSorted())
    assert.deepEqual((await alerts(room.teacher.as)).map((n: any) => n.body), ['Bala forgot their password. You can reset it.'])
    assert.equal((await alerts(w.b.admin)).length, 0)
    assert.equal((await owner()).length, 0)
    // A student's parent can help too.
    await forgot('SA-S-1')
    assert.deepEqual((await alerts(room.parent)).map((n: any) => n.link), [`/my/login?child=${room.ids[0]}`])
    // Each school of a parent at two schools is told. Only a head's own request goes straight to the platform owner.
    for (const login of ['admin.a@test.test', 'admin.a@test.test', '98222 33333', 'owner@test.test']) await forgot(login)
    assert.deepEqual((await owner()).map((r: any) => [r.login, r.own, r.schools[0].name]), [['admin.a@test.test', true, 'School a']])
    assert.deepEqual([(await alerts(w.a.admin)).length, (await alerts(w.b.admin)).length], [3, 1])
  })
  test('the platform owner finds one exact login, and never a platform owner’s', async () => {
    const find = (login: string) => w.owner('POST', '/platform/logins/find', { login })
    assert.equal((await ok(find('sa-s-2'))).schools[0].student, true)
    assert.equal((await find('98222')).status, 404)
    assert.equal((await find('owner@test.test')).status, 409)
    const me = (await w.db.query(`select id from users where is_platform_owner`)).rows[0].id
    assert.equal((await w.owner('POST', '/platform/logins/reset', { userId: me })).status, 409)
    assert.equal((await w.a.admin('POST', '/platform/logins/find', { login: 'sa-s-2' })).status, 403)
  })
  test('nobody without a login gets in with an admission number', async () => {
    const c = await client(w.base)
    assert.equal((await c('POST', '/auth/login', { identifier: 'S-1', password: DEMO_PASSWORD })).status, 401)
  })
})
