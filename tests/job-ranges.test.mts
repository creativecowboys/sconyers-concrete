import { test } from 'node:test'
import assert from 'node:assert/strict'
import { breakDays, jobSpans, lastWorkDay, mainSpan, skipBreaks } from '../lib/admin/job-ranges.ts'

test('a start with no finish is a one-day job', () => {
  assert.deepEqual(mainSpan({ start_date: '2026-12-16', end_date: null }), { start: '2026-12-16', end: '2026-12-16' })
  assert.equal(mainSpan({ start_date: null, end_date: null }), null)
})

test('extra stretches come after the job dates, in order', () => {
  const spans = jobSpans({ start_date: '2026-12-01', end_date: '2026-12-05' }, [
    { starts_on: '2027-01-10', ends_on: null },
    { starts_on: '2026-12-20', ends_on: '2026-12-22' },
  ])
  assert.deepEqual(spans, [
    { start: '2026-12-01', end: '2026-12-05' },
    { start: '2026-12-20', end: '2026-12-22' },
    { start: '2027-01-10', end: '2027-01-10' },
  ])
  assert.equal(lastWorkDay({ start_date: '2026-12-01', end_date: '2026-12-05' }, [{ starts_on: '2026-12-20', ends_on: '2026-12-22' }]), '2026-12-22')
})

test('break days are the gaps between stretches only', () => {
  const spans = [
    { start: '2026-12-01', end: '2026-12-03' },
    { start: '2026-12-06', end: '2026-12-07' },
  ]
  assert.deepEqual([...breakDays(spans)], ['2026-12-04', '2026-12-05'])
  assert.equal(breakDays([{ start: '2026-12-01', end: '2026-12-03' }]).size, 0)
  // Days before the start and after the last finish still book (over / under).
  assert.deepEqual(
    skipBreaks(['2026-11-30', '2026-12-03', '2026-12-04', '2026-12-06', '2026-12-08'], spans),
    ['2026-11-30', '2026-12-03', '2026-12-06', '2026-12-08']
  )
})

test('overlapping stretches leave no break', () => {
  const spans = [
    { start: '2026-12-01', end: '2026-12-10' },
    { start: '2026-12-05', end: '2026-12-06' },
    { start: '2026-12-12', end: '2026-12-12' },
  ]
  assert.deepEqual([...breakDays(spans)], ['2026-12-11'])
})
