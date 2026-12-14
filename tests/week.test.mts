import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  addDays,
  daysCovered,
  isIsoDate,
  mondayOf,
  weekDates,
  weekLabel,
} from '../lib/admin/week.ts'

test('mondayOf: any day of the week lands on that Monday', () => {
  assert.equal(mondayOf('2026-12-14'), '2026-12-14') // Monday
  assert.equal(mondayOf('2026-12-17'), '2026-12-14') // Thursday
  assert.equal(mondayOf('2026-12-20'), '2026-12-14') // Sunday belongs to the week before
  assert.equal(mondayOf('2027-01-01'), '2026-12-28') // across the year
})

test('weekDates: seven days, Monday first, across a month end', () => {
  assert.deepEqual(weekDates('2026-11-30'), [
    '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06',
  ])
})

test('addDays: handles leap day and DST weeks without drifting', () => {
  assert.equal(addDays('2028-02-28', 1), '2028-02-29')
  assert.equal(addDays('2026-03-07', 2), '2026-03-09')
  assert.equal(addDays('2026-11-01', -7), '2026-10-25')
})

test('weekLabel: same month, month change, year change', () => {
  assert.equal(weekLabel('2026-12-14'), 'Dec 14 – 20, 2026')
  assert.equal(weekLabel('2026-11-30'), 'Nov 30 – Dec 6, 2026')
  assert.equal(weekLabel('2026-12-28'), 'Dec 28, 2026 – Jan 3, 2027')
})

test('daysCovered: single day, span, open end and a backwards end', () => {
  const week = weekDates('2026-12-14')
  assert.deepEqual(daysCovered('2026-12-15', null, week), ['2026-12-15'])
  assert.deepEqual(daysCovered('2026-12-10', '2026-12-16', week), ['2026-12-14', '2026-12-15', '2026-12-16'])
  assert.deepEqual(daysCovered('2026-12-18', '2026-12-01', week), ['2026-12-18'])
  assert.deepEqual(daysCovered('2026-12-21', null, week), [])
})

test('isIsoDate', () => {
  assert.equal(isIsoDate('2026-12-14'), true)
  assert.equal(isIsoDate('12/14/2026'), false)
  assert.equal(isIsoDate(undefined), false)
})
