import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { RequestMethod } from '@nestjs/common'
import { CONTROLLERS } from '../app.js'
import { yearDates } from '../academics/academics.service.js'
import { toPhone } from '../common/validate.js'
import { client, DEMO_PASSWORD, firstLogin, login, type Client } from '../demo.js'
import { alsoHead, endYear, ok, person, start, type World } from './setup.js'

let w: World
before(async () => { w = await start() })
after(() => w.stop())

const NOWHERE = '00000000-0000-4000-8000-000000000000'
const code = async (p: ReturnType<Client>) => { const r = await p; return [r.status, r.body?.code] }

describe('schools are kept apart', () => {
  test('every table with a school_id has row security', async () => {
    const { rows } = await w.db.query(
      `select c.relname from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attname = 'school_id'
       where c.relkind = 'r' and c.relnamespace = 'public'::regnamespace and not c.relrowsecurity`)
    assert.deepEqual(rows, [])
  })
  test('the app login cannot see rows without naming a school, and only sees that school', async () => {
    const { rows: tables } = await w.db.query(`select table_name as t from information_schema.columns where column_name = 'school_id' and table_schema = 'public'`)
    assert.ok(tables.length >= 52)
    for (const { t } of tables) {
      await w.appDb.query(`select set_config('app.school_id', '', false)`)
      assert.equal((await w.appDb.query(`select 1 from ${t}`)).rowCount, 0, `${t} is readable with no school`)
      await w.appDb.query(`select set_config('app.school_id', $1, false)`, [w.a.id])
      assert.equal((await w.appDb.query(`select 1 from ${t} where school_id <> $1`, [w.a.id])).rowCount, 0, `${t} leaks`)
    }
    assert.equal((await w.appDb.query('select id from schools')).rowCount, 1)
  })
  test('the app login cannot write into another school, or change history', async () => {
    await w.appDb.query(`select set_config('app.school_id', $1, false)`, [w.a.id])
    await assert.rejects(w.appDb.query(`insert into courses (school_id, name) values ($1, 'x')`, [w.b.id]), /row-level security/)
    await assert.rejects(w.appDb.query(`insert into standards (school_id, course_id, name) values ($1, $2, 'x')`, [w.a.id, w.b.course.id]), /foreign key/)
    await assert.rejects(w.appDb.query(`update audit_log set action = 'x'`), /permission denied/)
    await assert.rejects(w.appDb.query('delete from audit_log'), /permission denied/)
  })
  test("one school's IDs do nothing in another", async () => {
    const b = await ok(w.b.admin('POST', '/batches', { name: 'A', standardId: w.b.classes[0].id, yearId: w.b.year.id }))
    const staff = await person(w, w.b.admin, ['teacher'])
    assert.equal((await w.a.admin('GET', `/batches/${b.id}`)).status, 404)
    assert.equal((await w.a.admin('DELETE', `/batches/${b.id}`)).status, 404)
    assert.equal((await w.a.admin('POST', `/staff/${staff.id}/reset-password`)).status, 404)
    assert.equal((await w.a.admin('DELETE', `/structure/classes/${w.b.classes[0].id}`)).status, 404)
    assert.equal((await w.a.admin('POST', '/batches', { name: 'Z', standardId: w.b.classes[0].id, yearId: w.a.year.id })).status, 404)
    assert.equal((await w.a.admin('POST', '/batches', { name: 'Z', standardId: w.a.classes[0].id, yearId: w.a.year.id, classTeacherId: staff.id })).status, 400)
    assert.equal((await w.a.admin('POST', '/auth/school', { schoolId: w.b.id })).status, 403)
  })
  test('the platform owner gives a head who forgot it a new password, and the school sees that', async () => {
    const s = await ok(w.owner('POST', '/platform/schools', { name: 'Forgetful', pack: 'small', firstName: 'Head', email: 'forgot@test.test' }))
    const head = await firstLogin(w.base, 'forgot@test.test', s.temporaryPassword)
    const r = await ok(w.owner('POST', `/platform/schools/${s.id}/reset-head`))
    assert.deepEqual([r.name, r.email], ['Head', 'forgot@test.test'])
    assert.equal((await head('GET', '/auth/me')).status, 401)
    const again = await firstLogin(w.base, 'forgot@test.test', r.temporaryPassword)
    const [entry] = await ok(again('GET', '/audit'))
    assert.deepEqual([entry.action, entry.who], ['password reset', 'Platform owner'])
    assert.equal((await again('POST', `/platform/schools/${w.b.id}/reset-head`)).status, 403)
  })
  test('the platform owner works in one school at a time, as its head, and the school sees that', async () => {
    const paths = ['/staff', '/school', '/batches', '/audit', '/settings', '/students', '/fees/sections']
    for (const path of paths) assert.equal((await w.owner('GET', path)).status, 403, path)
    const mine = await login(w.base, 'owner@test.test', DEMO_PASSWORD)
    await ok(mine('POST', `/platform/schools/${w.b.id}/open`))
    for (const path of paths) assert.equal((await mine('GET', path)).status, 200, path)
    const me = await ok(mine('GET', '/auth/me'))
    assert.deepEqual([me.school.id, me.roles, me.isPlatformOwner], [w.b.id, ['admin'], true])
    // Only this school, although the platform owner may list all of them.
    assert.equal((await ok(mine('GET', '/school'))).id, w.b.id)
    const added = await ok(mine('POST', '/staff', { firstName: 'Added', email: 'by.owner@test.test', roles: ['driver'] }))
    assert.ok((await ok(w.b.admin('GET', '/staff'))).some((s: any) => s.id === added.id))
    const log = await ok(w.b.admin('GET', '/audit'))
    assert.deepEqual(log.slice(0, 2).map((e: any) => [e.who, e.action]), [['Platform owner', 'added'], ['Platform owner', 'opened']])
    assert.equal((await w.a.admin('GET', '/staff')).body.some((s: any) => s.id === added.id), false)
    await ok(mine('POST', '/platform/schools/leave'))
    assert.equal((await mine('GET', '/staff')).status, 403)
    assert.equal((await w.a.admin('POST', `/platform/schools/${w.b.id}/open`)).status, 403)
  })
  test('a school has only the features it was given, and its head cannot add others', async () => {
    const s = await ok(w.owner('POST', '/platform/schools', { name: 'Few Features', pack: 'large', features: ['attendance', 'fees'], firstName: 'Head', email: 'few@test.test' }))
    const head = await firstLogin(w.base, 'few@test.test', s.temporaryPassword)
    const modules = async () => (await ok(head('GET', '/auth/me'))).school.modules.sort()
    const setting = async () => (await ok(head('GET', '/settings'))).find((x: any) => x.key === 'modules')
    const give = (features: string[]) => ok(w.owner('PUT', `/platform/schools/${s.id}/features`, { features }))
    assert.deepEqual(await modules(), ['attendance', 'fees'])
    assert.deepEqual([(await head('GET', '/exams')).status, (await head('GET', '/transport')).status, (await head('GET', '/fees/sections')).status], [403, 403, 200])
    // The rules and permissions of the other parts are not listed either.
    assert.deepEqual((await setting()).input.options.map((o: any) => o.value), ['attendance', 'fees'])
    assert.ok(!(await ok(head('GET', '/settings'))).some((x: any) => ['Exams', 'Diary', 'Transport'].includes(x.group)))
    assert.ok(!(await ok(head('GET', '/permissions'))).areas.some((a: any) => ['exams', 'transport'].includes(a.area)))
    assert.equal((await head('PUT', '/settings/modules', { value: ['attendance', 'fees', 'exams'] })).status, 403)
    assert.equal((await head('PUT', `/platform/schools/${s.id}/features`, { features: ['exams'] })).status, 403)
    assert.equal((await w.owner('PUT', `/platform/schools/${s.id}/features`, { features: ['hostel'] })).status, 400)
    // What the head hides stays hidden when the school gets more. The new part shows at once.
    await ok(head('PUT', '/settings/modules', { value: ['fees'] }))
    await give(['attendance', 'fees', 'exams'])
    assert.deepEqual(await modules(), ['exams', 'fees'])
    assert.equal((await head('GET', '/exams')).status, 200)
    const d = await ok(w.owner('GET', `/platform/schools/${s.id}`))
    assert.deepEqual([d.features.sort(), d.hidden], [['attendance', 'exams', 'fees'], ['attendance']])
    // A plan made before the school had a part does not hide that part.
    await ok(head('PUT', '/settings/modules', { value: ['fees'], from: '2098-01-01' }))
    await give(['attendance', 'fees', 'exams', 'transport'])
    assert.deepEqual((await setting()).scheduled.at(-1).value.sort(), ['fees', 'transport'])
    // Undoing an old setting brings back nothing that was taken away.
    await give(['fees'])
    await ok(head('POST', '/settings/modules/undo'))
    assert.deepEqual(await modules(), ['fees'])
    assert.equal((await head('GET', '/exams')).status, 403)
  })
  test('a paused school is closed to everyone but the platform owner, and keeps its records', async () => {
    const s = await ok(w.owner('POST', '/platform/schools', { name: 'Paused', pack: 'small', firstName: 'Head', email: 'paused@test.test' }))
    const head = await firstLogin(w.base, 'paused@test.test', s.temporaryPassword)
    assert.equal((await head('GET', '/staff')).status, 200)
    await ok(w.owner('PUT', `/platform/schools/${s.id}`, { isOn: false, reason: 'payment' }))
    assert.equal((await w.owner('PUT', `/platform/schools/${s.id}`, { isOn: false })).status, 400)
    assert.deepEqual((await ok(head('GET', '/auth/me'))).paused, { name: 'Paused', unpaid: true })
    assert.equal((await head('GET', '/staff')).status, 403)
    const later = await login(w.base, 'paused@test.test', DEMO_PASSWORD)
    assert.equal((await later('GET', '/staff')).status, 403)
    const mine = await login(w.base, 'owner@test.test', DEMO_PASSWORD)
    await ok(mine('POST', `/platform/schools/${s.id}/open`))
    assert.equal((await ok(mine('GET', '/staff'))).length, 1)
    await ok(w.owner('PUT', `/platform/schools/${s.id}`, { isOn: true }))
    assert.equal((await head('GET', '/staff')).status, 200)
    const d = await ok(w.owner('GET', `/platform/schools/${s.id}`))
    assert.deepEqual([d.staff, d.students, d.heads[0].email, d.is_on, d.code], [1, 0, 'paused@test.test', true, 'PAU'])
  })
})

describe('roles', () => {
  // Who may use each route. A new route must be added here, or the test below fails.
  const all = ['admin', 'teacher', 'accountant', 'transport_manager', 'driver', 'attendant']
  const admin = ['admin']
  const sections = ['admin', 'teacher', 'accountant']
  const teaching = ['admin', 'teacher']
  const money = ['admin', 'accountant']
  const buses = ['admin', 'transport_manager']
  const crew = ['admin', 'transport_manager', 'driver', 'attendant']
  const ROUTES: Record<string, string[] | 'open'> = {
    'GET /health': 'open', 'POST /auth/second-step': [], 'POST /auth/second-step/confirm': [], 'DELETE /auth/second-step': [],
    'POST /auth/login': 'open', 'POST /auth/logout': 'open', 'POST /auth/change-password': 'open', 'POST /auth/school': 'open', 'POST /auth/tour-seen': 'open', 'GET /auth/me': 'open',
    'POST /problems': 'open', 'POST /problems/screen': 'open', 'GET /platform/problems': [], 'PUT /platform/problems/:id': [],
    'GET /platform/schools': [], 'POST /platform/schools': [], 'POST /platform/schools/:id/reset-head': [], 'GET /platform/schools/:id': [], 'PUT /platform/schools/:id': [], 'PUT /platform/schools/:id/features': [], 'DELETE /platform/schools/:id': [], 'DELETE /platform/students/:id': [], 'DELETE /platform/staff/:id': [], 'DELETE /platform/messages/:id': [], 'POST /platform/schools/:id/open': [], 'POST /platform/schools/leave': [], 'GET /platform/password-requests': [], 'POST /platform/password-requests': [],
    'POST /platform/logins/find': [], 'POST /platform/logins/reset': [],
    'POST /public/forgot-password': 'open', 'GET /public/demo-times': 'open', 'POST /public/enquiries': 'open', 'GET /platform/enquiries': [], 'PUT /platform/enquiries/:id': [], 'DELETE /platform/enquiries/:id': [],
    'GET /settings': admin, 'GET /settings/:key/history': admin, 'PUT /settings/:key': admin, 'POST /settings/:key/undo': admin,
    'GET /permissions': admin, 'PUT /permissions': admin, 'GET /permissions/people': admin, 'PUT /permissions/people/:id/full': admin, 'DELETE /permissions/people/:id/full': admin, 'PUT /permissions/people/:id/areas': admin,
    'GET /school': admin, 'PUT /school': admin, 'GET /years': sections, 'POST /years': admin, 'POST /years/:id/start': admin,
    'GET /structure': admin, 'PUT /structure/courses': admin, 'POST /structure/courses': admin, 'PUT /structure/courses/:id': admin, 'DELETE /structure/courses/:id': admin, 'POST /structure/courses/:id/classes': admin,
    'PUT /structure/classes/:id': admin, 'DELETE /structure/classes/:id': admin,
    'GET /batches': sections, 'GET /batches/for/students': sections, 'GET /batches/for/exams': teaching, 'GET /batches/:id': sections, 'GET /batches/teachers': admin, 'GET /batches/classes': admin, 'POST /batches': admin,
    'PUT /batches/:id': admin, 'DELETE /batches/:id': admin, 'PUT /batches/:id/subjects/:subjectId': admin,
    'GET /staff': admin, 'POST /staff': admin, 'PUT /staff/:id': admin, 'POST /staff/:id/reset-password': admin, 'POST /staff/:id/ask-reset': admin,
    'GET /holidays': all, 'POST /holidays': admin, 'PUT /holidays/:id': admin, 'DELETE /holidays/:id': admin,
    'GET /audit': admin,
    'GET /students': sections, 'GET /students/form': sections, 'GET /students/export': sections, 'GET /students/:id': sections,
    'GET /students/electives/:batchId': sections, 'PUT /students/electives/:batchId': sections, 'POST /students': sections, 'POST /students/bulk': sections,
    'POST /students/past': admin, 'PUT /students/:id': admin, 'POST /students/:id/section': admin, 'POST /students/:id/exit': admin, 'PUT /students/:id/exit': admin, 'POST /students/:id/return': admin,
    'POST /students/:id/reset-password': admin, 'POST /students/:id/ask-reset': admin, 'POST /students/:id/link': admin, 'POST /students/logins': sections, 'POST /students/:id/login': sections, 'DELETE /students/:id/login': sections, 'POST /students/:id/review': admin,
    'GET /update-link/:token': 'open', 'POST /update-link/:token': 'open',
    'GET /attendance/sections': teaching, 'GET /attendance/summary': teaching, 'GET /attendance/:batchId': teaching,
    'GET /attendance/:batchId/roll-call': teaching, 'PUT /attendance/:batchId/roll-call': teaching,
    'GET /staff-attendance': ['admin', 'accountant'], 'PUT /staff-attendance': admin,
    'GET /timetable': teaching, 'PUT /timetable/periods': admin, 'PUT /timetable/days': admin,
    'POST /diary/files': teaching, 'GET /diary/files/:id': teaching, 'GET /my/:child/diary/files/:file': [], 'GET /payslips': 'open', 'GET /payslips/:month': 'open', 'GET /accounts/payslips/:staffId': money, 'POST /diary/:id/share': teaching, 'GET /diary': teaching, 'GET /diary/thread': teaching, 'POST /diary': teaching,
    'GET /notifications': 'open', 'POST /notifications/read': 'open',
    'GET /fees/sections': money, 'GET /fees/items': money, 'POST /fees/items': money, 'POST /fees/copy': money, 'PUT /fees/items/:id': money, 'DELETE /fees/items/:id': money,
    'GET /fees/dues': money, 'GET /fees/dues/export': money, 'POST /fees/remind': money, 'GET /fees/students/:id': money, 'PUT /fees/students/:id/items/:itemId': money,
    'POST /fees/students/:id/reductions': money, 'POST /fees/reductions/:id/reverse': money, 'POST /payments': money, 'GET /payments/:id': money, 'POST /payments/:id/reverse': money,
    'GET /accounts': money, 'GET /accounts/export': money, 'GET /accounts/salaries': money, 'GET /accounts/payments': money, 'POST /accounts/expenses': money, 'POST /accounts/salaries': money, 'POST /accounts/expenses/:id/reverse': money,
    'GET /promotion': admin, 'POST /years/prepare': admin, 'POST /promotion/:id': admin, 'GET /my/:child/fees': [], 'GET /my/:child/receipts/:id': [],
    'GET /syllabus': teaching, 'GET /syllabus/:subjectId': teaching, 'POST /syllabus/:subjectId/chapters': teaching, 'PUT /syllabus/chapters/:id': teaching, 'DELETE /syllabus/chapters/:id': teaching,
    'POST /syllabus/chapters/:id/questions': teaching, 'PUT /syllabus/questions/:id': teaching, 'DELETE /syllabus/questions/:id': teaching,
    'GET /tests': teaching, 'POST /tests': teaching, 'GET /tests/:id': teaching, 'PUT /tests/:id': teaching, 'DELETE /tests/:id': teaching, 'PUT /tests/:id/answers/:position': teaching,
    'GET /exams': teaching, 'POST /exams': admin, 'GET /exams/:id': teaching, 'PUT /exams/:id': admin, 'DELETE /exams/:id': admin, 'POST /exams/:id/sections': admin,
    'GET /exams/papers/:id': teaching, 'PUT /exams/papers/:id': admin, 'DELETE /exams/papers/:id': admin, 'PUT /exams/papers/:id/marks': teaching,
    'GET /reports': teaching, 'GET /reports/students/:id': teaching, 'PUT /reports/remark': teaching, 'POST /reports/publish': admin, 'POST /reports/withdraw': admin,
    'GET /my/:child/tests': [], 'GET /my/:child/tests/:id': [], 'POST /my/:child/tests/:id': [], 'GET /my/:child/reports': [],
    'GET /transport': buses, 'GET /transport/riders': buses, 'GET /transport/students': buses, 'PUT /transport/students/:id': buses, 'POST /transport/vehicles': buses, 'PUT /transport/vehicles/:id': buses, 'DELETE /transport/vehicles/:id': buses,
    'POST /transport/routes': buses, 'GET /transport/routes/:id': buses, 'PUT /transport/routes/:id': buses, 'DELETE /transport/routes/:id': buses, 'POST /transport/routes/:id/stops': buses, 'PUT /transport/routes/:id/order': buses,
    'PUT /transport/routes/:id/day': buses, 'DELETE /transport/routes/:id/day/:date': buses, 'PUT /transport/stops/:id': buses, 'DELETE /transport/stops/:id': buses,
    'GET /trips': crew, 'POST /trips': crew, 'GET /trips/:id': crew, 'POST /trips/:id/position': crew, 'POST /trips/:id/stops/:stopId': crew, 'DELETE /trips/:id/stops/:stopId': crew, 'PUT /trips/:id/missed/:studentId': crew, 'POST /trips/:id/end': crew,
    'GET /my/:child/bus': [], 'GET /my/holidays': [], 'GET /my/:child/attendance': [], 'POST /my/:child/leave': [], 'POST /my/:child/leave/:leaveId/cancel': [],
    'GET /my/:child/timetable': [], 'GET /my/:child/diary': [], 'POST /my/:child/diary': [], 'GET /my/:child/details': [], 'GET /my/:child/login': [], 'POST /my/:child/login': [], 'POST /my/:child/details': [],
  }
  const registered = CONTROLLERS.flatMap((c) =>
    Object.getOwnPropertyNames(c.prototype).filter((m) => m !== 'constructor').flatMap((m) => {
      const h = (c.prototype as any)[m]
      const path = Reflect.getMetadata('path', h)
      if (path === undefined) return []
      const parts = [Reflect.getMetadata('path', c), path].map((p: string) => p.replace(/^\/|\/$/g, '')).filter(Boolean)
      return [`${RequestMethod[Reflect.getMetadata('method', h)]} /${parts.join('/')}`]
    }))

  test('every route is listed, and every route has a rule', () => {
    assert.deepEqual(registered.toSorted(), Object.keys(ROUTES).toSorted())
  })
  test('each role can use exactly its own routes', async () => {
    for (const role of all) {
      const { id, as } = await person(w, w.a.admin, [role === 'admin' ? 'teacher' : role])
      if (role === 'admin') await alsoHead(w, id)
      for (const [route, allowed] of Object.entries(ROUTES)) {
        if (allowed === 'open') continue
        const [method, path] = route.split(' ') as [string, string]
        // An empty body on a missing record: passing the guard gives 400 or 404, never a change.
        const r = await as(method, path.replace(/:\w+/g, NOWHERE), method === 'GET' ? undefined : {})
        assert.equal(r.status !== 403, allowed.includes(role), `${role}: ${route} gave ${r.status}`)
      }
    }
  })
  test('nothing works without logging in', async () => {
    const nobody = await client(w.base)
    for (const [route, allowed] of Object.entries(ROUTES)) {
      if (['POST /auth/login', 'GET /health'].includes(route) || route.includes('/update-link') || route.includes(' /public/')) continue
      const [method, path] = route.split(' ') as [string, string]
      assert.equal((await nobody(method, path.replace(/:\w+/g, NOWHERE), method === 'GET' ? undefined : {})).status, 401, `${route} ${allowed}`)
    }
  })
  test('a teacher sees only the sections they teach', async () => {
    const t = await person(w, w.a.admin, ['teacher'])
    const mine = await ok(w.a.admin('POST', '/batches', { name: 'Own', standardId: w.a.classes[0].id, yearId: w.a.year.id, classTeacherId: t.id }))
    const other = await ok(w.a.admin('POST', '/batches', { name: 'Other', standardId: w.a.classes[1].id, yearId: w.a.year.id }))
    assert.deepEqual((await ok(t.as('GET', '/batches'))).map((b: any) => b.id), [mine.id])
    assert.equal((await t.as('GET', `/batches/${other.id}`)).status, 404)
    await ok(w.a.admin('PUT', `/batches/${other.id}/subjects/${w.a.classes[1].subjects[0].id}`, { teacherId: t.id }))
    assert.equal((await t.as('GET', `/batches/${other.id}`)).status, 200)
  })
  test('a permission change applies at once, and staff access never leads to admin', async () => {
    const p = await person(w, w.a.admin, ['accountant'])
    const boss = await person(w, w.a.admin, ['teacher'])
    await alsoHead(w, boss.id)
    assert.equal((await p.as('GET', '/staff')).status, 403)
    await ok(w.a.admin('PUT', '/permissions', { role: 'accountant', area: 'staff', access: 'edit' }))
    assert.equal((await p.as('GET', '/staff')).status, 200)
    const me = { firstName: 'P', email: p.email, roles: ['accountant', 'admin'] }
    assert.equal((await p.as('PUT', `/staff/${p.id}`, me)).status, 403)
    assert.equal((await p.as('POST', '/staff', { firstName: 'F', email: 'friend@test.test', roles: ['admin'] })).status, 403)
    assert.equal((await p.as('POST', `/staff/${boss.id}/reset-password`)).status, 403)
    assert.equal((await p.as('PUT', '/permissions', { role: 'accountant', area: 'settings', access: 'edit' })).status, 403)
    assert.equal((await w.a.admin('PUT', '/permissions', { role: 'teacher', area: 'audit', access: 'edit' })).status, 400)
    assert.equal((await w.a.admin('PUT', '/permissions', { role: 'admin', area: 'staff', access: 'none' })).status, 400)
    await ok(w.a.admin('PUT', '/permissions', { role: 'accountant', area: 'staff', access: 'none' }))
  })
})

describe('login', () => {
  test('a temporary password opens nothing until it is changed', async () => {
    const r = await ok(w.a.admin('POST', '/staff', { firstName: 'New', phone: '98765 43210', roles: ['teacher'] }))
    await alsoHead(w, r.id)
    const c = await login(w.base, '+91 98765-43210', r.temporaryPassword)
    assert.deepEqual(await code(c('GET', '/staff')), [403, 'CHANGE_PASSWORD'])
    assert.equal((await c('POST', '/auth/change-password', { current: r.temporaryPassword, next: 'weak' })).status, 400)
    await ok(c('POST', '/auth/change-password', { current: r.temporaryPassword, next: DEMO_PASSWORD }))
    assert.equal((await c('GET', '/staff')).status, 200)
  })
  test('the tour opens by itself once for each person, on any device', async () => {
    const p = await person(w, w.a.admin, ['teacher'])
    assert.equal((await ok(p.as('GET', '/auth/me'))).tourSeen, false)
    await ok(p.as('POST', '/auth/tour-seen'))
    await ok(p.as('POST', '/auth/tour-seen'))
    assert.equal((await ok((await login(w.base, p.email, DEMO_PASSWORD))('GET', '/auth/me'))).tourSeen, true)
    assert.equal((await ok(w.a.admin('GET', '/audit'))).filter((x: any) => x.entity === 'tour').length, 1)
  })
  test('wrong passwords lock the login, the same way for a name that does not exist', async () => {
    const p = await person(w, w.a.admin, ['driver'])
    for (const identifier of [p.email, 'nobody@test.test']) {
      const c = await client(w.base)
      for (let i = 0; i < 5; i++) assert.deepEqual(await code(c('POST', '/auth/login', { identifier, password: 'x' })), [401, 'WRONG_LOGIN'])
      assert.deepEqual(await code(c('POST', '/auth/login', { identifier, password: DEMO_PASSWORD })), [429, 'TOO_MANY_TRIES'])
    }
    await w.db.query(`update login_attempts set locked_until = now() - interval '1 second'`)
    await login(w.base, p.email, DEMO_PASSWORD)
  })
  test('many wrong tries at once are still limited', async () => {
    const p = await person(w, w.a.admin, ['driver'])
    const c = await client(w.base)
    const got = await Promise.all(Array.from({ length: 20 }, () => c('POST', '/auth/login', { identifier: p.email, password: 'x' })))
    assert.equal(got.filter((r) => r.status === 401).length, 5)
  })
  test('a reset ends open sessions, and logout and deactivation work at once', async () => {
    const p = await person(w, w.a.admin, ['driver'])
    const r = await ok(w.a.admin('POST', `/staff/${p.id}/reset-password`))
    assert.equal((await p.as('GET', '/auth/me')).status, 401)
    const again = await firstLogin(w.base, p.email, r.temporaryPassword, 'Other@1234')
    assert.equal((await again('GET', '/holidays')).status, 200)
    await ok(w.a.admin('PUT', `/staff/${p.id}`, { firstName: 'P', email: p.email, roles: ['driver'], isActive: false }))
    assert.equal((await again('GET', '/holidays')).status, 403)
    await ok(again('POST', '/auth/logout'))
    assert.equal((await again('GET', '/auth/me')).status, 401)
  })
  test('another website cannot send requests with the cookie', async () => {
    const r = await fetch(`${w.base}/api/auth/login`, { method: 'POST', headers: { origin: 'https://evil.test' } })
    assert.equal((await r.json() as any).code, 'WRONG_ORIGIN')
  })
  test('a person at two schools picks one, and neither school can take over the login', async () => {
    const p = await person(w, w.a.admin, ['teacher'])
    const r = await ok(w.b.admin('POST', '/staff', { firstName: 'Same', email: p.email, roles: ['driver'] }))
    assert.equal(r.temporaryPassword, null)
    assert.deepEqual(await code(w.b.admin('POST', `/staff/${r.id}/reset-password`)), [409, 'NEEDS_APPROVAL'])
    assert.deepEqual(await code(w.b.admin('PUT', `/staff/${r.id}`, { firstName: 'Same', email: 'mine@test.test', roles: ['driver'] })), [409, 'SHARED_LOGIN'])
    const c = await login(w.base, p.email, DEMO_PASSWORD)
    assert.equal((await ok(c('GET', '/auth/me'))).school, null)
    await ok(c('POST', '/auth/school', { schoolId: w.b.id }))
    assert.deepEqual((await ok(c('GET', '/auth/me'))).roles, ['driver'])
    // Else what the platform owner does would be written down under that staff member's name.
    assert.deepEqual(await code(w.b.admin('POST', '/staff', { firstName: 'Owner', email: 'owner@test.test', roles: ['driver'] })), [409, 'OWN_LOGIN'])
  })
})

describe('staff', () => {
  test('the last admin cannot be removed, even by two people at once', async () => {
    const [me] = (await ok(w.b.admin('GET', '/staff'))).filter((s: any) => s.roles.includes('admin'))
    const down = (s: any) => ({ firstName: s.first_name, email: s.email, roles: ['teacher'] })
    assert.deepEqual(await code(w.b.admin('PUT', `/staff/${me.id}`, down(me))), [409, 'LAST_ADMIN'])
    const second = await person(w, w.b.admin, ['teacher'])
    await alsoHead(w, second.id)
    const both = await Promise.all([
      second.as('PUT', `/staff/${me.id}`, down(me)),
      w.b.admin('PUT', `/staff/${second.id}`, { firstName: 'S', email: second.email, roles: ['teacher'] }),
    ])
    assert.equal(both.filter((r) => r.status === 204).length, 1)
    const { rows } = await w.db.query(`select 1 from staff_roles where school_id = $1 and role = 'admin'`, [w.b.id])
    assert.equal(rows.length, 1)
    // Put the first admin back for the tests that follow.
    await alsoHead(w, me.id)
  })
  test('one head: a new one takes over only when agreed, and the old one keeps other roles', async () => {
    const [me, ...rest] = (await ok(w.b.admin('GET', '/staff'))).filter((s: any) => s.roles.includes('admin')).sort((a: any, b: any) => a.first_name.localeCompare(b.first_name) || 0)
    const mine = (await ok(w.b.admin('GET', '/auth/me'))).staffId
    const others = [me, ...rest].map((s: any) => s.id).filter((id) => id !== mine)
    await w.db.query(`delete from staff_roles where role = 'admin' and staff_id = any($1)`, [others])
    const old = (await ok(w.b.admin('GET', '/staff'))).find((s: any) => s.id === mine)
    const keep = { firstName: old.first_name, phone: old.phone, email: old.email }
    const next = await person(w, w.b.admin, ['teacher'])
    const rise = (more = {}) => w.b.admin('PUT', `/staff/${next.id}`, { firstName: 'Next', email: next.email, roles: ['admin'], ...more })
    await w.db.query(`delete from staff_roles where staff_id = $1 and role <> 'admin'`, [mine])
    assert.deepEqual([await code(rise()), await code(rise({ handOver: true }))], [[409, 'HEAD_TAKEN'], [409, 'NEEDS_ROLE']])
    await ok(w.b.admin('PUT', `/staff/${mine}`, { ...keep, roles: ['admin', 'accountant'] }))
    await ok(rise({ handOver: true }))
    const now = await ok(next.as('GET', '/staff'))
    assert.deepEqual([now.find((s: any) => s.id === mine).roles, now.filter((s: any) => s.roles.includes('admin')).map((s: any) => s.id)], [['accountant'], [next.id]])
    assert.equal((await w.b.admin('GET', '/staff')).status, 403)
    await w.db.query(`delete from staff_roles where staff_id = $1`, [next.id])
    await alsoHead(w, mine)
  })
  test('a teacher with sections cannot be switched off', async () => {
    const t = await person(w, w.a.admin, ['teacher'])
    await ok(w.a.admin('POST', '/batches', { name: 'T', standardId: w.a.classes[0].id, yearId: w.a.year.id, classTeacherId: t.id }))
    const r = await w.a.admin('PUT', `/staff/${t.id}`, { firstName: 'T', email: t.email, roles: ['teacher'], isActive: false })
    assert.equal(r.body.code, 'STILL_TEACHING')
    assert.match(r.body.message, /Class 1 T/)
  })
  test('switching a teacher off while they are given a section never does both', async () => {
    for (let i = 0; i < 5; i++) {
      const t = await person(w, w.a.admin, ['teacher'])
      const got = await Promise.all([
        w.a.admin('PUT', `/staff/${t.id}`, { firstName: 'T', email: t.email, roles: ['teacher'], isActive: false }),
        w.a.admin('POST', '/batches', { name: `Race ${i}`, standardId: w.a.classes[0].id, yearId: w.a.year.id, classTeacherId: t.id }),
      ])
      assert.equal(got.filter((r) => r.status < 300).length, 1)
    }
  })
  test('duplicate and wrong contact details are explained', async () => {
    const p = await person(w, w.a.admin, ['driver'])
    assert.deepEqual(await code(w.a.admin('POST', '/staff', { firstName: 'X', email: p.email, roles: ['driver'] })), [409, 'DUPLICATE'])
    assert.equal((await w.a.admin('POST', '/staff', { firstName: 'X', phone: '12345', roles: ['driver'] })).body.fields.phone, 'Enter a 10-digit mobile number.')
    assert.equal((await w.a.admin('POST', '/staff', { firstName: 'X', roles: ['driver'] })).body.fields.phone, 'Enter a phone number or an email address.')
  })
})

describe('classes and years', () => {
  test('a new section gets its class subjects, and later ones too', async () => {
    const c = w.a.classes[2]
    const b = await ok(w.a.admin('POST', '/batches', { name: 'S', standardId: c.id, yearId: w.a.year.id }))
    assert.equal((await ok(w.a.admin('GET', `/batches/${b.id}`))).subjectList.length, c.subjects.length)
    const list = c.subjects.map((s: any) => ({ id: s.id, name: s.name, elective: s.is_elective }))
    const save = (body: object) => w.a.admin('PUT', `/structure/classes/${c.id}`, { name: c.name, otherNames: 'Grade 3 / 3rd', ...body })
    const now = async () => (await ok(w.a.admin('GET', '/structure'))).courses.flatMap((x: any) => x.classes).find((x: any) => x.id === c.id)
    await ok(save({ subjects: [{ name: 'Chess', elective: true }, ...list] }))
    assert.equal((await ok(w.a.admin('GET', `/batches/${b.id}`))).subjectList.length, c.subjects.length + 1)
    const chess = (await now()).subjects[0]
    assert.deepEqual([chess.name, chess.is_elective, (await now()).other_names], ['Chess', true, 'Grade 3, 3rd'])
    // An older page that does not know about Chess leaves it alone. Two of the same name save nothing.
    await ok(save({ subjects: list }))
    assert.equal((await now()).subjects.length, c.subjects.length + 1)
    assert.deepEqual(await code(save({ name: 'Renamed', subjects: [...list, { name: 'Chess' }] })), [409, 'DUPLICATE'])
    assert.equal((await now()).name, c.name)
    assert.deepEqual(await code(save({ subjects: [{ id: w.b.classes[0].subjects[0].id, name: 'X' }] })), [409, 'LIST_CHANGED'])
    await ok(save({ subjects: list, removed: [chess.id] }))
    assert.equal((await ok(w.a.admin('GET', `/batches/${b.id}`))).subjectList.length, c.subjects.length)
    assert.deepEqual(await code(w.a.admin('DELETE', `/structure/classes/${c.id}`)), [409, 'IN_USE'])
    assert.deepEqual(await code(w.a.admin('POST', '/batches', { name: 'S', standardId: c.id, yearId: w.a.year.id })), [409, 'DUPLICATE'])
  })
  test('a board can stop after this year, and run again', async () => {
    const boards = async () => (await ok(w.a.admin('GET', '/structure')))
    const primary = (await boards()).courses[0]
    const next = await ok(w.a.admin('POST', '/years', { startYear: Number(w.a.year.starts_on.slice(0, 4)) + 1 }))
    const add = (name: string, yearId: string) => w.a.admin('POST', '/batches', { name, standardId: primary.classes[0].id, yearId })
    await ok(w.a.admin('PUT', '/structure/courses', { stop: [primary.id] }))
    assert.equal((await boards()).courses[0].last_year, w.a.year.name)
    assert.deepEqual(await code(add('Later', next.id)), [409, 'BOARD_STOPPED'])
    await ok(add('Now', w.a.year.id))
    await ok(w.a.admin('PUT', '/structure/courses', { resume: [primary.id], add: ['science'] }))
    await ok(add('Later', next.id))
    // Renaming a ready-made board does not offer it again.
    const science = (await boards()).courses.find((c: any) => c.template_key === 'science')
    await ok(w.a.admin('PUT', `/structure/courses/${science.id}`, { name: 'Science stream', otherNames: '' }))
    assert.ok(!(await boards()).templates.some((t: any) => t.key === 'science'))
    assert.deepEqual(await code(w.a.admin('PUT', '/structure/courses', { add: ['science'] })), [409, 'DUPLICATE'])
    assert.deepEqual(await code(w.a.admin('DELETE', `/structure/courses/${science.id}`)), [409, 'IN_USE'])
    assert.equal((await w.a.admin('PUT', '/structure/courses', { stop: [(await ok(w.b.admin('GET', '/structure'))).courses[0].id] })).status, 404)
  })
  test('two boards in one school never share a class name', async () => {
    await ok(w.a.admin('PUT', '/structure/courses', { add: ['icse-primary', 'commerce', 'state-mpc'] }))
    const { courses, boards, templates } = await ok(w.a.admin('GET', '/structure'))
    const of = (key: string) => courses.find((c: any) => c.template_key === key)
    assert.deepEqual(boards, ['CBSE', 'ICSE', 'State Board'])
    assert.deepEqual([of('icse-primary').board, of('icse-primary').classes[0].name], ['ICSE', 'Class 1 (ICSE)'])
    assert.deepEqual([of('commerce').classes[0].name, of('state-mpc').classes[0].name], ['Class 11 (Commerce)', 'Class 11 (MPC)'])
    const all = courses.flatMap((c: any) => c.classes.map((k: any) => k.name))
    assert.equal(new Set(all).size, all.length)
    // Every ready-made set can be added together.
    await ok(w.a.admin('PUT', '/structure/courses', { add: templates.map((t: any) => t.key) }))
    assert.equal((await ok(w.a.admin('GET', '/structure'))).templates.length, 0)
  })
  test('a finished year is locked, and keeps its subjects', async () => {
    const c = w.b.classes[3]
    const b = await ok(w.b.admin('POST', '/batches', { name: 'Old', standardId: c.id, yearId: w.b.year.id }))
    const next = await ok(w.b.admin('POST', '/years', { startYear: Number(w.b.year.starts_on.slice(0, 4)) + 1 }))
    // While this year runs, the next one can only be prepared.
    const early = await w.b.admin('POST', `/years/${next.id}/start`)
    assert.deepEqual([early.status, early.body.code], [409, 'YEAR_RUNNING'])
    await endYear(w, w.b.id)
    await ok(w.b.admin('POST', `/years/${next.id}/start`))
    assert.deepEqual(await code(w.b.admin('PUT', `/batches/${b.id}`, { name: 'New' })), [409, 'BATCH_CLOSED'])
    assert.deepEqual(await code(w.b.admin('PUT', `/structure/classes/${c.id}`, { name: c.name, removed: [c.subjects[0].id] })), [409, 'IN_USE'])
    assert.deepEqual((await ok(w.b.admin('GET', '/years'))).map((y: any) => y.status), ['current', 'passed'])
  })
  test('year names and dates', () => {
    assert.deepEqual(yearDates(2026, 6, 4), { name: '2026-27', from: '2026-06-01', to: '2027-04-30' })
    assert.deepEqual(yearDates(2027, 4, 2), { name: '2027-28', from: '2027-04-01', to: '2028-02-29' })
    assert.deepEqual(yearDates(2027, 1, 12), { name: '2027', from: '2027-01-01', to: '2027-12-31' })
    assert.equal(yearDates(2099, 6, 4).name, '2099-00')
  })
})

describe('settings', () => {
  const value = async (key: string) => (await ok(w.a.admin('GET', '/settings'))).find((s: any) => s.key === key)
  test('change, history and undo', async () => {
    await ok(w.a.admin('PUT', '/settings/colour', { value: '#985a6d' }))
    assert.equal((await ok(w.a.admin('GET', '/auth/me'))).school.colour, '#985a6d')
    await ok(w.a.admin('PUT', '/settings/colour', { value: '#4b775f' }))
    await ok(w.a.admin('POST', '/settings/colour/undo'))
    assert.equal((await value('colour')).value, '#985a6d')
    assert.equal((await ok(w.a.admin('GET', '/settings/colour/history'))).length, 3)
    assert.equal((await ok(w.b.admin('GET', '/auth/me'))).school.colour, '#4a6d9e')
  })
  test('a later date waits, and can be undone', async () => {
    await ok(w.a.admin('PUT', '/settings/yearStart', { value: 4, from: '2099-01-01' }))
    const s = await value('yearStart')
    assert.equal(s.value, 6)
    assert.deepEqual(s.scheduled, [{ value: 4, from: '2099-01-01' }])
    await ok(w.a.admin('POST', '/settings/yearStart/undo'))
    assert.deepEqual((await value('yearStart')).scheduled, [])
  })
  test('bad values and unknown settings are refused', async () => {
    assert.equal((await w.a.admin('PUT', '/settings/yearStart', { value: 13 })).status, 400)
    assert.equal((await w.a.admin('PUT', '/settings/modules', { value: ['hack'] })).status, 400)
    assert.equal((await w.a.admin('PUT', '/settings/toString', { value: 1 })).status, 404)
    assert.equal((await w.a.admin('POST', '/settings/yearEnd/undo')).status, 409)
  })
})

test('changes are recorded without passwords', async () => {
  const log = await ok(w.a.admin('GET', '/audit'))
  assert.ok(log.length > 10)
  assert.ok(log.every((r: any) => r.who && r.request_id))
  const { rows } = await w.db.query('select before, after from audit_log')
  assert.ok(!/password|argon2|hash/i.test(JSON.stringify(rows)))
})
test('unexpected errors give a request ID and no details', async () => {
  const r = await w.a.admin('GET', '/batches/not-an-id')
  assert.equal(r.status, 404)
  assert.match(r.body.requestId, /^[0-9a-f]{8}$/)
})
test('phone numbers are stored one way', () => {
  for (const v of ['9876543210', '09876543210', '+91 98765 43210', '91-9876543210']) assert.equal(toPhone(v), '+919876543210')
  for (const v of ['12345', '1234567890', 'a@b.c']) assert.equal(toPhone(v), null)
})
