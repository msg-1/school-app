import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { type Charge, type Due, plan, type Stay } from '../fees/plan.js'

const YEAR = '2026-06-01'
const four = (batch: string, each = 6000, day = '10') => [`2026-06-${day}`, `2026-09-${day}`, `2026-12-${day}`, `2027-03-${day}`].map((dueOn, i) => ({ id: `${batch}${i}`, dueOn, amount: each }))
const dues = (batch: string, ...l: [string, number][]): Due[] => l.map(([dueOn, amount], i) => ({ id: `${batch}x${l.length}${i}`, dueOn, amount }))
const sum = (l: { amount: number }[]) => l.reduce((n, x) => n + x.amount, 0)

/** A student whose charges are kept between changes, as the database does. Amounts are in paise here, so a rupee is 100. */
function student(from = YEAR, wholeYear = false) {
  let charges: Charge[] = []
  const stays: Stay[] = []
  let n = 0
  const me = {
    move(batchId: string, on = from) { const last = stays.at(-1); if (last && !last.to) last.to = new Date(Date.parse(on) - 86_400_000).toISOString().slice(0, 10); stays.push({ batchId, from: on, to: null, wholeYear }); return me },
    sync(list: Due[]) {
      const ids = new Set(list.map((d) => d.id))
      for (const c of charges) if (c.instalmentId && c.batchId === stays.at(-1)!.batchId && !ids.has(c.instalmentId)) c.instalmentId = null
      const go = () => {
        const p = plan({ dues: list.map((d) => ({ ...d, amount: d.amount * 100 })), charges, stays, yearStart: YEAR })
        for (const c of charges) if (p.cancel.includes(c.id)) c.isCancelled = true
        for (const { id, ...x } of p.charge) {
          const c = charges.find((c) => c.id === id)
          if (c) Object.assign(c, x, { isCancelled: false, batchId: stays.at(-1)!.batchId })
          else charges.push({ id: `c${n++}`, ...x, isCancelled: false, touched: false, batchId: stays.at(-1)!.batchId })
        }
      }
      go()
      const before = JSON.stringify(charges)
      go()
      assert.equal(JSON.stringify(charges), before, 'a second run changes nothing')
      return me
    },
    pay(count: number) { me.live().filter((c) => !c.touched).slice(0, count).forEach((c) => { c.touched = true }); return me },
    bounce(count: number) { charges.filter((c) => c.touched).slice(0, count).forEach((c) => { c.touched = false }); return me },
    all: () => charges.map((c) => JSON.stringify(c)).join('\n'), stays: () => JSON.stringify(stays),
    live: () => charges.filter((c) => !c.isCancelled).sort((a, b) => (a.dueOn < b.dueOn ? -1 : 1)),
    get total() { return sum(me.live()) / 100 },
    get due() { return sum(me.live().filter((c) => !c.touched)) / 100 },
  }
  return me
}
const NOW = '2026-12-23'

describe('what a student is charged for one fee', () => {
  test('the whole year paid in one part covers any other plan, in the same section or another', () => {
    for (const day of ['2026-06-10', '2027-03-10', '2027-03-11']) {
      const once = dues('A', [day, 24000])
      assert.equal(student().move('A').sync(once).pay(1).move('B', NOW).sync(four('B')).due, 0, day)
      assert.equal(student().move('A').sync(once).pay(1).sync(four('A')).due, 0, day)
    }
    assert.equal(student().move('A').sync(dues('A', ['2026-06-10', 12000], ['2026-09-10', 12000])).pay(2).move('B', NOW).sync(four('B')).due, 0)
    // Not paid yet: owed once, not once and a half.
    assert.equal(student().move('A').sync(dues('A', ['2026-06-10', 24000])).move('B', NOW).sync(four('B')).total, 24000)
    assert.equal(student().move('A').sync(dues('A', ['2027-03-10', 24000])).move('B', NOW).sync(four('B')).total, 24000)
  })
  test('another number of instalments', () => {
    assert.equal(student().move('A').sync(four('A')).pay(2).sync(dues('A', ['2026-06-10', 12000], ['2026-12-10', 12000])).due, 12000)
    assert.equal(student().move('A').sync(four('A')).pay(1).sync(dues('A', ['2026-07-10', 8000], ['2026-10-10', 8000], ['2027-01-10', 8000])).due, 18000)
    // With a new price, the rest of the year costs the new price.
    assert.equal(student().move('A').sync(four('A')).pay(2).sync(dues('A', ['2026-06-10', 15000], ['2026-12-10', 15000])).due, 15000)
  })
  test('the same total spread in another way is still the same total', () => {
    const ways = [[3000, 3000, 9000, 9000], [9000, 9000, 3000, 3000], [1000, 1000, 1000, 21000], [21000, 1000, 1000, 1000]]
    for (const w of ways) assert.equal(student().move('A').sync(four('A')).pay(2).sync(four('A').map((d, i) => ({ ...d, amount: w[i]! }))).total, 24000, String(w))
  })
  test('a new price with the same instalments leaves the paid ones alone', () => {
    const s = student().move('A').sync(four('A')).pay(2).sync(four('A').map((d, i) => ({ ...d, amount: i < 2 ? 6000 : 6500 })))
    assert.deepEqual([s.due, s.total], [13000, 25000])
  })
  test('dues are not lost by going back to a section or coming back to school, whatever the fee became', () => {
    const two = dues('A', ['2026-06-10', 12000], ['2026-09-10', 12000])
    assert.equal(student().move('A').sync(four('A')).move('B', '2026-12-20').sync(four('B')).move('A', NOW).sync(four('A')).sync(two).total, 24000)
    assert.equal(student().move('A').sync(four('A')).move('A', NOW).sync(dues('A', ['2026-06-10', 8000], ['2026-10-10', 8000], ['2027-02-10', 8000])).total, 24000)
  })
  test('a bounced cheque is owed again after the instalments changed', () => {
    const s = student().move('A').sync(four('A')).pay(2).sync(dues('A', ['2027-01-10', 24000]))
    assert.equal(s.due, 12000)
    s.pay(1).bounce(2).sync(dues('A', ['2027-01-10', 24000]))
    assert.deepEqual([s.due, s.total], [12000, 24000])
  })
  test('an ordinary move: earlier dues at the old price, the rest at the new one', () => {
    assert.equal(student().move('A').sync(four('A')).move('B', NOW).sync(four('B', 8000)).total, 12000 + 16000)
    assert.equal(student().move('A').sync(four('A')).move('B', NOW).sync(four('B', 4000)).total, 12000 + 8000)
    // A fee the earlier section did not have counts from the month of the move.
    assert.equal(student().move('A').move('B', NOW).sync(four('B')).total, 12000)
  })
  test('late joiners, and months away from the school', () => {
    assert.equal(student('2026-09-20').move('A').sync(four('A')).total, 18000)
    assert.equal(student('2026-09-20', true).move('A').sync(four('A')).total, 24000)
    assert.equal(student('2026-09-20').move('A').sync(four('A')).move('B', NOW).sync(four('B')).total, 18000)
    const away = student().move('A').sync(four('A')).pay(1)
    away.move('A', NOW)
    assert.equal(away.sync(four('A')).total, 24000)
  })
  test('whatever happens in whatever order, a fee of 24,000 a year stays 24,000', () => {
    let seed = 7
    const int = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n) }
    const split = (b: string, k: number) => {
      const days = Array.from({ length: k }, (_, i) => new Date(Date.UTC(2026, 5, 5 + int(15) + Math.floor((300 / k) * i))).toISOString().slice(0, 10))
      const parts = days.map(() => 1 + int(9)), all = parts.reduce((a, x) => a + x, 0)
      const amounts = parts.map((x) => Math.floor((24000 * x) / all)); amounts[0]! += 24000 - amounts.reduce((a, x) => a + x, 0)
      return dues(b, ...days.map((d, i) => [d, amounts[i]!] as [string, number]))
    }
    for (let round = 0; round < 3000; round++) {
      const plans: Record<string, Due[]> = { A: split('A', 1 + int(6)), B: split('B', 1 + int(6)), C: split('C', 1 + int(6)) }
      const s = student().move('A').sync(plans.A!)
      let [at, day] = ['A', Date.parse('2026-06-20')]
      const log: string[] = []
      for (let step = 0; step < 8; step++) {
        const what = int(4)
        if (what === 0) s.pay(1 + int(3))
        if (what === 1) s.bounce(1)
        if (what === 2) plans[at] = split(at, 1 + int(6))
        if (what === 3) { day += (1 + int(50)) * 86_400_000; at = 'ABC'[int(3)]!; s.move(at, new Date(day).toISOString().slice(0, 10)) }
        s.sync(plans[at]!)
        log.push(`${what}${at}`)
        assert.ok(Math.abs(s.total - 24000) < 5, `${round}: ${log.join()} ${s.total}\n${s.stays()}\n${plans[at]!.map((d) => d.id + ' ' + d.dueOn + ' ' + d.amount).join('\n')}\n${s.all()}`)
      }
    }
  })
})
