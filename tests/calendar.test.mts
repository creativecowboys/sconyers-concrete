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
  assert.equal(items.filter((i) => i.kind === 'crew').length, 2)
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

test('layoutWeeks: each job keeps its crews on the rows right under it', () => {
  const jobs = [
    { id: 'p', name: 'Providence', start_date: '2026-12-14', end_date: '2026-12-18' },
    { id: 'q', name: 'Quarry', start_date: '2026-12-15', end_date: '2026-12-17' },
  ]
  const items = buildItems(days, jobs, [ev('1', 'a', '2026-12-15', '2026-12-16'), { ...ev('2', 'b', '2026-12-16', null), job_id: 'q', job_name: 'Quarry' }])
  const w0 = weeks0(items)
  const lane = (k: string) => w0.find((s) => s.key.startsWith(k))!.lane
  assert.equal(lane('job-p'), 0)
  assert.equal(lane('a|p'), 1)
  assert.equal(lane('job-q'), 2)
  assert.equal(lane('b|q'), 3)
  assert.equal(layoutWeeks(days, items)[0].boxes.length, 2)
  assert.equal(w0.find((s) => s.key.startsWith('a|p'))!.label, 'A')
})

test('a job with crews but no dates gets a dashed header over its crews', () => {
  const items = buildItems(days, [{ ...job, start_date: null, end_date: null }], [ev('1', 'a', '2026-12-16', '2026-12-17')])
  const head = items.find((i) => i.kind === 'job')!
  assert.equal(head.undated, true)
  assert.deepEqual([days[head.from], days[head.to]], ['2026-12-16', '2026-12-17'])
  assert.equal(items[1].kind, 'crew')
})

test('agenda: every day of a job, with its crews under it', () => {
  const items = buildItems(days, [job], [ev('1', 'a', '2026-12-16', null)])
  const list = agenda(days, items, ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-18'])
  assert.deepEqual(
    list.map((d) => [d.day, d.groups.map((g) => [g.note, g.crews.length])]),
    [
      ['2026-12-15', [['Starts', 0]]],
      ['2026-12-16', [['Day 2 of 4', 1]]],
      ['2026-12-18', [['Finishes', 0]]],
    ]
  )
})

function weeks0(items: ReturnType<typeof buildItems>) {
  return layoutWeeks(days, items)[0].segments
}
