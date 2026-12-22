import assert from 'node:assert/strict'
import { test } from 'node:test'
import { allot, inWords, newKey, plan, rupees, toPaise } from '../src/money.ts'

test('reads and shows amounts', () => {
  assert.deepEqual(['1,250.50', '₹ 12', '0.5', '12.345', '-5', '', 'abc'].map(toPaise), [125050, 1200, 50, NaN, NaN, NaN, NaN])
  assert.deepEqual([rupees(12345650), rupees(-500000)], ['₹1,23,456.50', '−₹5,000'])
})
test('writes amounts in words', () => {
  assert.deepEqual([100, 123456750, 2100000000, 50, 1900010, 111100].map(inWords), [
    'One rupee only', 'Twelve lakh thirty-four thousand five hundred sixty-seven rupees and fifty paise only', 'Two crore ten lakh rupees only', 'Fifty paise only',
    'Nineteen thousand rupees and ten paise only', 'One thousand one hundred eleven rupees only'])
})
test('splits a year into due dates that add up', () => {
  const p = (k, t) => plan(k, t, '2026-06-01', '2027-04-30')
  assert.deepEqual([p('monthly', 1), p('quarterly', 1), p('term', 1), p('yearly', 1)].map((x) => x.length), [11, 4, 2, 1])
  const m = p('monthly', 3500050)
  assert.equal(m.reduce((n, x) => n + x.amountPaise, 0), 3500050)
  assert.deepEqual([m[0].dueOn, m[10].dueOn, m[1].amountPaise], ['2026-06-10', '2027-04-10', 318100])
})
test('oldest fee first, with its late fee', () => {
  const c = [{ id: 'a', due_paise: 1000, late_paise: 50 }, { id: 'b', due_paise: 1000, late_paise: 0 }]
  assert.deepEqual(allot(1500, c, []), { parts: { a: 1000, b: 450 }, left: 0 })
  assert.deepEqual(allot(1500, c, ['a']), { parts: { a: 1000, b: 500 }, left: 0 })
  assert.deepEqual(allot(3000, c, []).left, 950)
  assert.deepEqual(allot(50, c, []), { parts: {}, left: 50 })
})
test('keys are proper random ids', () => assert.match(newKey(), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/))
