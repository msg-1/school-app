import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TEMPLATES } from '../academics/templates.js'
import { classAfter, type Class } from '../promotion/next.js'

const classes = (...keys: string[]): Class[] => keys.flatMap((k) => TEMPLATES.find((t) => t.key === k)!).flatMap((t) => t.classes.map((c) => ({ id: `${t.key} ${c.name}`, name: c.name, courseId: t.key, board: t.board })))
const after = (all: Class[], id: string) => classAfter(all, all.find((x) => x.id === id)!)

test('the class after each class', () => {
  // Added in an odd order, with two boards.
  const all = classes('primary', 'icse-primary', 'pre-primary', 'middle', 'icse-middle', 'secondary', 'science', 'commerce')
  for (const [from, to] of [
    ['primary Class 1', 'primary Class 2'], ['primary Class 5', 'middle Class 6'], ['icse-primary Class 5', 'icse-middle Class 6'], ['pre-primary UKG', 'primary Class 1'], ['middle Class 8', 'secondary Class 9'],
    ['secondary Class 10', 'choose'], ['science Class 11', 'science Class 12'], ['science Class 12', 'end'],
    ['icse-middle Class 8', 'choose'], // Only the other board has a Class 9.
  ] as const) assert.equal(after(all, from), to, from)
  assert.equal(after(classes('primary'), 'primary Class 5'), 'end')
  assert.equal(after(classes('secondary', 'science'), 'secondary Class 10'), 'science Class 11')
  assert.equal(after(classes('pre-primary'), 'pre-primary UKG'), 'choose', 'no number, so nobody is sent away')
  const own = [{ id: 'a', name: 'Class 7', courseId: 'x', board: null }, { id: 'b', name: 'Class 6', courseId: 'x', board: null }]
  assert.deepEqual(own.map((c) => classAfter(own, c)), ['choose', 'a'], 'classes kept in the wrong order')
})
