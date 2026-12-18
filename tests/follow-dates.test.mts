import assert from 'node:assert/strict'
import { test } from 'node:test'
import { followJobDates } from '../lib/admin/follow-dates.ts'

const span = (start: string, end: string) => ({ start, end })
const run = (from: number, to: number, month = '2026-12') =>
  Array.from({ length: to - from + 1 }, (_, i) => `${month}-${String(from + i).padStart(2, '0')}`)

test('a crew on the whole job stretches with a longer job', () => {
  assert.deepEqual(followJobDates(run(16, 20), span('2026-12-16', '2026-12-20'), span('2026-12-16', '2026-12-23')), run(16, 23))
})

test('a crew on the whole job shrinks with a shorter job', () => {
  assert.deepEqual(followJobDates(run(16, 20), span('2026-12-16', '2026-12-20'), span('2026-12-17', '2026-12-18')), run(17, 18))
})

test('moving the job moves the crew, breaks and all', () => {
  const crew = ['2026-12-21', ...run(24, 25)]
  assert.deepEqual(followJobDates(crew, span('2026-12-21', '2026-12-25'), span('2026-12-28', '2027-01-01')), [
    '2026-12-28',
    '2026-12-31',
    '2027-01-01',
  ])
})

test('a crew on part of the job keeps its days and only loses ones outside', () => {
  // Second crew on the middle of the job: a longer job does not add to it.
  assert.deepEqual(followJobDates(run(18, 19), span('2026-12-16', '2026-12-20'), span('2026-12-14', '2026-12-25')), run(18, 19))
  // A crew from the 18th to the end follows the end out.
  assert.deepEqual(followJobDates(run(18, 20), span('2026-12-16', '2026-12-20'), span('2026-12-16', '2026-12-22')), run(18, 22))
  // A crew that starts with the job follows the start in.
  assert.deepEqual(followJobDates(run(16, 18), span('2026-12-16', '2026-12-20'), span('2026-12-14', '2026-12-20')), run(14, 18))
})

test('a crew that ran over keeps its extra days unless the job got shorter', () => {
  assert.deepEqual(followJobDates(run(16, 22), span('2026-12-16', '2026-12-20'), span('2026-12-15', '2026-12-20')), run(15, 22))
  assert.deepEqual(followJobDates(run(16, 22), span('2026-12-16', '2026-12-20'), span('2026-12-16', '2026-12-18')), run(16, 18))
})

test('days in the later stretches stay put', () => {
  const keep = new Set(run(28, 31))
  assert.deepEqual(
    followJobDates(['2026-12-21', ...run(28, 31)], span('2026-12-21', '2026-12-21'), span('2026-12-21', '2026-12-22'), keep),
    ['2026-12-21', '2026-12-22', ...run(28, 31)]
  )
})

test('a year-long job works', () => {
  const crew = followJobDates(['2027-01-04'], span('2027-01-04', '2027-01-04'), span('2027-01-04', '2028-01-07'))
  assert.equal(crew.length, 369)
})
