import assert from 'node:assert/strict'
import { test } from 'node:test'
import { agenda, buildItems, crewOffBy, gridDays, layoutWeeks } from '../lib/admin/calendar.ts'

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

test('job bar and a crew run past the job dates stays one bar', () => {
  const items = buildItems(days, [job], [ev('1', 'a', '2026-12-14', '2026-12-19')])
  assert.equal(items[0].kind, 'job')
  const crew = items.filter((i) => i.kind === 'crew').map((i) => [days[i.from], days[i.to]])
  assert.deepEqual(crew, [['2026-12-14', '2026-12-19']])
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
  assert.equal(w0.find((s) => s.key.startsWith('a|p'))!.label, 'A · Providence')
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

// 2026-12-24 Thu, 25 Fri, 26 Sat, 27 Sun, 28 Mon. Weekends count (Dave, Dec 17).
test('crewOffBy counts days over or under the job finish, weekends included', () => {
  assert.equal(crewOffBy('2026-12-28', '2026-12-28'), null)
  assert.equal(crewOffBy('2026-12-25', '2026-12-28'), '3 days under')
  assert.equal(crewOffBy('2026-12-27', '2026-12-28'), '1 day under')
  assert.equal(crewOffBy('2026-12-30', '2026-12-28'), '2 days over')
  assert.equal(crewOffBy('2026-12-25', '2026-12-26'), '1 day under') // Saturday is a work day
  assert.equal(crewOffBy('2026-12-26', '2026-12-25'), '1 day over')
})

test('crew bars carry over/under against the job finish, using bookings past the grid', () => {
  const garage = { id: 'g', name: "Josh's Garage", start_date: '2026-12-24', end_date: '2026-12-28' }
  const gev = (crew: string, s: string, e: string | null) => ({ ...ev(crew + s, crew, s, e, 'g'), job_name: "Josh's Garage" })
  const short = buildItems(days, [garage], [gev('c3', '2026-12-24', '2026-12-25')])
  assert.deepEqual(short.filter((i) => i.kind === 'crew').map((i) => i.offBy), ['3 days under'])

  const exact = buildItems(days, [garage], [gev('c3', '2026-12-24', '2026-12-28')])
  assert.ok(exact.filter((i) => i.kind === 'crew').every((i) => !i.offBy))

  const lateJob = { ...garage, end_date: '2027-01-15' }
  const carriesOn = buildItems(days, [lateJob], [gev('c3', '2027-01-04', '2027-01-16')], [
    { crew_id: 'c3', job_id: 'g', starts_on: '2027-01-18', ends_on: '2027-01-19' },
  ])
  assert.deepEqual(carriesOn.filter((i) => i.kind === 'crew').map((i) => i.offBy), ['4 days over'])

  const noJob = buildItems(days, [], [ev('1', 'a', '2026-12-15', null, null)])
  assert.equal(noJob.find((i) => i.kind === 'crew')!.offBy, undefined)
})

test('the job bar carries its own over/under: where its last crew finishes', () => {
  const garage = { id: 'g', name: "Josh's Garage", start_date: '2026-12-24', end_date: '2026-12-28' }
  const gev = (crew: string, s: string, e: string | null) => ({ ...ev(crew + s, crew, s, e, 'g'), job_name: "Josh's Garage" })
  const jobOf = (items: ReturnType<typeof buildItems>) => items.find((i) => i.kind === 'job')!.offBy
  // two crews, the later one runs 2 days past the finish
  assert.equal(jobOf(buildItems(days, [garage], [gev('c1', '2026-12-24', '2026-12-26'), gev('c3', '2026-12-24', '2026-12-30')])), '2 days over')
  // every crew stops early: the job is under by the latest one
  assert.equal(jobOf(buildItems(days, [garage], [gev('c1', '2026-12-24', '2026-12-25'), gev('c3', '2026-12-24', '2026-12-26')])), '2 days under')
  // finishes on the day, or no crew yet: nothing beside the name
  assert.equal(jobOf(buildItems(days, [garage], [gev('c3', '2026-12-24', '2026-12-28')])), undefined)
  assert.equal(jobOf(buildItems(days, [garage], [])), undefined)
})

test('a job with a start and no finish is one day on the calendar', () => {
  const items = buildItems(days, [{ ...job, end_date: null }], [])
  const bars = items.filter((i) => i.kind === 'job')
  assert.equal(bars.length, 1)
  assert.equal(days[bars[0].from], job.start_date)
  assert.equal(days[bars[0].to], job.start_date)
})

test('a job with more dates gets a bar for each stretch, over/under from the last day', () => {
  const spans = [
    { start: '2026-12-14', end: '2026-12-15' },
    { start: '2026-12-18', end: '2026-12-19' },
  ]
  const items = buildItems(days, [{ ...job, start_date: '2026-12-14', end_date: '2026-12-15', spans }], [
    ev('1', 'a', '2026-12-18', '2026-12-19'),
  ])
  const bars = items.filter((i) => i.kind === 'job').map((i) => [days[i.from], days[i.to]])
  assert.deepEqual(bars, [['2026-12-14', '2026-12-15'], ['2026-12-18', '2026-12-19']])
  // The crew finishes on the job's last day: not over.
  assert.equal(items.find((i) => i.kind === 'crew')?.offBy, undefined)
})
