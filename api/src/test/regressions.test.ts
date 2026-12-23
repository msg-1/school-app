// Faults that were found by several people working at once, each with the steps that showed it.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, describe, test } from 'node:test'
import { DEMO_PASSWORD, login, type Client } from '../demo.js'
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
})
after(() => w.stop())
const code = async (p: ReturnType<Client>) => { const r = await p; return [r.status, r.body?.code] }

describe('fees', () => {
  const RS = 100
  const four = (day = '10', each = 6000) => [`${Y}-06-${day}`, `${Y}-09-${day}`, `${Y}-12-${day}`, `${Y + 1}-03-${day}`].map((dueOn) => ({ dueOn, amountPaise: each * RS }))
  const add = (batchId: string, instalments: any[], name = 'Tuition') => ok(head('POST', '/fees/items', { batchIds: [batchId], name, applies: 'all', instalments }))
  const itemOf = async (batchId: string, name = 'Tuition') => (await ok(head('GET', `/fees/items?batch=${batchId}`))).items.find((i: any) => i.name === name).id
  const change = async (batchId: string, instalments: any[]) => ok(head('PUT', `/fees/items/${await itemOf(batchId)}`, { name: 'Tuition', applies: 'all', instalments }))
  const account = (id: string) => ok(head('GET', `/fees/students/${id}`))
  const due = async (id: string) => (await account(id)).due / RS
  const pay = async (id: string, count: number) => {
    const parts = (await account(id)).charges.filter((c: any) => c.due_paise > 0).slice(0, count).map((c: any) => ({ chargeId: c.id, amountPaise: c.due_paise }))
    return ok(head('POST', '/payments', { studentId: id, amountPaise: parts.reduce((n: number, p: any) => n + p.amountPaise, 0), mode: 'cash', paidOn: today, requestKey: randomUUID(), parts }))
  }
  const section = async (name: string) => (await ok(head('POST', '/batches', { name, standardId: w.a.classes[0].id, yearId: w.a.year.id }))).id as string
  const move = (id: string, batchId: string, from = today) => ok(head('POST', `/students/${id}/section`, { batchId, from }))
  /** Everyone there from the first day of the year. */
  const room = async (name: string, kids: string[]) => {
    const c = await classroom(w, w.a, name, kids)
    await w.db.query('update enrolments set from_date = $2 where batch_id = $1', [c.batchId, w.a.year.starts_on])
    return c
  }

  test('new due dates or another number of instalments never charge again for what was paid', async () => {
    const c = await room('F1', ['Payer', 'Other'])
    const [payer, other] = c.ids as [string, string]
    await add(c.batchId, four())
    await pay(payer, 2)
    await change(c.batchId, four('15'))
    assert.deepEqual([await due(payer), await due(other)], [12000, 24000])
    await change(c.batchId, [6, 7, 8, 9, 10, 11, 12].map((m) => ({ dueOn: `${Y}-${String(m).padStart(2, '0')}-10`, amountPaise: 3000 * RS })).concat([{ dueOn: `${Y + 1}-01-10`, amountPaise: 3000 * RS }]))
    assert.deepEqual([await due(payer), await due(other)], [12000, 24000])
    await pay(payer, 1)
    await change(c.batchId, [{ dueOn: `${Y + 1}-01-10`, amountPaise: 24000 * RS }])
    assert.deepEqual([await due(payer), await due(other)], [9000, 24000])
    // Nothing moves when nothing changed.
    await change(c.batchId, [{ dueOn: `${Y + 1}-01-10`, amountPaise: 24000 * RS }])
    assert.deepEqual([await due(payer), await due(other)], [9000, 24000])
  })
  test('someone who paid the whole year owes nothing after moving to a section with other due dates', async () => {
    const c = await room('F2', ['Payer'])
    const b = await section('F2B')
    await add(c.batchId, four())
    await add(b, four('05'))
    await pay(c.ids[0]!, 4)
    await move(c.ids[0]!, b)
    assert.equal(await due(c.ids[0]!), 0)
  })
  test('going back to the earlier section, or coming back to school, keeps the unpaid dues', async () => {
    const c = await room('F3', ['Back', 'Left'])
    const b = await section('F3B')
    await add(c.batchId, four())
    await add(b, four())
    const [back, left] = c.ids as [string, string]
    await move(back, b)
    assert.equal(await due(back), 24000)
    await move(back, c.batchId)
    assert.equal(await due(back), 24000)
    await ok(head('PUT', '/settings/exitNeedsFees', { value: 'no' }))
    await ok(head('POST', `/students/${left}/exit`, { on: today, tcNo: '1', reason: 'Mistake' }))
    await ok(head('POST', `/students/${left}/return`))
    await move(left, c.batchId)
    await ok(head('PUT', '/settings/exitNeedsFees', { value: 'yes' }))
    assert.equal(await due(left), 24000)
  })
  test('moving up by mistake can be taken back completely', async () => {
    const c = await room('F4', ['Up', 'Stay'])
    const [up] = c.ids as [string]
    await add(c.batchId, four())
    const next = (await ok(head('GET', '/years'))).find((y: any) => y.status === 'future') ?? (await (async () => { await ok(head('POST', '/years', { startYear: Y + 1 })); return (await ok(head('GET', '/years'))).find((y: any) => y.status === 'future') })())
    const nb = (await ok(head('POST', '/batches', { name: 'F4N', standardId: w.a.classes[1].id, yearId: next.id }))).id
    await add(nb, [{ dueOn: next.starts_on, amountPaise: 9000 * RS }])
    assert.deepEqual(await code(head('POST', `/students/${up}/section`, { batchId: nb, from: today })), [409, 'NEXT_YEAR'])
    await ok(head('POST', `/promotion/${c.batchId}`, { moves: [{ studentId: up, toBatchId: nb }], carryDues: true }))
    assert.equal(await due(up), 33000)
    await move(up, c.batchId)
    assert.equal(await due(up), 24000)
    const { rows } = await w.db.query('select batch_id, to_date from enrolments where student_id = $1', [up])
    assert.deepEqual(rows, [{ batch_id: c.batchId, to_date: null }])
    await ok(head('POST', `/promotion/${c.batchId}`, { moves: [{ studentId: up, toBatchId: nb }], carryDues: true }))
    assert.equal(await due(up), 33000)
  })
  test('a fee changed while a student is moved reaches that student', async () => {
    const c = await room('F5', ['A', 'B', 'C', 'D', 'E', 'F'])
    const b = await section('F5B')
    await add(b, [{ dueOn: today, amountPaise: 1000 * RS }])
    for (const [i, id] of c.ids.entries()) {
      await Promise.all([move(id, b), change(b, [{ dueOn: today, amountPaise: (2000 + i) * RS }])])
      assert.equal(await due(id), 2000 + i)
    }
  })
  test('cancelling a receipt puts the student where their classmates are', async () => {
    const c = await room('F6', ['Payer', 'Other'])
    const [payer, other] = c.ids as [string, string]
    await add(c.batchId, four())
    const p = await pay(payer, 1)
    await change(c.batchId, four('10', 6500))
    assert.deepEqual([await due(payer), await due(other)], [19500, 26000])
    await ok(head('POST', `/payments/${p.id}/reverse`, { reason: 'Wrong child' }))
    assert.deepEqual([await due(payer), await due(other)], [26000, 26000])
  })
  test('a receipt number is never given twice, and an expense sent again with another amount is refused', async () => {
    const c = await room('F7', ['Gone', 'Next'])
    await add(c.batchId, four())
    const first = await pay(c.ids[0]!, 1)
    await ok(head('POST', `/payments/${first.id}/reverse`, { reason: 'Left' }))
    await ok(w.owner('POST', `/platform/schools/${w.a.id}/open`))
    await ok(w.owner('DELETE', `/platform/students/${c.ids[0]}`))
    assert.notEqual((await pay(c.ids[1]!, 1)).receiptNo, first.receiptNo)
    const requestKey = randomUUID()
    const spend = (amountPaise: number) => head('POST', '/accounts/expenses', { amountPaise, mode: 'cash', paidOn: today, note: '', requestKey, category: 'Repairs', paidTo: 'Shop' })
    assert.equal((await spend(100)).status, 201)
    assert.equal((await spend(100)).status, 201)
    assert.deepEqual(await code(spend(500)), [409, 'ALREADY_SAVED'])
  })
})

describe('marks and report cards', () => {
  const mark = (studentId: string, theory: number) => ({ studentId, status: 'present', theory, internal: 0 })
  const exam = async (batchIds: string[], name: string, max = 100) => {
    const { id } = await ok(head('POST', '/exams', { name, weight: 0, batchIds, theoryMax: max, internalMax: 0 }))
    const { papers } = await ok(head('GET', `/exams/${id}`))
    return { id, of: (batchId: string) => papers.filter((p: any) => p.batch_id === batchId) }
  }
  const save = (paper: any, marks: any[], clear: string[] = []) => head('PUT', `/exams/papers/${paper.id}/marks`, { marks, clear })
  const list = async (paper: any) => (await ok(head('GET', `/exams/papers/${paper.id}`))).list
  const pair = async (name: string, kids: string[]) => {
    const a = await classroom(w, w.a, name, kids)
    const b = await classroom(w, w.a, `${name}B`, [`${name} Friend`])
    const x = await exam([a.batchId, b.batchId], name)
    return { a, b, x, all: async (c: typeof a, ids: string[], n: number) => { for (const p of x.of(c.batchId)) { const here = (await list(p)).map((s: any) => s.id); await ok(save(p, ids.filter((s) => here.includes(s)).map((s) => mark(s, n)))) } } }
  }

  test('saving marks touches only the students that were changed', async () => {
    const { a, x } = await pair('M1', ['Ann', 'Bob'])
    const [p] = x.of(a.batchId)
    await ok(save(p, [mark(a.ids[0]!, 70)]))
    await ok(save(p, [mark(a.ids[1]!, 50)]))
    assert.deepEqual((await list(p)).map((s: any) => s.theory), [70, 50])
    await ok(save(p, [], [a.ids[0]!]))
    assert.deepEqual((await list(p)).map((s: any) => s.theory), [null, 50])
  })
  test('someone who moved keeps their card when the old section’s cards are taken back, and their marks stay locked', async () => {
    const { a, b, x, all } = await pair('M2', ['Ann', 'Bob'])
    const [ann, bob] = a.ids as [string, string]
    await all(a, [ann, bob], 90)
    const cards = async (id: string) => (await ok(head('GET', `/reports/students/${id}`))).cards.length
    await ok(head('POST', '/reports/publish', { batchId: a.batchId, examId: x.id }))
    await ok(head('POST', `/students/${ann}/section`, { batchId: b.batchId, from: today }))
    await ok(head('POST', '/reports/withdraw', { batchId: a.batchId, examId: x.id, reason: 'Correction' }))
    assert.deepEqual([await cards(ann), await cards(bob)], [1, 0])
    const seen = (await list(x.of(b.batchId)[0])).find((s: any) => s.id === ann)
    assert.deepEqual([seen.theory, seen.earlier, seen.locked], [null, '90/100', true])
    assert.deepEqual(await code(save(x.of(b.batchId)[0], [mark(ann, 10)])), [409, 'PUBLISHED'])
    await ok(save(x.of(a.batchId)[0], [mark(bob, 80)]))
    await ok(head('POST', '/reports/publish', { batchId: a.batchId, examId: x.id }))
    assert.deepEqual([await cards(ann), await cards(bob)], [1, 1])
  })
})

describe('access', () => {
  test('staff access cannot be used to take the login of whoever has the head’s access', async () => {
    const [vice, clerk] = [await person(w, head, ['teacher']), await person(w, head, ['accountant'])]
    await ok(head('PUT', '/permissions', { role: 'accountant', area: 'staff', access: 'edit' }))
    await ok(head('PUT', `/permissions/people/${vice.id}/full`, {}))
    assert.equal((await clerk.as('POST', `/staff/${vice.id}/reset-password`)).status, 403)
    assert.equal((await clerk.as('PUT', `/staff/${vice.id}`, { firstName: 'Vice', email: 'mine@test.test', roles: ['teacher'] })).status, 403)
    await ok(head('DELETE', `/permissions/people/${vice.id}/full`))
    assert.equal((await clerk.as('POST', `/staff/${vice.id}/reset-password`)).status, 201)
    await ok(head('PUT', '/permissions', { role: 'accountant', area: 'staff', access: 'none' }))
  })
  test('the head’s access does not come back with someone who was switched off', async () => {
    const t = await person(w, head, ['teacher'])
    const as = (isActive: boolean) => ok(head('PUT', `/staff/${t.id}`, { firstName: 'Tia', email: t.email, roles: ['teacher'], isActive }))
    await ok(head('PUT', `/permissions/people/${t.id}/full`, {}))
    await as(false)
    await as(true)
    assert.equal((await (await login(w.base, t.email, DEMO_PASSWORD))('GET', '/audit')).status, 403)
  })
  test('a parent’s message goes to someone who can open it', async () => {
    const c = await classroom(w, w.a, 'A1', ['Zoe'])
    const alerts = async (as: Client) => (await ok(as('GET', '/notifications'))).filter((n: any) => n.body.includes('Zoe')).length
    await ok(head('PUT', '/permissions', { role: 'teacher', area: 'diary', access: 'none' }))
    await ok(c.parent('POST', `/my/${c.ids[0]}/diary`, { body: 'Hello' }))
    assert.deepEqual([await alerts(head), await alerts(c.teacher.as)], [1, 0])
    await ok(head('PUT', '/permissions', { role: 'teacher', area: 'diary', access: 'own' }))
    await ok(c.parent('POST', `/my/${c.ids[0]}/diary`, { body: 'Again' }))
    assert.deepEqual([await alerts(head), await alerts(c.teacher.as)], [1, 1])
    // Switched off, its alerts are hidden, and come back with it.
    const all = ['attendance', 'timetable', 'diary', 'fees', 'tests', 'exams', 'transport']
    await ok(head('PUT', '/settings/modules', { value: all.filter((m) => m !== 'diary') }))
    assert.equal(await alerts(c.teacher.as), 0)
    assert.equal((await ok(c.teacher.as('GET', '/auth/me'))).unread, 0)
    await ok(head('PUT', '/settings/modules', { value: all }))
    assert.equal(await alerts(c.teacher.as), 1)
  })
  test('a planned change that was undone does nothing on its day', async () => {
    const value = async () => (await ok(head('GET', '/settings'))).find((s: any) => s.key === 'maxDiscount')
    const was = (await value()).value
    await ok(head('PUT', '/settings/maxDiscount', { value: 50, from: '2099-04-01' }))
    await ok(head('POST', '/settings/maxDiscount/undo'))
    await ok(head('PUT', '/settings/maxDiscount', { value: 5 }))
    assert.deepEqual([(await value()).value, (await value()).scheduled], [5, []])
    await ok(head('PUT', '/settings/maxDiscount', { value: was }))
  })
})
