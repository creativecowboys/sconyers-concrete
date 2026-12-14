import assert from 'node:assert/strict'
import { test } from 'node:test'
import { agenda, buildItems, gridDays, layoutWeeks } from '../lib/admin/calendar.ts'

test('gridDays: Sunday before to Saturday after', () => {
  const days = gridDays('2026-12-14', '2027-01-12')
  assert.equal(days[0], '2026-12-13')
  assert.equal(days[days.length - 1], '2027-01-16')
  assert.equal(days.length % 7, 0)
})

const days = gridDays('2026-12-14', '2027-01-12')
const job = { id: 'p', name: 'Providence', start_date: '2026-12-15', end_date: '2026-12-18' }
const ev = (id: string, crew: string, s: string, e: string | null, jobId: string | null = 'p') => ({
  id, crew_id: crew, crew_name: crew.toUpperCase(), job_id: jobId, job_name: jobId ? 'Providence' : null,
  title: 'Pump service', starts_on: s, ends_on: e,
})

test('job bar and crew runs, split at the job dates', () => {
  const items = buildItems(days, [job], [ev('1', 'a', '2026-12-14', '2026-12-19')])
  assert.equal(items[0].kind, 'job')
  const crew = items.filter((i) => i.kind === 'crew').map((i) => [days[i.from], days[i.to], i.outside])
  assert.deepEqual(crew, [
    ['2026-12-14', '2026-12-14', true],
    ['2026-12-15', '2026-12-18', false],
    ['2026-12-19', '2026-12-19', true],
  ])
})

test('single-day entries merge; a non-job entry gets its own bar', () => {
  const items = buildItems(days, [], [ev('1', 'a', '2026-12-15', null), ev('2', 'a', '2026-12-16', null), ev('3', 'a', '2026-12-16', null, null)])
  assert.equal(items.length, 2)
  assert.ok(items.some((i) => i.label === 'A · Pump service'))
})

test('layoutWeeks: a bar across a week break is cut, overlapping bars stack', () => {
  const items = buildItems(days, [{ ...job, start_date: '2026-12-17', end_date: '2026-12-22' }], [ev('1', 'a', '2026-12-18', '2026-12-19')])
  const weeks = layoutWeeks(days, items)
  const w0 = weeks[0].segments
  assert.equal(w0.find((s) => s.kind === 'job')!.continuesRight, true)
  assert.equal(w0.find((s) => s.kind === 'crew')!.lane, 1)
  assert.equal(weeks[1].segments[0].continuesLeft, true)
})

test('agenda: crews every booked day, jobs on start and finish only', () => {
  const items = buildItems(days, [job], [ev('1', 'a', '2026-12-16', null)])
  const list = agenda(days, items, ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-18'])
  assert.deepEqual(list.map((d) => [d.day, d.entries.map((e) => e.note)]), [
    ['2026-12-15', ['Job starts']],
    ['2026-12-16', [null]],
    ['2026-12-18', ['Job finishes']],
  ])
})
