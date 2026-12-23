import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { createApp } from './app.js'
import { hashPassword } from './common/passwords.js'

/** Fills an empty database with a made-up school, through the same API the screens use. For testing only. */
export const DEMO_PASSWORD = 'Demo@1234'

export async function client(base: string) {
  let cookie = ''
  return async (method: string, path: string, body?: unknown) => {
    const res = await fetch(`${base}/api${path}`, {
      method,
      headers: { cookie, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const set = res.headers.getSetCookie()[0]
    if (set) cookie = set.split(';')[0]!
    const raw = await res.text()
    return { status: res.status, body: raw && res.headers.get('content-type')?.includes('json') ? JSON.parse(raw) : null }
  }
}
export type Client = Awaited<ReturnType<typeof client>>

export async function login(base: string, identifier: string, password: string) {
  const c = await client(base)
  const r = await c('POST', '/auth/login', { identifier, password })
  if (r.status !== 204) throw new Error(`Login failed for ${identifier}: ${JSON.stringify(r.body)}`)
  return c
}

/** Logs in with a temporary password and replaces it. */
export async function firstLogin(base: string, identifier: string, temporary: string, next = DEMO_PASSWORD) {
  const c = await login(base, identifier, temporary)
  const r = await c('POST', '/auth/change-password', { current: temporary, next })
  if (r.status !== 204) throw new Error(JSON.stringify(r.body))
  return c
}

export async function addOwner(ownerUrl: string, email: string) {
  const c = new pg.Client({ connectionString: ownerUrl })
  await c.connect()
  await c.query('insert into users (email, password_hash, is_platform_owner, must_change_password) values ($1, $2, true, false)', [email, await hashPassword(DEMO_PASSWORD)])
  await c.end()
}

async function must(p: Promise<{ status: number; body: any }>) {
  const r = await p
  if (r.status >= 300) throw new Error(JSON.stringify(r.body))
  return r.body
}

/** The demo's passwords are public, so it never goes beside a real school. */
async function refuseUsed(url: string) {
  const c = new pg.Client({ connectionString: url })
  await c.connect()
  const { rowCount } = await c.query('select 1 from users limit 1')
  await c.end()
  if (rowCount) throw new Error('This database already has people in it. Demo data goes only into an empty one.')
}

async function demo() {
  if (process.env.NODE_ENV === 'production') throw new Error('Demo data is not for a live database')
  await refuseUsed(process.env.OWNER_DATABASE_URL!)
  await addOwner(process.env.OWNER_DATABASE_URL!, 'owner@demo.test')
  const app = await createApp()
  await app.listen(0)
  const base = await app.getUrl().then((u) => u.replace('[::1]', 'localhost'))
  const owner = await login(base, 'owner@demo.test', DEMO_PASSWORD)
  const s = await must(owner('POST', '/platform/schools', { name: 'Your School Name', pack: 'medium', features: ['attendance', 'timetable', 'diary', 'fees', 'tests', 'exams', 'transport'], firstName: 'Principal', lastName: '', email: 'admin@demo.test' }))
  const admin = await firstLogin(base, 'admin@demo.test', s.temporaryPassword)
  await must(admin('PUT', '/school', { name: 'Your School Name', registrationNo: 'DEMO-001', phone: '040 5550 0100', email: 'office@demo.test', address: 'School Road, Your City' }))
  await must(admin('PUT', '/structure/courses', { add: ['pre-primary', 'primary', 'middle', 'secondary'] }))
  // Everyone is named after their work, so that no picture of the demo shows a person's name.
  const people: [string, string, string, string[], string][] = [
    ['Teacher', 'One', 'M.A., B.Ed.', ['teacher'], 'teacher'], ['Teacher', 'Two', 'M.Sc., B.Ed.', ['teacher'], 'teacher2'], ['Teacher', 'Three', 'B.A., B.Ed.', ['teacher'], 'teacher3'],
    ['School', 'Accountant', 'M.Com.', ['accountant'], 'accountant'], ['Transport', 'Manager', '', ['transport_manager'], 'transport'], ['Bus', 'Driver', '', ['driver'], 'driver'], ['Bus', 'Attendant', '', ['attendant'], 'attendant'],
  ]
  const ids: string[] = []
  for (const [i, [firstName, lastName, qualification, roles, login]] of people.entries()) {
    const email = `${login}@demo.test`
    const r = await must(admin('POST', '/staff', { firstName, lastName, qualification, roles, email, phone: `90000 0000${i}` }))
    ids.push(r.id)
    await firstLogin(base, email, r.temporaryPassword)
  }
  const [year] = await must(admin('GET', '/years'))
  const { courses } = await must(admin('GET', '/structure'))
  const classes = courses.flatMap((c: any) => c.classes)
  for (const [i, c] of classes.entries()) {
    const b = await must(admin('POST', '/batches', { name: 'A', standardId: c.id, yearId: year.id, classTeacherId: ids[i % 3] }))
    if (i % 2 === 0) for (const [j, x] of c.subjects.entries()) await must(admin('PUT', `/batches/${b.id}/subjects/${x.id}`, { teacherId: ids[j % 3] }))
  }
  for (const [from, to, reason] of [['2026-08-15', '2026-08-15', 'Independence Day'], ['2026-10-02', '2026-10-02', 'Gandhi Jayanti'], ['2026-12-25', '2026-12-25', 'Christmas'], ['2027-01-14', '2027-01-16', 'Sankranti'], ['2027-01-26', '2027-01-26', 'Republic Day']])
    await must(admin('POST', '/holidays', { from, to, reason }))
  await must(admin('PUT', '/timetable/periods', { periods: [['Period 1', '09:00', '09:45'], ['Period 2', '09:45', '10:30'], ['Short break', '10:30', '10:45'], ['Period 3', '10:45', '11:30'], ['Period 4', '11:30', '12:15'], ['Lunch', '12:15', '13:00'], ['Period 5', '13:00', '13:45'], ['Period 6', '13:45', '14:30']]
    .map(([name, startsAt, endsAt]) => ({ name, startsAt, endsAt, isBreak: !name!.startsWith('Period') })) }))
  const tt = await must(admin('GET', '/timetable'))
  const teaching = tt.periods.filter((p: any) => !p.is_break)
  // Shifted by section, so teachers are not in two places at once.
  await must(admin('PUT', '/timetable/days', { weekdays: tt.weekdays, slots: tt.batches.filter((_: any, i: number) => [0, 2, 8].includes(i)).flatMap((b: any, i: number) => teaching.map((p: any, j: number) => ({ batchId: b.id, periodId: p.id, subjectId: b.subjects[(i + j) % Math.min(b.subjects.length, 3)].id }))) }))

  const now = new Date(Date.now() + 5.5 * 3_600_000)
  const day = (back: number) => new Date(now.getTime() - back * 86_400_000).toISOString().slice(0, 10)
  let count = 0
  for (const [i, b] of tt.batches.entries()) {
    const rows = Array.from({ length: 6 + (i % 7) }, () => ({ firstName: 'Student', lastName: String(++count).padStart(3, '0'), admissionNo: `ADM-${String(count).padStart(4, '0')}`, phone: `80000 ${String(10000 + count)}` }))
    const made = await must(admin('POST', '/students/bulk', { batchId: b.id, joinedOn: year.starts_on, rows }))
    if (i === 0) await firstLogin(base, made.passwords[0].phone, made.passwords[0].password)
    const { rows: students } = await must(admin('GET', `/students?batch=${b.id}`))
    // Two weeks of registers. The first three sections are left open today.
    for (let back = i < 3 ? 1 : 0; back < 14; back++)
      await admin('PUT', `/attendance/${b.id}/roll-call`, { date: day(back), absent: students.filter((_: any, j: number) => (j * 7 + back * 3 + i) % 11 === 0).map((s: any) => s.id) })
  }
  // Fees for everyone, then payments from about two in three families.
  const startYear = Number(year.starts_on.slice(0, 4))
  const on = (month: number) => `${month < 6 ? startYear + 1 : startYear}-${String(month).padStart(2, '0')}-10`
  const { sections } = await must(admin('GET', '/fees/sections'))
  const all = sections.map((x: any) => x.id)
  const fee = (name: string, applies: string, batchIds: string[], list: [number, number][]) => must(admin('POST', '/fees/items', { name, applies, batchIds, instalments: list.map(([m, amount]) => ({ dueOn: on(m), amountPaise: amount * 100 })) }))
  await fee('Tuition', 'all', all.slice(0, 3), [[6, 6000], [9, 6000], [12, 6000], [3, 6000]])
  await fee('Tuition', 'all', all.slice(3), [[6, 9500], [9, 9500], [12, 9500], [3, 9500]])
  await fee('Annual charges', 'all', all, [[6, 3500]])
  await fee('Swimming', 'chosen', all.slice(3), [[7, 2400]])
  await must(admin('PUT', '/settings/openingBalance', { value: 125000 }))
  const modes = ['cash', 'upi', 'bank', 'cheque']
  const everyone: string[] = []
  for (let page = 1, got = 1; got; page++) { const r = await must(admin('GET', `/students?page=${page}`)); got = r.rows.length; everyone.push(...r.rows.map((x: any) => x.id)) }
  for (const [i, studentId] of everyone.entries()) {
    const { charges } = await must(admin('GET', `/fees/students/${studentId}`))
    const parts = charges.slice(0, i % 3 === 0 ? 2 : 3).map((c: any) => ({ chargeId: c.id, amountPaise: c.due_paise }))
    await must(admin('POST', '/payments', { studentId, amountPaise: parts.reduce((n: number, p: any) => n + p.amountPaise, 0), mode: modes[i % 4], paidOn: day(i % 40), requestKey: randomUUID(), parts }))
  }
  const out = (amount: number, back: number, more: object) => ({ amountPaise: amount * 100, mode: 'bank', paidOn: day(back), requestKey: randomUUID(), ...more })
  for (const [category, paidTo, amount, back] of [['Electricity', 'Electricity Board', 18450.5, 12], ['Repairs', 'Repair Workshop', 3200, 6], ['Stationery', 'Stationery Shop', 7860, 3]] as const) await must(admin('POST', '/accounts/expenses', out(amount, back, { category, paidTo })))
  const lastMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 7)
  for (const p of (await must(admin('GET', `/accounts/salaries?month=${lastMonth}`))).slice(0, 5))
    await must(admin('POST', '/accounts/salaries', out(28000, 2, { staffId: p.id, month: lastMonth, parts: { earnings: [{ name: 'Basic pay', amountPaise: 22_000_00 }, { name: 'House rent allowance', amountPaise: 6_600_00 }, { name: 'Travel allowance', amountPaise: 2_240_00 }], deductions: [{ name: 'Provident fund', amountPaise: 2_640_00 }, { name: 'Professional tax', amountPaise: 200_00 }] } })))
  // A question bank and one test for the first section, whose parent has a login.
  const one = tt.batches[0]
  const chapter = await must(admin('POST', `/syllabus/${one.subjects[1].id}/chapters`, { title: 'Counting to 20' }))
  await must(admin('POST', `/syllabus/chapters/${chapter.id}/questions`, { questions: [
    { body: 'What comes after 9?', options: ['8', '10', '11', '12'], answer: 1, marks: 1 },
    { body: 'How many legs does a cow have?', options: ['2', '4', '6'], answer: 1, marks: 1 },
    { body: 'Which number is the biggest?', options: ['7', '12', '19', '15'], answer: 2, marks: 2 },
    { body: 'What is 3 + 2?', options: ['4', '5', '6', '7'], answer: 1, marks: 1 },
  ] }))
  const bank = (await must(admin('GET', `/syllabus/${one.subjects[1].id}`))).chapters[0].questions.map((x: any) => x.id)
  await must(admin('POST', '/tests', { subjectId: one.subjects[1].id, batchIds: [one.id], title: 'Numbers quiz', lastDate: day(-5), questionIds: bank }))
  // Class 6 has student logins, a science test and report cards too.
  const six = tt.batches[8]
  const science = six.subjects.find((s: any) => /science/i.test(s.name) && !/social|computer/i.test(s.name))
  const plants = await must(admin('POST', `/syllabus/${science.id}/chapters`, { title: 'Plants' }))
  await must(admin('POST', `/syllabus/chapters/${plants.id}/questions`, { questions: [
    { body: 'Which part of a plant makes its food?', options: ['Root', 'Stem', 'Leaf', 'Flower'], answer: 2, marks: 1 },
    { body: 'What do plants take in through their roots?', options: ['Water', 'Sunlight', 'Oxygen from the air'], answer: 0, marks: 1 },
    { body: 'Which gas do plants use to make food?', options: ['Oxygen', 'Nitrogen', 'Carbon dioxide', 'Hydrogen'], answer: 2, marks: 2 },
  ] }))
  await must(admin('POST', '/tests', { subjectId: science.id, batchIds: [six.id], title: 'Plants quiz', lastDate: day(-4), questionIds: (await must(admin('GET', `/syllabus/${science.id}`))).chapters[0].questions.map((x: any) => x.id) }))
  // Half-yearly marks for everyone. The first section's report cards are published.
  const exam = await must(admin('POST', '/exams', { name: 'Half-yearly', weight: 40, batchIds: tt.batches.map((b: any) => b.id), theoryMax: 80, internalMax: 20 }))
  for (const [i, p] of (await must(admin('GET', `/exams/${exam.id}`))).papers.entries()) {
    const { list } = await must(admin('GET', `/exams/papers/${p.id}`))
    // A few papers are left open, as they would be in a real school.
    if (i % 9 !== 8 || [one.id, six.id].includes(p.batch_id)) await must(admin('PUT', `/exams/papers/${p.id}/marks`, { marks: list.map((x: any, j: number) => ({ studentId: x.id, status: (i + j) % 29 === 28 ? 'absent' : 'present', theory: 30 + ((i * 7 + j * 11) % 50), internal: 10 + ((i + j * 3) % 10) })) }))
  }
  const { rows: pupils } = await must(admin('GET', `/reports?batch=${one.id}&exam=${exam.id}`))
  await must(admin('PUT', '/reports/remark', { batchId: one.id, examId: exam.id, studentId: pupils[0].id, remark: 'Good progress this term. Reads with confidence.' }))
  for (const b of [one, six]) await must(admin('POST', '/reports/publish', { batchId: b.id, examId: exam.id }))
  // Two buses. The first section rides on the first route.
  const bus = async (name: string, plate: string, capacity: number, driverId: string | null, attendantId: string | null) => (await must(admin('POST', '/transport/vehicles', { name, plate, capacity, driverId, attendantId }))).id
  const routes: [string, string, [string, number, number][]][] = [
    ['Route 1', await bus('Bus 1', 'DEMO 0001', 24, ids[5]!, ids[6]!), [['Stop A', 1400, 850], ['Stop B', 1300, 800], ['Stop C', 1100, 700], ['Stop D', 900, 600]]],
    ['Route 2', await bus('Bus 2', 'DEMO 0002', 12, null, null), [['Stop E', 1600, 950], ['Stop F', 1400, 850], ['Stop G', 1000, 650]]],
  ]
  for (const [i, [name, vehicleId, stops]] of routes.entries()) {
    const r = await must(admin('POST', '/transport/routes', { name, vehicleId }))
    const at: string[] = []
    for (const [stop, both, one] of stops) at.push((await must(admin('POST', `/transport/routes/${r.id}/stops`, { name: stop, monthlyPaise: both * 100, oneWayPaise: one * 100 }))).id)
    const { rows } = await must(admin('GET', `/students?batch=${[one, six][i].id}`))
    for (const [j, x] of rows.slice(0, 6).entries()) await must(admin('PUT', `/transport/students/${x.id}`, { stopId: at[(j + 1) % at.length], mode: ['both', 'both', 'pickup', 'both', 'drop'][j % 5], from: day(20) }))
  }
  await must(admin('POST', '/diary', { body: 'The annual sports day is on 23 January. Parents are welcome from 9 am.' }))
  await must(admin('POST', '/diary', { batchId: tt.batches[0].id, body: 'Please send a water bottle and a cap every day this week.' }))
  const parent = await login(base, '8000010001', DEMO_PASSWORD)
  const me = await must(parent('GET', '/auth/me'))
  await must(parent('POST', `/my/${me.children[0].id}/diary`, { body: 'Thank you for the information.' }))
  await must(parent('POST', `/my/${me.children[0].id}/leave`, { from: day(-1), to: day(-2), reason: 'Family function' }))
  await must(parent('POST', `/my/${me.children[0].id}/details`, { values: { motherName: 'Mother’s name', address: 'Home address, Your City' } }))
  const [first] = await must(admin('POST', '/students/logins', { batchId: six.id }))
  const student = await firstLogin(base, first.login, first.password)
  const { children } = await must(student('GET', '/auth/me'))
  await must(admin('POST', '/diary', { batchId: six.id, body: 'Bring your science notebook tomorrow. We will draw a plant and name its parts.' }))
  await must(student('POST', `/my/${children[0].id}/diary`, { body: 'Can I use a pencil for the labels?' }))
  await must(admin('POST', '/diary', { studentId: children[0].id, forStudent: true, body: 'Yes. Please use a sharp pencil.' }))
  await app.close()
  console.log(`Demo school is ready. Every login uses the password ${DEMO_PASSWORD}:\n  owner@demo.test (platform owner), admin@demo.test, teacher@demo.test, accountant@demo.test, transport@demo.test (transport manager), driver@demo.test, 80000 10001 (parent), ${first.login} (student)`)
}

if (process.argv[1]?.endsWith('demo.js')) await demo()
