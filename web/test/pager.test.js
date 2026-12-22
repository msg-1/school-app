import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pageNumbers } from '../src/pager.ts'

test('page numbers', () => {
  assert.deepEqual(pageNumbers(1, 1), [1])
  assert.deepEqual(pageNumbers(1, 3), [1, 2, 3])
  assert.deepEqual(pageNumbers(1, 9), [1, 2, 0, 9])
  assert.deepEqual(pageNumbers(3, 9), [1, 2, 3, 4, 0, 9])
  assert.deepEqual(pageNumbers(4, 9), [1, 2, 3, 4, 5, 0, 9])
  assert.deepEqual(pageNumbers(5, 9), [1, 0, 4, 5, 6, 0, 9])
  assert.deepEqual(pageNumbers(9, 9), [1, 0, 8, 9])
})
