import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildTimeline } from '../lib/admin/timeline.ts'

// Mon Dec 14 → Sun Dec 27, 2026
const days = Array.from({ length: 14 }, (_, i) => `2026-12-${String(14 + i).padStart(2, '0')}`)
const job = { id: 'j1', name: 'Providence', start_date: '2026-12-15', end_date: '2026-12-18' }
const ev = (crew: string, s: string, e: string | null, jobId = 'j1') => ({
  job_id: jobId, crew_id: crew, crew_name: crew.toUpperCase(), starts_on: s, ends_on: e,
})

test('bar covers the job dates inside the window', () => {
  const [row] = buildTimeline(days, [job], [])
  assert.deepEqual(row.bar, { from: 1, to: 4, startsBefore: false, endsAfter: false })
  assert.equal(row.openWeekdays, 4)
})

test('bar is clipped and flagged when the job runs past the window', () => {
  const [row] = buildTimeline(days, [{ ...job, start_date: '2026-12-01', end_date: '2027-01-10' }], [])
  assert.deepEqual(row.bar, { from: 0, to: 13, startsBefore: true, endsAfter: true })
})

test('crew blocks split where they leave the job dates, and outside days are counted', () => {
  const [row] = buildTimeline(days, [job], [ev('a', '2026-12-14', '2026-12-19')])
  assert.deepEqual(row.lanes[0].blocks, [
    { from: 0, to: 0, outside: true },
    { from: 1, to: 4, outside: false },
    { from: 5, to: 5, outside: true },
  ])
  assert.equal(row.outsideDays, 2)
  assert.equal(row.openWeekdays, 0)
})

test('one-day entries merge into runs; other jobs and other crews stay separate', () => {
  const [row] = buildTimeline(days, [job], [
    ev('a', '2026-12-15', null), ev('a', '2026-12-16', null), ev('b', '2026-12-18', null),
    ev('c', '2026-12-16', null, 'other'),
  ])
  assert.equal(row.lanes.length, 2)
  assert.deepEqual(row.lanes[0].blocks, [{ from: 1, to: 2, outside: false }])
  assert.equal(row.openWeekdays, 1) // Thu Dec 17
})

test('a job without dates shows crews but flags nothing', () => {
  const [row] = buildTimeline(days, [{ ...job, end_date: null }], [ev('a', '2026-12-14', null)])
  assert.equal(row.bar, null)
  assert.equal(row.undated, true)
  assert.equal(row.outsideDays, 0)
  assert.equal(row.lanes[0].blocks[0].outside, false)
})
