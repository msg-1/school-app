import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, describe, test } from 'node:test'
import { lateFee, rupees, spread } from '../common/money.js'
import type { Client } from '../demo.js'
import { classroom, endYear, ok, person, start, type World } from './setup.js'

let w: World
let admin: Client
let clerk: Client
let today: string
let year: { id: string; starts_on: string; ends_on: string }
let y: number
before(async () => {
  w = await start()
  admin = w.a.admin
  year = w.a.year
  y = Number(year.starts_on.slice(0, 4))
  today = (await w.db.query(`select (now() at time zone 'Asia/Kolkata')::date as d`)).rows[0].d
  clerk = (await person(w, admin, ['accountant'])).as
})
after(() => w.stop())

const code = async (p: ReturnType<Client>) => { const r = await p; return [r.status, r.body?.code] }
const shift = (d: string, n: number) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10)
const inst = (dueOn: string, amountPaise: number) => ({ dueOn, amountPaise })
const fees = (id: string) => ok(admin('GET', `/fees/students/${id}`))
const add = (batchId: string, name: string, instalments: any[], applies = 'all') => ok(admin('POST', '/fees/items', { batchIds: [batchId], name, applies, instalments }))
const pay = (who: Client, studentId: string, parts: [string, number][], more = {}) =>
  who('POST', '/payments', { studentId, amountPaise: parts.reduce((n, p) => n + p[1], 0), mode: 'cash', paidOn: today, requestKey: randomUUID(), parts: parts.map(([chargeId, amountPaise]) => ({ chargeId, amountPaise })), ...more })
const names = (a: any) => a.charges.map((c: any) => [c.name, c.due_on, c.due_paise])
const setting = (k: string, value: unknown) => ok(admin('PUT', `/settings/${k}`, { value }))

test('sums: spreading, late fees and rupees', () => {
  assert.deepEqual(spread(700, [500, 300, 100]), [500, 200, 0])
  assert.equal(spread(901, [500, 300, 100]), null)
  const rule = { lateFeeAmount: 50, lateFeeGrace: 5, lateFeeMax: 200 }
  const at = (lateFeeKind: any, on: string) => lateFee('2026-07-10', on, { ...rule, lateFee: lateFeeKind })
  assert.deepEqual([at('once', '2026-07-15'), at('once', '2026-07-16'), at('day', '2026-07-18'), at('day', '2026-08-30'), at('month', '2026-08-14'), at('month', '2026-08-15'), at('none', '2027-01-01')], [0, 5000, 15000, 20000, 5000, 10000, 0])
  assert.deepEqual([rupees(12345650), rupees(500000)], ['₹1,23,456.50', '₹5,000'])
})

describe('what students are charged', () => {
  test('fees follow the structure until something is paid', async () => {
    const c = await classroom(w, w.a, 'F1', ['Ava', 'Bo'])
    const [ava, bo] = c.ids as [string, string]
    await add(c.batchId, 'Tuition', [inst(`${y}-07-10`, 1000000), inst(`${y}-10-10`, 1000000)])
    assert.equal((await fees(ava)).due, 2000000)
    const [first] = (await fees(ava)).charges
    await ok(pay(clerk, ava, [[first.id, 400000]]))
    const { items } = await ok(admin('GET', `/fees/items?batch=${c.batchId}`))
    await ok(admin('PUT', `/fees/items/${items[0].id}`, { name: 'Tuition', applies: 'all', instalments: [inst(`${y}-07-10`, 1100000), inst(`${y}-11-10`, 1200000)] }))
    assert.deepEqual(names(await fees(ava)), [['Tuition', `${y}-07-10`, 600000], ['Tuition', `${y}-11-10`, 1200000]])
    assert.deepEqual(names(await fees(bo)), [['Tuition', `${y}-07-10`, 1100000], ['Tuition', `${y}-11-10`, 1200000]])
    await ok(admin('DELETE', `/fees/items/${items[0].id}`))
    assert.equal((await fees(ava)).charges.length, 1)
    assert.equal((await fees(bo)).due, 0)
    // Added again, what was charged and part paid counts towards it: half the year. The other half costs the new price.
    await add(c.batchId, 'tuition', [inst(`${y}-07-10`, 1100000), inst(`${y}-11-10`, 1200000)])
    assert.equal((await fees(ava)).due, 600000 + 1150000)
  })
  test('someone who joins later pays from that month, and one-time fees in full', async () => {
    const c = await classroom(w, w.a, 'F2', ['Cy'])
    await add(c.batchId, 'Tuition', [inst(`${y}-06-10`, 100), inst(`${y}-09-10`, 200), inst(`${y}-12-10`, 300)])
    await add(c.batchId, 'Annual', [inst(`${y}-06-10`, 5000)])
    await add(c.batchId, 'Admission', [inst(`${y}-06-10`, 7000)], 'new')
    const late = async (admissionNo: string, joinedOn = `${y}-09-20`) => (await ok(admin('POST', '/students', { firstName: 'Late', phone: '9300000001', admissionNo, joinedOn, batchId: c.batchId }))).id
    assert.deepEqual(names(await fees(await late('L-1'))), [['Tuition', `${y}-09-10`, 200], ['Admission', `${y}-09-20`, 7000], ['Annual', `${y}-09-20`, 5000], ['Tuition', `${y}-12-10`, 300]])
    assert.equal((await fees(await late('L-old', `${y - 3}-06-01`))).due, 5600)
    await setting('joinMidYear', 'all')
    assert.equal((await fees(await late('L-2'))).due, 12600)
    await setting('joinMidYear', 'rest')
  })
  test('changing section keeps what was due before, and never charges twice', async () => {
    const a = await classroom(w, w.a, 'F3', ['Di'])
    const b = await classroom(w, w.a, 'F4', ['Ed'])
    const month = `${today.slice(0, 7)}-05`
    const before = shift(year.starts_on, 9)
    for (const [c, amount] of [[a, 1000], [b, 1500]] as const) {
      await add(c.batchId, 'Tuition', [inst(before, amount), inst(month, amount), inst(year.ends_on, amount)])
      await add(c.batchId, 'Books', [inst(before, amount)])
    }
    await ok(admin('POST', `/students/${a.ids[0]}/section`, { batchId: b.batchId, from: today }))
    assert.deepEqual((await fees(a.ids[0]!)).charges.map((c: any) => [c.name, c.due_on, c.amount_paise]).sort(), [['Books', before, 1000], ['Tuition', before, 1000], ['Tuition', month, 1500], ['Tuition', year.ends_on, 1500]].sort())
  })
  test('chosen fees reach only the students picked', async () => {
    const c = await classroom(w, w.a, 'F5', ['Fa', 'Gi'])
    await add(c.batchId, 'Swimming', [inst(`${y}-07-10`, 900)], 'chosen')
    const [i] = (await fees(c.ids[0]!)).chosen
    await ok(admin('PUT', `/fees/students/${c.ids[0]}/items/${i.id}`, { on: true }))
    assert.deepEqual([(await fees(c.ids[0]!)).due, (await fees(c.ids[1]!)).due], [900, 0])
    await ok(admin('PUT', `/fees/students/${c.ids[0]}/items/${i.id}`, { on: false }))
    assert.equal((await fees(c.ids[0]!)).due, 0)
  })
  test('copying skips fees already there, and dates outside the year are refused', async () => {
    const a = await classroom(w, w.a, 'F6', ['Ha'])
    const b = await classroom(w, w.a, 'F7', ['Ia'])
    for (const n of ['Tuition', 'Lab']) await add(a.batchId, n, [inst(`${y}-07-10`, 1000)])
    await add(b.batchId, 'LAB', [inst(`${y}-07-10`, 5)])
    assert.equal((await ok(admin('POST', '/fees/copy', { fromBatchId: a.batchId, toBatchIds: [b.batchId] }))).added, 1)
    assert.equal((await fees(b.ids[0]!)).due, 1005)
    assert.equal((await admin('POST', '/fees/items', { batchIds: [a.batchId], name: 'X', applies: 'all', instalments: [inst(`${y + 2}-07-10`, 5)] })).status, 400)
    assert.deepEqual(await code(admin('POST', '/fees/items', { batchIds: [b.batchId, a.batchId], name: 'lab', applies: 'all', instalments: [inst(`${y}-07-10`, 5)] })), [409, 'DUPLICATE'])
  })
})

describe('payments', () => {
  test('a hand-worked year, to the paisa', async () => {
    const c = await classroom(w, w.a, 'P1', ['Jo'])
    const jo = c.ids[0]!
    // Tuition 3 × 12,333.33 = 36,999.99. Exam 1,500.50. Together 38,500.49.
    await add(c.batchId, 'Tuition', [inst(`${y}-06-10`, 1233333), inst(`${y}-09-10`, 1233333), inst(`${y}-12-10`, 1233333)])
    await add(c.batchId, 'Exam', [inst(`${y}-12-10`, 150050)])
    let a = await fees(jo)
    assert.equal(a.due, 3850049)
    const [t1, t2] = a.charges
    const exam = a.charges.find((x: any) => x.name === 'Exam')
    // 10% off two instalments: 1,233.33 each (rounded). Left: 38,500.49 - 2,466.66 = 36,033.83.
    await ok(admin('POST', `/fees/students/${jo}/reductions`, { kind: 'discount', chargeIds: [t1.id, t2.id], percent: 10, reason: 'Sibling' }))
    assert.equal((await fees(jo)).due, 3603383)
    // Paid 11,100.00 (all of the first) + 5,000.01. Left: 19,933.82.
    await ok(pay(clerk, jo, [[t1.id, 1110000], [t2.id, 500001]], { mode: 'upi' }))
    assert.equal((await fees(jo)).due, 1993382)
    // Exam waived. Left: 18,433.32.
    await ok(admin('POST', `/fees/students/${jo}/reductions`, { kind: 'waiver', chargeIds: [exam.id], amountPaise: 150050, reason: 'RTE' }))
    a = await fees(jo)
    assert.equal(a.due, 1843332)
    assert.equal(a.due, a.charges.reduce((n: number, x: any) => n + x.amount_paise - x.reduced_paise - x.paid_paise, 0))
  })
  test('a double click records one payment, and the same money is never taken twice', async () => {
    const c = await classroom(w, w.a, 'P2', ['Ki'])
    await add(c.batchId, 'Tuition', [inst(`${y}-07-10`, 1000)])
    const [f] = (await fees(c.ids[0]!)).charges
    const requestKey = randomUUID()
    const same = await Promise.all([1, 2, 3].map(() => pay(clerk, c.ids[0]!, [[f.id, 600]], { requestKey })))
    assert.equal(new Set(same.map((r) => r.body.id)).size, 1)
    // Two clerks at the same moment, 400 left: only one 400 fits.
    const both = await Promise.all([pay(clerk, c.ids[0]!, [[f.id, 400]]), pay(admin, c.ids[0]!, [[f.id, 400]])])
    assert.deepEqual(both.map((r) => r.status).sort(), [201, 409])
    assert.equal((await fees(c.ids[0]!)).due, 0)
    assert.deepEqual(await code(pay(clerk, c.ids[0]!, [[f.id, 1]])), [409, 'FEE_OVERPAID'])
  })
  test('receipt numbers have no gaps, even under load', async () => {
    const c = await classroom(w, w.a, 'P3', ['La', 'Mo', 'Na', 'Ov'])
    await add(c.batchId, 'Tuition', [inst(`${y}-07-10`, 1000)])
    const charges = await Promise.all(c.ids.map(async (id) => [id, (await fees(id)).charges[0].id] as const))
    await Promise.all([1, 2, 3].flatMap(() => charges.map(([id, f]) => ok(pay(clerk, id, [[f, 10]])))))
    const { rows } = await w.db.query('select seq, receipt_no from payments where school_id = $1 order by seq', [w.a.id])
    assert.deepEqual(rows.map((r) => r.seq), rows.map((_, i) => i + 1))
    assert.equal(rows[0].receipt_no, '00001')
  })
  test('a payment only settles that student’s own fees, and the total must match', async () => {
    const c = await classroom(w, w.a, 'P4', ['Pa', 'Qu'])
    await add(c.batchId, 'Tuition', [inst(`${y}-07-10`, 1000)])
    const other = (await fees(c.ids[1]!)).charges[0]
    const mine = (await fees(c.ids[0]!)).charges[0]
    assert.deepEqual(await code(pay(admin, c.ids[0]!, [[other.id, 100]])), [409, 'FEES_CHANGED'])
    assert.deepEqual(await code(pay(admin, c.ids[0]!, [[mine.id, 100]], { amountPaise: 200 })), [409, 'FEES_CHANGED'])
    assert.equal((await pay(admin, c.ids[0]!, [[mine.id, 10.5]])).status, 400)
    assert.equal((await pay(admin, c.ids[0]!, [[mine.id, -5]])).status, 400)
    // Even a mistake in the code could not do it: the database refuses.
    const { id } = await ok(pay(admin, c.ids[0]!, [[mine.id, 100]]))
    await assert.rejects(w.db.query('insert into payment_allocations values ($1, $2, $3, $4, 5)', [w.a.id, id, c.ids[0], other.id]), /foreign key/)
  })
  test('saved money cannot be edited or deleted, only cancelled once', async () => {
    const c = await classroom(w, w.a, 'P5', ['Ra'])
    await add(c.batchId, 'Tuition', [inst(`${y}-07-10`, 1000)])
    const f = (await fees(c.ids[0]!)).charges[0]
    const p = await ok(pay(clerk, c.ids[0]!, [[f.id, 1000]]))
    await w.appDb.query(`select set_config('app.school_id', $1, false)`, [w.a.id])
    for (const sql of ['update payments set amount_paise = 1', 'delete from payments', 'delete from payment_allocations', 'update payment_allocations set amount_paise = 1', 'delete from student_fees', 'delete from expenses', 'update expenses set amount_paise = 1', 'update fee_reductions set amount_paise = 1'])
      await assert.rejects(w.appDb.query(sql), /permission denied/, sql)
    await w.appDb.query(`select set_config('app.school_id', '', false)`)
    assert.deepEqual(await code(clerk('POST', `/payments/${p.id}/reverse`, { reason: 'Cheque bounced' })), [403, 'NEEDS_ADMIN'])
    const twice = await Promise.all([1, 2].map(() => admin('POST', `/payments/${p.id}/reverse`, { reason: 'Cheque bounced' })))
    assert.deepEqual(twice.map((r) => r.status).sort(), [204, 409])
    assert.equal((await fees(c.ids[0]!)).due, 1000)
    const r = await ok(admin('GET', `/payments/${p.id}`))
    assert.deepEqual([r.reverse_reason, r.receipt.parts[0].name, r.receipt.student.name], ['Cheque bounced', 'Tuition', 'Ra'])
    await setting('moneyApproval', 'everyone')
    const again = await ok(pay(clerk, c.ids[0]!, [[f.id, 1000]]))
    await ok(clerk('POST', `/payments/${again.id}/reverse`, { reason: 'Wrong student' }))
    await setting('moneyApproval', 'admin')
  })
  test('dates: not the future, and only admins far back', async () => {
    const c = await classroom(w, w.a, 'P6', ['Sa'])
    await add(c.batchId, 'Tuition', [inst(`${y}-07-10`, 1000)])
    const f = (await fees(c.ids[0]!)).charges[0]
    assert.equal((await pay(admin, c.ids[0]!, [[f.id, 1]], { paidOn: shift(today, 1) })).status, 400)
    assert.equal((await pay(clerk, c.ids[0]!, [[f.id, 1]], { paidOn: shift(today, -8) })).status, 400)
    await ok(pay(clerk, c.ids[0]!, [[f.id, 1]], { paidOn: shift(today, -7) }))
    await ok(pay(admin, c.ids[0]!, [[f.id, 1]], { paidOn: shift(today, -40) }))
  })
  test('discounts stop at the limit, waivers at what is due', async () => {
    const c = await classroom(w, w.a, 'P7', ['Ti'])
    await add(c.batchId, 'Tuition', [inst(`${y}-07-10`, 1000), inst(`${y}-08-10`, 1000)])
    const ids = (await fees(c.ids[0]!)).charges.map((x: any) => x.id)
    const reduce = (who: Client, b: any) => who('POST', `/fees/students/${c.ids[0]}/reductions`, { chargeIds: ids, reason: 'x', kind: 'discount', ...b })
    assert.deepEqual(await code(reduce(admin, { percent: 21 })), [409, 'DISCOUNT_LIMIT'])
    await ok(reduce(admin, { percent: 15 }))
    assert.deepEqual(await code(reduce(admin, { percent: 6 })), [409, 'DISCOUNT_LIMIT'])
    await ok(reduce(admin, { amountPaise: 80 }))
    assert.equal((await fees(c.ids[0]!)).due, 1620)
    assert.deepEqual(await code(reduce(clerk, { percent: 1 })), [403, 'NEEDS_ADMIN'])
    assert.deepEqual(await code(reduce(admin, { kind: 'waiver', amountPaise: 1621 })), [409, 'FEE_OVERPAID'])
    const r = (await fees(c.ids[0]!)).reductions[0]
    await ok(admin('POST', `/fees/reductions/${r.id}/reverse`, { reason: 'Mistake' }))
    assert.equal((await fees(c.ids[0]!)).due, 1620 + r.amount_paise)
    assert.deepEqual(await code(admin('POST', `/fees/reductions/${r.id}/reverse`, { reason: 'Mistake' })), [409, 'ALREADY_REVERSED'])
  })
  test('the server works out the late fee, once for each fee', async () => {
    await setting('lateFee', 'once')
    const c = await classroom(w, w.a, 'P8', ['Uz'])
    await add(c.batchId, 'Tuition', [inst(year.starts_on, 1000)])
    const [f] = (await fees(c.ids[0]!)).charges
    assert.equal(f.late_paise, 5000)
    assert.deepEqual(await code(pay(clerk, c.ids[0]!, [[f.id, 500]], { lateFor: [f.id], amountPaise: 1500 })), [409, 'FEES_CHANGED'])
    await ok(pay(clerk, c.ids[0]!, [[f.id, 500]], { lateFor: [f.id], amountPaise: 5500 }))
    const a = await fees(c.ids[0]!)
    assert.deepEqual([a.due, a.charges.map((x: any) => x.late_paise)], [500, [0, 0]])
    await setting('lateFee', 'none')
  })
})

describe('accounts', () => {
  test('balances add up, cancelled entries show on their own day, and past months stay closed', async () => {
    const [b, teacher] = [w.b.admin, await person(w, w.b.admin, ['teacher'])]
    const c = await classroom(w, w.b, 'A1', ['Vi'])
    const by = Number(w.b.year.starts_on.slice(0, 4))
    await ok(b('PUT', '/settings/openingBalance', { value: 1000 }))
    await ok(b('POST', '/fees/items', { batchIds: [c.batchId], name: 'Tuition', applies: 'all', instalments: [inst(`${by}-07-10`, 500000)] }))
    const f = (await ok(b('GET', `/fees/students/${c.ids[0]}`))).charges[0]
    const last = shift(`${today.slice(0, 7)}-01`, -1)
    const p = await ok(pay(b, c.ids[0]!, [[f.id, 300000]], { paidOn: last }))
    const out = { amountPaise: 45050, mode: 'cash', paidOn: today, requestKey: randomUUID(), category: 'Repairs', paidTo: 'Anwar Electricals' }
    const twice = await Promise.all([1, 2].map(() => ok(b('POST', '/accounts/expenses', out))))
    assert.equal(twice[0].id, twice[1].id)
    await ok(b('POST', '/accounts/salaries', { staffId: teacher.id, month: last.slice(0, 7), amountPaise: 200000, mode: 'bank', paidOn: today, requestKey: randomUUID() }))
    await ok(b('POST', `/payments/${p.id}/reverse`, { reason: 'Cheque bounced' }))
    const [prev, now] = await Promise.all([last, today].map((d) => ok(b('GET', `/accounts?month=${d.slice(0, 7)}`))))
    assert.deepEqual([prev.opening, prev.received, prev.expenses, prev.salaries, prev.closing], [100000, 300000, 0, 0, 400000])
    assert.deepEqual([now.opening, now.received, now.expenses + now.salaries, now.closing, now.balance], [400000, -300000, 245050, -145050, -145050])
    assert.equal(now.entries.length, 3)
    // The month and the whole time add up the same way as the balance.
    const m = await ok(b('GET', `/accounts?month=${last.slice(0, 7)}`))
    assert.equal(m.closing, m.opening + m.received - m.expenses - m.salaries)
    assert.equal(m.balance, m.start + m.toDate.received - m.toDate.expenses - m.toDate.salaries)
    // Searching payments: by name or receipt, with the total of those found and what each was for.
    const found = await ok(b('GET', '/accounts/payments?find=zzz'))
    assert.deepEqual([found.total, found.amount, found.rows], [0, 0, []])
    const paid = await ok(b('GET', '/accounts/payments'))
    assert.ok(paid.rows.length > 0 && paid.rows[0].parts.length > 0)
    assert.equal((await ok(b('GET', `/accounts/payments?find=${encodeURIComponent(paid.rows[0].receipt_no)}`))).rows[0].id, paid.rows[0].id)
    const s = (await ok(b('GET', `/accounts/salaries?month=${last.slice(0, 7)}`))).find((x: any) => x.id === teacher.id)
    assert.equal(s.paid_paise, 200000)
    assert.equal((await ok(b('GET', `/accounts/salaries?month=${today.slice(0, 7)}`))).find((x: any) => x.id === teacher.id).last_paise, 200000)
    await ok(b('POST', `/accounts/expenses/${twice[0].id}/reverse`, { reason: 'Wrong amount' }))
    assert.equal((await ok(b('GET', `/accounts?month=${today.slice(0, 7)}`))).salaries, 200000)
  })
  test('another school’s money does not exist here', async () => {
    const c = await classroom(w, w.b, 'A2', ['Wa'])
    const other = await classroom(w, w.a, 'A3', ['Xi'])
    await add(other.batchId, 'Tuition', [inst(`${y}-07-10`, 1000)])
    const f = (await fees(other.ids[0]!)).charges[0]
    const p = await ok(pay(admin, other.ids[0]!, [[f.id, 100]]))
    for (const [m, path, body] of [['GET', `/fees/students/${other.ids[0]}`], ['GET', `/payments/${p.id}`], ['POST', `/payments/${p.id}/reverse`, { reason: 'x' }], ['GET', `/fees/items?batch=${other.batchId}`]] as const)
      assert.equal((await w.b.admin(m, path, body)).status, 404, path)
    assert.equal((await pay(w.b.admin, c.ids[0]!, [[f.id, 100]])).status, 409)
  })
})

test('parents see their own child’s fees and receipts, and get alerts', async () => {
  const c = await classroom(w, w.a, 'PP', ['Yo', 'Zed'])
  await add(c.batchId, 'Tuition', [inst(year.starts_on, 1000)])
  const [f, g] = [(await fees(c.ids[0]!)).charges[0], (await fees(c.ids[1]!)).charges[0]]
  const mine = await ok(pay(clerk, c.ids[0]!, [[f.id, 400]]))
  const other = await ok(pay(clerk, c.ids[1]!, [[g.id, 400]]))
  const a = await ok(c.parent('GET', `/my/${c.ids[0]}/fees`))
  assert.deepEqual([a.due, a.payments.length], [600, 1])
  assert.equal((await c.parent('GET', `/my/${c.ids[0]}/receipts/${mine.id}`)).status, 200)
  assert.equal((await c.parent('GET', `/my/${c.ids[0]}/receipts/${other.id}`)).status, 404)
  assert.equal((await c.parent('GET', `/my/${c.ids[1]}/fees`)).status, 404)
  assert.equal((await c.parent('GET', `/payments/${mine.id}`)).status, 403)
  for (let i = 0; i < 2; i++) assert.deepEqual(await ok(clerk('POST', '/fees/remind', { batchId: c.batchId })), { sent: 1, noLogin: 1 })
  const alerts = await ok(c.parent('GET', '/notifications'))
  assert.deepEqual(alerts.map((n: any) => n.type), ['fee_due', 'payment'])
  assert.equal((await ok(clerk('GET', `/fees/dues?batch=${c.batchId}`))).length, 2)
})

describe('leaving and next year', () => {
  test('a student cannot leave with unpaid fees, and later fees are dropped', async () => {
    const c = await classroom(w, w.a, 'X1', ['Al'])
    const id = c.ids[0]!
    await add(c.batchId, 'Tuition', [inst(year.starts_on, 1000), inst(year.ends_on, 1000)])
    const exit = () => admin('POST', `/students/${id}/exit`, { on: today, tcNo: 'T', reason: 'Moved' })
    assert.match((await exit()).body.message, /₹10 is still to be paid/)
    assert.equal((await fees(id)).due, 2000, 'a refused exit changes nothing')
    await ok(admin('POST', `/fees/students/${id}/reductions`, { kind: 'waiver', chargeIds: [(await fees(id)).charges[0].id], percent: 100, reason: 'Leaving' }))
    await ok(exit())
    assert.equal((await fees(id)).due, 0)
  })
  test('moving up: dues are carried only when asked, new fees are charged, then the year starts', async () => {
    const c = await classroom(w, w.b, 'Up', ['Bea', 'Cal', 'Dee'])
    const [bea, cal, dee] = c.ids as [string, string, string]
    const b = w.b.admin
    const by = Number(w.b.year.starts_on.slice(0, 4))
    await ok(b('POST', '/fees/items', { batchIds: [c.batchId], name: 'Tuition', applies: 'all', instalments: [inst(`${by}-07-10`, 1000)] }))
    await ok(b('POST', '/fees/items', { batchIds: [c.batchId], name: 'Admission', applies: 'new', instalments: [inst(`${by}-06-10`, 50)] }))
    const next = await ok(b('POST', '/years', { startYear: by + 1 }))
    const to = async (i: number) => (await ok(b('POST', '/batches', { name: 'Up', standardId: w.b.classes[i].id, yearId: next.id }))).id as string
    const [same, up] = [await to(0), await to(1)]
    const plan = async () => (await ok(b('GET', '/promotion'))).sections.find((s: any) => s.id === c.batchId)
    assert.equal((await plan()).after, w.b.classes[1].id)
    assert.equal((await ok(b('POST', '/fees/copy', { fromBatchId: c.batchId, toBatchIds: [up, same] }))).added, 4)
    // Fees for next year may be due before it starts.
    await ok(b('POST', '/fees/items', { batchIds: [up], name: 'Books', applies: 'all', instalments: [inst(`${by + 1}-04-10`, 70)] }))
    const moves = [{ studentId: bea, toBatchId: up }, { studentId: cal, toBatchId: same }]
    assert.deepEqual(await code(b('POST', `/promotion/${c.batchId}`, { moves })), [409, 'DUES_LEFT'])
    await ok(b('POST', `/promotion/${c.batchId}`, { moves, carryDues: true }))
    const a = await ok(b('GET', `/fees/students/${bea}`))
    assert.deepEqual(names(a), [['Admission', `${by}-06-10`, 50], ['Tuition', `${by}-07-10`, 1000], ['Books', `${by + 1}-04-10`, 70], ['Tuition', `${by + 1}-07-10`, 1000]])
    // Still on this year's register until it ends.
    assert.equal((await ok(b('GET', `/attendance/${c.batchId}?month=${today.slice(0, 7)}`))).students.length, 3)
    assert.deepEqual(await code(b('POST', `/years/${next.id}/start`)), [409, 'STUDENTS_LEFT'])
    assert.deepEqual((await plan()).students.map((s: any) => [s.name, s.is_here, !!s.next]), [['Bea', false, true], ['Cal', false, true], ['Dee', true, false]])
    // Leaving after being moved up, before the new year begins.
    await ok(b('PUT', '/settings/exitNeedsFees', { value: 'no' }))
    await ok(b('POST', `/students/${cal}/exit`, { on: today, tcNo: 'T', reason: 'Moved' }))
    assert.deepEqual((await ok(b('GET', `/students/${cal}`))).history.map((h: any) => h.to_date), [today])
    await ok(b('POST', `/promotion/${c.batchId}`, { moves: [{ studentId: dee, toBatchId: up }], carryDues: true }))
    for (const s of (await ok(b('GET', '/students'))).rows) if (![bea, dee].includes(s.id)) await ok(b('POST', `/students/${s.id}/exit`, { on: today, tcNo: 'T', reason: 'x' }))
    await endYear(w, w.b.id)
    await ok(b('POST', `/years/${next.id}/start`))
    assert.equal((await ok(b('GET', '/fees/sections'))).sections.find((s: any) => s.id === up).students, 2)
  })
  test('the yearly review: sections and teachers are copied once, and those who leave get their exit when the year starts', async () => {
    const s = await start()
    try {
      const h = s.b.admin
      const c = await classroom(s, s.b, 'A', ['Kim', 'Lee', 'Max', 'Ned'])
      const [kim, lee, max, ned] = c.ids as [string, string, string, string]
      const gone = await person(s, h, ['teacher'])
      const other = await ok(h('POST', '/batches', { name: 'B', standardId: s.b.classes[1].id, yearId: s.b.year.id, classTeacherId: gone.id }))
      await ok(h('PUT', `/batches/${other.id}/subjects/${s.b.classes[1].subjects[0].id}`, { teacherId: c.teacher.id }))
      await s.db.query('update staff set is_active = false where id = $1', [gone.id])
      assert.deepEqual([(await ok(h('POST', '/years/prepare', { afterYearId: s.b.year.id }))).added, (await ok(h('POST', '/years/prepare', { afterYearId: s.b.year.id }))).added], [2, 0])
      const plan = await ok(h('GET', '/promotion'))
      assert.deepEqual(plan.targets.map((t: any) => t.name), ['A', 'B'])
      const up = plan.targets[1].id
      const copy = await ok(h('GET', `/batches/${up}`))
      assert.deepEqual([copy.class_teacher_id, copy.subjectList.find((x: any) => x.id === s.b.classes[1].subjects[0].id).teacher_id], [null, c.teacher.id])
      assert.equal((await ok(h('GET', `/batches/${plan.targets[0].id}`))).class_teacher_id, c.teacher.id)

      const go = (body: object) => h('POST', `/promotion/${c.batchId}`, body)
      assert.equal((await go({})).status, 400)
      assert.deepEqual(await code(go({ leaving: [kim], moves: [{ studentId: kim, toBatchId: up }] })), [409, 'LIST_CHANGED'])
      await ok(go({ leaving: [kim, lee, max] }))
      await ok(go({ undecided: [lee], moves: [{ studentId: max, toBatchId: up }] }))
      const marks = async () => Object.fromEntries((await ok(h('GET', '/promotion'))).sections.flatMap((x: any) => x.students).map((x: any) => [x.name, x.leaves_after ? 'leaves' : x.next ? 'moved' : '?']))
      assert.deepEqual(await marks(), { Kim: 'leaves', Lee: '?', Max: 'moved', Ned: '?' })
      await ok(h('POST', `/students/${max}/section`, { batchId: c.batchId, from: s.b.year.starts_on }))
      assert.equal((await marks()).Max, '?', 'a move taken back does not bring the old mark back')
      assert.equal((await ok(h('GET', `/students/${kim}`))).exited_on, null, 'still a student until the year starts')
      const begin = () => h('POST', `/years/${plan.next?.id}/start`)
      assert.match((await begin()).body.message, /^3 students have no place/)

      await ok(go({ moves: [lee, max].map((studentId) => ({ studentId, toBatchId: up })), leaving: [ned] }))
      await ok(h('POST', '/fees/items', { batchIds: [c.batchId], name: 'Tuition', applies: 'all', instalments: [{ dueOn: s.b.year.starts_on, amountPaise: 100 }] }))
      assert.equal((await begin()).body.code, 'YEAR_RUNNING')
      await endYear(s, s.b.id)
      const refused = await begin()
      assert.deepEqual([refused.status, refused.body.code, /^2 leaving students still owe fees: /.test(refused.body.message)], [409, 'DUES_LEFT', true])
      assert.equal((await ok(h('GET', `/students/${kim}`))).exited_on, null, 'a refused start changes nothing')
      await ok(h('PUT', '/settings/exitNeedsFees', { value: 'no' }))
      await ok(begin())
      const k = await ok(h('GET', `/students/${kim}`))
      assert.ok(k.exited_on)
      assert.match(k.exit_reason, /^Left after .* A$/)
      assert.equal((await ok(h('GET', `/students/${lee}`))).exited_on, null)
    } finally { await s.stop() }
  })
})

test('the server keeps going when the database drops its connections', async () => {
  await w.db.query('select pg_terminate_backend(pid) from pg_stat_activity where datname = current_database() and usename = $1 and pid <> $2', ['school_app', (await w.appDb.query('select pg_backend_pid() as p')).rows[0].p])
  await new Promise((r) => setTimeout(r, 200))
  assert.equal((await admin('GET', '/auth/me')).status, 200)
})
