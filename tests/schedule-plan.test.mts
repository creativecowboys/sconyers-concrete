import assert from 'node:assert/strict'
import { test } from 'node:test'
import { planCrewSync, daysBetween } from '../lib/admin/schedule-plan.ts'

// 2026-12-17 Thu is "today". 24 Thu, 25 Fri, 26 Sat, 27 Sun, 28 Mon, 29 Tue.
const today = '2026-12-17'
const job = (crew: string | null, start: string | null, end: string | null) => ({
  crew_id: crew,
  start_date: start,
  end_date: end,
})

test('daysBetween counts weekends and clamps to today', () => {
  assert.deepEqual(daysBetween('2026-12-24', '2026-12-28'), ['2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28'])
  assert.deepEqual(daysBetween('2026-12-14', '2026-12-18', today), ['2026-12-17', '2026-12-18'])
})

test('nothing changed: no plan, nothing touched', () => {
  assert.equal(planCrewSync(job('c3', '2026-12-24', '2026-12-25'), job('c3', '2026-12-24', '2026-12-25'), today), null)
})

test('extending the dates moves only the Crew-line crew', () => {
  const plan = planCrewSync(job('c3', '2026-12-24', '2026-12-25'), job('c3', '2026-12-24', '2026-12-28'), today)!
  assert.equal(plan.clearCrewId, 'c3') // only c3's rows are cleared, never the whole job
  assert.equal(plan.crewId, 'c3')
  // weekends are work days too (Dave, Dec 17)
  assert.deepEqual(plan.dates, ['2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28'])
})

test('a job with no Crew line clears nothing, so calendar-booked crews survive', () => {
  const plan = planCrewSync(job(null, '2026-12-24', '2026-12-25'), job(null, '2026-12-24', '2026-12-29'), today)!
  assert.equal(plan.clearCrewId, null)
  assert.deepEqual(plan.dates, [])
})

test('changing the crew clears the old crew only and skips days the new one has', () => {
  const plan = planCrewSync(
    job('c3', '2026-12-24', '2026-12-28'),
    job('c2', '2026-12-24', '2026-12-28'),
    today,
    ['2026-12-25']
  )!
  assert.equal(plan.clearCrewId, 'c3')
  assert.equal(plan.crewId, 'c2')
  assert.deepEqual(plan.dates, ['2026-12-24', '2026-12-26', '2026-12-27', '2026-12-28'])
})

test('a new job writes from its start, past days included', () => {
  const plan = planCrewSync(null, job('c1', '2026-12-14', '2026-12-18'), today)!
  assert.equal(plan.clearCrewId, null)
  assert.equal(plan.dates.length, 5)
})

test('an edit never rewrites the past', () => {
  const plan = planCrewSync(job('c1', '2026-12-14', '2026-12-18'), job('c1', '2026-12-14', '2026-12-22'), today)!
  assert.deepEqual(plan.dates, ['2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22'])
})
