import { test } from 'node:test'
import assert from 'node:assert/strict'
import { shiftWorkdays, spanDates, spanEnd } from '../lib/admin/span.ts'

// 2026-12-28 is a Monday.
test('a working-day span skips the weekend', () => {
  assert.equal(spanEnd('2026-12-28', 1), '2026-12-28')
  assert.equal(spanEnd('2026-12-28', 5), '2027-01-01')
  assert.equal(spanEnd('2026-12-31', 3), '2027-01-04') // Thu, Fri, Mon
})

test('a span starting on a weekend starts counting Monday', () => {
  assert.equal(spanEnd('2026-12-26', 1), '2026-12-28') // Sat -> Mon
  assert.equal(spanEnd('2026-12-27', 2), '2026-12-29') // Sun -> Tue
})

test('weekends on counts every calendar day', () => {
  assert.equal(spanEnd('2026-12-31', 3, true), '2027-01-02')
  assert.equal(spanEnd('2026-12-26', 1, true), '2026-12-26')
})

test('span dates list the days the crew is out', () => {
  assert.deepEqual(spanDates('2026-12-31', '2027-01-04'), ['2026-12-31', '2027-01-01', '2027-01-04'])
  assert.deepEqual(spanDates('2026-12-31', '2027-01-02', true), ['2026-12-31', '2027-01-01', '2027-01-02'])
  assert.deepEqual(spanDates('2027-01-02', '2027-01-03'), [])
  assert.deepEqual(spanDates('2027-01-05', '2027-01-04'), [])
})

test('shifting by working days skips the weekend both ways', () => {
  assert.equal(shiftWorkdays('2026-12-28', 1), '2026-12-29') // Mon -> Tue
  assert.equal(shiftWorkdays('2027-01-01', 1), '2027-01-04') // Fri -> Mon
  assert.equal(shiftWorkdays('2027-01-04', -1), '2027-01-01') // Mon -> Fri
  assert.equal(shiftWorkdays('2026-12-26', 1), '2026-12-28') // Sat -> Mon
  assert.equal(shiftWorkdays('2026-12-28', 0), '2026-12-28')
})
