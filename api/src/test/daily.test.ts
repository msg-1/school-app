import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { monthDays } from '../attendance/attendance.service.js'
import { client, type Client, DEMO_PASSWORD, firstLogin, login } from '../demo.js'
import { classroom, ok, person, start, type World } from './setup.js'

let w: World
let admin: Client
let today: string
/** The latest school day, so the tests pass on Sundays too. */
let schoolDay: string
before(async () => {
  w = await start()
  admin = w.a.admin
  const { rows } = await w.db.query(`select (now() at time zone 'Asia/Kolkata')::date as d`)
  today = rows[0].d
  await ok(admin('PUT', '/settings/weeklyOff', { value: [] }))
  await w.db.query(`update settings set effective_from = '2000-01-01' where key = 'weeklyOff'`)
  schoolDay = today
})
after(() => w.stop())

const code = async (p: ReturnType<Client>) => { const r = await p; return [r.status, r.body?.code] }
const shift = (d: string, n: number) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10)
const student = (more = {}) => ({ firstName: 'Meher', phone: '9000011111', admissionNo: `S${Math.random()}`.slice(0, 12), joinedOn: today, ...more })

describe('admissions', () => {
  test('admitting creates one parent login, shared by brothers and sisters', async () => {
    const one = await ok(admin('POST', '/students', student({ admissionNo: 'SIB-1' })))
    const two = await ok(admin('POST', '/students', student({ firstName: 'Kabir', admissionNo: 'SIB-2' })))
    assert.ok(one.password.password)
    assert.equal(two.password, null)
    const parent = await firstLogin(w.base, '9000011111', one.password.password)
    const me = await ok(parent('GET', '/auth/me'))
    assert.deepEqual(me.children.map((c: any) => c.name), ['Kabir', 'Meher'])
    assert.deepEqual(me.roles, [])
    assert.equal((await parent('GET', '/students')).status, 403)
  })
  test('bulk admission is all or nothing, and says which row is wrong', async () => {
    const c = await classroom(w, w.a, 'Bulk', ['Asha'])
    const rows = [{ firstName: 'New', admissionNo: 'NEWBULK' }, { firstName: 'Copy', admissionNo: 'Bulk-1' }]
    const r = await admin('POST', '/students/bulk', { batchId: c.batchId, joinedOn: today, rows })
    assert.match(r.body.message, /Row 2: admission number Bulk-1/)
    assert.equal((await ok(admin('GET', '/students?find=NEWBULK'))).total, 0)
  })
  test('a class teacher admits only into their own section', async () => {
    const mine = await classroom(w, w.a, 'Mine', ['Dev'])
    const other = await classroom(w, w.a, 'Other', ['Ila'])
    const t = mine.teacher.as
    await ok(t('POST', '/students', student({ admissionNo: 'T-1', phone: '9000022222', batchId: mine.batchId })))
    assert.equal((await t('POST', '/students', student({ batchId: other.batchId }))).status, 403)
    assert.equal((await t('POST', '/students', student())).status, 403)
    assert.equal((await t('GET', `/students/${other.ids[0]}`)).status, 404)
    assert.equal((await ok(t('GET', '/students'))).total, 2)
  })
  test('required, hidden and own fields follow the settings', async () => {
    await ok(admin('PUT', '/settings/admissionRequired', { value: ['fatherName'] }))
    await ok(admin('PUT', '/settings/admissionHidden', { value: ['caste'] }))
    await ok(admin('PUT', '/settings/customFields', { value: [{ id: 'own_abc123', label: 'House' }] }))
    const r = await admin('POST', '/students', student())
    assert.ok(r.body.fields.fatherName)
    const s = await ok(admin('POST', '/students', student({ phone: '9000033333', details: { fatherName: 'Omar', own_abc123: 'Blue', caste: 'x', nonsense: 'y' } })))
    const { details } = await ok(admin('GET', `/students/${s.id}`))
    assert.deepEqual([details.own_abc123, 'caste' in details, 'nonsense' in details], ['Blue', false, false])
    for (const k of ['admissionRequired', 'admissionHidden']) await ok(admin('PUT', `/settings/${k}`, { value: [] }))
    assert.equal((await admin('POST', '/students', student({ details: { apaar: '123' } }))).body.fields.apaar, 'Enter 12 digits.')
  })
  test('only admins see caste, religion and government IDs', async () => {
    const c = await classroom(w, w.a, 'Priv', ['Noor'])
    const s = await ok(admin('GET', `/students/${c.ids[0]}`))
    const body = { firstName: 'Noor', phone: c.phone, admissionNo: s.admission_no, joinedOn: s.joined_on }
    await ok(admin('PUT', `/students/${s.id}`, { ...body, details: { caste: 'SECRETCASTE', pen: '12345678901' } }))
    assert.ok(!JSON.stringify(await ok(c.teacher.as('GET', `/students/${s.id}`))).includes('SECRETCASTE'))
    assert.ok(!JSON.stringify((await c.teacher.as('GET', '/students/form')).body).includes('caste'))
    // Office staff can make a new password for the parent, so the parent's page only says that it is saved.
    const seen = JSON.stringify(await ok(c.parent('GET', `/my/${s.id}/details`)))
    assert.ok(seen.includes('Saved with the school') && !seen.includes('SECRETCASTE'))
    assert.ok(!JSON.stringify(await ok(admin('GET', '/audit'))).includes('SECRETCASTE'))
    // An accountant allowed to edit cannot see these, and must not wipe them by saving.
    await ok(admin('PUT', '/permissions', { role: 'accountant', area: 'students', access: 'edit' }))
    const p = await person(w, admin, ['accountant'])
    await ok(p.as('PUT', `/students/${s.id}`, { ...body, details: { fatherName: 'F' } }))
    assert.equal((await ok(admin('GET', `/students/${s.id}`))).details.caste, 'SECRETCASTE')
    const csv = await (await fetch(`${w.base}/api/students/export`, { headers: { cookie: await cookieOf(p.email) } })).text()
    assert.ok(csv.includes('Noor') && !csv.includes('SECRETCASTE'))
    await ok(admin('PUT', '/permissions', { role: 'accountant', area: 'students', access: 'view' }))
  })
  test('the export cannot run formulas in Excel', async () => {
    await ok(admin('POST', '/students', student({ firstName: '=cmd()', phone: '9000044444' })))
    const csv = await (await fetch(`${w.base}/api/students/export`, { headers: { cookie: await cookieOf('admin.a@test.test') } })).text()
    assert.match(csv, /"'=cmd\(\)"/)
  })
  test('changing section keeps history, and never drops saved attendance', async () => {
    const a = await classroom(w, w.a, 'From', ['Zara'])
    const b = await classroom(w, w.a, 'To', ['Yug'])
    await ok(admin('PUT', `/attendance/${a.batchId}/roll-call`, { date: schoolDay, absent: [] }))
    assert.deepEqual(await code(admin('POST', `/students/${a.ids[0]}/section`, { batchId: b.batchId, from: today })), [409, 'ALREADY_MARKED'])
    await ok(admin('POST', `/students/${a.ids[0]}/section`, { batchId: b.batchId, from: shift(today, 1) }))
    const s = await ok(admin('GET', `/students/${a.ids[0]}`))
    assert.deepEqual(s.history.map((h: any) => [h.from_date, h.to_date]), [[shift(today, 1), null], [w.a.year.starts_on, today]])
    assert.deepEqual(await code(admin('DELETE', `/batches/${a.batchId}`)), [409, 'IN_USE'])
  })
  test('leaving ends the section and the parent login, and can be undone', async () => {
    const c = await classroom(w, w.a, 'Exit', ['Tara'])
    assert.equal((await c.parent('GET', `/my/${c.ids[0]}/details`)).status, 200)
    await ok(admin('POST', `/students/${c.ids[0]}/exit`, { on: today, tcNo: 'TC-1', reason: 'Moved city' }))
    assert.equal((await c.parent('GET', `/my/${c.ids[0]}/details`)).status, 403)
    assert.equal((await ok(admin('GET', '/students?state=past&find=Tara'))).total, 1)
    assert.deepEqual(await code(admin('POST', `/students/${c.ids[0]}/exit`, { on: today, tcNo: 'TC-1', reason: 'x' })), [409, 'HAS_LEFT'])
    // The TC number can be corrected later. The last day of someone who had a section cannot.
    const fix = (id: string, body: object) => admin('PUT', `/students/${id}/exit`, { on: today, tcNo: 'TC-9', reason: 'Moved city', ...body })
    await ok(fix(c.ids[0]!, {}))
    assert.equal((await ok(admin('GET', `/students/${c.ids[0]}`))).tc_no, 'TC-9')
    assert.deepEqual(await code(fix(c.ids[0]!, { on: '2026-06-02' })), [409, 'HAD_SECTION'])
    assert.equal((await fix(c.ids[1]!, {})).status, 404)
    const past = await ok(admin('POST', '/students/past', { firstName: 'Old', admissionNo: 'OLD-X', joinedOn: '2010-06-01', exitedOn: '2015-04-30', tcNo: '', exitReason: '' }))
    assert.equal((await fix(past.id, { on: '2009-01-01' })).status, 400)
    await ok(fix(past.id, { on: '2014-04-30' }))
    await ok(admin('POST', `/students/${c.ids[0]}/return`))
    // Back in the same section on the same day still counts as one student.
    await ok(admin('POST', `/students/${c.ids[0]}/section`, { batchId: c.batchId, from: today }))
    assert.equal((await ok(admin('GET', '/attendance/summary'))).sections.find((s: any) => s.id === c.batchId).students, 1)
    assert.equal((await c.parent('GET', `/my/${c.ids[0]}/details`)).status, 200)
  })
  test('electives take only elective subjects of the section', async () => {
    const c = await classroom(w, w.a, 'Elec', ['Om', 'Pia'])
    const { subjects } = await ok(admin('GET', `/students/electives/${c.batchId}`))
    const save = (choices: [string, string[]][]) => admin('PUT', `/students/electives/${c.batchId}`, { choices: choices.map(([studentId, subjectIds]) => ({ studentId, subjectIds })) })
    const chosen = async () => (await ok(admin('GET', `/students/electives/${c.batchId}`))).students.map((s: any) => s.subjects.toSorted())
    const [om, pia] = c.ids as [string, string]
    const [one, two] = subjects.map((s: any) => s.id).toSorted()
    assert.ok(two, 'this class has at least two electives')
    await ok(save([[om, [one, two]], [pia, [two]]]))
    assert.deepEqual(await chosen(), [[one, two], [two]])
    // Only those listed change, and they get exactly what was sent.
    await ok(save([[om, [one]]]))
    assert.deepEqual(await chosen(), [[one], [two]])
    // One wrong subject or student, and nothing is saved.
    const core = w.a.classes[0].subjects.find((s: any) => !s.is_elective)
    for (const bad of [[pia, [core.id]], [crypto.randomUUID(), [one]]] as [string, string[]][]) assert.equal((await save([[om, []], bad])).status, 409)
    assert.deepEqual(await chosen(), [[one], [two]])
  })
})

async function cookieOf(identifier: string) {
  const r = await fetch(`${w.base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier, password: DEMO_PASSWORD }) })
  return r.headers.getSetCookie()[0]!.split(';')[0]!
}

describe('parents', () => {
  test('a parent reaches only their own child', async () => {
    const a = await classroom(w, w.a, 'PA', ['Uma', 'Other'])
    const b = await classroom(w, w.b, 'PB', ['Far'])
    for (const id of [a.ids[1], b.ids[0]]) {
      for (const [m, path, body] of [['GET', `attendance?month=${today.slice(0, 7)}`], ['GET', 'timetable'], ['GET', 'diary'], ['GET', 'details'], ['POST', 'diary', { body: 'hi' }], ['POST', 'leave', { from: today, to: today, reason: 'x' }], ['POST', 'details', { values: { fatherName: 'x' } }]] as const)
        assert.equal((await a.parent(m, `/my/${id}/${path}`, body)).status, 404, path)
    }
  })
  test('a parent who works here cannot have their password reset through the child', async () => {
    const boss = await ok(admin('POST', '/staff', { firstName: 'Boss', phone: '9000055555', roles: ['teacher'] }))
    const s = await ok(admin('POST', '/students', student({ phone: '9000055555' })))
    assert.equal(s.password, null)
    assert.deepEqual(await code(admin('POST', `/students/${s.id}/reset-password`)), [409, 'IS_STAFF'])
    const me = await ok((await firstLogin(w.base, '9000055555', boss.temporaryPassword))('GET', '/auth/me'))
    assert.deepEqual([me.roles, me.children.length], [['teacher'], 1])
  })
  test('a link shows only empty fields, works once, and changes nothing until accepted', async () => {
    const c = await classroom(w, w.a, 'Link', ['Riya'])
    const id = c.ids[0]!
    const s = await ok(admin('GET', `/students/${id}`))
    await ok(admin('PUT', `/students/${id}`, { firstName: 'Riya', phone: c.phone, admissionNo: s.admission_no, joinedOn: s.joined_on, details: { fatherName: 'KnownFather' } }))
    const { path } = await ok(admin('POST', `/students/${id}/link`))
    const nobody = await client(w.base)
    const url = path.replace('/update/', '/update-link/')
    const open = await ok(nobody('GET', url))
    assert.ok(!JSON.stringify(open).includes('KnownFather'))
    assert.ok(!open.fields.some((f: any) => f.key === 'fatherName'))
    await ok(nobody('POST', url, { values: { motherName: 'Sana', fatherName: 'Hacked' } }))
    assert.equal((await nobody('GET', url)).status, 404)
    assert.equal((await ok(admin('GET', `/students/${id}`))).details.motherName, '')
    assert.equal((await ok(admin('GET', '/students?state=review&find=Riya'))).total, 1)
    await ok(admin('POST', `/students/${id}/review`, { accept: true }))
    const { details } = await ok(admin('GET', `/students/${id}`))
    assert.deepEqual([details.motherName, details.fatherName], ['Sana', 'KnownFather'])
    assert.equal((await admin('POST', `/students/${id}/review`, { accept: true })).status, 404)
    await w.db.query(`insert into update_links values ('old', $1, $2, now() - interval '1 minute')`, [w.a.id, id])
    assert.equal((await w.db.query(`select * from update_link_target('old')`)).rowCount, 0)
  })
  test('a new link stops the old one', async () => {
    const c = await classroom(w, w.a, 'Relink', ['Sam'])
    const first = await ok(admin('POST', `/students/${c.ids[0]}/link`))
    await ok(admin('POST', `/students/${c.ids[0]}/link`))
    assert.equal((await (await client(w.base))('GET', first.path.replace('/update/', '/update-link/'))).status, 404)
  })
})

describe('attendance', () => {
  test('a school day: leave notice, roll call, alert, correction', async () => {
    const c = await classroom(w, w.a, 'Day', ['Ana', 'Ben', 'Cy'])
    const [ana, ben] = c.ids as [string, string]
    const t = c.teacher.as
    const leave = await ok(c.parent('POST', `/my/${ana}/leave`, { from: today, to: today, reason: 'Fever' }))
    assert.match((await ok(t('GET', '/notifications')))[0].body, /Ana is on leave/)
    const roll = await ok(t('GET', `/attendance/${c.batchId}/roll-call?date=${today}`))
    assert.deepEqual(roll.students.map((s: any) => [s.name, s.present, s.leave]), [['Ana', false, 'Fever'], ['Ben', true, null], ['Cy', true, null]])
    assert.equal((await c.parent('POST', `/my/${ana}/leave`, { from: today, to: today, reason: 'Fever' })).body.code, 'ALREADY_SENT')
    await ok(c.parent('POST', `/my/${ana}/leave/${leave.id}/cancel`))
    assert.match((await ok(t('GET', '/notifications')))[0].body, /Ana comes to school after all/)
    await ok(t('PUT', `/attendance/${c.batchId}/roll-call`, { date: today, absent: [ana, ben] }))
    const alerts = async () => (await ok(c.parent('GET', '/notifications'))).filter((n: any) => n.type === 'absence').length
    assert.equal(await alerts(), 1)
    await ok(t('PUT', `/attendance/${c.batchId}/roll-call`, { date: today, absent: [ana] }))
    assert.equal(await alerts(), 1)
    await ok(t('PUT', `/attendance/${c.batchId}/roll-call`, { date: today, absent: [] }))
    assert.equal(await alerts(), 0)
    const day = (await ok(admin('GET', '/attendance/summary'))).sections.find((s: any) => s.id === c.batchId)
    assert.deepEqual([day.students, day.present, day.absent, day.taken], [3, 3, 0, 1])
    const month = await ok(c.parent('GET', `/my/${ana}/attendance?month=${today.slice(0, 7)}`))
    assert.equal(month.marks[today], 'present')
  })
  test('teachers take today only, admins any past day, nobody the future or a holiday', async () => {
    const c = await classroom(w, w.a, 'Dates', ['Lee'])
    const save = (who: Client, date: string, number = 1) => who('PUT', `/attendance/${c.batchId}/roll-call`, { date, number, absent: [] })
    const past = shift(today, -3)
    assert.deepEqual(await code(save(c.teacher.as, past)), [403, 'TOO_LATE'])
    await ok(save(admin, past))
    assert.deepEqual(await code(save(admin, shift(today, 1))), [409, 'TOO_EARLY'])
    assert.deepEqual(await code(save(admin, today, 2)), [409, 'NO_SESSION'])
    assert.deepEqual(await code(save(admin, shift(w.a.year.starts_on, -1))), [409, 'OUT_OF_YEAR'])
    const h = await ok(admin('POST', '/holidays', { from: past, to: past, reason: 'Rain' }))
    assert.match((await save(admin, past)).body.message, /holiday: Rain/)
    await ok(admin('DELETE', `/holidays/${h.id}`))
    await ok(admin('PUT', '/settings/attendanceLateDays', { value: 7 }))
    await ok(save(c.teacher.as, past))
    await ok(admin('PUT', '/settings/attendanceLateDays', { value: 0 }))
    const other = await classroom(w, w.a, 'Dates2', ['Max'])
    assert.equal((await save(other.teacher.as, today)).status, 404)
    assert.deepEqual(await code(admin('PUT', `/attendance/${c.batchId}/roll-call`, { date: today, absent: [other.ids[0]] })), [409, 'LIST_CHANGED'])
  })
  test('present in some sessions is a half day', async () => {
    const c = await classroom(w, w.a, 'Half', ['Pia'])
    await ok(admin('PUT', '/settings/sessionsPerDay', { value: 2 }))
    await ok(admin('PUT', `/attendance/${c.batchId}/roll-call`, { date: today, number: 1, absent: [] }))
    await ok(admin('PUT', `/attendance/${c.batchId}/roll-call`, { date: today, number: 2, absent: [c.ids[0]] }))
    const r = await ok(admin('GET', `/attendance/${c.batchId}?month=${today.slice(0, 7)}`))
    assert.deepEqual([r.students[0].marks[today], r.students[0].percent], ['half', 50])
    assert.equal((await ok(admin('GET', '/attendance/summary'))).sections.find((s: any) => s.id === c.batchId).present, 1)
    await ok(admin('PUT', '/settings/sessionsPerDay', { value: 1 }))
  })
  test('two teachers saving at once make one session', async () => {
    const c = await classroom(w, w.a, 'Twice', ['Al', 'Bo'])
    const got = await Promise.all([[c.ids[0]], [c.ids[1]]].map((absent) => admin('PUT', `/attendance/${c.batchId}/roll-call`, { date: today, absent })))
    assert.ok(got.every((r) => r.status === 204), JSON.stringify(got.map((r) => r.body)))
    const { rows } = await w.db.query('select count(*)::int as n from attendance_marks m join attendance_sessions s on s.id = m.session_id where s.batch_id = $1', [c.batchId])
    assert.equal(rows[0].n, 2)
  })
  test('staff attendance saves and corrects a day', async () => {
    const d = await ok(admin('GET', '/staff-attendance'))
    const marks = d.staff.map((s: any, i: number) => ({ staffId: s.id, status: i ? 'present' : 'half', remarks: '' }))
    await ok(admin('PUT', '/staff-attendance', { date: today, marks }))
    await ok(admin('PUT', '/staff-attendance', { date: today, marks: [{ ...marks[0], status: 'leave', remarks: 'Wedding' }] }))
    const again = (await ok(admin('GET', '/staff-attendance'))).staff.find((s: any) => s.id === marks[0].staffId)
    assert.deepEqual([again.status, again.remarks], ['leave', 'Wedding'])
    const stranger = await person(w, w.b.admin, ['driver'])
    assert.equal((await admin('PUT', '/staff-attendance', { date: today, marks: [{ staffId: stranger.id, status: 'absent' }] })).status, 409)
  })
  test('months have the right days', () => {
    assert.equal(monthDays('2028-02').at(-1), '2028-02-29')
    assert.equal(monthDays('2026-12').length, 31)
  })
})

describe('timetable', () => {
  test('periods, copying days, clashes, and each person’s own view', async () => {
    const a = await classroom(w, w.a, 'TT1', ['Kim'])
    const b = await classroom(w, w.a, 'TT2', ['Jon'])
    const [english, maths] = w.a.classes[0].subjects
    for (const x of [a, b]) await ok(admin('PUT', `/batches/${x.batchId}/subjects/${english.id}`, { teacherId: a.teacher.id }))
    const p = (name: string, startsAt: string, endsAt: string, isBreak = false) => ({ name, startsAt, endsAt, isBreak })
    assert.match((await admin('PUT', '/timetable/periods', { periods: [p('One', '09:00', '09:45'), p('Two', '09:30', '10:00')] })).body.message, /Two starts before One ends/)
    const made = await ok(admin('PUT', '/timetable/periods', { periods: [p('Two', '10:00', '10:45'), p('One', '09:00', '09:45'), p('Tea', '09:45', '10:00', true)] }))
    const t = await ok(admin('GET', '/timetable'))
    // The ids come back in the order sent, not in the order of the day.
    assert.deepEqual(made.ids.map((id: string) => t.periods.find((x: any) => x.id === id).name), ['Two', 'One', 'Tea'])
    assert.deepEqual(t.periods.map((x: any) => x.name), ['One', 'Tea', 'Two'])
    const [one, tea] = t.periods
    const slots = [a, b].map((x) => ({ batchId: x.batchId, periodId: one.id, subjectId: english.id }))
    await ok(admin('PUT', '/timetable/days', { weekdays: [1, 2], slots }))
    const saved = await ok(admin('GET', '/timetable'))
    assert.equal(saved.slots.length, 4)
    assert.deepEqual(saved.clashes.map((c: any) => [c.weekday, c.sections.length]), [[1, 2], [2, 2]])
    assert.equal((await ok(a.teacher.as('GET', '/timetable'))).slots.length, 4)
    assert.equal((await ok(b.teacher.as('GET', '/timetable'))).slots.length, 0)
    assert.equal((await ok(b.parent('GET', `/my/${b.ids[0]}/timetable`))).slots.length, 2)
    assert.equal((await admin('PUT', '/timetable/days', { weekdays: [1], slots: [{ batchId: a.batchId, periodId: tea.id, subjectId: english.id }] })).status, 409)
    // Someone still has the page from before open. What was saved since is not lost.
    const old = saved.slots.map((s: any) => ({ weekday: s.weekday, batchId: s.batch_id, periodId: s.period_id, subjectId: s.subject_id })).filter((s: any) => s.weekday === 1)
    assert.equal((await admin('PUT', '/timetable/days', { weekdays: [1], slots: [], known: old.slice(1) })).body.code, 'LIST_CHANGED')
    assert.equal((await admin('PUT', '/timetable/periods', { periods: [], known: [one.id] })).body.code, 'LIST_CHANGED')
    await ok(admin('PUT', '/timetable/days', { weekdays: [1], slots, known: old }))
    // A new subject teacher shows in every period at once.
    await ok(admin('PUT', `/batches/${b.batchId}/subjects/${english.id}`, { teacherId: b.teacher.id }))
    assert.equal((await ok(admin('GET', '/timetable'))).clashes.length, 0)
    assert.ok(maths)
  })
})

describe('diary', () => {
  test('what a parent writes is for the class teacher and the office, until one of them shows it to the other teachers', async () => {
    const c = await classroom(w, w.a, 'Quiet', ['Tara'])
    const kid = c.ids[0]!
    const maths = await person(w, admin, ['teacher'])
    const [subject] = (await ok(admin('GET', `/batches/${c.batchId}`))).subjectList
    await ok(admin('PUT', `/batches/${c.batchId}/subjects/${subject.id}`, { teacherId: maths.id }))
    await ok(c.parent('POST', `/my/${kid}/diary`, { body: 'Her father is in hospital' }))
    await ok(c.teacher.as('POST', '/diary', { studentId: kid, body: 'We will take care' }))
    await ok(c.teacher.as('POST', '/diary', { batchId: c.batchId, body: 'Bring a hat' }))
    await ok(maths.as('POST', '/diary', { studentId: kid, body: 'Sums are not done' }))
    const read = async (as: typeof admin) => { const t = await ok(as('GET', `/diary/thread?student=${kid}`)); return [t.limited, ...t.messages.map((m: any) => m.body).reverse()] }
    const all = ['Her father is in hospital', 'We will take care', 'Bring a hat', 'Sums are not done']
    const last = async (as: typeof admin) => (await ok(as('GET', '/diary'))).conversations.find((x: any) => x.id === kid)?.body
    assert.deepEqual(await read(c.teacher.as), [false, ...all])
    assert.deepEqual(await read(admin), [false, ...all])
    assert.deepEqual(await read(maths.as), [true, 'Bring a hat', 'Sums are not done'])
    await ok(c.parent('POST', `/my/${kid}/diary`, { body: 'Please call me' }))
    assert.deepEqual([await last(maths.as), await last(c.teacher.as)], ['Sums are not done', 'Please call me'])
    const { id } = (await ok(admin('GET', `/diary/thread?student=${kid}`))).messages.find((m: any) => m.body === all[0])
    assert.equal((await maths.as('POST', `/diary/${id}/share`, { on: true })).status, 403)
    assert.equal((await c.parent('POST', `/diary/${id}/share`, { on: true })).status, 403)
    await ok(c.teacher.as('POST', `/diary/${id}/share`, { on: true }))
    assert.deepEqual(await read(maths.as), [true, all[0], 'Bring a hat', 'Sums are not done'])
    assert.ok((await ok(maths.as('GET', '/notifications'))).some((n: any) => n.body === 'A message about Tara was shared with you.'))
    assert.equal((await ok(c.parent('GET', `/my/${kid}/diary`))).find((m: any) => m.id === id).for_teachers, true, 'the parent sees that it was shown')
    await ok(c.teacher.as('POST', `/diary/${id}/share`, { on: false }))
    assert.deepEqual(await read(maths.as), [true, 'Bring a hat', 'Sums are not done'])
    // The class teacher of another section, and other schools, reach nothing.
    const other = await classroom(w, w.a, 'Quiet B', ['Uma'])
    assert.equal((await other.teacher.as('POST', `/diary/${id}/share`, { on: true })).status, 404)
    assert.equal((await w.b.admin('POST', `/diary/${id}/share`, { on: true })).status, 404)
  })
  test('notes reach the right families, and replies reach the class teacher', async () => {
    const a = await classroom(w, w.a, 'DA', ['Isa'])
    const b = await classroom(w, w.a, 'DB', ['Jai'])
    await ok(admin('POST', '/diary', { body: 'School closes early' }))
    await ok(a.teacher.as('POST', '/diary', { batchId: a.batchId, body: 'Read page 10' }))
    await ok(a.teacher.as('POST', '/diary', { studentId: a.ids[0], body: 'Well done' }))
    const seen = async (x: typeof a) => (await ok(x.parent('GET', `/my/${x.ids[0]}/diary`))).map((m: any) => m.body)
    assert.deepEqual(await seen(a), ['Well done', 'Read page 10', 'School closes early'])
    assert.deepEqual(await seen(b), ['School closes early'])
    await ok(a.parent('POST', `/my/${a.ids[0]}/diary`, { body: 'Thank you' }))
    assert.match((await ok(a.teacher.as('GET', '/notifications')))[0].body, /Thank you/)
    assert.equal((await ok(b.teacher.as('GET', '/notifications'))).length, 0)
    assert.equal((await ok(a.teacher.as('GET', '/diary'))).conversations.length, 1)
    assert.equal((await a.teacher.as('POST', '/diary', { body: 'to all' })).status, 403)
    assert.equal((await a.teacher.as('POST', '/diary', { batchId: b.batchId, body: 'x' })).status, 404)
    assert.equal((await a.teacher.as('GET', `/diary/thread?student=${b.ids[0]}`)).status, 404)
    assert.equal((await ok(a.parent('GET', '/auth/me'))).unread, 3)
    await ok(a.parent('POST', '/notifications/read'))
    assert.equal((await ok(a.parent('GET', '/auth/me'))).unread, 0)
  })
})

test('turning a module off closes it for staff and parents, on the server too', async () => {
  const c = await classroom(w, w.a, 'Off', ['Eli'])
  await ok(admin('PUT', '/settings/modules', { value: ['attendance'] }))
  assert.equal((await admin('GET', '/diary')).status, 403)
  assert.equal((await c.parent('GET', `/my/${c.ids[0]}/diary`)).status, 403)
  assert.equal((await ok(admin('GET', '/auth/me'))).access.diary, 'none')
  await ok(admin('POST', '/settings/modules/undo'))
  assert.equal((await admin('GET', '/diary')).status, 200)
})
test('a year cannot start while students are in the current one', async () => {
  const next = await ok(admin('POST', '/years', { startYear: Number(w.a.year.starts_on.slice(0, 4)) + 1 }))
  assert.deepEqual(await code(admin('POST', `/years/${next.id}/start`)), [409, 'STUDENTS_LEFT'])
})
test('a parent with children at two schools picks one', async () => {
  const s = await ok(admin('POST', '/students', student({ phone: '9000066666' })))
  await ok(w.b.admin('POST', '/students', student({ phone: '9000066666' })))
  const p = await firstLogin(w.base, '9000066666', s.password.password)
  assert.equal((await ok(p('GET', '/auth/me'))).schools.length, 2)
  assert.deepEqual(await code(admin('POST', `/students/${s.id}/reset-password`)), [409, 'NEEDS_APPROVAL'])
  await login(w.base, '9000066666', DEMO_PASSWORD)
})
