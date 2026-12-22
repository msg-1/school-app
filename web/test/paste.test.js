import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readQuestions, readRows } from '../src/paste.ts'

test('students: tabs or commas, with or without a heading', () => {
  const asha = { admissionNo: '1', firstName: 'Asha', lastName: '', phone: '98' }
  assert.deepEqual(readRows('Adm no\tFirst\tLast\tPhone\n1\tAsha\t\t98\n\n'), [asha])
  assert.deepEqual(readRows('1,"Asha",,98'), [asha])
})
test('questions: any number of options, empty cells, a heading, and mistakes that stay visible', () => {
  const rows = readQuestions('Question\tA\tB\tC\tD\tAnswer\tMarks\n2+2?\t3\t4\t\t\tb\t1\t\n"Say ""hi"""\tx\ty\tz\tw\tD\t2\nBad\tx\ty\t?\t1')
  assert.deepEqual(rows, [
    { body: '2+2?', options: ['3', '4'], answer: 1, marks: 1 },
    { body: 'Say "hi"', options: ['x', 'y', 'z', 'w'], answer: 3, marks: 2 },
    { body: 'Bad', options: ['x', 'y'], answer: -2, marks: 1 },
  ])
})
