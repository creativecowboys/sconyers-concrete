import assert from 'node:assert/strict'
import { test } from 'node:test'
import { crewDayRecap, dayRuns } from '../lib/admin/billing-days.ts'

const names = new Map([
  ['c3', 'Crew 3'],
  ['c1', 'Crew 1'],
])

test('crewDayRecap: per crew, ranges expanded, duplicates counted once, split at today', () => {
  const recap = crewDayRecap(
    [
      { crew_id: 'c3', starts_on: '2026-12-24', ends_on: null },
      { crew_id: 'c3', starts_on: '2026-12-24', ends_on: null }, // booked twice, one day
      { crew_id: 'c3', starts_on: '2026-12-25', ends_on: '2026-12-27' }, // weekend counts
      { crew_id: 'c1', starts_on: '2026-12-15', ends_on: null },
      { crew_id: 'c9', starts_on: '2026-12-16', ends_on: null }, // crew since deleted/renamed
    ],
    names,
    '2026-12-25'
  )
  assert.deepEqual(
    recap.map((r) => r.crewName),
    ['Crew', 'Crew 1', 'Crew 3']
  )
  const c3 = recap.find((r) => r.crewId === 'c3')!
  assert.deepEqual(c3.worked, ['2026-12-24', '2026-12-25'])
  assert.deepEqual(c3.booked, ['2026-12-26', '2026-12-27'])
  assert.deepEqual(recap.find((r) => r.crewId === 'c1')!.worked, ['2026-12-15'])
})

test('crewDayRecap: a backwards end date counts just the start; junk dates are skipped', () => {
  const recap = crewDayRecap(
    [
      { crew_id: 'c1', starts_on: '2026-12-20', ends_on: '2026-12-18' },
      { crew_id: 'c1', starts_on: 'nope', ends_on: null },
    ],
    names,
    '2026-12-31'
  )
  assert.deepEqual(recap[0].worked, ['2026-12-20'])
})

test('dayRuns: back-to-back days join, gaps split, across a month end', () => {
  assert.deepEqual(dayRuns([]), [])
  assert.deepEqual(dayRuns(['2026-12-24', '2026-12-25', '2026-12-26', '2026-12-28', '2026-12-31', '2027-01-01']), [
    { from: '2026-12-24', to: '2026-12-26', days: 3 },
    { from: '2026-12-28', to: '2026-12-28', days: 1 },
    { from: '2026-12-31', to: '2027-01-01', days: 2 },
  ])
})

import { recapBlocks } from '../lib/admin/billing-days.ts'

test('recapBlocks gives one block per stretch, with worked days counted', () => {
  assert.deepEqual(recapBlocks(['2026-12-16', '2026-12-17', '2026-12-18'], ['2026-12-19', '2026-12-28', '2026-12-29']), [
    { from: '2026-12-16', to: '2026-12-19', days: 4, worked: 3 },
    { from: '2026-12-28', to: '2026-12-29', days: 2, worked: 0 },
  ])
})
