// Faults found by playing each role through a whole year, each with the steps that showed it.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, describe, test } from 'node:test'
import { DEMO_PASSWORD, firstLogin, login, type Client } from '../demo.js'
import { classroom, ok, person, start, type World } from './setup.js'

let w: World
let head: Client
let today: string
let Y: number
before(async () => {
  w = await start()
  head = w.a.admin
  today = (await w.db.query(`select (now() at time zone 'Asia/Kolkata')::date as d`)).rows[0].d
  Y = Number(w.a.year.starts_on.slice(0, 4))
  await ok(head('PUT', '/settings/weeklyOff', { value: [] }))
  await w.db.query(`update settings set effective_from = '2000-01-01' where key = 'weeklyOff'`)
})
after(() => w.stop())
const code = async (p: ReturnType<Client>) => { const r = await p; return [r.status, r.body?.code] }
const day = (n: number) => new Date(Date.parse(today) + n * 86_400_000).toISOString().slice(0, 10)
const alerts = async (as: Client, text: string) => (await ok(as('GET', '/notifications'))).filter((n: any) => n.body.includes(text))
let n = 0
const admit = (batchId: string | null, firstName: string, more = {}) => ok(head('POST', '/students', { firstName, phone: `94${String(++n).padStart(8, '0')}`, admissionNo: `R-${n}`, joinedOn: today, batchId, ...more }))
/** Everyone there from the first day of the year. */
const fromStart = (batchId: string) => w.db.query('update enrolments set from_date = $2 where batch_id = $1', [batchId, w.a.year.starts_on])

describe('logins', () => {
  test('a phone number with a new owner does not open the new family to the old one', async () => {
    const c = await classroom(w, w.a, 'L1', ['Old'])
    const s = await ok(head('GET', `/students/${c.ids[0]}`))
    await ok(head('PUT', `/students/${c.ids[0]}`, { firstName: 'Old', phone: '9711100001', admissionNo: s.admission_no, joinedOn: s.joined_on }))
    const made = await admit(c.batchId, 'New', { phone: s.phone.slice(3) })
    assert.ok(made.password, 'the new family gets a password of its own')
    assert.equal((await c.parent('GET', `/my/${made.id}/details`)).status, 401)
    assert.equal((await firstLogin(w.base, s.phone, made.password.password).then((as) => as('GET', `/my/${made.id}/details`))).status, 200)
    // A brother or sister keeps the login the family has.
    assert.equal((await admit(c.batchId, 'Sister', { phone: s.phone.slice(3) })).password, null)
  })
  test('a school a family has left does not hold up the next one', async () => {
    const c = await classroom(w, w.a, 'L2', ['Mover'])
    const s = await ok(head('GET', `/students/${c.ids[0]}`))
    await ok(head('POST', `/students/${c.ids[0]}/exit`, { on: today, tcNo: '5', reason: 'Moved' }))
    const b = await ok(w.b.admin('POST', '/students', { firstName: 'Mover', phone: s.phone.slice(3), admissionNo: 'B-1', joinedOn: today, batchId: null }))
    await ok(w.b.admin('POST', `/students/${b.id}/reset-password`))
  })
  test('a login or password change under way does not beat a reset', async () => {
    const p = await person(w, head, ['teacher'])
    for (let i = 0; i < 6; i++) {
      const [old, r] = await Promise.all([login(w.base, p.email, DEMO_PASSWORD).catch(() => null), ok(head('POST', `/staff/${p.id}/reset-password`))])
      if (old) assert.equal((await old('GET', '/auth/me')).status, 401)
      await firstLogin(w.base, p.email, r.temporaryPassword)
    }
  })
  test('a new password works at once after many wrong tries', async () => {
    const p = await person(w, head, ['teacher'])
    for (let i = 0; i < 6; i++) await login(w.base, p.email, 'Wrong@123').catch(() => null)
    const r = await ok(head('POST', `/staff/${p.id}/reset-password`))
    await firstLogin(w.base, p.email, r.temporaryPassword)
  })
  test('a page of one school saves nothing in another, and a save sent twice is saved once', async () => {
    const cookie = (await fetch(`${w.base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier: (await person(w, head, ['teacher'])).email, password: DEMO_PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
    const send = (headers: Record<string, string>) => fetch(`${w.base}/api/problems`, { method: 'POST', headers: { cookie, 'content-type': 'application/json', ...headers }, body: JSON.stringify({ message: 'Printer', page: '/' }) }).then(async (r) => [r.status, (await r.json().catch(() => null))?.code])
    const key = randomUUID()
    const first = await send({ 'x-request-key': key })
    assert.ok((first[0] as number) < 300, String(first))
    assert.deepEqual(await send({ 'x-request-key': key }), [409, 'ALREADY_SAVED'])
    const r = await fetch(`${w.base}/api/holidays`, { headers: { cookie, 'x-school': w.b.id } })
    assert.deepEqual([r.status, (await r.json()).code], [409, 'SCHOOL_CHANGED'])
  })
})

describe('what a role may do', () => {
  test('seeing exams is not changing marks, and a second role takes nothing away', async () => {
    const c = await classroom(w, w.a, 'P1', ['Ann'])
    const x = await ok(head('POST', '/exams', { name: 'P1', weight: 0, batchIds: [c.batchId], theoryMax: 100, internalMax: 0 }))
    const [paper] = (await ok(head('GET', `/exams/${x.id}`))).papers
    const marks = { marks: [{ studentId: c.ids[0], status: 'present', theory: 50, internal: 0 }], clear: [] }
    const viewer = await person(w, head, ['driver'])
    await ok(head('PUT', `/permissions/people/${viewer.id}/areas`, { areas: { exams: 'view' } }))
    assert.equal((await viewer.as('PUT', `/exams/papers/${paper.id}/marks`, marks)).status, 403)
    // The class teacher also becomes the accountant.
    const t = (await ok(head('GET', '/staff'))).find((s: any) => s.id === c.teacher.id)
    await ok(head('PUT', `/staff/${t.id}`, { firstName: t.first_name, email: t.email, roles: ['teacher', 'accountant'] }))
    await ok(c.teacher.as('POST', `/students/${c.ids[0]}/login`))
    await ok(c.teacher.as('POST', '/students', { firstName: 'By', phone: '9711100002', admissionNo: 'P1-2', joinedOn: today, batchId: c.batchId }))
    const other = await classroom(w, w.a, 'P2', ['Bob'])
    assert.equal((await c.teacher.as('POST', `/students/${other.ids[0]}/login`)).status, 403)
    assert.equal((await (await person(w, head, ['accountant'])).as('POST', '/students', { firstName: 'No', phone: '9711100003', admissionNo: 'P1-3', joinedOn: today, batchId: null })).status, 403)
  })
  test('staff access cannot reach the pages the head gave to one person', async () => {
    const [rules, clerk] = [await person(w, head, ['teacher']), await person(w, head, ['accountant'])]
    await ok(head('PUT', `/permissions/people/${rules.id}/areas`, { areas: { settings: 'edit' } }))
    await ok(head('PUT', `/permissions/people/${clerk.id}/areas`, { areas: { staff: 'edit' } }))
    assert.equal((await clerk.as('POST', `/staff/${rules.id}/reset-password`)).status, 403)
  })
})

describe('attendance and years', () => {
  test('with two sessions a day, an absence in one keeps its alert', async () => {
    const c = await classroom(w, w.a, 'Y1', ['Zed'])
    await ok(head('PUT', '/settings/sessionsPerDay', { value: 2 }))
    const take = (number: number, absent: string[]) => ok(head('PUT', `/attendance/${c.batchId}/roll-call`, { date: today, number, absent }))
    await take(1, c.ids)
    await take(2, [])
    assert.equal((await alerts(c.parent, 'absent')).length, 1)
    await take(1, [])
    assert.equal((await alerts(c.parent, 'absent')).length, 0)
    await ok(head('PUT', '/settings/sessionsPerDay', { value: 1 }))
  })
  test('a new weekly day off leaves past weeks as they were', async () => {
    const c = await classroom(w, w.a, 'Y2', ['Ida'])
    await fromStart(c.batchId)
    await ok(head('PUT', `/attendance/${c.batchId}/roll-call`, { date: day(-7), number: 1, absent: [] }))
    await ok(head('PUT', '/settings/weeklyOff', { value: [String(new Date(today).getUTCDay())] }))
    const r = await ok(head('GET', `/attendance/${c.batchId}?month=${day(-7).slice(0, 7)}`))
    assert.equal(r.off[day(-7)], undefined)
    assert.deepEqual(await code(head('PUT', `/attendance/${c.batchId}/roll-call`, { date: today, number: 1, absent: [] })), [409, 'DAY_OFF'])
    await ok(head('PUT', '/settings/weeklyOff', { value: [] }))
  })
  test('a corrected joining date moves the first day in the section and the fees', async () => {
    const c = await classroom(w, w.a, 'Y3', ['Eve'])
    await fromStart(c.batchId)
    const dues = [`${Y}-06-10`, `${Y}-09-10`, `${Y + 1}-04-10`].map((dueOn) => ({ dueOn, amountPaise: 1000 }))
    await ok(head('POST', '/fees/items', { batchIds: [c.batchId], name: 'Tuition', applies: 'all', instalments: dues }))
    const s = await admit(c.batchId, 'Late')
    const due = async () => (await ok(head('GET', `/fees/students/${s.id}`))).due
    const join = (joinedOn: string) => ok(head('PUT', `/students/${s.id}`, { firstName: 'Late', phone: '9711100004', admissionNo: 'Y3-2', joinedOn }))
    const late = await due()
    await join(w.a.year.starts_on)
    assert.equal(await due(), 3000)
    await join(today)
    assert.equal(await due(), late)
  })
  test('a planned move can be changed or taken back, and electives are kept', async () => {
    const [a, b, c] = [await classroom(w, w.a, 'Y4', ['Fay']), await classroom(w, w.a, 'Y5', ['Gus']), await classroom(w, w.a, 'Y6', ['Hal'])]
    const [fay] = a.ids as [string]
    await fromStart(a.batchId)
    const place = await w.db.query('select id, school_id from enrolments where student_id = $1', [fay])
    await w.db.query('insert into student_electives select $1, $2, subject_id from batch_subjects where batch_id = $3 limit 1', [place.rows[0].school_id, place.rows[0].id, a.batchId])
    const move = (batchId: string, from: string) => head('POST', `/students/${fay}/section`, { batchId, from })
    const places = async () => (await w.db.query('select batch_id, from_date, to_date from enrolments where student_id = $1 order by from_date', [fay])).rows
    await ok(move(b.batchId, day(9)))
    await ok(move(c.batchId, day(3)))
    assert.deepEqual(await places(), [{ batch_id: a.batchId, from_date: w.a.year.starts_on, to_date: day(2) }, { batch_id: c.batchId, from_date: day(3), to_date: null }])
    await ok(move(a.batchId, day(3)))
    assert.deepEqual(await places(), [{ batch_id: a.batchId, from_date: w.a.year.starts_on, to_date: null }])
    await ok(move(b.batchId, day(2)))
    await w.db.query('update enrolments set to_date = $2 where student_id = $1 and to_date is not null', [fay, day(-5)])
    await w.db.query('update enrolments set from_date = $2 where student_id = $1 and to_date is null', [fay, day(-4)])
    await ok(move(a.batchId, day(1)))
    assert.equal((await w.db.query('select 1 from student_electives v join enrolments e on e.id = v.enrolment_id where e.student_id = $1 and e.to_date is null', [fay])).rows.length, 1)
  })
  test('years cannot overlap or last a month', async () => {
    const set = (k: string, value: unknown) => ok(w.b.admin('PUT', `/settings/${k}`, { value }))
    const y = w.b.year
    const start = Number(y.starts_on.slice(0, 4)) + 1
    const options = (await ok(w.b.admin('GET', '/settings'))).find((s: any) => s.key === 'yearStart').input.options.map((o: any) => o.value)
    const april = options.find((o: any) => String(o).replace(/^0/, '') === '4')
    await set('yearStart', april)
    await set('yearEnd', april)
    const short = await code(w.b.admin('POST', '/years', { startYear: start }))
    assert.deepEqual(short, [409, 'YEAR_SHORT'])
    await set('yearEnd', options.find((o: any) => String(o).replace(/^0/, '') === '3'))
    await ok(w.b.admin('POST', '/years', { startYear: start }))
    const years = (await ok(w.b.admin('GET', '/years'))).sort((p: any, q: any) => (p.starts_on < q.starts_on ? -1 : 1))
    assert.ok(years[0].ends_on < years[1].starts_on, JSON.stringify(years))
  })
})

describe('report cards and tests', () => {
  const exam = async (batchIds: string[], name: string) => {
    const { id } = await ok(head('POST', '/exams', { name, weight: 0, batchIds, theoryMax: 100, internalMax: 0 }))
    return { id, papers: (await ok(head('GET', `/exams/${id}`))).papers as any[] }
  }
  const mark = async (papers: any[], batchId: string, ids: string[]) => {
    for (const p of papers.filter((x) => x.batch_id === batchId)) {
      const here = (await ok(head('GET', `/exams/papers/${p.id}`))).list.filter((s: any) => ids.includes(s.id) && !s.locked)
      if (here.length) await ok(head('PUT', `/exams/papers/${p.id}/marks`, { marks: here.map((s: any) => ({ studentId: s.id, status: 'present', theory: 60, internal: 0 })), clear: [] }))
    }
  }
  const cards = async (id: string) => (await ok(head('GET', `/reports/students/${id}`))).cards
  test('someone who joins after the cards are out can still get one', async () => {
    const c = await classroom(w, w.a, 'R1', ['Ann'])
    const x = await exam([c.batchId], 'R1')
    await mark(x.papers, c.batchId, c.ids)
    await ok(head('POST', '/reports/publish', { batchId: c.batchId, examId: x.id }))
    const { id } = await admit(c.batchId, 'Joiner')
    await mark(x.papers, c.batchId, [id])
    assert.equal((await ok(head('POST', '/reports/publish', { batchId: c.batchId, examId: x.id }))).published, 1)
    assert.deepEqual([(await cards(id)).length, (await cards(c.ids[0]!)).length], [1, 1])
    assert.deepEqual(await code(head('POST', '/reports/publish', { batchId: c.batchId, examId: x.id })), [409, 'PUBLISHED'])
  })
  test('taking back the new section’s cards leaves the card of the old one, which can be taken back alone', async () => {
    const [a, b] = [await classroom(w, w.a, 'R2', ['Mia']), await classroom(w, w.a, 'R3', ['Noa'])]
    const x = await exam([a.batchId, b.batchId], 'R2')
    await mark(x.papers, a.batchId, a.ids)
    await mark(x.papers, b.batchId, b.ids)
    await ok(head('POST', '/reports/publish', { batchId: a.batchId, examId: x.id }))
    await ok(head('POST', `/students/${a.ids[0]}/section`, { batchId: b.batchId, from: today }))
    await ok(head('POST', '/reports/publish', { batchId: b.batchId, examId: x.id }))
    await ok(head('POST', '/reports/withdraw', { batchId: b.batchId, examId: x.id, reason: 'Fix' }))
    assert.deepEqual([(await cards(a.ids[0]!)).length, (await cards(b.ids[0]!)).length], [1, 0])
    await ok(head('POST', '/reports/withdraw', { batchId: a.batchId, examId: x.id, reason: 'Fix', studentId: a.ids[0] }))
    assert.equal((await cards(a.ids[0]!)).length, 0)
  })
})

describe('family details and deleting', () => {
  test('a parent can take back what they sent', async () => {
    const c = await classroom(w, w.a, 'F1', ['Pia'])
    const send = (values: any) => c.parent('POST', `/my/${c.ids[0]}/details`, { values })
    await ok(send({ address: '1 Road', email: 'pia@test.test' }))
    await ok(send({ address: '', email: 'pia@test.test' }))
    assert.deepEqual((await ok(c.parent('GET', `/my/${c.ids[0]}/details`))).pending, { email: 'pia@test.test' })
    await ok(send({ email: '' }))
    assert.equal((await ok(c.parent('GET', `/my/${c.ids[0]}/details`))).pending, null)
  })
  test('a deleted student leaves no alert and no details behind', async () => {
    const c = await classroom(w, w.a, 'F2', ['Wiped'])
    await ok(c.parent('POST', `/my/${c.ids[0]}/diary`, { body: 'Has a rash' }))
    await ok(c.parent('POST', `/my/${c.ids[0]}/leave`, { from: today, to: today, reason: 'Hospital visit' }))
    assert.equal((await alerts(c.teacher.as, 'Wiped')).length, 2)
    await ok(w.owner('POST', `/platform/schools/${w.a.id}/open`))
    await ok(w.owner('DELETE', `/platform/students/${c.ids[0]}`))
    assert.equal((await alerts(c.teacher.as, 'Wiped')).length, 0)
    assert.equal((await w.db.query(`select 1 from audit_log where entity_id = $1 and action <> 'deleted' and (before is not null or after is not null)`, [c.ids[0]])).rows.length, 0)
  })
})

describe('buses', () => {
  const bus = async (name: string, monthlyPaise: number) => {
    const driver = await person(w, head, ['driver'])
    const v = await ok(head('POST', '/transport/vehicles', { name: `Bus ${name}`, plate: '', capacity: 9, driverId: driver.id, attendantId: null }))
    const r = await ok(head('POST', '/transport/routes', { name: `Route ${name}`, vehicleId: v.id }))
    const stops: string[] = []
    for (const s of ['One', 'Two', 'Three', 'Four']) stops.push((await ok(head('POST', `/transport/routes/${r.id}/stops`, { name: s, monthlyPaise, oneWayPaise: monthlyPaise }))).id)
    return { driver, routeId: r.id, stops, name }
  }
  const ride = (id: string, stopId: string | null, from: string) => ok(head('PUT', `/transport/students/${id}`, { stopId, from, mode: 'both' }))
  const months = async (id: string) => (await ok(head('GET', `/fees/students/${id}`))).charges.filter((c: any) => c.name.startsWith('Bus')).map((c: any) => c.due_on.slice(0, 7))
  const month = (k: number) => { const d = new Date(`${today.slice(0, 7)}-01`); d.setUTCMonth(d.getUTCMonth() + k); return d.toISOString().slice(0, 10) }

  test('a free stop that gets a price is charged from this month', async () => {
    const c = await classroom(w, w.a, 'B1', ['Kay'])
    await fromStart(c.batchId)
    await w.db.query('update students set joined_on = $2 where id = $1', [c.ids[0], w.a.year.starts_on])
    const b = await bus('B1', 0)
    await ride(c.ids[0]!, b.stops[0]!, w.a.year.starts_on)
    await ok(head('PUT', `/transport/stops/${b.stops[0]}`, { name: 'One', monthlyPaise: 100000, oneWayPaise: 100000 }))
    assert.equal((await months(c.ids[0]!)).sort()[0], today.slice(0, 7))
  })
  test('a planned start or end can be moved, and a discount does not keep an unused month', async () => {
    const c = await classroom(w, w.a, 'B2', ['Lou'])
    const [lou] = c.ids as [string]
    const b = await bus('B2', 100000)
    if (month(3) > w.a.year.ends_on) return
    await ride(lou, b.stops[0]!, month(1))
    await ride(lou, b.stops[0]!, month(2))
    assert.equal((await months(lou)).sort()[0], month(2).slice(0, 7))
    const [first] = (await ok(head('GET', `/fees/students/${lou}`))).charges.filter((x: any) => x.name.startsWith('Bus'))
    await ok(head('POST', `/fees/students/${lou}/reductions`, { kind: 'discount', chargeIds: [first.id], amountPaise: 1000, percent: null, reason: 'x' }))
    await ride(lou, null, month(2))
    assert.deepEqual(await months(lou), [])
  })
  test('a wrong start leaves no trace, and one Undo takes back everything its tap did', async () => {
    const c = await classroom(w, w.a, 'B3', ['Moe'])
    const b = await bus('B3', 0)
    await ride(c.ids[0]!, b.stops[2]!, today)
    const d = b.driver.as
    const begin = async (direction: string) => `/trips/${(await ok(d('POST', '/trips', { routeId: b.routeId, direction }))).id}`
    const wrong = await begin('evening')
    assert.deepEqual(await ok(d('POST', `${wrong}/end`)), { undone: true })
    assert.equal((await alerts(c.parent, 'has started')).length, 0)
    const trip = await begin('morning')
    const hows = async () => (await ok(d('GET', trip))).stops.map((s: any) => s.how ?? '')
    await ok(d('POST', `${trip}/stops/${b.stops[3]}`, {}))
    assert.deepEqual(await hows(), ['passed', 'passed', 'passed', 'hand'])
    await ok(d('DELETE', `${trip}/stops/${b.stops[3]}`))
    await ok(d('DELETE', `${trip}/stops/${b.stops[3]}`))
    assert.deepEqual(await hows(), ['', '', '', ''])
    assert.deepEqual(await code(head('PUT', `/transport/routes/${b.routeId}/order`, { ids: [...b.stops].reverse() })), [409, 'TRIP_RUNNING'])
    // The office cancels while the bus is on the road.
    await ok(head('PUT', `/transport/routes/${b.routeId}/day`, { date: today, trip: 'morning', isCancelled: true, delayMinutes: 0, note: 'Road closed' }))
    const now = await ok(d('GET', trip))
    assert.deepEqual([!!now.endedAt, now.is_cancelled, now.note], [true, true, 'Road closed'])
  })
})
