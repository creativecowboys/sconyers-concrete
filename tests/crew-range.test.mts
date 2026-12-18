import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bookedDays, daysToAdd, everyDay, planCrewRange } from '../lib/admin/crew-range.ts'

test('everyDay includes weekends and both ends', () => {
  assert.deepEqual(everyDay('2026-12-25', '2026-12-28'), ['2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28'])
  assert.deepEqual(everyDay('2026-12-28', '2026-12-25'), [])
})

test('bookedDays expands ranges and dedupes', () => {
  const days = bookedDays([
    { starts_on: '2026-12-16', ends_on: '2026-12-18' },
    { starts_on: '2026-12-17', ends_on: null },
  ])
  assert.deepEqual([...days].sort(), ['2026-12-16', '2026-12-17', '2026-12-18'])
})

test('adding a crew skips days it already has', () => {
  assert.deepEqual(daysToAdd([{ starts_on: '2026-12-17', ends_on: '2026-12-20' }], '2026-12-16', '2026-12-20'), [
    '2026-12-16',
  ])
})

test('changing a crew\'s dates keeps rows inside, drops rows outside, fills the gaps', () => {
  // Providence: Crew 1 booked Dec 17-20 as day rows, job runs Dec 16-20.
  const rows = ['17', '18', '19', '20'].map((d) => ({ id: `r${d}`, starts_on: `2026-12-${d}`, ends_on: null }))
  assert.deepEqual(planCrewRange(rows, '2026-12-16', '2026-12-20'), { deleteIds: [], addDates: ['2026-12-16'] })
  assert.deepEqual(planCrewRange(rows, '2026-12-16', '2026-12-18'), {
    deleteIds: ['r19', 'r20'],
    addDates: ['2026-12-16'],
  })
})

test('a range row straddling the new dates is replaced by single days inside them', () => {
  const plan = planCrewRange([{ id: 'a', starts_on: '2026-12-14', ends_on: '2026-12-18' }], '2026-12-16', '2026-12-19')
  assert.deepEqual(plan, { deleteIds: ['a'], addDates: ['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19'] })
})

test('planClearFrom drops today on and keeps days worked', async () => {
  const { planClearFrom } = await import('../lib/admin/crew-range.ts')
  const plan = planClearFrom(
    [
      { id: 'past', starts_on: '2026-12-15', ends_on: null },
      { id: 'today', starts_on: '2026-12-17', ends_on: null },
      { id: 'later', starts_on: '2026-12-20', ends_on: '2026-12-22' },
      { id: 'across', starts_on: '2026-12-14', ends_on: '2026-12-19' },
      { id: 'done-range', starts_on: '2026-12-10', ends_on: '2026-12-16' },
    ],
    '2026-12-17'
  )
  assert.deepEqual(plan.deleteIds, ['today', 'later'])
  assert.deepEqual(plan.trim, [{ id: 'across', ends_on: '2026-12-16' }])
})

import { planCrewDays, readStretches, stretchDays } from '../lib/admin/crew-range.ts'

test('stretchDays joins stretches with a break between', () => {
  assert.deepEqual(stretchDays([{ from: '2026-12-21', to: '2026-12-21' }, { from: '2026-12-28', to: '2026-12-31' }]), [
    '2026-12-21',
    '2026-12-28',
    '2026-12-29',
    '2026-12-30',
    '2026-12-31',
  ])
})

test('planCrewDays drops the break days and adds what is missing', () => {
  const rows = [
    { id: 'a', starts_on: '2026-12-21', ends_on: null },
    { id: 'b', starts_on: '2026-12-22', ends_on: null },
    { id: 'c', starts_on: '2026-12-23', ends_on: '2026-12-29' },
  ]
  const days = stretchDays([{ from: '2026-12-21', to: '2026-12-21' }, { from: '2026-12-28', to: '2026-12-31' }])
  assert.deepEqual(planCrewDays(rows, days), {
    deleteIds: ['b', 'c'],
    addDates: ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'],
  })
})

test('readStretches reads one to three stretches', () => {
  const form = (o: Record<string, string>) => (k: string) => o[k] ?? ''
  assert.deepEqual(readStretches(form({ start: '2026-12-21', end: '2026-12-21', start2: '2026-12-28', end2: '2026-12-31' })), {
    stretches: [
      { from: '2026-12-21', to: '2026-12-21' },
      { from: '2026-12-28', to: '2026-12-31' },
    ],
  })
  assert.deepEqual(readStretches(form({ start: '2026-12-21', end: '' })), { stretches: [{ from: '2026-12-21', to: '2026-12-21' }] })
  assert.deepEqual(readStretches(form({ start: '2026-12-21', end: '2026-12-20' })), { error: 'order' })
  assert.deepEqual(readStretches(form({ start: '' })), { error: 'missing' })
  assert.deepEqual(readStretches(form({ start: '2026-12-21', end: '2026-12-21', start2: '2026-12-30', end2: '2026-12-28' })), { error: 'order' })
})
