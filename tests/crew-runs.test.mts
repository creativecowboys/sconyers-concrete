import assert from 'node:assert/strict'
import { test } from 'node:test'
import { boardRuns } from '../lib/admin/crew-runs.ts'

const day = (id: string, d: string, job = 'p', extra: Partial<Parameters<typeof boardRuns>[0][number]> = {}) => ({
  id,
  job_id: job,
  title: job === 'p' ? 'Providence Elementary' : "Josh's Garage",
  location: null,
  notes: null,
  starts_on: d,
  ends_on: null,
  start_time: null,
  end_time: null,
  ...extra,
})

test('back-to-back days on one job become one run, weekends included', () => {
  const runs = boardRuns(['17', '18', '19', '20'].map((d) => day(d, `2026-12-${d}`)))
  assert.equal(runs.length, 1)
  assert.deepEqual([runs[0].from, runs[0].to, runs[0].days], ['2026-12-17', '2026-12-20', 4])
  assert.deepEqual(runs[0].ids, ['17', '18', '19', '20'])
})

test('a gap or another job starts a new run', () => {
  const runs = boardRuns([
    day('a', '2026-12-24', 'g'),
    day('b', '2026-12-25', 'g'),
    day('c', '2026-12-28', 'g'),
    day('d', '2026-12-17'),
  ])
  assert.deepEqual(
    runs.map((r) => [r.entry.job_id, r.from, r.to, r.days]),
    [
      ['p', '2026-12-17', '2026-12-17', 1],
      ['g', '2026-12-24', '2026-12-25', 2],
      ['g', '2026-12-28', '2026-12-28', 1],
    ]
  )
})

test('a range entry joins day entries next to it, and different times stay apart', () => {
  const runs = boardRuns([
    day('r', '2026-12-16', 'p', { ends_on: '2026-12-18' }),
    day('s', '2026-12-19'),
    day('t', '2026-12-20', 'p', { start_time: '07:00:00' }),
  ])
  assert.deepEqual(runs.map((r) => [r.from, r.to, r.days]), [
    ['2026-12-16', '2026-12-19', 4],
    ['2026-12-20', '2026-12-20', 1],
  ])
})
