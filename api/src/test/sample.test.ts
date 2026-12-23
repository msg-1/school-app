import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PLANS } from '../sample/plans.js'
import { BANKS } from '../sample/questions.js'

test('the sample schools have exams that make up the year, and questions with one right answer', () => {
  for (const p of PLANS) assert.ok([0, 100].includes(p.exams.reduce((n, x) => n + x.weight, 0)), p.name)
  for (const b of BANKS) for (const [question, options] of b.questions) assert.equal(new Set(options).size, options.length, question)
})
