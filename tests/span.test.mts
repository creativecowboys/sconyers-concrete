import assert from 'node:assert/strict'
import { test } from 'node:test'
import { shiftDays, spanDates, spanEnd } from '../lib/admin/span.ts'

// 2026-12-31 Thu, 2027-01-01 Fri, 02 Sat, 03 Sun, 04 Mon.
// Weekends are scheduled the same as weekdays (Dave, Dec 17).
test('a span counts every day, weekends included', () => {
  assert.equal(spanEnd('2026-12-28', 1), '2026-12-28')
  assert.equal(spanEnd('2026-12-28', 5), '2027-01-01')
  assert.equal(spanEnd('2026-12-31', 3), '2027-01-02')
  assert.equal(spanEnd('2026-12-26', 1), '2026-12-26')
  assert.equal(spanEnd('2026-12-26', 0), '2026-12-26')
})

test('spanDates lists every day from start through end', () => {
  assert.deepEqual(spanDates('2026-12-31', '2027-01-04'), ['2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04'])
  assert.deepEqual(spanDates('2027-01-02', '2027-01-03'), ['2027-01-02', '2027-01-03'])
  assert.deepEqual(spanDates('2027-01-05', '2027-01-04'), [])
})

test('shifting by days lands on weekends too', () => {
  assert.equal(shiftDays('2027-01-01', 1), '2027-01-02')
  assert.equal(shiftDays('2027-01-04', -1), '2027-01-03')
  assert.equal(shiftDays('2026-12-31', 2), '2027-01-02')
  assert.equal(shiftDays('2026-12-28', 0), '2026-12-28')
})
