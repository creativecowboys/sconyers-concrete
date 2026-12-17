import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isRainDay, rainBackground, rainDaysFor, rainIndex, rainToAdd } from '../lib/admin/rain.ts'

const rows = [
  { day: '2026-12-22', job_id: null },
  { day: '2026-12-23', job_id: 'a' },
]

test('a rain day for every job covers each job; a job rain day only that job', () => {
  const index = rainIndex(rows)
  assert.equal(isRainDay(index, '2026-12-22', 'a'), true)
  assert.equal(isRainDay(index, '2026-12-22', 'b'), true)
  assert.equal(isRainDay(index, '2026-12-23', 'a'), true)
  assert.equal(isRainDay(index, '2026-12-23', 'b'), false)
  assert.deepEqual(rainDaysFor(index, 'b', ['2026-12-21', '2026-12-22', '2026-12-23']), ['2026-12-22'])
})

test('rainToAdd skips days already marked the same way', () => {
  assert.deepEqual(rainToAdd(rows, null, ['2026-12-22', '2026-12-23']), ['2026-12-23'])
  assert.deepEqual(rainToAdd(rows, 'a', ['2026-12-22', '2026-12-23']), ['2026-12-22'])
})

test('rainBackground paints only the rain columns', () => {
  assert.equal(rainBackground(4, []), null)
  assert.equal(rainBackground(4, [9]), null)
  const bg = rainBackground(4, [1])!
  assert.match(bg, /transparent 25%, #d93025 25%, #d93025 50%, transparent 50%/)
})
